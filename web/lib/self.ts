// Proof of human through Self Agent ID (https://docs.self.xyz/docs/agent-id/overview/).
// Self's REST API only suggests agents and runs the passport flow; whether a name shows the
// badge is always decided onchain by `asi.getHumanProof` (Ethereum + Celo).
import { parseAbiItem, type Address, type Hex } from "viem";
import { selfAgentLinkKey, SELF_AGENT_REGISTRIES, type HumanProof, type SelfNetwork } from "@asi-names/sdk";
import { asi, C, nameOfNode, publicClient } from "./asi";
import { SITE } from "./site";

const API = "https://agent-api.self.xyz";
const START_BLOCK = 26_517_023n;

/** `?self=testnet` on a page switches to Self's testnet (mock passports only). */
export function selfNetworkFromSearch(v: string | null): SelfNetwork {
  return v === "testnet" ? "celo-sepolia" : "celo";
}
export const isTestnet = (n: SelfNetwork) => n === "celo-sepolia";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body && typeof body.error === "string" && body.error) || `Self API: HTTP ${res.status}`);
  return body as T;
}

export type SelfAgentHint = { agentId: string; isVerified: boolean };

/** Agents Self's API lists as owned by `address` (a hint: the link is verified onchain). */
export async function selfAgentsOf(address: Address, network: SelfNetwork): Promise<SelfAgentHint[]> {
  const r = await api<{ agents: { agentId: number | string; isOwner: boolean; isVerified: boolean }[] }>(
    `/api/agent/agents/${SELF_AGENT_REGISTRIES[network].chainId}/${address}`,
  );
  return r.agents.filter((a) => a.isOwner).map((a) => ({ agentId: String(a.agentId), isVerified: a.isVerified }));
}

export type SelfSession = { sessionToken: string; deepLink: string; scanUrl: string; agentAddress: string; expiresAt?: string };

/**
 * Start a Self registration in linked mode: the soulbound agent NFT mints to `humanAddress`
 * (the name's owner), so the name can link it. No disclosures beyond "a valid document".
 */
export async function startSelfRegistration(humanAddress: Address, network: SelfNetwork): Promise<SelfSession> {
  return api<SelfSession>("/api/agent/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "linked", network: isTestnet(network) ? "testnet" : "mainnet", disclosures: {}, humanAddress }),
  });
}

export type SelfStatus = { stage: "qr-ready" | "completed" | "expired" | "failed" | string; sessionToken: string; agentId?: number | string };

/** One status poll. The session token rotates on every poll: pass the newest one. */
export async function selfRegistrationStatus(sessionToken: string): Promise<SelfStatus> {
  return api<SelfStatus>("/api/agent/register/status", { headers: { Authorization: `Bearer ${sessionToken}` } });
}

// The site reads Ethereum through a public RPC that refuses old eth_getLogs, which the check
// needs to find a linked-mode agent. So it asks the .asi MCP server (same SDK, its own RPC)
// first and reads directly only when that fails.
type McpHuman = {
  name: string; verified: HumanProof["verified"]; reason: HumanProof["reason"]; network: SelfNetwork;
  agent_id: string | null; owner: Address | null; agent_owner: Address | null; proof_expires_at: string | null; link_key: string | null; detail?: string;
};
const fromMcp = (h: McpHuman): HumanProof => ({
  name: h.name, verified: h.verified, reason: h.reason, network: h.network, agentId: h.agent_id, owner: h.owner, agentOwner: h.agent_owner,
  proofExpiresAt: h.proof_expires_at ? BigInt(Math.floor(Date.parse(h.proof_expires_at) / 1000)) : null, linkKey: h.link_key,
  ...(h.detail ? { detail: h.detail } : {}),
});

async function mcpTool<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25_000);
  try {
    const res = await fetch(SITE.mcp, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`MCP HTTP ${res.status}`);
    const body = (await res.json()) as { result?: { isError?: boolean; content?: { text: string }[] }; error?: { message: string } };
    if (body.error) throw new Error(body.error.message);
    const data = JSON.parse(body.result?.content?.[0]?.text ?? "{}");
    if (body.result?.isError) throw new Error(data.error ?? "MCP tool error");
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Proof of human for a name: through the MCP server, else read directly. */
export async function humanProof(name: string, network: SelfNetwork): Promise<HumanProof> {
  try {
    const h = fromMcp(await mcpTool<McpHuman>("verify_human", { name, network }));
    if (h.verified !== "inconclusive") return h;
  } catch { /* fall through */ }
  return asi.getHumanProof(name, { network });
}

export type HumanName = { name: string; proof: HumanProof };

/**
 * Every .asi name verified as human right now: names whose resolver history has a Self link
 * record for `network`, each re-checked live with getHumanProof. Wrapped names only.
 */
export async function listHumanNames(network: SelfNetwork): Promise<HumanName[]> {
  try {
    const r = await mcpTool<{ names: McpHuman[] }>("list_human_names", { network });
    return r.names.map((h) => ({ name: h.name, proof: fromMcp(h) }));
  } catch { /* fall through to a direct scan */ }
  const prefix = selfAgentLinkKey(0, network).slice(0, -"0]".length);
  const event = parseAbiItem("event TextChanged(bytes32 indexed node, string indexed indexedKey, string key, string value)");
  const latest = await publicClient.getBlockNumber();
  const nodes = new Set<Hex>();
  for (let from = START_BLOCK; from <= latest; from += 50_000n) {
    const to = from + 49_999n > latest ? latest : from + 49_999n;
    const logs = await publicClient.getLogs({ address: C.publicResolver, event, fromBlock: from, toBlock: to });
    for (const l of logs) if (l.args.key?.startsWith(prefix) && l.args.node) nodes.add(l.args.node);
  }
  const found = await Promise.all(
    [...nodes].map(async (node) => {
      const name = await nameOfNode(node);
      if (!name) return null;
      const proof = await asi.getHumanProof(name, { network });
      return proof.verified === true ? { name, proof } : null;
    }),
  );
  return found.filter((x): x is HumanName => !!x).sort((a, b) => a.name.localeCompare(b.name));
}
