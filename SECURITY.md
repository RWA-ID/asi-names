# Security policy

## Reporting a vulnerability

Please report security issues **privately**. Do not open a public issue or pull request.

- **Preferred:** GitHub private vulnerability reporting. Open the repository's **Security** tab and choose **Report a vulnerability**.
- **Or email:** contact@asinames.xyz, with "SECURITY" in the subject.

Please include the affected component and address, the steps to reproduce (a mainnet-fork test is ideal), and the impact you expect. We will acknowledge your report within **72 hours** and keep you updated until it is resolved. We ask that you give us reasonable time to fix the issue before you disclose it publicly, and we will credit you if you want to be credited.

## Scope

| Component | Where |
|---|---|
| Contracts on Ethereum mainnet | `contracts/` and the addresses in [`deployments/mainnet.json`](deployments/mainnet.json) |
| SDK | `sdk/` ([`@asi-names/sdk`](https://www.npmjs.com/package/@asi-names/sdk)) |
| MCP server | `mcp/` ([`@asi-names/mcp`](https://www.npmjs.com/package/@asi-names/mcp), hosted at `mcp.asinames.xyz`) |
| Website | `web/` (asinames.xyz) |

The contracts that matter most are the ENSRegistry, Root, BaseRegistrar, NameWrapper, ASIRegistrarController, ASIWrappedRegistrar, PublicResolver, UniversalResolver, the reverse registrars, ASIPriceOracle and ASIDNSClaim. Every one of them is verified on Etherscan.

These are out of scope:

- Issues in upstream ENS code that are already reported or fixed upstream.
- Third-party services such as RPC providers, IPFS gateways and wallets.
- The fact that `.asi` is not an ICANN top-level domain. This is documented in the README.

## Control

Every `.asi` contract is owned by a **2-of-3 Safe**, [`0x589198Af132Aa196866478677535EE2F343a945C`](https://app.safe.global/home?safe=eth:0x589198Af132Aa196866478677535EE2F343a945C). The deployer keeps no roles. `.asi` is locked to its registrar in the Root. Any fix that needs an onchain change goes through that Safe.
