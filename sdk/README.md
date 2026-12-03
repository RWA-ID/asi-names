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
await asi.getSolanaAddress("alice.asi");              // Solana (base58), coin type 501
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
    solana: "AdjY…jwn1",                // Solana address (base58), coin type 501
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

A Solana address is stored as its raw 32-byte public key (ENSIP-9, coin type 501).
`encodeSolanaAddress` throws on anything that does not decode to 32 bytes, such as a truncated
address or an EVM address pasted into the wrong field. Solana addresses have no checksum, though, so
a typo that still decodes to 32 bytes passes: check the address against its source.

### From a Privy agent wallet

Privy's agent CLI sends `{ to, value, data }` and fills in nonce, gas and fees itself, so the
builders above work unchanged. `test.asi` was registered this way on mainnet (owner: the agent's
Ethereum wallet; records: its EVM and Solana addresses):

```ts
const records = { address: agentEth, solana: agentSol };
const { tx, secret } = await asi.prepareCommit({ name: "myagent", owner: agentEth, records });
// pnpm --package=@privy-io/agent-wallet-cli dlx privy-agent-wallet rpc --json \
//   '{"method":"eth_sendTransaction","caip2":"eip155:1","params":{"transaction":{"to":"<tx.to>","value":"0x0","data":"<tx.data>"}}}'
// …wait ≥ 60s after it is mined, then send the register tx the same way (value = toHex(tx.value)):
const [register] = await asi.prepareRegister({ name: "myagent", owner: agentEth, records, secret });
```

Names that arrive unwrapped (trademark DNSSEC claim, direct ERC-721 transfer) show no card art on
OpenSea or in wallets. `prepareWrap` returns an approval for that one token when missing, then the
`wrapETH2LD` call; a name with no resolver is pointed at the .asi PublicResolver.

## AI agents: ERC-8004 registration (ENSIP-25, draft)

[ENSIP-25](https://docs.ens.domains/ensip/25/) lets a name attest that it is a given agent in an
onchain agent registry such as ERC-8004. The attestation is one text record whose key
`agent-registration[<registry>][<agentId>]` carries the registry as an ERC-7930 interoperable
address. Any non-empty value counts, and `"1"` is the recommended one. It needs no contract changes:
the .asi PublicResolver stores it like any other text record.

```ts
import { agentRegistrationKey, agentRegistrationTexts } from "@asi-names/sdk";

agentRegistrationKey({ agentId: 167 });   // ERC-8004 identity registry on Ethereum by default
// "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]"

// attest (value "1"), or withdraw with remove: true (value "")
asi.prepareSetRecords("myagent.asi", { texts: agentRegistrationTexts([{ agentId: 167 }]) });
// registry on another chain, or any other registry
agentRegistrationKey({ agentId: 42, chainId: 8453 });
agentRegistrationKey({ agentId: 42, registry: "0x…", chainId: 1 });

await asi.verifyAgentRegistration("myagent.asi", { agentId: 167 });
// { name, key, verified: true, value: "1", owner: "0x…", wrapped: true }
```

`verifyAgentRegistration` checks the name's side only. Read the agent id and the claimed name from
the registry entry itself. The record is not cleared when a name changes hands, so the current
`owner` is returned for you to check. ENS-only tools (8004scan and others) do not resolve .asi
names, so they will not see this record until they add .asi resolution. The spec is a draft and
may change.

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
