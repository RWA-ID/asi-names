# @asi-names/sdk

Resolve and register **.asi** names. The registry lives on Ethereum mainnet, and one name resolves
to an address on **every EVM chain** through ENSIP-11/19 address records. Every lookup is a direct
onchain call to the .asi UniversalResolver: there are no gateways and no CCIP.

```sh
npm i @asi-names/sdk viem
```

## Resolve

```ts
import { createAsiClient } from "@asi-names/sdk";

const asi = createAsiClient({ rpcUrl: process.env.MAINNET_RPC }); // or { publicClient }

await asi.getAddress("alice.asi");                     // Ethereum
await asi.getAddress("alice.asi", { chainId: 8453 });  // Base: falls back to the all-EVM record
await asi.getText("alice.asi", "url");
await asi.getContenthash("alice.asi");                 // "ipfs://bafy..."
await asi.getName("0xabc…", { chainId: 42161 });       // verified primary name, or null
```

Unset records return `null`. RPC failures such as throttling or timeouts throw. They never come back
as `null`.

## Register

```ts
import { createAsiClient, registerName } from "@asi-names/sdk";

const asi = createAsiClient({ publicClient });
await registerName(asi, walletClient, {
  name: "myagent",                     // or "myagent.asi"
  years: 1,
  token: "USDC",                       // optional: "USDC" | "USDT"; ETH otherwise
  records: {
    address: "0x…",                     // every EVM chain
    chainAddresses: { 8453: "0x…" },    // per-chain override
    texts: { url: "https://…", description: "…" },
    contenthash: "ipfs://bafy…",        // IPFS website
  },
}, (p) => console.log(p.step, p.description ?? p.secondsLeft));
```

Registration takes 2 transactions, plus an approval when you pay in a stablecoin: a commit, then
`register` at least 60 seconds later. The wait is measured in block time. Names are minted
**wrapped** (ERC-1155), which carries the onchain card art. Before the commit, the SDK checks that
the owner can receive the ERC-1155 token.

Wallet-agnostic builders return `{ to, data, value }`, which you can send from a Safe, an agent
wallet, ethers and so on:

```ts
const { tx, secret } = await asi.prepareCommit({ name, owner, records });
// …wait ≥ 60s after it is mined…
const txs = await asi.prepareRegister({ name, owner, records, secret, token: "USDC" });
asi.prepareRenew({ name, years: 1 });
asi.prepareSetRecords(name, { texts: { avatar: "ipfs://…" } });
asi.prepareSetPrimaryName(name);       // primary on every EVM chain
await asi.prepareWrap(name, holder);   // unwrapped name -> ERC-1155 with its onchain card
```

Names that arrive unwrapped (trademark DNSSEC claim, direct ERC-721 transfer) show no card art on
OpenSea or in wallets. `prepareWrap` returns an approval for that one token when missing, then the
`wrapETH2LD` call; a name with no resolver is pointed at the .asi PublicResolver.

## Pricing (per year)

| Length | Price |
|---|---|
| 1 char | $300 |
| 2 chars | $100 |
| 3 chars | $25 |
| 4+ chars | $3 |

Recently expired names start with a premium that decays over 21 days. Use `asi.getPrice(name, { years, token })` for the current price.

## Contracts (mainnet)

The addresses are exported as `ASI_CONTRACTS`. All of them are verified on Etherscan and owned by
the ASI 2-of-3 Safe.
