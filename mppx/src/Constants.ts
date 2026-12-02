/** Values used by the .asi identity provider. */
export const Constants = {
  /** Identity type advertised in a 402's `Identity-Required` header. */
  type: 'asi',
  /** Chain the payment check accepts by default: Tempo mainnet. */
  paymentChainId: 4217,
  /** Carries the agent's normalized .asi name. */
  nameHeader: 'Asi-Name',
  /** Carries `<created>.<nonce>.<signature>`: the name's wallet's signature of the request. */
  signatureHeader: 'Asi-Signature',
  /** First line of the signed message, so a signature for another protocol never verifies here. */
  domain: 'asi-names:mppx',
  /** How long, in seconds, a request signature stays valid. */
  maxAge: 300,
  /** Allowed clock skew, in seconds. */
  clockTolerance: 60,
  /** Default Ethereum mainnet RPC, where every .asi record lives. */
  rpcUrl: 'https://ethereum-rpc.publicnode.com',
} as const
