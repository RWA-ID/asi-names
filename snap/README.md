# ASI Names Snap

A MetaMask Snap that lets MetaMask resolve `.asi` names.

- **Send to a name.** Type `myagent.asi` as the recipient and MetaMask resolves it to the address the name holds for the network you are on: Ethereum, Base, Arbitrum, Optimism, Polygon, or any other EVM chain.
- **See names, not 0x.** When an address has set an `.asi` primary name, MetaMask can show that name. Only primary names that resolve back to the same address are returned.

## How it resolves

`.asi` names live in their own registry on Ethereum mainnet. It is a fork of ENS v1 whose contracts are owned by a 2-of-3 Safe and verified on Etherscan. The Snap makes exactly one kind of request: an `eth_call` to the `.asi` UniversalResolver, [`0x862F5eca96515B9F53768800f03509987bf0caCA`](https://etherscan.io/address/0x862F5eca96515B9F53768800f03509987bf0caCA), sent through public Ethereum RPCs (publicnode, dRPC, Cloudflare). There is no gateway, no CCIP-Read and no server of ours in the path.

| Lookup | Call |
|---|---|
| Name → address on chain `N` | `resolve(dnsEncode(name), addr(node, coinType(N)))`, where the coin type is `60` on Ethereum and `0x80000000 \| N` elsewhere (ENSIP-11). A chain with no record falls back to the name's all-EVM default address (ENSIP-19). |
| Address → name on chain `N` | `reverse(address, coinType(N))`. This returns a name only when the name's forward record points back to that address. |

## Permissions

| Permission | Why |
|---|---|
| `endowment:name-lookup` with `tlds: ["asi"]` | MetaMask only calls the Snap for `.asi` names, plus reverse lookups of addresses. |
| `endowment:network-access` | Lets the Snap call the public Ethereum RPCs listed above. |

The Snap holds no keys, requests no accounts, keeps no state and shows no dialogs.

## Develop

```sh
npm install
npm run build   # bundle + manifest checks (SES evaluation included)
npm test        # @metamask/snaps-jest, live mainnet reads
npm run serve   # serve local:http://localhost:8081 for MetaMask Flask
```

Note on the bundle: viem's public client pulls in modules that assign `fn.call = …` when they load, and that throws under the Snaps SES lockdown. So the Snap uses only viem's pure encoders and plain `fetch`.

Security issues: see [SECURITY.md](../SECURITY.md). Website: [asinames.xyz](https://asinames.xyz).
