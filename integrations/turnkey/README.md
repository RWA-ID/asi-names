# Turnkey integration

`asi-names.mdx` is the guide submitted to Turnkey's community examples ([tkhq/community-examples#9](https://github.com/tkhq/community-examples/pull/9)): a Turnkey agent wallet registers a `.asi` name, gets EIP-712 payment policies built from `.asi` names, and checks an x402 payee by name before Turnkey signs.

`harness/`:
- `guide.ts` holds the guide's code; the MDX snippets are copied from it.
- `run.ts` runs the guide on an anvil mainnet fork, against `fake-turnkey.ts`, a local stand-in for the Turnkey API. The stand-in checks each request's API-key stamp and signs with a local key, and it records policies without enforcing them. `FORK_URL=<mainnet rpc> npx tsx run.ts` (17 checks).
- `provision.ts` makes a non-root agent user and its wallet with a root API key, and writes `.env.live` (gitignored).
- `live.ts` runs the steps against api.turnkey.com: `docs-domain`, `policies`, `deny`, `register`, `pay`.

Live run, 2026-12-04: `tkdemo.asi` was registered by a Turnkey agent under the policy, an x402 payment to `test.asinames.xyz` settled on Base, and the policy refused payments to an address outside the allowlist and over the cap. The empty-domain bug in `@turnkey/viem` is [tkhq/sdk#1690](https://github.com/tkhq/sdk/issues/1690).
