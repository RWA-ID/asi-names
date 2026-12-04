# asi-names-payee (Python)

Check an x402 payee against its `.asi` name before paying. The name's records on Ethereum mainnet
list the origins the payee serves from (`org.x402.origins`) and where it gets paid (its address
records, or `org.x402.payto`). A payment goes ahead only if both match.

This is the Python port of [`@asi-names/payee`](https://github.com/RWA-ID/asi-names/tree/main/payee). Its verdicts are identical: same steps,
reason codes and fields, checked field by field against the TypeScript package on live mainnet.

- Depends on `pycryptodome` (keccak) and `ens-normalize` (ENSIP-15). Chain reads use plain
  JSON-RPC from the standard library.
- Read-only `eth_call`s to Ethereum mainnet. No keys, no gateway, no CCIP-Read.
- Python 3.9+.

```bash
pip install asi-names-payee
```

## Two ways to use it

**The buyer names the payee** (works with x402 v1 and v2). The seller declares nothing; the
buyer's config says who it means to pay, and the name's records decide whether this `payTo` is
that payee:

```python
from asi_payee import check_expected_payee

v = check_expected_payee(
    "test.asi",                          # the payee, from the buyer's own config
    "https://test.asinames.xyz/hello",   # the URL the client is calling (never resource.url)
    "base",                              # v1 network name or CAIP-2 ("eip155:8453")
    requirement["payTo"],                # the payTo about to be signed
    "https://ethereum-rpc.publicnode.com",
)
if v["verdict"] is not True:
    raise PermissionError(f"refusing to pay: {v['reason']}")
```

When the payee rotates its wallet, it updates its own record. Buyers' configs don't change.

**The seller declares its name** in the 402's `payee-name` extension (x402 v2, proposed in
[x402-foundation/x402#3755](https://github.com/x402-foundation/x402/pull/3755)):

```python
from asi_payee import verify_asi_payee

verdicts = verify_asi_payee(payment_required, request_url, rpc_url)
# None: the 402 declares no name. Otherwise one verdict per entry in `accepts`.
```

`acheck_expected_payee` and `averify_asi_payee` are the async versions.

## Proof of human (optional)

Pass `human=True` to also learn whether the payee name is backed by a passport-verified human
([Self Agent ID](https://docs.self.xyz/docs/agent-id/overview/) on Celo). It never changes
`verdict`; requiring it is your policy:

```python
v = check_expected_payee("test.asi", url, "base", pay_to, rpc_url, human=True)
if v["verdict"] is not True or v["human"]["verified"] is not True:
    raise PermissionError("refusing to pay")
```

`check_human(name, rpc_url, network="celo")` returns the proof alone: `verified` (`True`,
`False` or `"inconclusive"`), `reason` (`human-verified`, `no-agent`, `not-linked`,
`owner-mismatch`, `proof-expired`, ...), `agent_id`, `owner`, `agent_owner`,
`proof_expires_at`. `network="celo-sepolia"` checks Self's testnet (mock passports only).
The same steps and reasons as `getHumanProof` in `@asi-names/sdk`.

## Verdicts

`verdict` is `True`, `False` or `"inconclusive"`. Pay only on `True`.

| `reason` | `verdict` | Meaning |
|---|---|---|
| `payee-bound` | `True` | Origin listed and `payTo` matched (`matched_by`: `addr` or `org.x402.payto`) |
| `origin-not-listed` | `False` | The name doesn't list the origin you called |
| `payto-not-listed` | `False` | The name doesn't list this `payTo` for this network |
| `name-not-normalized` | `False` | Not in ENSIP-15 normal form (lookalikes are refused, never normalized) |
| `name-expired` | `False` | Expired past grace, or never registered (`detail.got: "not registered"`) |
| `name-in-grace` | `"inconclusive"` | Expired, inside the 90-day grace period |
| `no-records` | `"inconclusive"` | The name has no origins, payTo list or addresses |
| `resolution-failed` | `"inconclusive"` | A chain read failed (outage, rate limit). Never read as "not listed" |
| `unsupported-name` | `"inconclusive"` | Not a `.asi` name |

Each verdict also carries `expires_at` and `parent_can_control`: `True` when a parent name's owner
could still rewrite a subname's records.

## Records the payee sets

| Record | Example |
|---|---|
| `org.x402.origins` (text) | `https://test.asinames.xyz` (space-separated) |
| Default EVM address (coin type `0x80000000`) | answers for every EVM chain without its own record |
| Solana address (coin type 501) | matched against a base58 `payTo` on `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` |
| `org.x402.payto` (text) | `eip155:8453:0xabc… eip155:1:0xdef…` |

## Tests

```bash
pip install -e ".[test]"
pytest                                    # offline
ASI_RPC_URL=<mainnet RPC> pytest -m live  # mainnet + the live 402 at test.asinames.xyz
```
