# @asi-names/payee

Verify the x402 [`payee-name`](https://github.com/RWA-ID/x402-Identity/blob/main/specs/extensions/payee-name.md) extension for **`.asi` names**. A seller declares a `.asi` name in its 402 challenge. Before paying, the client checks onchain that the name lists the origin it contacted and the `payTo` it is about to pay.

This package is a thin `.asi` layer over [`@x402identity/payee`](https://www.npmjs.com/package/@x402identity/payee). The verification rules come from that package unchanged. This package supplies only the `.asi` side: the registry, NameWrapper, BaseRegistrar and UniversalResolver addresses, plus the 90-day grace period. Use `@x402identity/payee` for `.eth` names.

```sh
npm install @asi-names/payee viem
```

```ts
import { createPublicClient, http } from "viem";
import { mainnet } from "viem/chains";
import { verifyAsiPayee } from "@asi-names/payee";

const client = createPublicClient({ chain: mainnet, transport: http(RPC_URL) });

// pr: the decoded PaymentRequired. origin: the origin YOU contacted, never resource.url.
const verdicts = await verifyAsiPayee(pr, "https://api.example.com", client);
// null when the 402 declares no payee-name; otherwise one verdict per accepts[i]
if (verdicts && verdicts[0].verdict !== true) {
  // hold the payment: verdicts[0].reason / .detail say why
}
```

The client must be connected to **Ethereum mainnet**. Every `.asi` record lives there, whichever chain the payment is on.

## Operator setup

On your `.asi` name (in the [asinames.xyz](https://asinames.xyz) manager, or with the `prepare_set_records` tool in `@asi-names/mcp`):

| Record | Value |
|---|---|
| text `org.x402.origins` | Space-separated origins that serve your paid endpoints, e.g. `https://api.example.com` |
| address for the payment network | Your `payTo`. A **default EVM** address (coin type `0x80000000`) covers every EVM chain without its own record. |
| text `org.x402.payto` (optional) | Extra payees as `network:payTo`, e.g. `eip155:8453:0xabc…` |

Then add the extension to your 402 response:

```json
"extensions": { "payee-name": { "info": { "name": "pay.yourname.asi" } } }
```

## What the verdict means for `.asi`

- **Expiry**: read from the `.asi` BaseRegistrar and NameWrapper. An expired name still resolves, so the verifier judges expiry first. Inside the 90-day grace period the verdict is `inconclusive`, `name-in-grace`.
- **`parent_can_control`**: `false` only when every subname level is wrapped in the **`.asi`** NameWrapper with `PARENT_CANNOT_CONTROL` burned. A node wrapped anywhere else does not count.
- **Trust root**: the `.asi` root is owned by the ASI 2-of-3 Safe (`0x5891…945C`), not the ENS DAO. Like ENS, its admin powers cannot take or rewrite a registered name or its records; see [Roles and admin powers](../README.md#roles-and-admin-powers). `.asi` is not a DNS TLD.
- A name outside `.asi` gets `inconclusive`, `unsupported-name`.

## Proof of human (optional)

A buyer can also ask whether the payee name is backed by a passport-verified human
([Self Agent ID](https://docs.self.xyz/docs/agent-id/overview/) on Celo, via `getHumanProof` in
[`@asi-names/sdk`](https://www.npmjs.com/package/@asi-names/sdk)):

```ts
const [v] = await verifyAsiPayee(pr, origin, client, { human: true });
v.verdict;          // unchanged: the payee check alone
v.human?.verified;  // true | false | "inconclusive"

// or refuse unless the payee is a verified human
createPayer({ beforePay: asiPayeeCheck({ client, requireHuman: true }) });
```

`human` never changes `verdict`; requiring it is the caller's policy. `requireHuman` refuses a
payee without a fresh proof, and treats an unreadable proof like `inconclusive`. It costs a few
reads on Celo, plus an `eth_getLogs` on mainnet when the agent isn't keyed by the owner.

## API

| Export | |
|---|---|
| `verifyAsiPayee(pr, origin, clientOrReader, { human? })` | Verdicts for a `.asi` declaration; with `human`, each also carries the name's proof of human. |
| `asiPayeeCheck({ client, missing?, inconclusive?, onVerdict?, requireHuman? })` | A `beforePay` hook for [`@priors/x402`](https://github.com/priors-agents/priors)'s `createPayer`, the same as `@x402identity/payee/priors`' `payeeCheck` but checking against `.asi`. It throws `PayeeRefused` to refuse a payment. |
| `humanProofOf(client, name, opts?)` | The proof of human alone; errors come back as `inconclusive`. |
| `asiReader(client)` | The `EnsReader` over the `.asi` contracts, for `@x402identity/payee`'s `verifyPayee(pr, origin, reader, { namespace: ASI_NAMESPACE })`. |
| `ASI_NAMESPACE` | `{ tld: "asi", nameWrapper, gracePeriod }`. |
| `ASI_REGISTRY`, `ASI_BASE_REGISTRAR`, `ASI_NAME_WRAPPER`, `ASI_UNIVERSAL_RESOLVER`, `ASI_GRACE_PERIOD` | Mainnet constants. |

## Tests

```sh
npm test          # offline, against a fake chain
npm run test:live # Ethereum mainnet reads (ASI_RPC overrides the RPC)
```

MIT
