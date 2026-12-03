// Read-only checks against the live mainnet contracts.
import { describe, expect, it } from "vitest";
import { createAsiClient } from "../src/index.js";

const asi = createAsiClient({ rpcUrl: process.env.RPC_URL });

describe.runIf(process.env.LIVE)("live mainnet", () => {
  it("reserved brands are unavailable, fresh names are available", async () => {
    expect(await asi.isAvailable("apple")).toBe(false);
    expect(await asi.isAvailable("zz-sdk-live-check-7731")).toBe(true);
  });
  it("prices match the tiers in USDC", async () => {
    expect((await asi.getPrice("abcd", { token: "USDC" })).total).toBe(3_000_000n);
    expect((await asi.getPrice("abc", { token: "USDC" })).total).toBe(25_000_000n);
    expect((await asi.getPrice("ab", { token: "USDC" })).total).toBe(100_000_000n);
    expect((await asi.getPrice("a", { token: "USDC" })).total).toBe(300_000_000n);
  });
  it("x402fi.asi (claimed by DNSSEC, wrapped since) is owned by the deployer and is its primary name", async () => {
    const o = await asi.getOwner("x402fi.asi");
    expect(o).toEqual({ owner: "0x5f11a48230f7CdaB91A2361576239091E4b1165b", wrapped: true });
    expect(await asi.getExpiry("x402fi")).toBe(1832629247n);
    expect(await asi.getAddress("x402fi.asi")).toBe("0x5f11a48230f7CdaB91A2361576239091E4b1165b");
    expect(await asi.getName("0x5f11a48230f7CdaB91A2361576239091E4b1165b")).toBe("x402fi.asi");
  });
  it("test.asi (registered by a Privy agent) resolves its Solana record", async () => {
    expect(await asi.getSolanaAddress("test.asi")).toBe("AdjY2vkmKAQjK6Ddm68ZTf5wrSfrvBuYXjFBxx1gjwn1");
    expect(await asi.getSolanaAddress("x402fi.asi")).toBeNull();
  });
  it("unset records come back null, not errors", async () => {
    expect(await asi.getAddress("zz-sdk-live-check-7731.asi")).toBeNull();
    expect(await asi.getName("0x209693Bc6afc0C5328bA36FaF03C514EF312287C")).toBeNull();
  });
  it("proof of human: test.asi has no Self agent on Celo mainnet; Self's demo agent 5 (Sepolia) is not linked to it", async () => {
    const main = await asi.getHumanProof("test.asi");
    expect(main).toMatchObject({ verified: false, reason: "no-agent", owner: "0x924F200B13B25Eef95022a8903CB428cF6371124" });
    const demo = await asi.getHumanProof("test.asi", { network: "celo-sepolia", agentId: 5 });
    expect(demo).toMatchObject({ verified: false, reason: "not-linked", agentId: "5" });
    expect((await asi.getHumanProof("zz-sdk-live-check-7731.asi")).reason).toBe("not-registered");
  });
});
