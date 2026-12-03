import { asiReader, ASI_NAMESPACE } from '@asi-names/payee'
import {
  declaredName,
  ETH_NAMESPACE,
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
 * Today this covers x402 challenges (`PAYMENT-REQUIRED`), whose top-level `extensions` carry
 * `payee-name`. Native MPP challenges (`WWW-Authenticate: Payment`) define no payee name yet: they
 * count as undeclared, so they pay under `missing: 'if-declared'` and are refused under `'require'`.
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
  } = config
  if (missing !== 'if-declared' && missing !== 'require') throw new TypeError(`payeeCheck: bad \`missing\`: ${missing}`)
  if (inconclusive !== 'refuse' && inconclusive !== 'allow')
    throw new TypeError(`payeeCheck: bad \`inconclusive\`: ${inconclusive}`)
  if (names.length === 0) throw new TypeError('payeeCheck: `names` lists no naming root')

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
    // mppx keeps only extensions shaped `{ info, schema }`. Read the 402's own header first, so a
    // name declared in a loosely shaped extension is still checked instead of silently skipped.
    const extensions = x402 ? (headerExtensions(payload.response) ?? (isRecord(request.extensions) ? request.extensions : undefined)) : undefined
    const pr: PaymentRequiredLike = {
      accepts: [{ network: String(request.network), payTo: String(request.payTo) }],
      extensions,
    }
    const name = x402 ? declaredName(pr) : undefined
    if (!name) return missing === 'require' ? refuse('the 402 declares no payee name and one is required', null) : PAY

    // The origin that answered with the 402, from the client's own response; never `resource.url`,
    // which the server writes.
    const origin = toOrigin(responseUrl(payload.response) || inputUrl(payload.input))
    if (!origin) return refuse(`cannot check ${name}: the 402 did not come from an http(s) URL`, null)

    const root = roots.get(name.slice(name.lastIndexOf('.') + 1).toLowerCase())
    if (!root) return refuse(`${name} is not a ${accepted} name`, null)

    const verdict = (await verifyPayee(pr, origin, root.reader, { namespace: root.namespace }))?.[0]
    if (!verdict) return refuse(`no verdict for ${name}`, null)
    onVerdict?.(verdict, { origin, challenge })
    if (verdict.verdict === true) return PAY
    if (verdict.verdict === 'inconclusive' && inconclusive === 'allow') return PAY
    const what = verdict.verdict === false ? 'does not hold' : 'could not be checked'
    return refuse(`${name} ${what} for ${origin} (${verdict.reason})`, verdict)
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

function responseUrl(response: unknown): string {
  return isRecord(response) && typeof response.url === 'string' ? response.url : ''
}

function inputUrl(input: RequestInfo | URL | undefined): string {
  if (input === undefined) return ''
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}
