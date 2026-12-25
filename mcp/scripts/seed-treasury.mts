// Builds the treasury's full history once, gently, and writes the KV values as files. The worker
// then only reads new blocks. Run, then upload each file:
//   npx esbuild scripts/seed-treasury.mts --bundle --platform=node --format=esm --outfile=/tmp/seed.mjs && node /tmp/seed.mjs <out dir>
//   npx wrangler kv key put --remote --binding LOG_INDEX "asi:logs:treasury:v1" --path <out dir>/asi_logs_treasury_v1.json
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, http, type PublicClient } from "viem";
import { mainnet } from "viem/chains";
import { mainnetClient } from "../src/rpc.js";
import { readLogs, type KvLike, type StoredLog } from "../src/logIndex.js";
import { readTreasury, treasurySource } from "../src/treasury.js";

const dir = process.argv[2]!;
const file = (k: string) => `${dir}/${k.replaceAll(":", "_")}.json`;
const kv: KvLike = {
  get: async (k) => (existsSync(file(k)) ? JSON.parse(readFileSync(file(k), "utf8")) : null),
  put: async (k, v) => writeFileSync(file(k), v),
};
// MEV Blocker keeps old logs but times out on parallel reads: one window at a time, with retries.
const slow = createPublicClient({ chain: mainnet, transport: http(process.env.RPC_URL ?? "https://rpc.mevblocker.io", { timeout: 40_000, retryCount: 4 }) }) as PublicClient;
const src = treasurySource(slow);
const saved = (await kv.get(src.key, "json")) as { to: string; logs: StoredLog[] } | null;
let from = saved ? BigInt(saved.to) + 1n : src.fromBlock;
const logs = saved?.logs ?? [];
const safe = (await src.latest()) - src.confirmations;
while (from <= safe) {
  const to = from + src.tailWindow - 1n < safe ? from + src.tailWindow - 1n : safe;
  logs.push(...(await src.tail(from, to)));
  // Saved after every window, so an interrupted run resumes.
  await kv.put(src.key, JSON.stringify({ v: 1, to: String(to), logs }));
  console.error(`${from}-${to}: ${logs.length} rows`);
  from = to + 1n;
}
await readLogs(src, kv);
console.log(JSON.stringify(await readTreasury(mainnetClient(process.env.RPC_URL), kv, { persist: true }), null, 1));
