// A copy of mcp/src/rpc.ts: keep them identical.
import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { mainnet } from "viem/chains";

/**
 * Free Ethereum mainnet RPCs, tried in order after RPC_URL. Order measured from Cloudflare's network
 * on 2026-12-25: Tenderly (logs up to 1,500 blocks) and dRPC (100) were quick, publicnode often
 * rate-limits Workers, and MEV Blocker can hang but is the only one serving 10,000 blocks of old logs.
 */
export const PUBLIC_RPCS = ["https://gateway.tenderly.co/public/mainnet", "https://eth.drpc.org", "https://ethereum-rpc.publicnode.com", "https://rpc.mevblocker.io"];

/**
 * A mainnet client that moves to the next RPC when one fails. On 2026-12-25 our only RPC hit its
 * monthly cap (HTTP 429) and every lookup failed. A revert is an answer, so it is never retried.
 */
export function mainnetClient(rpcUrl?: string): PublicClient {
  const urls = [...new Set([...(rpcUrl ? [rpcUrl] : []), ...PUBLIC_RPCS])];
  return createPublicClient({
    chain: mainnet,
    // No per-RPC retries: the next RPC is the retry, and Workers cap subrequests per call.
    transport: fallback(urls.map((u, i) => http(u, { retryCount: 0, timeout: i === urls.length - 1 ? 25_000 : 5_000 })), { retryCount: 0 }),
  }) as PublicClient;
}
