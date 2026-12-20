import { asiReader, ASI_NAMESPACE } from '@asi-names/payee'
import {
  declaredName,
  ETH_NAMESPACE,
  EXTENSION_KEY,
  toOrigin,
  verifyPayee,
  viemReader,
  type EnsReader,
  type Namespace,
  type PayeeVerdict,
  type PaymentRequiredLike,
} from '@x402identity/payee'
import { PayeeRefused } from '@x402identity/payee/priors'
import type { Challenge } from 'mppx'
import type { PublicClient } from 'viem'

export { PayeeRefused }

/** Naming roots a payee name can be checked against. */
export type PayeeRoot = 'asi' | 'eth'

type CreateCredential = (context?: any) => Promise<string>

/** The `onChallenge` shape of mppx's `Mppx.create`. */
export type OnChallenge = (
  challenge: Challenge.Challenge,
  helpers: { createCredential: CreateCredential },
) => Promise<string | undefined | false>

/** The fields of mppx's `challenge.received` event this check reads. */
type ChallengeReceived = Readonly<{
  challenge: Challenge.Challenge
  createCredential: CreateCredential
  input?: RequestInfo | URL | undefined
  response: unknown
}>

/** Anything with mppx's client `on(...)`: the object `Mppx.create` returns. */
type Attachable = {
  on(name: 'challenge.received', handler: (payload: ChallengeReceived) => string | undefined): () => void
}

type Decision = { readonly pay: true } | { readonly pay: false; readonly error: PayeeRefused }

const PAY: Decision = { pay: true }
const X402_ID_PREFIX = 'x402:'
/** Tempo mainnet: the chain a `tempo` challenge pays on when it names none. */
const TEMPO_MAINNET = 4217
/** MPP methods whose `recipient` (and split recipients) are EVM addresses on `methodDetails.chainId`. */
const EVM_METHODS = new Set(['tempo', 'evm'])
const ADDRESS = /^0x[0-9a-fA-F]{40}$/

/**
 * Verifies a 402's `payee-name` claim before mppx pays it: the declared .asi (or .eth) name must
 * list the origin that answered and the `payTo` about to be paid. A claim that does not hold, or
 * that the chain cannot confirm, declines the payment: nothing is signed and the 402 is returned.
 *
 * mppx swallows errors thrown by `challenge.received` handlers, and `onChallenge` is not told
 * which origin answered, so the check is a pair: `attach(mppx)` registers an observer that reads
 * the origin from the 402 response and starts the lookup, and `onChallenge` waits for that verdict.
 * The two are matched by the `createCredential` function mppx hands to both for one payment
 * attempt. `onChallenge` refuses an attempt the observer never saw, so a missing `attach` cannot
 * fail open.
 *
 * It covers both kinds of challenge mppx pays:
 * - x402 (`PAYMENT-REQUIRED`): the name is the `payee-name` extension; the account is `payTo`.
 * - Native MPP (`WWW-Authenticate: Payment`): the name is a `payee-name` auth-param on the
 *   challenge (a custom parameter, which the MPP core spec allows); the accounts are `recipient`
 *   and every split recipient, on `methodDetails.chainId` (Tempo mainnet when a `tempo` challenge
 *   names no chain). Each one must be bound to the name.
 *
 * `expect` pins the payee per origin, so a server that declares nothing is still checked: the
 * MPP charge intent says clients SHOULD verify the recipient and warn about unknown ones.
 * A method with no onchain recipient (such as Stripe's card rail) cannot be checked, and is
 * refused when a name applies unless `inconclusive: 'allow'`.
 *
 * @example
 * ```ts
 * const payee = Asi.Client.payeeCheck({ client: mainnetClient })
 * const mppx = Mppx.create({ methods: [evm({ account })], onChallenge: payee.onChallenge })
 * payee.attach(mppx)
 * ```
 */
export function payeeCheck(config: payeeCheck.Config): payeeCheck.PayeeCheck {
  const {
    client,
    names = ['asi', 'eth'],
    missing = 'if-declared',
    inconclusive = 'refuse',
    onVerdict,
    onRefused,
    next,
    expect,
  } = config
  if (missing !== 'if-declared' && missing !== 'require') throw new TypeError(`payeeCheck: bad \`missing\`: ${missing}`)
  if (inconclusive !== 'refuse' && inconclusive !== 'allow')
    throw new TypeError(`payeeCheck: bad \`inconclusive\`: ${inconclusive}`)
  if (names.length === 0) throw new TypeError('payeeCheck: `names` lists no naming root')
  if (expect !== undefined && typeof expect !== 'function' && !isRecord(expect))
    throw new TypeError('payeeCheck: `expect` must map origins to names, or be a function of the origin')

  const roots = new Map<string, { reader: EnsReader; namespace: Namespace }>()
  for (const root of names) {
    if (root !== 'asi' && root !== 'eth') throw new TypeError(`payeeCheck: unknown naming root ${root}`)
    const reader =
      config.readers?.[root] ??
      (client ? (root === 'asi' ? asiReader(client) : viemReader(client)) : undefined)
    if (!reader) throw new TypeError(`payeeCheck: \`client\` (an Ethereum mainnet PublicClient) is required`)
    roots.set(root, { reader, namespace: root === 'asi' ? ASI_NAMESPACE : ETH_NAMESPACE })
  }
  const accepted = [...roots.keys()].map((root) => `.${root}`).join(' or ')

  const pending = new WeakMap<CreateCredential, Promise<Decision>>()

  const refuse = (message: string, verdict: PayeeVerdict | null): Decision => ({
    pay: false,
    error: new PayeeRefused(`payee-name: ${message}`, verdict),
  })

  const pinned = (origin: string): string | undefined =>
    typeof expect === 'function' ? expect(origin) : expect?.[origin]

  async function decide(payload: ChallengeReceived): Promise<Decision> {
    const { challenge } = payload
    const request = (challenge.request ?? {}) as Record<string, unknown>
    // An x402 offer as mppx synthesizes it: `accepts[i]` plus the 402's top-level `extensions`.
    // A native challenge that pays a `recipient` is never read as one, whatever its id.
    const x402 =
      typeof challenge.id === 'string' &&
      challenge.id.startsWith(X402_ID_PREFIX) &&
      typeof request.payTo === 'string' &&
      typeof request.network === 'string' &&
      !('recipient' in request)

    // The origin that answered with the 402, from the client's own response; never `resource.url`,
    // which the server writes.
    const origin = toOrigin(responseUrl(payload.response) || inputUrl(payload.input))
    const expected = origin ? pinned(origin) : undefined

    // x402: mppx keeps only extensions shaped `{ info, schema }`, so read the 402's own header
    // first, and a name declared in a loosely shaped extension is still checked. Native MPP: mppx
    // drops custom auth-params, so read `payee-name` from the challenge in `WWW-Authenticate`.
    const declared = x402
      ? declaredName({
          accepts: [],
          extensions: headerExtensions(payload.response) ?? (isRecord(request.extensions) ? request.extensions : undefined),
        })
      : nativeDeclaredName(payload.response, challenge.id)

    if (expected && declared && declared.toLowerCase() !== expected.toLowerCase())
      return refuse(`the 402 declares ${declared}, but you expect ${expected} for ${origin}`, null)
    const name = expected ?? declared
    if (!name) return missing === 'require' ? refuse('the 402 declares no payee name and one is required', null) : PAY
    if (!origin) return refuse(`cannot check ${name}: the 402 did not come from an http(s) URL`, null)

    const root = roots.get(name.slice(name.lastIndexOf('.') + 1).toLowerCase())
    if (!root) return refuse(`${name} is not a ${accepted} name`, null)

    const target = x402
      ? { accepts: [{ network: String(request.network), payTo: String(request.payTo) }] }
      : nativeTarget(challenge)
    if ('unverifiable' in target) {
      // Nothing onchain to compare the name with (a processor-routed method, a missing chain id).
      if (inconclusive === 'allow') return PAY
      return refuse(`cannot check ${name}: ${target.unverifiable}`, null)
    }
    const pr: PaymentRequiredLike = { accepts: target.accepts, extensions: { [EXTENSION_KEY]: { info: { name } } } }

    const verdicts = await verifyPayee(pr, origin, root.reader, { namespace: root.namespace })
    if (!verdicts?.length) return refuse(`no verdict for ${name}`, null)
    for (const verdict of verdicts) onVerdict?.(verdict, { origin, challenge })
    // Every account the payment reaches (the recipient and each split) must be bound to the name.
    const failed = verdicts.find((v) => v.verdict === false) ?? verdicts.find((v) => v.verdict === 'inconclusive')
    if (!failed) return PAY
    if (failed.verdict === 'inconclusive' && inconclusive === 'allow') return PAY
    const what = failed.verdict === false ? 'does not hold' : 'could not be checked'
    return refuse(`${name} ${what} for ${origin} (${failed.reason})`, failed)
  }

  const onChallengeReceived = (payload: ChallengeReceived) => {
    pending.set(
      payload.createCredential,
      decide(payload).catch((err: unknown) =>
        refuse(`the check failed: ${err instanceof Error ? err.message : String(err)}`, null),
      ),
    )
    return undefined
  }

  const onChallenge: OnChallenge = async (challenge, helpers) => {
    const decision = pending.get(helpers.createCredential)
    if (!decision) {
      // Fail closed: without the observer there is no trustworthy origin to check against.
      throw new PayeeRefused(
        'payee-name: payeeCheck saw no challenge for this payment; call payee.attach(mppx) on the same client',
        null,
      )
    }
    pending.delete(helpers.createCredential)
    const result = await decision
    if (!result.pay) {
      onRefused?.(result.error)
      return false
    }
    return next ? next(challenge, helpers) : undefined
  }

  return {
    onChallenge,
    attach: (mppx) => mppx.on('challenge.received', onChallengeReceived),
  }
}

export declare namespace payeeCheck {
  type Config = {
    /** Ethereum mainnet client: every .asi and .eth record is read there. */
    readonly client?: PublicClient | undefined
    /** Readers to use instead of `client`, per naming root (tests, or a custom RPC stack). */
    readonly readers?: Partial<Record<PayeeRoot, EnsReader>> | undefined
    /** Naming roots a payee may declare. @default ['asi', 'eth'] */
    readonly names?: readonly PayeeRoot[] | undefined
    /**
     * When a challenge declares no payee name:
     * - `'if-declared'` (default): pay. Only a name that IS declared has to hold.
     * - `'require'`: decline. Pay only payees that bind their `payTo` to a name.
     */
    readonly missing?: 'if-declared' | 'require' | undefined
    /**
     * When the chain cannot confirm the claim (resolution failed, name in grace, no records):
     * - `'refuse'` (default): decline the payment.
     * - `'allow'`: pay anyway.
     */
    readonly inconclusive?: 'refuse' | 'allow' | undefined
    /** Called with every verdict reached, paid or not (for logs and receipts). */
    readonly onVerdict?: ((verdict: PayeeVerdict, context: { origin: string; challenge: Challenge.Challenge }) => void) | undefined
    /** Called when a payment is declined, with the reason. */
    readonly onRefused?: ((error: PayeeRefused) => void) | undefined
    /** Your own `onChallenge`, called only for payments whose payee holds. */
    readonly next?: OnChallenge | undefined
    /**
     * The payee you expect per origin (`'https://api.example'`, no path), or a function of the
     * origin. When it returns a name, that name is checked whether or not the 402 declares one,
     * and a 402 declaring a different name is refused. Origins it does not cover fall back to
     * the declared name.
     */
    readonly expect?: Readonly<Record<string, string>> | ((origin: string) => string | undefined) | undefined
  }

  type PayeeCheck = {
    /** Pass to `Mppx.create({ onChallenge })`. */
    readonly onChallenge: OnChallenge
    /** Registers the origin observer on the client `Mppx.create` returned. Returns an unsubscribe. */
    readonly attach: (mppx: Attachable) => () => void
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The top-level `extensions` of the 402's `PAYMENT-REQUIRED` header, or undefined. */
function headerExtensions(response: unknown): Record<string, unknown> | undefined {
  if (!isRecord(response) || !(response.headers instanceof Headers)) return undefined
  const header = response.headers.get('payment-required')
  if (!header) return undefined
  try {
    const bytes = Uint8Array.from(atob(header), (c) => c.charCodeAt(0))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return isRecord(parsed) && isRecord(parsed.extensions) ? parsed.extensions : undefined
  } catch {
    return undefined
  }
}

type Target = { accepts: { network: string; payTo: string }[] } | { unverifiable: string }

/** The accounts a native MPP challenge pays, as x402-style `accepts` entries for `verifyPayee`. */
function nativeTarget(challenge: Challenge.Challenge): Target {
  const request = (challenge.request ?? {}) as Record<string, unknown>
  const method = String(challenge.method)
  if (!EVM_METHODS.has(method)) return { unverifiable: `the ${method} method pays no onchain recipient this check can read` }
  const details = isRecord(request.methodDetails) ? request.methodDetails : {}
  const chainId = typeof details.chainId === 'number' ? details.chainId : method === 'tempo' ? TEMPO_MAINNET : undefined
  if (chainId === undefined) return { unverifiable: 'the challenge names no chain' }
  const recipients: unknown[] = [request.recipient]
  if (Array.isArray(details.splits)) for (const split of details.splits) recipients.push(isRecord(split) ? split.recipient : undefined)
  if (!recipients.every((r): r is string => typeof r === 'string' && ADDRESS.test(r)))
    return { unverifiable: 'a recipient is not an EVM address' }
  return { accepts: recipients.map((payTo) => ({ network: `eip155:${chainId}`, payTo })) }
}

/** The `payee-name` auth-param of the `Payment` challenge with this id in `WWW-Authenticate`. */
function nativeDeclaredName(response: unknown, id: unknown): string | undefined {
  if (typeof id !== 'string' || !isRecord(response) || !(response.headers instanceof Headers)) return undefined
  const header = response.headers.get('www-authenticate')
  if (!header) return undefined
  const matches = parseChallenges(header).filter((c) => c.scheme === 'payment' && c.params.id === id)
  // An id offered twice is ambiguous: read no name rather than guess which one is paid.
  return matches.length === 1 ? matches[0]!.params[EXTENSION_KEY] : undefined
}

const TCHAR = /[!#$%&'*+.^_`|~0-9A-Za-z-]/

/**
 * Splits a `WWW-Authenticate` value (RFC 9110 §11.6.1) into challenges and their auth-params.
 * Lenient: a token68 or malformed param is skipped, never fatal. Param names are lowercased.
 */
export function parseChallenges(header: string): { scheme: string; params: Record<string, string> }[] {
  const out: { scheme: string; params: Record<string, string> }[] = []
  let i = 0
  const n = header.length
  const skip = () => {
    while (i < n && (header[i] === ' ' || header[i] === '\t' || header[i] === ',')) i++
  }
  const token = () => {
    const start = i
    while (i < n && TCHAR.test(header[i]!)) i++
    return header.slice(start, i)
  }
  const ows = () => {
    while (i < n && (header[i] === ' ' || header[i] === '\t')) i++
  }
  while (i < n) {
    skip()
    const word = token()
    if (!word) {
      i++
      continue
    }
    const save = i
    ows()
    if (header[i] === '=' && out.length > 0) {
      i++
      ows()
      let value = ''
      if (header[i] === '"') {
        i++
        while (i < n && header[i] !== '"') {
          if (header[i] === '\\' && i + 1 < n) i++
          value += header[i]
          i++
        }
        i++
      } else {
        value = token()
        // token68 padding such as `abc==`: consume it, it is not an auth-param value.
        while (i < n && header[i] === '=') i++
      }
      const params = out[out.length - 1]!.params
      if (!(word.toLowerCase() in params)) params[word.toLowerCase()] = value
    } else {
      i = save
      out.push({ scheme: word.toLowerCase(), params: Object.create(null) })
    }
  }
  return out
}

function responseUrl(response: unknown): string {
  return isRecord(response) && typeof response.url === 'string' ? response.url : ''
}

function inputUrl(input: RequestInfo | URL | undefined): string {
  if (input === undefined) return ''
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}
