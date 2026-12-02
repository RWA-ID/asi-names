# @asi-names/mppx

`.asi` name identity for [mppx](https://github.com/wevm/mppx), the TypeScript SDK for the Machine Payments Protocol (MPP). An agent signs each request as its `.asi` name, and pays as it. The server checks onchain that the name is live and points at the wallet that signed or paid.

It works like mppx's built-in ERC-8004 module, but uses a `.asi` name instead of an agent ID. It plugs into mppx's public identity interface (`Verifier`, `PaymentCheck`, `Prover`) and needs no change to mppx.

```sh
npm install @asi-names/mppx mppx viem
```

## Server

```ts
import * as Asi from '@asi-names/mppx'
import { Store } from 'mppx'

const names = Asi.Server.create({
  origin: 'https://api.example',     // the origin this API is served from
  rpcUrl: MAINNET_RPC_URL,           // Ethereum mainnet: every .asi record lives there
  store: Store.memory(),             // or any AtomicStore: accepts each signature once
  allow: (agent) => !agent.parentCanControl, // optional policy
})

mppx.charge({
  amount: '0.01',
  identity: { request: [names.verifier], payment: names.paymentCheck },
})
```

- **`verifier`** requires a request signed by the name's wallet. That is the address the name holds for the payment chain: its own record, or else its default EVM record (coin type `0x80000000`). Either an EOA signature (EIP-191) or ERC-1271 for a contract wallet on the payment chain is accepted.
- **`paymentCheck`** accepts a `tempo` charge (a transaction or proof) that came from that wallet, so the payment itself proves the name. Anything else, such as a hash credential, a session or another method, needs the request signature.
- A verified request carries the name as `result.identity.get(names.paymentCheck)`: `{ name, wallet, expiresAt, parentCanControl }`.

Refused: a name that isn't ENSIP-15 normalized (no lookalikes), a name outside `.asi`, an unregistered name, an expired name, a name **inside its 90-day grace period** (it still resolves, but its holder can lose it), and a name with no address. A failed chain read answers `503`, never "no such name".

## Client

```ts
import * as Asi from '@asi-names/mppx'
import { Mppx } from 'mppx/client'

const mppx = Mppx.create({
  identity: [Asi.Client.prover({ account, name: 'agent.x402fi.asi', scope: ['https://api.example'] })],
  methods: [tempo({ account })],
})
```

`account` must be the wallet the name points at. Set the name's address for Tempo, or its default EVM address, at [asinames.xyz](https://asinames.xyz) or with the `prepare_set_records` tool in `@asi-names/mcp`.

## Wire format

| | |
|---|---|
| `Identity-Required` type | `asi` |
| `Asi-Name` | the normalized `.asi` name |
| `Asi-Signature` | `<created>.<nonce>.<signature>`: EIP-191 over `asi-names:mppx\n<name>\n<METHOD> <origin><path><query>\n<created>\n<nonce>` |

Signatures are valid for 5 minutes (plus 60 s of clock skew) and only for the exact method and URL they were made for.

## Trust

The `.asi` root runs on Ethereum mainnet and is owned by the ASI 2-of-3 Safe, not the ENS DAO. Like ENS, that owner cannot take or rewrite a registered name; see [Roles and admin powers](../README.md#roles-and-admin-powers). `parentCanControl` is `false` only when every subname level is wrapped in the `.asi` NameWrapper with `PARENT_CANNOT_CONTROL` burned.

The `PaymentCheck` interface is marked experimental in mppx, so this package pins `mppx` to `0.22.x`.

## Tests

```sh
npm test          # a real mppx server and client against a fake .asi chain
npm run test:live # .asi reads on Ethereum mainnet (ASI_RPC overrides the RPC)
```

MIT
