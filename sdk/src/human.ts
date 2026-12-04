import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  getAddress,
  http,
  pad,
  parseAbi,
  type Address,
  type PublicClient,
} from "viem";
import { agentRegistrationKey, agentRegistrationTexts } from "./agent.js";
import { normalizeAsiName } from "./utils.js";

/**
 * Proof of human for a .asi name, through Self Agent ID (https://docs.self.xyz/docs/agent-id/overview/).
 *
 * A person verifies their passport once in the Self app; Self mints a soulbound ERC-8004 agent NFT
 * on Celo that carries the proof. A .asi name points at that agent with an ENSIP-25 record. The
 * name counts as human-backed only while all of these hold:
 *   1. the name is registered, unexpired, and has an owner;
 *   2. the name holds the ENSIP-25 record for the agent (the owner's opt-in, and which agent);
 *   3. the agent NFT's owner on Celo is the name's owner on Ethereum (so nobody can point a name
 *      at someone else's proof, and a sold name loses the badge: the NFT can't move with it);
 *   4. the registry says the agent has a human proof and the proof is fresh.
 * Everything is read live; nothing here is cached or trusted from a text record's value.
 */

export type SelfNetwork = "celo" | "celo-sepolia";

/** Self Agent ID registries (ERC-8004 + proof of human). Sepolia accepts mock passports. */
export const SELF_AGENT_REGISTRIES: Record<SelfNetwork, { chainId: number; registry: Address; rpcUrl: string }> = {
  celo: { chainId: 42220, registry: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944", rpcUrl: "https://forno.celo.org" },
  "celo-sepolia": {
    chainId: 11142220,
    registry: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
    rpcUrl: "https://forno.celo-sepolia.celo-testnet.org",
  },
};

const selfRegistryAbi = parseAbi([
  "function getAgentId(bytes32 agentKey) view returns (uint256)",
  "function ownerOf(uint256 agentId) view returns (address)",
  "function hasHumanProof(uint256 agentId) view returns (bool)",
  "function isProofFresh(uint256 agentId) view returns (bool)",
  "function proofExpiresAt(uint256 agentId) view returns (uint256)",
]);

export type HumanProofReason =
  | "human-verified"
  | "not-registered"
  | "name-expired"
  | "no-agent"
  | "not-linked"
  | "agent-not-found"
  | "owner-mismatch"
  | "no-human-proof"
  | "proof-expired"
  | "read-failed";

export interface HumanProof {
  name: string;
  /** true: human-backed now. false: not (see reason). "inconclusive": a read failed; ask again. */
  verified: true | false | "inconclusive";
  reason: HumanProofReason;
  network: SelfNetwork;
  /** The Self agent the name links to, when one was found. */
  agentId: string | null;
  /** The name's owner on Ethereum. */
  owner: Address | null;
  /** The agent NFT's owner on Celo. */
  agentOwner: Address | null;
  /** When the proof expires (unix seconds), when read. */
  proofExpiresAt: bigint | null;
  /** The ENSIP-25 key that links the name to the agent, when an agent was found. */
  linkKey: string | null;
  detail?: string;
}

export interface HumanProofOptions {
  /** Default "celo" (mainnet). "celo-sepolia" for testnet and mock passports. */
  network?: SelfNetwork;
  /** The Self agent id. Default: the agent whose key is the name's owner or its address record. */
  agentId?: bigint | number | string;
  /** Your own client for that Celo network. Default: the public Forno RPC. */
  celoClient?: PublicClient;
}

/** What the check needs from the .asi client. */
export interface HumanProofDeps {
  client: PublicClient;
  getOwner(name: string): Promise<{ owner: Address | null; wrapped: boolean }>;
  getExpiry(name: string): Promise<bigint | null>;
  getAddress(name: string): Promise<Address | null>;
  getText(name: string, key: string): Promise<string | null>;
  /**
   * Every text key ever set on the name that starts with `prefix` (from the resolver's
   * TextChanged logs). Finds a link whose agent key isn't the owner's (Self's linked mode).
   */
  textKeysWithPrefix?(name: string, prefix: string): Promise<string[]>;
}

/** The ENSIP-25 record key that links a .asi name to a Self agent. */
export function selfAgentLinkKey(agentId: bigint | number | string, network: SelfNetwork = "celo"): string {
  const r = SELF_AGENT_REGISTRIES[network];
  return agentRegistrationKey({ agentId: String(agentId), registry: r.registry, chainId: r.chainId });
}

/** Text records (for `Records.texts`) that link a name to a Self agent, or with `remove`, unlink it. */
export function selfAgentLinkTexts(agentId: bigint | number | string, network: SelfNetwork = "celo", remove = false) {
  const r = SELF_AGENT_REGISTRIES[network];
  return agentRegistrationTexts([{ agentId: String(agentId), registry: r.registry, chainId: r.chainId, remove }]);
}

function isRevert(e: unknown): boolean {
  return e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError) !== null;
}

function message(e: unknown): string {
  return (e as { shortMessage?: string }).shortMessage ?? (e as Error).message ?? String(e);
}

const defaultClients = new Map<SelfNetwork, PublicClient>();

function celoClientFor(network: SelfNetwork, given?: PublicClient): PublicClient {
  if (given) return given;
  let c = defaultClients.get(network);
  if (!c) {
    c = createPublicClient({ transport: http(SELF_AGENT_REGISTRIES[network].rpcUrl) }) as PublicClient;
    defaultClients.set(network, c);
  }
  return c;
}

export async function checkHumanProof(deps: HumanProofDeps, name: string, opts: HumanProofOptions = {}): Promise<HumanProof> {
  const n = normalizeAsiName(name);
  const network = opts.network ?? "celo";
  if (!SELF_AGENT_REGISTRIES[network]) throw new Error(`Unknown Self network "${network}"`);
  const { registry } = SELF_AGENT_REGISTRIES[network];
  const celo = celoClientFor(network, opts.celoClient);

  const out: HumanProof = {
    name: n, verified: false, reason: "read-failed", network,
    agentId: null, owner: null, agentOwner: null, proofExpiresAt: null, linkKey: null,
  };
  const done = (verified: HumanProof["verified"], reason: HumanProofReason, detail?: string): HumanProof =>
    ({ ...out, verified, reason, ...(detail ? { detail } : {}) });

  try {
    // 1. The name: registered, unexpired, owned. Chain time, not the local clock.
    const [{ owner }, expiry, block] = await Promise.all([
      deps.getOwner(n), deps.getExpiry(n), deps.client.getBlock({ blockTag: "latest" }),
    ]);
    out.owner = owner;
    if (expiry === null) return done(false, "not-registered");
    if (expiry <= block.timestamp) return done(false, "name-expired");
    if (!owner) return done(false, "not-registered");

    // 2. The agent, and the name's opt-in link to it.
    const prefix = selfAgentLinkKey(0, network).slice(0, -"0]".length);
    const readAgentId = async (key: Address) =>
      celo.readContract({ address: registry, abi: selfRegistryAbi, functionName: "getAgentId", args: [pad(key, { size: 32 })] });
    let candidates: bigint[];
    if (opts.agentId !== undefined) {
      candidates = [BigInt(opts.agentId)];
    } else {
      const addr = await deps.getAddress(n);
      const keys = [...new Set([owner, addr].filter((a): a is Address => !!a).map((a) => getAddress(a)))];
      const ids = await Promise.all(keys.map(readAgentId));
      candidates = [...new Set(ids.filter((id) => id !== 0n))];
      // Linked mode: the agent's key is its own address, not the owner's. The link record names
      // the agent in its key, so find it from the name's record history.
      let linked = false;
      for (const id of candidates) if ((await deps.getText(n, selfAgentLinkKey(id, network))) !== null) linked = true;
      if (!linked && deps.textKeysWithPrefix) {
        const fromLogs = (await deps.textKeysWithPrefix(n, prefix))
          .map((k) => k.slice(prefix.length, -1))
          .filter((id) => /^[0-9]+$/.test(id))
          .map((id) => BigInt(id));
        candidates = [...new Set([...fromLogs.reverse(), ...candidates])].filter((id) => id !== 0n);
      }
    }
    if (!candidates.length) return done(false, "no-agent");

    let agentId: bigint | null = null;
    for (const id of candidates) {
      const key = selfAgentLinkKey(id, network);
      if ((await deps.getText(n, key)) !== null) {
        agentId = id;
        out.linkKey = key;
        break;
      }
    }
    out.agentId = String(agentId ?? candidates[0]);
    if (agentId === null) {
      out.linkKey = selfAgentLinkKey(candidates[0]!, network);
      return done(false, "not-linked");
    }

    // 3. Same owner on both chains. A burned (deregistered) agent's ownerOf reverts.
    let agentOwner: Address;
    try {
      agentOwner = await celo.readContract({ address: registry, abi: selfRegistryAbi, functionName: "ownerOf", args: [agentId] });
    } catch (e) {
      if (isRevert(e)) return done(false, "agent-not-found");
      throw e;
    }
    out.agentOwner = getAddress(agentOwner);
    if (out.agentOwner !== getAddress(owner)) return done(false, "owner-mismatch");

    // 4. The proof itself.
    const [has, fresh, expiresAt] = await Promise.all([
      celo.readContract({ address: registry, abi: selfRegistryAbi, functionName: "hasHumanProof", args: [agentId] }),
      celo.readContract({ address: registry, abi: selfRegistryAbi, functionName: "isProofFresh", args: [agentId] }),
      celo.readContract({ address: registry, abi: selfRegistryAbi, functionName: "proofExpiresAt", args: [agentId] }),
    ]);
    out.proofExpiresAt = expiresAt;
    if (!has) return done(false, "no-human-proof");
    if (!fresh) return done(false, "proof-expired");
    return done(true, "human-verified");
  } catch (e) {
    // An outage or a rate limit must never read as "not human".
    return done("inconclusive", "read-failed", message(e));
  }
}
