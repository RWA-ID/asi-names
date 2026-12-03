import type * as Identity from 'mppx/identity'
import type { Hex } from 'viem'

import { Constants } from '../Constants.js'
import * as Name from '../internal/Name.js'

/**
 * Creates a prover that signs each request as a .asi name, with the wallet the name points at.
 *
 * @example
 * ```ts
 * const mppx = Mppx.create({
 *   identity: [Asi.Client.prover({ account, name: 'agent.402fi.asi', scope: ['https://api.example'] })],
 *   methods: [tempo({ account })],
 * })
 * ```
 */
export function prover(config: prover.Config): Identity.Prover {
  const bad = Name.malformed(config.name)
  if (bad) throw new TypeError(`${bad} Got ${config.name}.`)
  const name = config.name
  return {
    scope: config.scope,
    headers: [Constants.nameHeader.toLowerCase(), Constants.signatureHeader.toLowerCase()],
    async prove(request, { created, nonce }) {
      const signature = await config.account.signMessage({
        message: Name.message({ created, name, nonce, request }),
      })
      const headers = new Headers(request.headers)
      headers.set(Constants.nameHeader, name)
      headers.set(Constants.signatureHeader, `${created}.${nonce}.${signature}`)
      return new Request(request, { headers })
    },
  }
}

export declare namespace prover {
  type Config = {
    /**
     * The wallet the name holds an address record for on the payment chain (or its default EVM
     * address), such as a viem `privateKeyToAccount` account. It also pays.
     */
    readonly account: { readonly signMessage: (parameters: { message: string }) => Promise<Hex> }
    /** The agent's normalized .asi name, e.g. `agent.402fi.asi`. */
    readonly name: string
    /** Origins that receive the name's signature, or `'*'` for any origin. */
    readonly scope: Identity.Prover['scope']
  }
}

export { payeeCheck, PayeeRefused, type OnChallenge, type PayeeRoot } from './payeeCheck.js'
