import { describe, expect, it } from "vitest";
import { agentRegistrationKey, agentRegistrationTexts, decodeErc7930Address, decodeContenthash, dnsEncode, encodeContenthash, ERC8004_IDENTITY_REGISTRY, erc7930Address, evmCoinType, labelLength, normalizeAsiName, secondLevelLabel } from "../src/index.js";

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

describe("ENSIP-25 agent registration", () => {
  const SPEC_REGISTRY = "0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432";
  const SPEC_KEY = `agent-registration[${SPEC_REGISTRY}][167]`;
  it("encodes the spec's ERC-7930 example", () => {
    expect(erc7930Address(1, ERC8004_IDENTITY_REGISTRY)).toBe(SPEC_REGISTRY);
    expect(erc7930Address(1, "0x8004a169fb4a3325136eb29fa0ceb6d2e539a432")).toBe(SPEC_REGISTRY);
  });
  it("builds the spec's example key (default registry = ERC-8004 on Ethereum)", () => {
    expect(agentRegistrationKey({ agentId: 167 })).toBe(SPEC_KEY);
    expect(agentRegistrationKey({ agentId: "167", registry: ERC8004_IDENTITY_REGISTRY, chainId: 1 })).toBe(SPEC_KEY);
    expect(agentRegistrationKey({ agentId: 167n, registry: SPEC_REGISTRY })).toBe(SPEC_KEY);
    expect(agentRegistrationKey({ agentId: 167, registry: SPEC_REGISTRY.toUpperCase().replace("0X", "0x") as `0x${string}` })).toBe(SPEC_KEY);
  });
  it("encodes multi-byte chain ids (Base 8453 = 0x2105)", () => {
    const hex = erc7930Address(8453, ERC8004_IDENTITY_REGISTRY);
    expect(hex).toBe("0x00010000022105148004a169fb4a3325136eb29fa0ceb6d2e539a432");
    expect(decodeErc7930Address(hex)).toEqual({ chainId: 8453n, address: ERC8004_IDENTITY_REGISTRY });
  });
  it("rejects bad input", () => {
    expect(() => agentRegistrationKey({ agentId: "" })).toThrow(/empty/);
    expect(() => agentRegistrationKey({ agentId: "1]" })).toThrow(/\[ or \]/);
    expect(() => agentRegistrationKey({ agentId: 1, registry: SPEC_REGISTRY, chainId: 8453 })).toThrow(/does not match/);
    expect(() => decodeErc7930Address("0x0001000001010a1234")).toThrow(/20-byte/);
    expect(() => erc7930Address(0, ERC8004_IDENTITY_REGISTRY)).toThrow();
  });
  it("writes '1' to attest and '' to withdraw", () => {
    expect(agentRegistrationTexts([{ agentId: 167 }, { agentId: 5, chainId: 8453, remove: true }])).toEqual({
      [SPEC_KEY]: "1",
      "agent-registration[0x00010000022105148004a169fb4a3325136eb29fa0ceb6d2e539a432][5]": "",
    });
  });
});
