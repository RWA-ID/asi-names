# ASI Names plugin for Grok Build

Look up, register and manage `.asi` names from Grok Build. `.asi` names live in an ENS
v1-compatible registry on Ethereum mainnet. One name resolves to an agent's address on
every EVM chain, with text records, an IPFS website, ERC-8004 agent attestation and proof
of human.

## What it ships

- **MCP server** (`.mcp.json`): the hosted ASI Names server, `https://mcp.asinames.xyz/mcp`
  (HTTP). Its source is [`mcp/`](../mcp) in this repo, and the same server runs locally
  with `npx -y @asi-names/mcp`.
- **Skill** (`skills/asi-names/SKILL.md`): when to use each tool, and the rules for
  showing a transaction before the user signs it.

No hooks, commands, agents or scripts.

## Network endpoints

- `https://mcp.asinames.xyz/mcp`: the only endpoint the plugin calls. The server reads
  Ethereum mainnet (and Celo, for proof of human) and relays signed `.asi` transactions
  when asked to via `send_transaction`. It refuses any transaction that isn't to a `.asi`
  contract.

## Credentials

None. No account, API key or login. The server holds no keys and no funds and never
signs anything: every write tool returns an unsigned transaction for the user's own
wallet.

## Links

- Site and developer docs: https://asinames.xyz/developers
- Contracts (all verified on Etherscan, admin roles on a 2-of-3 Safe):
  [`deployments/mainnet.json`](../deployments/mainnet.json)
- Security policy: [`SECURITY.md`](../SECURITY.md)

## License

MIT, see [`LICENSE`](../LICENSE).
