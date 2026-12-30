// MCP end-to-end on an anvil mainnet fork, driven through a real MCP client.
//   FORK=1 npx vitest run test/e2e.fork.test.ts
import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTestClient, encodeAbiParameters, http, keccak256, parseEther, publicActions, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { ASI_CONTRACTS } from "@asi-names/sdk";
import { createServer } from "../src/server.js";

const PORT = 8547;
const RPC = `http://127.0.0.1:${PORT}`;
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const DEPLOYER = "0x5f11a48230f7CdaB91A2361576239091E4b1165b";
const user = privateKeyToAccount(generatePrivateKey());
const chain = { ...mainnet, rpcUrls: { default: { http: [RPC] } } };
const anvil = createTestClient({ chain, mode: "anvil", transport: http(RPC) }).extend(publicActions);
let proc: ChildProcess;
let mcp: Client;

async function call(name: string, args: Record<string, unknown>) {
  const r = (await mcp.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  return { error: !!r.isError, data: JSON.parse(r.content[0]!.text) };
}

type Tx = { from: string; to: Hex; data: Hex; value: Hex; nonce: Hex; gas: Hex; maxFeePerGas: Hex; maxPriorityFeePerGas: Hex; chainId: Hex };
/** What PayBox does: sign the `transaction` unchanged. */
const sign = (t: Tx) =>
  user.signTransaction({
    type: "eip1559", chainId: Number(t.chainId), to: t.to, data: t.data, value: BigInt(t.value), nonce: Number(t.nonce),
    gas: BigInt(t.gas), maxFeePerGas: BigInt(t.maxFeePerGas), maxPriorityFeePerGas: BigInt(t.maxPriorityFeePerGas),
  });

async function runSteps(steps: { transaction: Tx; description: string }[]) {
  for (const s of steps) {
    const sent = await call("send_transaction", { signed_transaction: await sign(s.transaction) });
    expect(sent.error, JSON.stringify(sent.data)).toBe(false);
    expect(sent.data.status, s.description).toBe("success");
  }
}

describe.runIf(process.env.FORK)("MCP e2e on a mainnet fork", () => {
  beforeAll(async () => {
    proc = spawn("anvil", ["--fork-url", process.env.RPC_URL ?? "https://ethereum-rpc.publicnode.com", "--port", String(PORT), "--silent"]);
    for (let i = 0; i < 60; i++) {
      try { await anvil.getBlockNumber(); break; } catch { await new Promise((r) => setTimeout(r, 1000)); }
    }
    await anvil.setBalance({ address: user.address, value: parseEther("5") });
    const slot = keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [user.address, 9n]));
    await anvil.setStorageAt({ address: USDC, index: slot, value: `0x${(1_000_000_000n).toString(16).padStart(64, "0")}` });
    // Public RPCs refuse old eth_getLogs. The test wallet is new, so "no logs up to the fork block" is
    // the true history for it; everything it does here is read live from the fork.
    const forkBlock = String(await anvil.getBlockNumber());
    const LOG_INDEX = { get: async () => ({ v: 1, to: forkBlock, logs: [] }), put: async () => {} };
    const server = createServer({ RPC_URL: RPC, LOG_INDEX });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    mcp = new Client({ name: "e2e", version: "0" });
    await mcp.connect(b);
  }, 120_000);
  afterAll(() => proc?.kill());

  it("lists the tools", async () => {
    const t = await mcp.listTools();
    expect(t.tools.map((x) => x.name).sort()).toEqual([
      "check_name", "deploy_site", "list_human_names", "list_names", "pay_site", "prepare_register_complete", "prepare_registration", "prepare_renew", "prepare_set_primary_name", "prepare_set_records", "prepare_wrap", "resolve", "reverse_lookup", "send_transaction", "site_status", "verify_agent", "verify_human",
    ]);
  });

  it("check_name: reserved, available, priced; refuses other TLDs", async () => {
    const apple = await call("check_name", { name: "apple" });
    expect(apple.data.status).toBe("reserved");
    const free = await call("check_name", { name: "mcp-e2e-one.asi" });
    expect(free.data).toMatchObject({ available: true, status: "available", price: { USDC: "3.00" } });
    const eth = await call("check_name", { name: "vitalik.eth" });
    expect(eth.error).toBe(true);
    expect(eth.data.error).toMatch(/not a \.asi name/);
    const base = await call("check_name", { name: "jesse.base.eth" });
    expect(base.error).toBe(true);
  });

  it("registers with ETH via commit -> wait -> register, signing only what the server returns", async () => {
    const args = { name: "mcp-e2e-one", wallet: user.address, years: 1, records: { solana: "AdjY2vkmKAQjK6Ddm68ZTf5wrSfrvBuYXjFBxx1gjwn1", texts: { url: "https://example.com" }, contenthash: "ipfs://QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4" } };
    const step1 = await call("prepare_registration", args);
    expect(step1.error, JSON.stringify(step1.data)).toBe(false);
    expect(step1.data.verify).toMatch(/no checksum/);
    await runSteps(step1.data.steps);

    const early = await call("prepare_register_complete", { ...args, secret: step1.data.secret });
    expect(early.error).toBe(true);
    expect(early.data.error).toMatch(/wait/);

    await anvil.increaseTime({ seconds: 70 });
    await anvil.mine({ blocks: 1 });
    const wrongSecret = await call("prepare_register_complete", { ...args, secret: `0x${"11".repeat(32)}` });
    expect(wrongSecret.data.error).toMatch(/No commit found/);

    const step2 = await call("prepare_register_complete", { ...args, secret: step1.data.secret });
    expect(step2.error, JSON.stringify(step2.data)).toBe(false);
    await runSteps(step2.data.steps);

    const r = await call("resolve", { name: "mcp-e2e-one.asi", chain_ids: [8453, 42161] });
    expect(r.data).toMatchObject({
      registered: true, wrapped: false, owner: user.address,
      addresses_by_chain_id: { "1": user.address, "8453": user.address, "42161": user.address },
      text_records_untrusted: { url: "https://example.com" },
      solana_address: "AdjY2vkmKAQjK6Ddm68ZTf5wrSfrvBuYXjFBxx1gjwn1",
    });
    expect(r.data.website).toMatch(/^ipfs:\/\/bafy/);

    expect(step2.data.steps.map((s: { to: string }) => s.to)).toEqual([ASI_CONTRACTS.controller]);
    expect(step2.data.next).toMatch(/prepare_wrap/);
    const wrap = await call("prepare_wrap", { name: "mcp-e2e-one", wallet: user.address });
    await runSteps(wrap.data.steps);
    expect((await call("resolve", { name: "mcp-e2e-one" })).data.wrapped).toBe(true);
  }, 180_000);

  it("registers with USDC (approve + register on the controller)", async () => {
    const args = { name: "mcp-e2e-usdc", wallet: user.address, payment: "USDC" };
    const s1 = await call("prepare_registration", args);
    await runSteps(s1.data.steps);
    await anvil.increaseTime({ seconds: 70 });
    await anvil.mine({ blocks: 1 });
    const s2 = await call("prepare_register_complete", { ...args, secret: s1.data.secret });
    expect(s2.data.steps.map((s: { to: string }) => s.to)).toEqual([USDC, ASI_CONTRACTS.controller]);
    await runSteps(s2.data.steps);
    expect((await call("check_name", { name: "mcp-e2e-usdc" })).data.owner).toBe(user.address);
  }, 180_000);

  it("sets records, primary name, lists names and renews", async () => {
    const bad = await call("prepare_set_records", { name: "mcp-e2e-one", wallet: user.address, records: { solana: "0x000000000000000000000000000000000000bEEF" } });
    expect(bad.error).toBe(true); // an EVM address is not a Solana key
    const rec = await call("prepare_set_records", { name: "mcp-e2e-one", wallet: user.address, records: { texts: { description: "agent" }, chain_addresses: { "8453": "0x000000000000000000000000000000000000bEEF" }, solana: "11111111111111111111111111111112" } });
    expect(rec.data.verify).toMatch(/no checksum/);
    await runSteps(rec.data.steps);
    const r = await call("resolve", { name: "mcp-e2e-one", chain_ids: [8453] });
    expect(r.data.addresses_by_chain_id["8453"]).toBe("0x000000000000000000000000000000000000bEEF");
    expect(r.data.text_records_untrusted.description).toBe("agent");
    expect(r.data.solana_address).toBe("11111111111111111111111111111112");

    const prim = await call("prepare_set_primary_name", { name: "mcp-e2e-one", wallet: user.address });
    await runSteps(prim.data.steps);
    expect((await call("reverse_lookup", { address: user.address, chain_id: 42161 })).data.primary_name).toBe("mcp-e2e-one.asi");

    const list = await call("list_names", { address: user.address });
    expect(list.data.names.map((n: { name: string }) => n.name)).toEqual(["mcp-e2e-one.asi", "mcp-e2e-usdc.asi"]);
    expect(list.data.primary_name).toBe("mcp-e2e-one.asi");

    const before = (await call("check_name", { name: "mcp-e2e-one" })).data.expires;
    const renew = await call("prepare_renew", { name: "mcp-e2e-one", wallet: user.address, years: 1 });
    await runSteps(renew.data.steps);
    const after = (await call("check_name", { name: "mcp-e2e-one" })).data.expires;
    expect(Date.parse(after) - Date.parse(before)).toBe(365 * 86400 * 1000);
  }, 180_000);

  it("ENSIP-25: attests an ERC-8004 agent, verify_agent confirms, remove withdraws", async () => {
    const KEY = "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]";
    expect((await call("verify_agent", { name: "mcp-e2e-one", agent_id: "167" })).data.verified).toBe(false);
    const rec = await call("prepare_set_records", { name: "mcp-e2e-one", wallet: user.address, records: { agent_registrations: [{ agent_id: "167" }] } });
    expect(rec.error, JSON.stringify(rec.data)).toBe(false);
    expect(rec.data.records.texts).toEqual({ [KEY]: "1" });
    await runSteps(rec.data.steps);
    const v = await call("verify_agent", { name: "mcp-e2e-one.asi", agent_id: "167" });
    expect(v.data).toMatchObject({ name: "mcp-e2e-one.asi", verified: true, record_key: KEY, owner: user.address });
    expect((await call("verify_agent", { name: "mcp-e2e-one", agent_id: "167", chain_id: 8453 })).data.verified).toBe(false);
    expect((await call("resolve", { name: "mcp-e2e-one", text_keys: [KEY] })).data.text_records_untrusted[KEY]).toBe("1");
    expect((await call("verify_agent", { name: "mcp-e2e-one", agent_id: "1]" })).error).toBe(true);
    const rm = await call("prepare_set_records", { name: "mcp-e2e-one", wallet: user.address, records: { agent_registrations: [{ agent_id: "167", remove: true }] } });
    await runSteps(rm.data.steps);
    expect((await call("verify_agent", { name: "mcp-e2e-one", agent_id: "167" })).data.verified).toBe(false);
  }, 120_000);

  it("refuses writes by a wallet that does not control the name", async () => {
    const other = privateKeyToAccount(generatePrivateKey()).address;
    const r = await call("prepare_set_records", { name: "mcp-e2e-one", wallet: other, records: { texts: { url: "x" } } });
    expect(r.error).toBe(true);
    expect(r.data.error).toMatch(/controlled by/);
  });

  it("send_transaction refuses anything that is not a .asi transaction", async () => {
    const raw = await user.signTransaction({ type: "eip1559", chainId: 1, to: "0x000000000000000000000000000000000000dEaD", value: 1n, nonce: 0, gas: 21000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n });
    expect((await call("send_transaction", { signed_transaction: raw })).data.error).toMatch(/only broadcasts its own/);
  });

  it("send_transaction refuses a registration through the wrapped registrar, but relays renewals", async () => {
    const raw = await user.signTransaction({ type: "eip1559", chainId: 1, to: ASI_CONTRACTS.wrappedRegistrar, data: `0x${"ab".repeat(68)}`, value: 1n, nonce: 0, gas: 21000n, maxFeePerGas: 1n, maxPriorityFeePerGas: 1n });
    expect((await call("send_transaction", { signed_transaction: raw })).data.error).toMatch(/prepare_registration/);
    const renew = await call("prepare_renew", { name: "mcp-e2e-usdc", wallet: user.address, years: 1, payment: "USDC" });
    expect(renew.data.steps.map((s: { to: string }) => s.to)).toEqual([USDC, ASI_CONTRACTS.wrappedRegistrar]);
    await runSteps(renew.data.steps);
  }, 60_000);

  it("a DNSSEC-claimed name without a resolver gets a setResolver step first", async () => {
    // x402fi.asi was claimed via DNSSEC with no resolver, then wrapped with the PublicResolver on
    // mainnet (2026-11-28). Clear its resolver on the fork to recreate the claimed state.
    const { encodeFunctionData, parseAbi } = await import("viem");
    const { namehash } = await import("viem/ens");
    await anvil.impersonateAccount({ address: DEPLOYER });
    await anvil.setBalance({ address: DEPLOYER, value: parseEther("1") });
    const clear = await anvil.sendUnsignedTransaction({ from: DEPLOYER, to: "0xDbD333d657a56fA884Df3661B14460C8d9165b5E",
      data: encodeFunctionData({ abi: parseAbi(["function setResolver(bytes32 node, address resolver)"]), functionName: "setResolver",
        args: [namehash("x402fi.asi"), "0x0000000000000000000000000000000000000000"] }) });
    expect((await anvil.waitForTransactionReceipt({ hash: clear })).status).toBe("success");

    const rec = await call("prepare_set_records", { name: "x402fi.asi", wallet: DEPLOYER, records: { texts: { url: "https://x402fi.dev" } } });
    expect(rec.error, JSON.stringify(rec.data)).toBe(false);
    expect(rec.data.steps.length).toBe(2);
    expect(rec.data.steps[0].description).toMatch(/PublicResolver/);
    await anvil.impersonateAccount({ address: DEPLOYER });
    await anvil.setBalance({ address: DEPLOYER, value: parseEther("1") });
    for (const s of rec.data.steps) {
      const h = await anvil.sendUnsignedTransaction({ from: DEPLOYER, to: s.to, data: s.data });
      expect((await anvil.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    }
    expect((await call("resolve", { name: "x402fi" })).data.text_records_untrusted.url).toBe("https://x402fi.dev");
  }, 60_000);

  it("prepare_wrap: wraps an unwrapped name; the relay accepts only the approval to the NameWrapper", async () => {
    const { encodeFunctionData, parseAbi, toBytes } = await import("viem");
    // mcp-e2e-usdc was registered above and never wrapped
    const list = await call("list_names", { address: user.address });
    expect(list.data.names.find((n: { name: string }) => n.name === "mcp-e2e-usdc.asi").wrapped).toBe(false);
    expect(list.data.note).toMatch(/mcp-e2e-usdc\.asi is unwrapped.*prepare_wrap/);

    expect((await call("prepare_wrap", { name: "mcp-e2e-usdc", wallet: DEPLOYER })).error).toBe(true);
    const wrap = await call("prepare_wrap", { name: "mcp-e2e-usdc.asi", wallet: user.address });
    expect(wrap.error, JSON.stringify(wrap.data)).toBe(false);
    expect(wrap.data.steps.length).toBe(2);

    // an approval of the same token to anyone else is not relayed
    const approve = wrap.data.steps[0].transaction as Tx;
    const evil = { ...approve, data: encodeFunctionData({ abi: parseAbi(["function approve(address to, uint256 id)"]), functionName: "approve",
      args: [DEPLOYER, BigInt(keccak256(toBytes("mcp-e2e-usdc")))] }) };
    expect((await call("send_transaction", { signed_transaction: await sign(evil) })).error).toBe(true);

    await runSteps(wrap.data.steps);
    expect((await call("resolve", { name: "mcp-e2e-usdc" })).data.wrapped).toBe(true);
    expect((await call("prepare_wrap", { name: "mcp-e2e-usdc", wallet: user.address })).data.error).toMatch(/already wrapped/);
  }, 120_000);
});
