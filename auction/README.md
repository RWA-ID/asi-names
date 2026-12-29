# .asi name auction

Ten names, January 22 to 24, 2027 (16:00 UTC). Runs on thirdweb's MarketplaceV3 (English auctions only),
built from commit `0da770f` with thirdweb's own compiler settings. We wrote no auction code.

1. `./setup.sh` fetches the source into `lib/`.
2. `./deploy.sh` is a dry run; `./deploy.sh --send` deploys. The key is read from `KEY_FILE` (variable
   `KEY_NAME`) and never printed. The Safe is the only admin; the deployer gets no role. About 11.7M gas.
3. `node tools/auction-batches.mjs setup <auction> --out f.json` (repo root): batch 21. Restricts listing to the
   Safe and .asi names, lists auctiontest.asi for 6 hours, gives up the upgrade role. Valid for one hour.
4. `node tools/auction-batches.mjs list <auction> --out f.json`: batch 22, the ten names.
5. After the auction: collect each payout, and `cancelAuction` for names without bids.

`tools/auction-rehearsal.mjs` runs both batches through the Safe on a local fork.
