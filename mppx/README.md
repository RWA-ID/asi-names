# @asi-names/mppx

`.asi` name identity for [mppx](https://github.com/wevm/mppx), the TypeScript SDK for the Machine Payments Protocol (MPP). An agent signs each request as its `.asi` name, and pays as it. The server checks onchain that the name is live and points at the wallet that signed or paid. In the other direction, `payeeCheck` lets a client refuse to pay a 402 whose `.asi` or `.eth` payee name does not hold.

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

## Client: check who you pay (`payeeCheck`)

A 402 can name its payee, or you can name it yourself. The name is a `.asi` or `.eth` name that lists the origins it serves (`org.x402.origins`) and the accounts it is paid at (its address record, or `org.x402.payto`). `payeeCheck` reads those records before mppx signs anything, and declines the payment when the claim does not hold. The MPP charge intent asks exactly this of clients: verify the recipient when possible, and warn about unknown ones.

Where the name comes from:

- **x402** (`PAYMENT-REQUIRED`): the [`payee-name`](https://x402id.dev) extension. The account checked is `payTo`.
- **Native MPP** (`WWW-Authenticate: Payment`): a `payee-name` auth-param on the challenge, a custom parameter as the MPP core spec allows (`#req-core-061`): `Payment id="…", method="tempo", intent="charge", request="…", payee-name="shop.asi"`. The accounts checked are `recipient` and every split recipient, on `methodDetails.chainId` (Tempo mainnet when a `tempo` challenge names no chain). Methods `tempo` and `evm`.
- **`expect`**: your own pin per origin, for servers that declare nothing: `expect: { 'https://api.example': 'shop.asi' }`, or a function of the origin. A 402 that declares a different name is refused.

```ts
import * as Asi from '@asi-names/mppx'
import { Mppx, evm } from 'mppx/client'
import { createPublicClient, http } from 'viem'
import { mainnet } from 'viem/chains'

const payee = Asi.Client.payeeCheck({
  client: createPublicClient({ chain: mainnet, transport: http(MAINNET_RPC_URL) }),
  onRefused: (error) => console.warn(error.message), // e.g. "shop.asi does not hold for https://evil.example (origin-not-listed)"
})
const mppx = Mppx.create({ methods: [evm({ account })], onChallenge: payee.onChallenge })
payee.attach(mppx) // required: see below
```

- **Pays** when the name is live, lists the origin that answered with the 402, and holds every account the payment reaches on that chain.
- **Declines** (nothing signed, the 402 is returned) when the origin, the `payTo`, the `recipient` or a split recipient is not on the name, the name is expired or unregistered, or the name is not `.asi`/`.eth`. A name inside its grace period, a name with no records, an RPC failure, or a method with no onchain recipient to compare (such as Stripe's card rail) also declines, unless you set `inconclusive: 'allow'`.
- **No name declared or expected**: pays by default. With `missing: 'require'`, it declines every payee that does not bind its `payTo` to a name.

Options: `client` (Ethereum mainnet `PublicClient`), `names` (`['asi', 'eth']` by default), `expect`, `missing`, `inconclusive`, `onVerdict(verdict, { origin, challenge })` for logs and receipts, `onRefused(error)`, and `next`, your own `onChallenge`, called only when the payee holds.

**Why two hooks.** mppx's `onChallenge` is the only hook that can decline a payment, but it is not told which origin answered. `attach(mppx)` registers a `challenge.received` observer that reads the origin from the 402 response itself (never `resource.url`, which the server writes) and starts the lookup; `onChallenge` waits for that verdict. If `attach` was never called, `onChallenge` throws instead of paying.

A `challenge.received` handler of your own that returns a credential skips `onChallenge`, and so this check.

## Wire format

| | |
|---|---|
| `Identity-Required` type | `asi` |
| `Asi-Name` | the normalized `.asi` name |
| `Asi-Signature` | `<created>.<nonce>.<signature>`: EIP-191 over `asi-names:mppx\n<name>\n<METHOD> <origin><path><query>\n<created>\n<nonce>` |

Signatures are valid for 5 minutes (plus 60 s of clock skew) and only for the exact method and URL they were made for.

## Trust

The `.asi` root runs on Ethereum mainnet and is owned by the ASI 2-of-3 Safe, not the ENS DAO. Like ENS, that owner cannot take or rewrite a registered name; see [Roles and admin powers](../README.md#roles-and-admin-powers). `parentCanControl` is `false` only when every subname level is wrapped in the `.asi` NameWrapper with `PARENT_CANNOT_CONTROL` burned.

The `PaymentCheck` interface is marked experimental in mppx, so this package accepts only the mppx versions it is tested against: `0.22.4` up to, not including, `0.24.0`.

## Tests

```sh
npm test          # a real mppx server and client against a fake .asi chain; payeeCheck against fake x402 and native MPP servers
npm run test:live # .asi reads on Ethereum mainnet (ASI_RPC overrides the RPC), incl. a native MPP payee check against test.asi
```

MIT
