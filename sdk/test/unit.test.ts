import { describe, expect, it } from "vitest";
import { decodeContenthash, dnsEncode, encodeContenthash, evmCoinType, labelLength, normalizeAsiName, secondLevelLabel } from "../src/index.js";

describe("names", () => {
  it("normalizes and appends .asi", () => {
    expect(normalizeAsiName("Alice")).toBe("alice.asi");
    expect(normalizeAsiName("alice.asi")).toBe("alice.asi");
    expect(normalizeAsiName("Agent.Lab.ASI")).toBe("agent.lab.asi");
    expect(() => normalizeAsiName("bad..asi")).toThrow();
  });
  it("refuses other TLDs instead of rewriting them (payment-safety)", () => {
    expect(() => normalizeAsiName("vitalik.eth")).toThrow(/not a \.asi name/);
    expect(() => normalizeAsiName("jesse.base.eth")).toThrow(/not a \.asi name/);
    expect(() => normalizeAsiName("bob.com")).toThrow(/not a \.asi name/);
    expect(() => normalizeAsiName("asi")).toThrow(/top-level domain/);
    expect(() => normalizeAsiName("")).toThrow();
    expect(normalizeAsiName("vitalik.eth.asi")).toBe("vitalik.eth.asi"); // explicit full .asi name is fine
  });
  it("finds the second-level label", () => {
    expect(secondLevelLabel("agent.lab.asi")).toBe("lab");
    expect(secondLevelLabel("x")).toBe("x");
    expect(() => secondLevelLabel("x.eth")).toThrow();
  });
  it("dns-encodes", () => {
    expect(dnsEncode("x402fi.asi")).toBe("0x067834303266690361736900");
  });
  it("counts code points like the contract", () => {
    expect(labelLength("🤖🧠⚡")).toBe(3);
  });
  it("maps chain ids to ENSIP-11 coin types", () => {
    expect(evmCoinType(1)).toBe(60n);
    expect(evmCoinType(8453)).toBe(0x80002105n);
    expect(() => evmCoinType(0)).toThrow();
  });
});

describe("contenthash (EIP-1577)", () => {
  const hex = "0xe3010170122029f2d17be6139079dc48696d1f582a8530eb9805b561eda517e22a892c7e3f1f";
  it("encodes CIDv0 (upgrades to v1) and CIDv1 identically", () => {
    expect(encodeContenthash("ipfs://QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4")).toBe(hex);
    expect(encodeContenthash("ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4")).toBe(hex);
  });
  it("decodes to a base32 CIDv1 that re-encodes to the same bytes", () => {
    const uri = decodeContenthash(hex)!;
    expect(uri.startsWith("ipfs://bafy")).toBe(true);
    expect(encodeContenthash(uri)).toBe(hex);
  });
});
