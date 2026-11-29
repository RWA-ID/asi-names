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
  it("x402fi.asi (claimed by DNSSEC) is owned by the deployer, unwrapped", async () => {
    const o = await asi.getOwner("x402fi.asi");
    expect(o).toEqual({ owner: "0x5f11a48230f7CdaB91A2361576239091E4b1165b", wrapped: false });
    expect(await asi.getExpiry("x402fi")).toBe(1832629247n);
  });
  it("unset records come back null, not errors", async () => {
    expect(await asi.getAddress("x402fi.asi")).toBeNull();
    expect(await asi.getName("0x5f11a48230f7CdaB91A2361576239091E4b1165b")).toBeNull();
  });
});
