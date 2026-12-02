import { getAddress, isAddress, zeroAddress, type Address } from 'viem'
import { normalize, toCoinType } from 'viem/ens'
import { ASI_GRACE_PERIOD, ASI_NAME_WRAPPER, PARENT_CANNOT_CONTROL, type EnsReader } from '@asi-names/payee'

import { Constants } from '../Constants.js'
import type { Agent } from '../Types.js'

/** ENSIP-19 default EVM coin type. */
const DEFAULT_EVM_COIN_TYPE = 0x80000000n

/** The message the name's wallet signs (EIP-191) for one request attempt. */
export function message(parameters: { name: string; request: Request; created: number; nonce: string }) {
  const url = new URL(parameters.request.url)
  return [
    Constants.domain,
    parameters.name,
    `${parameters.request.method} ${url.origin}${url.pathname}${url.search}`,
    parameters.created,
    parameters.nonce,
  ].join('\n')
}

/** Returns the reason a declared name is unusable as given, or undefined when it is a normalized .asi name. */
export function malformed(name: string): string | undefined {
  let normalized: string | undefined
  try {
    normalized = normalize(name)
  } catch {}
  // A lookalike is the main impersonation vector: never normalize on the agent's behalf.
  if (normalized !== name) return 'The name is not ENSIP-15 normalized.'
  const labels = name.split('.')
  if (labels.length < 2 || labels[labels.length - 1] !== 'asi') return 'The name is not a .asi name.'
  return undefined
}

export type Lookup =
  | { readonly status: 'valid'; readonly value: Agent }
  | { readonly status: 'forbidden' | 'unavailable'; readonly reason: string }

/**
 * Reads a normalized .asi name's wallet on `chainId`, expiry and parent control.
 * A failed read is `unavailable`, never an unset record: a throttled RPC must not
 * read as "this name has no wallet".
 */
export async function lookup(reader: EnsReader, name: string, chainId: number): Promise<Lookup> {
  const labels = name.split('.')
  const path = labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'))
  const subnames = path.slice(0, -1)
  let read
  try {
    read = await Promise.all([
      reader.now(),
      reader.nameExpires(labels[labels.length - 2]!),
      reader.addr(name, toCoinType(chainId)),
      reader.addr(name, DEFAULT_EVM_COIN_TYPE),
      Promise.all(
        subnames.map(async (node) => {
          const owner = await reader.registryOwner(node)
          return owner.toLowerCase() === ASI_NAME_WRAPPER.toLowerCase() ? reader.wrapperData(node) : null
        }),
      ),
    ])
  } catch {
    return { status: 'unavailable', reason: 'The .asi registry is unavailable.' }
  }
  const [now, secondLevelExpiry, own, fallback, wrapped] = read

  if (secondLevelExpiry === 0n) return { status: 'forbidden', reason: 'The .asi name is not registered.' }
  // Effective expiry: the earliest along the path. A wrapped subname's own expiry only ends it
  // when PARENT_CANNOT_CONTROL was burned; getData zeroes the owner once that expiry passes.
  let at = secondLevelExpiry
  let grace = ASI_GRACE_PERIOD
  for (const data of wrapped) {
    if (!data) continue
    const ends = data.expiry > now ? (data.fuses & PARENT_CANNOT_CONTROL) !== 0 : data.owner === zeroAddress
    if (ends && data.expiry < at + grace) {
      at = data.expiry
      grace = 0n
    }
  }
  // An expired name still resolves, and inside the grace period its holder can still lose it:
  // neither is an identity a server should accept.
  if (now >= at) return { status: 'forbidden', reason: 'The .asi name has expired.' }

  const record = own ?? fallback
  if (!record || !isAddress(record, { strict: false }) || getAddress(record) === zeroAddress)
    return { status: 'forbidden', reason: `The .asi name has no address for chain ${chainId}.` }

  return {
    status: 'valid',
    value: {
      name,
      wallet: getAddress(record) as Address,
      expiresAt: new Date(Number(at) * 1000).toISOString(),
      parentCanControl: wrapped.some((data) => !data || (data.fuses & PARENT_CANNOT_CONTROL) === 0),
    },
  }
}
