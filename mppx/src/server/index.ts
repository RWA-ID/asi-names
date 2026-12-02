import { asiReader, type EnsReader } from '@asi-names/payee'
import { Store } from 'mppx'
import type * as Identity from 'mppx/identity'
import {
  createPublicClient,
  hashMessage,
  http,
  isAddressEqual,
  recoverMessageAddress,
  type Address,
  type Client,
  type Hex,
  type PublicClient,
} from 'viem'
import { readContract } from 'viem/actions'

import { Constants } from '../Constants.js'
import * as Name from '../internal/Name.js'
import type * as Types from '../Types.js'

const erc1271Abi = [
  {
    type: 'function',
    name: 'isValidSignature',
    stateMutability: 'view',
    inputs: [
      { name: 'hash', type: 'bytes32' },
      { name: 'signature', type: 'bytes' },
    ],
    outputs: [{ name: '', type: 'bytes4' }],
  },
] as const

/** Default RPC of Tempo mainnet, for ERC-1271 wallets. */
const TEMPO_RPC_URL = 'https://rpc.tempo.xyz'

/**
 * Creates a .asi name verifier for one API.
 *
 * - `verifier` requires a request signed by the name's wallet: the address the name holds for the
 *   payment chain (its own record, else the default EVM one), read from Ethereum mainnet. An EOA
 *   signature, or ERC-1271 for a contract wallet on the payment chain.
 * - `paymentCheck` accepts a `tempo` charge the name's wallet signed (a transaction or proof), so
 *   the payment itself proves the name. For anything else it requires the signature.
 *
 * Expired names, names inside their grace period and names with no address are refused.
 *
 * @example
 * ```ts
 * const names = Asi.Server.create({ origin: 'https://api.example', rpcUrl: MAINNET_RPC, store })
 * mppx.charge({ amount: '0.01', identity: { request: [names.verifier], payment: names.paymentCheck } })
 * ```
 */
export function create(config: create.Config = {}): Asi {
  const origin = config.origin === undefined ? undefined : new URL(config.origin)
  if (
    origin &&
    (!['http:', 'https:'].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      origin.pathname !== '/' ||
      origin.search ||
      origin.hash)
  )
    throw new TypeError('Pass an HTTP(S) origin without credentials, path, query, or fragment.')
  const expectedOrigin = origin?.origin
  const chainId = config.paymentChainId ?? Constants.paymentChainId
  if (!config.walletClient && !config.walletRpcUrl && chainId !== Constants.paymentChainId)
    throw new TypeError('Pass `walletClient` or `walletRpcUrl` for a payment chain other than Tempo mainnet.')
  const reader =
    config.reader ??
    asiReader(
      (config.client as PublicClient | undefined) ??
        createPublicClient({ transport: http(config.rpcUrl ?? Constants.rpcUrl) }),
    )
  const walletClient =
    config.walletClient ?? createPublicClient({ transport: http(config.walletRpcUrl ?? TEMPO_RPC_URL) })
  const store = config.store
  // One lookup per request, so the verifier and payment check share it and spend a nonce once.
  const agents = new WeakMap<Request, Promise<Identity.Verification<Types.Agent>>>()
  const signed = new WeakMap<Request, Promise<Identity.Verification<Types.Agent>>>()

  const invalid = (reason: string) => ({ status: 'invalid', reason }) as const

  /** Reads the request's .asi name and its wallet. */
  async function lookup(request: Request): Promise<Identity.Verification<Types.Agent>> {
    if (expectedOrigin !== undefined && new URL(request.url).origin !== expectedOrigin)
      return invalid('The request origin does not match this API.')
    const name = request.headers.get(Constants.nameHeader)
    if (!name) return { status: 'missing', reason: 'Sign the request as a .asi name.' }
    const bad = Name.malformed(name)
    if (bad) return invalid(bad)
    return Name.lookup(reader, name, chainId)
  }

  /** Checks that the name's wallet signed this request. */
  async function verifySignature(request: Request): Promise<Identity.Verification<Types.Agent>> {
    const result = await getAgent(request)
    if (result.status !== 'valid') return result
    const [created = '', nonce = '', signature = '', ...rest] = (
      request.headers.get(Constants.signatureHeader) ?? ''
    ).split('.')
    if (rest.length > 0 || !/^\d{1,12}$/.test(created) || !nonce || !/^0x[0-9a-fA-F]+$/.test(signature))
      return invalid('The .asi signature is missing or malformed.')
    const now = Math.floor(Date.now() / 1_000)
    const expires = Number(created) + Constants.maxAge + Constants.clockTolerance
    if (Number(created) > now + Constants.clockTolerance || expires < now)
      return invalid('The .asi signature has expired.')

    const message = Name.message({ created: Number(created), name: result.value.name, nonce, request })
    if (!(await signedBy(result.value.wallet, message, signature as Hex)))
      return invalid("The name's wallet did not sign the request.")
    if (store) {
      const key = `asi-names:mppx:nonce:${hashMessage(`${result.value.name}:${nonce}`)}`
      const claimed = await Promise.resolve()
        .then(() => Store.tryClaim(store, key, expires * 1_000))
        .catch(() => null)
      if (claimed === null) return { status: 'unavailable', reason: 'The replay store is unavailable.' }
      if (!claimed) return invalid('The .asi signature was already used.')
    }
    return result
  }

  /** Returns whether `wallet` signed `message`: by EOA recovery, else by ERC-1271 on the payment chain. */
  async function signedBy(wallet: Address, message: string, signature: Hex) {
    const recovered = await recoverMessageAddress({ message, signature }).catch(() => undefined)
    if (recovered && isAddressEqual(recovered, wallet)) return true
    const magic = await readContract(walletClient, {
      abi: erc1271Abi,
      address: wallet,
      args: [hashMessage(message), signature],
      functionName: 'isValidSignature',
    }).catch(() => undefined)
    return magic === '0x1626ba7e'
  }

  function getAgent(request: Request) {
    let result = agents.get(request)
    if (!result) agents.set(request, (result = lookup(request)))
    return result
  }

  function getSigned(request: Request) {
    let result = signed.get(request)
    if (!result) signed.set(request, (result = verifySignature(request)))
    return result
  }

  /** Runs `allow` on a verified name. */
  async function allowed(result: Identity.Verification<Types.Agent>): Promise<Identity.Verification<Types.Agent>> {
    if (result.status !== 'valid' || !config.allow || (await config.allow(result.value))) return result
    return { status: 'forbidden', reason: 'This .asi name may not call this API.' }
  }

  const headers = { request: [Constants.nameHeader, Constants.signatureHeader] }
  return {
    verifier: { headers, verify: async (request) => allowed(await getSigned(request)) },
    paymentCheck: {
      headers,
      requires: [{ type: Constants.type }],
      async verify({ challenge, credential, request }) {
        // Only a tempo charge the source signed binds it to the payer: a transaction or a proof.
        // Anything else (a hash credential, sessions, other methods) needs the name's signature.
        const type = (credential?.payload as { type?: unknown } | undefined)?.type
        if (
          !credential ||
          challenge.method !== 'tempo' ||
          challenge.intent !== 'charge' ||
          (type !== 'transaction' && type !== 'proof')
        )
          return allowed(await getSigned(request))
        const agent = await getAgent(request)
        if (agent.status !== 'valid') return agent
        // The source is a did:pkh:eip155:<chainId>:<address>.
        const parts = credential.source?.split(':') ?? []
        const [did, pkh, namespace, chain, address = ''] = parts
        if (
          parts.length !== 5 ||
          did !== 'did' ||
          pkh !== 'pkh' ||
          namespace !== 'eip155' ||
          chain !== String(chainId) ||
          !/^0x[0-9a-fA-F]{40}$/.test(address)
        )
          return invalid(`The payment must name its source account on chain ${chainId}.`)
        if (!isAddressEqual(address as Address, agent.value.wallet))
          return { status: 'forbidden', reason: "The payment is not from the name's wallet." }
        return allowed(agent)
      },
    },
  }
}

export declare namespace create {
  type Config = {
    /** Decides whether a verified name may call the API, such as by name, suffix or `parentCanControl`. */
    readonly allow?: ((agent: Types.Agent) => boolean | Promise<boolean>) | undefined
    /** A viem client on Ethereum mainnet, where .asi records live. @default an HTTP client for `rpcUrl` */
    readonly client?: Client | undefined
    /** Ethereum mainnet RPC URL. @default 'https://ethereum-rpc.publicnode.com' */
    readonly rpcUrl?: string | undefined
    /** Reads .asi records; overrides `client` and `rpcUrl`. @default asiReader(client) */
    readonly reader?: EnsReader | undefined
    /** The chain payments settle on; the name's address for it is the wallet. @default 4217 (Tempo mainnet) */
    readonly paymentChainId?: number | undefined
    /** A viem client on the payment chain, for ERC-1271 wallets. @default an HTTP client for `walletRpcUrl` */
    readonly walletClient?: Client | undefined
    /** RPC URL of the payment chain. @default 'https://rpc.tempo.xyz' */
    readonly walletRpcUrl?: string | undefined
    /**
     * Trusted receiving origin, independent of request headers (for example, `https://api.example`).
     * Configure this when an adapter derives URLs from Host.
     */
    readonly origin?: string | undefined
    /** Accepts each request signature once. Without it, a signature can be replayed for six minutes. */
    readonly store?: Store.AtomicStore | undefined
  }
}

/** A .asi name verifier from {@link create}. */
export type Asi = {
  /** A request-stage verifier: requires a request signed by the name's wallet, before any 402. */
  readonly verifier: Identity.Verifier<Types.Agent>
  /** A payment check: requires that the name's wallet paid. */
  readonly paymentCheck: Identity.PaymentCheck<Types.Agent>
}
