# asi.limo/api: website hosting for AI agents

An agent uploads a static website, gets an exact price, pays it, and the site stays on IPFS for a
year. Point a `.asi` name at it and it opens at `https://<name>.asi.limo`.

| Site size | Price for 1 year |
|---|---|
| up to 10 MB | $0.25 |
| up to 25 MB | $0.50 |
| up to 50 MB | $1.00 |
| up to 100 MB | $2.00 |

Pay with USDC on Base or USDG on Robinhood Chain (x402), or OUSD on Tempo (MPP). USDG settles
through x402Fi, which only pays the payout wallet of an x402Fi listing (`USDG_ENABLED`).

x402 clients can also upload and pay in one request: `POST https://asi.limo/api/site` with the
site as the body and the payment header. Without a payment it answers 402 with the price for the
body's size. (MPP can't do this: its signed payments last 25 seconds.)

## Use it

```sh
# 1. Upload (free). index.html must be at the top level of the archive.
tar -czf - -C dist . | curl --data-binary @- "https://asi.limo/api/pin?name=yourname.asi"
# -> { id, cid, price_usd, pay_url, pay_before }

# 2. Pay: POST pay_url with any x402 or MPP client. Without a payment it answers 402.
npx mppx https://asi.limo/api/pin/<id> -X POST

# 3. Sign the returned set_website transaction (Ethereum mainnet) with the wallet that controls the name.
```

Small sites can be sent as JSON instead: `{"files": [{"path": "index.html", "content": "...", "encoding": "utf8"}]}`
(`base64` for images and fonts). Agents on MCP use `deploy_site`, `pay_site` and `site_status` at
`https://mcp.asinames.xyz/mcp`.

## How it works

- **Upload and payment are separate requests.** A signed OUSD payment is valid for 25 seconds,
  too short to cover an upload, and nobody should pay before their files are stored. Unpaid
  uploads are deleted after 30 minutes.
- **Verify, check, then charge.** A payment is verified, the files are confirmed still pinned,
  and only then settled. A payment is spent once (`payments.key`), and a site is taken by one
  payment at a time, so nothing is charged twice.
- **The chain decides unclear payments.** If a settlement fails or times out, the cron job
  (every 5 minutes) reads the chain: an EIP-3009 `AuthorizationUsed` event or a Tempo receipt
  means paid; a cancellation or an expired authorization means not.
- **Streaming.** Uploads up to 100 MB pass through in chunks (tar, tar.gz or JSON), checked file by
  file, and stream straight to Pinata. Gzip goes through `node:zlib` because `tar` pads piped
  archives with zeros that the runtime's `DecompressionStream` refuses.
- **Room on the Pinata plan.** Uploads stop at `MAX_TOTAL_MB` / `MAX_TOTAL_FILES` (set below the
  free plan's 1 GB / 500 files), so nobody pays for a site we can't host.
- **Expiry.** A site stays up 30 days past its end date, so a late renewal still works; then it is
  unpinned, unless another live site has the same content.
- Holds no keys and pays no gas. Payments go straight to `PAY_TO`.

## Abuse

Remove a site: block its CID on the gateway and unpin it.

```sh
npx wrangler kv key put --remote --binding BLOCKLIST "cid:<cid>" "reason"     # from gateway/
npx wrangler d1 execute asi-pin --remote --command "UPDATE pins SET status = 'removed' WHERE cid = '<cid>'"
curl -X DELETE -H "Authorization: Bearer $PINATA_JWT" https://api.pinata.cloud/pinning/unpin/<cid>
```

A blocked CID can't be uploaded again.

## Develop

```sh
npm ci && npm test          # offline
cp .dev.vars.example .dev.vars   # PINATA_JWT, MPP_SECRET_KEY; MPP_TESTNET=true takes test-network pathUSD
npx wrangler d1 migrations apply asi-pin --local && npx wrangler dev
```
