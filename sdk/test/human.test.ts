// Offline: proof-of-human checks against a fake .asi client and a fake Celo registry.
import { describe, expect, it } from "vitest";
import { BaseError, ContractFunctionRevertedError, getAddress, type Address, type PublicClient } from "viem";
import { checkHumanProof, selfAgentLinkKey, selfAgentLinkTexts, SELF_AGENT_REGISTRIES, type HumanProofDeps } from "../src/index.js";

const NOW = 1_800_000_000n;
const OWNER = "0x924F200B13B25Eef95022a8903CB428cF6371124" as Address;
const OTHER = getAddress("0xa7f2b8a0ba50b099ee2ad16a91176bed96e103f7");

function revert(): Error {
  return new BaseError("reverted", { cause: new ContractFunctionRevertedError({ abi: [], functionName: "ownerOf" }) });
}

interface World {
  owner?: Address | null;
  expiry?: bigint | null;
  address?: Address | null;
  texts?: Record<string, string>;
  agentKeys?: Record<string, bigint>; // lowercase address -> agentId
  agents?: Record<string, { owner: Address; has: boolean; fresh: boolean }>;
  failCelo?: boolean;
  logKeys?: string[]; // text keys in the resolver's history
  failLogs?: boolean;
}

function setup(w: World) {
  const deps: HumanProofDeps = {
    client: { getBlock: async () => ({ timestamp: NOW }) } as unknown as PublicClient,
    getOwner: async () => ({ owner: w.owner === undefined ? OWNER : w.owner, wrapped: true }),
    getExpiry: async () => (w.expiry === undefined ? NOW + 1000n : w.expiry),
    getAddress: async () => (w.address === undefined ? OWNER : w.address),
    getText: async (_n, key) => w.texts?.[key] ?? null,
    textKeysWithPrefix: async (_n, prefix) => {
      if (w.failLogs) throw new Error("getLogs: block range too large");
      return (w.logKeys ?? []).filter((k) => k.startsWith(prefix));
    },
  };
  const celo = {
    readContract: async ({ functionName, args }: { functionName: string; args: readonly unknown[] }) => {
      if (w.failCelo) throw new Error("429 Too Many Requests");
      if (functionName === "getAgentId") {
        const key = (args[0] as string).slice(-40).toLowerCase();
        return w.agentKeys?.[key] ?? 0n;
      }
      const a = w.agents?.[String(args[0])];
      if (functionName === "ownerOf") { if (!a) throw revert(); return a.owner; }
      if (functionName === "hasHumanProof") return a?.has ?? false;
      if (functionName === "isProofFresh") return a?.fresh ?? false;
      if (functionName === "proofExpiresAt") return NOW + 99n;
      throw new Error(`unexpected ${functionName}`);
    },
  } as unknown as PublicClient;
  return (opts: Parameters<typeof checkHumanProof>[2] = {}) => checkHumanProof(deps, "test.asi", { celoClient: celo, ...opts });
}

const linked = (id: number, network: "celo" | "celo-sepolia" = "celo") => ({ [selfAgentLinkKey(id, network)]: "1" });
const ownKey = { [OWNER.slice(2).toLowerCase()]: 7n };
const goodAgent = { "7": { owner: OWNER, has: true, fresh: true } };

describe("ENSIP-25 link keys for Self's registries", () => {
  it("encodes Celo mainnet (42220 = 0xa4ec) and Celo Sepolia (11142220 = 0xaa044c)", () => {
    expect(selfAgentLinkKey(7)).toBe(`agent-registration[0x0001000002a4ec14${SELF_AGENT_REGISTRIES.celo.registry.slice(2).toLowerCase()}][7]`);
    expect(selfAgentLinkKey(5, "celo-sepolia")).toBe(
      `agent-registration[0x0001000003aa044c14${SELF_AGENT_REGISTRIES["celo-sepolia"].registry.slice(2).toLowerCase()}][5]`,
    );
    expect(selfAgentLinkTexts(7)).toEqual({ [selfAgentLinkKey(7)]: "1" });
    expect(selfAgentLinkTexts(7, "celo", true)).toEqual({ [selfAgentLinkKey(7)]: "" });
  });
});

describe("getHumanProof", () => {
  it("verified: linked agent found by the owner's key, same owner, fresh proof", async () => {
    const v = await setup({ texts: linked(7), agentKeys: ownKey, agents: goodAgent })();
    expect(v).toMatchObject({ verified: true, reason: "human-verified", agentId: "7", agentOwner: OWNER, proofExpiresAt: NOW + 99n });
  });

  it("verified: explicit agentId (linked mode: the agent key is not the owner)", async () => {
    const v = await setup({ texts: linked(9), agents: { "9": { owner: OWNER, has: true, fresh: true } } })({ agentId: 9 });
    expect(v.verified).toBe(true);
  });

  it("verified: linked mode (agent key isn't the owner) found from the link record's history", async () => {
    const w = { texts: linked(12), logKeys: ["org.x402.origins", selfAgentLinkKey(12), selfAgentLinkKey(3, "celo-sepolia")],
      agents: { "12": { owner: OWNER, has: true, fresh: true } } };
    expect(await setup(w)()).toMatchObject({ verified: true, reason: "human-verified", agentId: "12" });
    // a link that was later removed (record now empty) doesn't count
    expect((await setup({ ...w, texts: {} })()).reason).toBe("not-linked");
  });

  it("a failed history scan is inconclusive, not no-agent", async () => {
    expect(await setup({ failLogs: true })()).toMatchObject({ verified: "inconclusive", reason: "read-failed" });
  });

  it("not-registered and name-expired come first", async () => {
    expect((await setup({ expiry: null })()).reason).toBe("not-registered");
    expect((await setup({ expiry: NOW - 1n })()).reason).toBe("name-expired");
    expect((await setup({ owner: null })()).reason).toBe("not-registered");
  });

  it("no-agent when neither the owner nor the address record is a Self agent key", async () => {
    expect(await setup({})()).toMatchObject({ verified: false, reason: "no-agent", agentId: null });
  });

  it("not-linked: the agent exists but the name holds no ENSIP-25 record for it (opt-in)", async () => {
    const v = await setup({ agentKeys: ownKey, agents: goodAgent })();
    expect(v).toMatchObject({ verified: false, reason: "not-linked", agentId: "7", linkKey: selfAgentLinkKey(7) });
  });

  it("a link for the other network does not count", async () => {
    const v = await setup({ texts: linked(7, "celo-sepolia"), agentKeys: ownKey, agents: goodAgent })();
    expect(v.reason).toBe("not-linked");
  });

  it("owner-mismatch: a name pointing at someone else's proof", async () => {
    const v = await setup({ texts: linked(5), agents: { "5": { owner: OTHER, has: true, fresh: true } } })({ agentId: 5 });
    expect(v).toMatchObject({ verified: false, reason: "owner-mismatch", agentOwner: OTHER });
  });

  it("agent-not-found: a deregistered (burned) agent", async () => {
    expect((await setup({ texts: linked(8) })({ agentId: 8 })).reason).toBe("agent-not-found");
  });

  it("no-human-proof and proof-expired", async () => {
    expect((await setup({ texts: linked(7), agentKeys: ownKey, agents: { "7": { owner: OWNER, has: false, fresh: false } } })()).reason).toBe("no-human-proof");
    expect((await setup({ texts: linked(7), agentKeys: ownKey, agents: { "7": { owner: OWNER, has: true, fresh: false } } })()).reason).toBe("proof-expired");
  });

  it("a failed Celo read is inconclusive, never false", async () => {
    const v = await setup({ texts: linked(7), failCelo: true })();
    expect(v).toMatchObject({ verified: "inconclusive", reason: "read-failed" });
    expect(v.detail).toContain("429");
  });
});
