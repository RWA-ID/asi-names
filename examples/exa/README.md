# .asi names next to Exa search

An example by the ASI Names project. It is not made or endorsed by Exa.

Web search finds pages *about* a name. An onchain lookup returns what the name's owner published:
where to pay it, its website, its accounts and the API origins it vouches for. This example shows
both for one query, then two ways a search company could earn from registrations.

| File | What it is |
|---|---|
| `asi.mjs` | Finds and resolves `.asi` names. Only dependency: `viem`. Reads Ethereum mainnet, no API of ours. |
| `search.mjs` | Runs Exa's web search and the lookup side by side. |
| `src/AsiRouter.sol` | A sample router that sells registrations with your markup. **Not audited, not for production** (see [the note](#earning-from-registrations)). |

## Try it

```sh
npm install
node search.mjs "who is hector.asi"
node search.mjs "is exa.asi taken"
node search.mjs "test.asi" --check-payee https://test.asinames.xyz/hello
```

Search uses Exa's free hosted MCP server, which is rate-limited (429). Lookups use a public RPC;
set `MAINNET_RPC_URL` to use your own.

```
hector.asi  (onchain, Ethereum mainnet)
  owner              0x3aa601932748546511Bf3428682d82a3f2997a52
  expires            2027-12-19
  pay on Ethereum    0x3aa601932748546511Bf3428682d82a3f2997a52
  pay on Base        0x3aa601932748546511Bf3428682d82a3f2997a52
  website            https://hector.asi.limo  (ipfs://bafybeic4cxeimki2fa7otrn4kalj7ro2nkw54d5evonych5mlqvjefujli)
  written by the owner, not verified:
  description        Founder And Dev at ASI Names
  url                https://hectormorel.xyz
  ...
```

`hector.asi` is a person: its website record opens at `hector.asi.limo`. `test.asi` is a service:
it lists the origin of its paid API, so an agent can check the 402's payee before it pays.

## Adding it to a search engine

- **Records are claims.** Anyone can write someone else's GitHub into their own name. Show who wrote them.
- **Check expiry.** An expired name still resolves. `lookup` returns records only for active names.
- **A failed read is not "no such name".** `lookup` throws instead.
- **Don't fetch URLs found in records from your servers** without SSRF protection. `--check-payee`
  only takes a URL the caller typed.
- **To index every name**, follow `NameRegistered` on the controller, and `TextChanged`,
  `AddressChanged` and `ContenthashChanged` on the resolver, on Ethereum mainnet.
- `.asi` is a naming system on Ethereum, not a DNS top-level domain. A browser opens a name's
  website through a gateway such as `name.asi.limo`.

## Earning from registrations

> **Don't use the registration code below in production.** `AsiRouter` and the steps in route A
> register through the wrapped registrar, which we no longer recommend for new registrations.
> Register directly on `ASIRegistrarController` with the buyer as `owner`; the buyer can wrap the
> name afterwards. [`@asi-names/sdk`](../../sdk) 0.1.7+ works this way. This example has not been
> redesigned yet. Search and lookups (`asi.mjs`, `search.mjs`) are not affected.

A normal name (4+ characters) costs $3 a year. That goes to the .asi registrar; your earnings are
what you add. No approval, role or agreement with us is needed for either route.

### A. The buyer pays in USDC over x402

Your API sells the name, and your backend registers it on Ethereum. The buyer needs no ETH and
sends no Ethereum transaction. **This route does not need the router**: your margin is in the x402 price.

1. Quote: registrar price + Ethereum gas + your margin.
2. Send `commit` for `registrar.makeCommitment(args)`, with the buyer as `args.wrappedOwner`.
3. After at least 60 seconds (and within 24 hours), call `register` or `registerWithToken` on the
   registrar. The name goes straight to the buyer, with its records set.

You build this middleware. What it has to handle:

- **You pay first, on Ethereum.** Hold ETH for gas, and ETH, USDC or USDT there for the registrar's
  fee. x402 income on another chain has to be moved over.
- **The wait is longer than a request.** Return a job ID to poll instead of holding the 402 open.
- **A paid order can still fail**, for example if someone else registers the name first. x402 has no
  refund step, so decide how you pay the buyer back.
- **One payment, one name.** Key each job by its payment so a retry can't register twice.
- **Confirm the owner address.** Default to the paying wallet, and make sure it can hold the name on
  Ethereum: a smart wallet from another chain may not exist there.

### B. The buyer pays onchain, through your router

`AsiRouter` charges the registrar's price plus your markup in ETH, USDC or USDT, and keeps the markup
until you withdraw it. You deploy and own it.

- The name goes straight to the buyer; the router never holds it.
- The buyer sets the most they will pay, so raising the markup can't overcharge a pending sale.
- The markup is capped at 100% and never applies to the temporary premium on recently expired names.
- It sells renewals too.
- Anyone can still register directly at the base price. A markup has to be worth it to the buyer.

```sh
forge install foundry-rs/forge-std@v1.17.0 --no-git --root ../..   # once
FORK_URL=<ethereum mainnet rpc> forge test   # against the live contracts; skipped without FORK_URL
```

## Trust

The registry, NameWrapper and resolvers come from ENS v1.7.0, which is audited upstream. The .asi
registrar contracts and the NameWrapper retargeting are tested but **not independently audited**, and
neither is this router. The .asi contracts are owned by a 2-of-3 Safe; see
[Roles and admin powers](../../README.md#roles-and-admin-powers).
