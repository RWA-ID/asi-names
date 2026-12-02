import type { Address } from 'viem'

/** A .asi name whose wallet signed the request or paid. */
export type Agent = {
  /** The normalized .asi name, e.g. `weather.agent.asi`. */
  readonly name: string
  /** The name's address on the payment chain (its own record, else the default EVM one), checksummed. */
  readonly wallet: Address
  /** When the name stops being the holder's, as an ISO timestamp: the earliest expiry along its path. */
  readonly expiresAt: string
  /**
   * Whether an ancestor's owner can still replace or rewrite the name: true unless every subname
   * level is wrapped in the .asi NameWrapper with PARENT_CANNOT_CONTROL burned. Always false for a
   * second-level name.
   */
  readonly parentCanControl: boolean
}
