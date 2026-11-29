# .asi names

Site: https://asinames.xyz · MCP: https://mcp.asinames.xyz/mcp · npm: `@asi-names/sdk`, `@asi-names/mcp` · Contact & security reports: contact@asinames.xyz

A `.asi` naming system on Ethereum mainnet, forked from ENS v1 (`ensdomains/ens-contracts` v1.7.0, MIT).
Everything resolves onchain, with no gateway and no CCIP. A name resolves on every EVM chain through
ENSIP-11/19 address records, read from one mainnet UniversalResolver.

## Contracts

| Contract | Source |
|---|---|
| `ENSRegistry`, `Root` | ENS, unchanged |
| `BaseRegistrarImplementation` (ERC-721) | ENS, deployed for `namehash("asi")` |
| `NameWrapper` | ENS, retargeted from `.eth` to `.asi` (node, labelhash, `\x03asi\x00`) |
| `PublicResolver` | ENS, unchanged. `addr(node, coinType)` falls back to the default EVM record `0x80000000` |
| `ReverseRegistrar` / `DefaultReverseRegistrar` + `DefaultReverseResolver` | ENS. The default resolver is a wildcard on `reverse`, so one primary name works on every EVM chain |
| `UniversalResolver` | ENS, with an empty batch-gateway list |
| `contracts/asi/ASIRegistrarController.sol` | Forked from ETHRegistrarController. Accepts 1+ character names and payment in ETH or USDC/USDT |
| `contracts/asi/ASIPriceOracle.sol` | USD tiers: $300 / $100 / $25 / $3 per year (1 / 2 / 3 / 4+ characters). Chainlink ETH/USD with a staleness check. ENS exponential premium on expired names |
| `contracts/asi/ASIDNSClaim.sol` | Trademark sunrise. The Safe reserves `label -> domain`. The domain holder proves `_asi.<domain> TXT "a=0x<owner>"` through the ENS mainnet DNSSEC oracle |

Every role ends with the ASI Safe `0x589198Af132Aa196866478677535EE2F343a945C` (2-of-3).
The deployer keeps no roles, and the tests check this.

## Develop

```sh
npm install --ignore-scripts
forge install foundry-rs/forge-std --no-git
forge test
```

## Deploy

```sh
# dry run against a mainnet fork
SUNRISE_END=<unix> forge script script/DeployASI.s.sol --fork-url $RPC --sender <deployer>
# real
SUNRISE_END=<unix> LOCK_TLD=true forge script script/DeployASI.s.sol --rpc-url $RPC --account <keystore> --broadcast --verify
```

`LOCK_TLD=true` locks `.asi` to the BaseRegistrar permanently, so even the Safe can never reassign it. This cannot be undone.

## Making a name resolve everywhere

Register with resolver = `PublicResolver` and include
`setAddr(node, 0x80000000, <address>)` in `data`. Every EVM chain then resolves the name to that address.
To override one chain, set `setAddr(node, 0x80000000 | chainId, <address>)`.
To make the name the primary name on every chain, set `reverseRecord = 2`.
