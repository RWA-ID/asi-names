// Full flow on an anvil mainnet fork: Safe batch 01, then register -> resolve -> primary name.
//   FORK=1 npx vitest run test/fork.test.ts
import { spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicClient, createTestClient, createWalletClient, encodeFunctionData, http, parseAbi, parseEther, publicActions, type PublicClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { agentRegistrationTexts, ASI_CONTRACTS, createAsiClient, namehash, registerName, selfAgentLinkTexts } from "../src/index.js";

const PORT = 8546;
const RPC = `http://127.0.0.1:${PORT}`;
const SAFE = "0x589198Af132Aa196866478677535EE2F343a945C" as const;
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" as const;
// Fresh key: anvil's public default accounts carry EIP-7702 delegations on mainnet.
const user = privateKeyToAccount(generatePrivateKey());
const SWEPT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" as const;

let anvil: ChildProcess;
const chain = { ...mainnet, rpcUrls: { default: { http: [RPC] } } };
const test = createTestClient({ chain, mode: "anvil", transport: http(RPC) }).extend(publicActions);
const pub = createPublicClient({ chain, transport: http(RPC) }) as PublicClient;
const wallet = createWalletClient({ chain, account: user, transport: http(RPC) });
const asi = createAsiClient({ publicClient: pub });

describe.runIf(process.env.FORK)("fork e2e", () => {
  beforeAll(async () => {
    anvil = spawn("anvil", ["--fork-url", process.env.RPC_URL ?? "https://ethereum-rpc.publicnode.com", "--port", String(PORT), "--silent"]);
    for (let i = 0; i < 60; i++) {
      try { await pub.getBlockNumber(); break; } catch { await new Promise((r) => setTimeout(r, 1000)); }
    }
    // Safe batch 01 (pending on mainnet): wrapped registrar as NameWrapper controller + card art
    await test.impersonateAccount({ address: SAFE });
    await test.setBalance({ address: SAFE, value: parseEther("1") });
    const nw = parseAbi(["function setController(address,bool)", "function setMetadataService(address)"]);
    for (const data of [
      encodeFunctionData({ abi: nw, functionName: "setController", args: [ASI_CONTRACTS.wrappedRegistrar, true] }),
      encodeFunctionData({ abi: nw, functionName: "setMetadataService", args: [ASI_CONTRACTS.metadataService] }),
    ]) {
      const h = await test.sendUnsignedTransaction({ from: SAFE, to: ASI_CONTRACTS.nameWrapper, data });
      expect((await test.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    }
    await test.setBalance({ address: user.address, value: parseEther("10") });
  }, 120_000);

  afterAll(() => anvil?.kill());

  const fastForward = async (p: { step: string }) => {
    if (p.step === "waiting") { await test.increaseTime({ seconds: 70 }); await test.mine({ blocks: 1 }); }
  };

  it("registers a wrapped name with ETH, with records, and resolves it on every chain", async () => {
    const r = await registerName(asi, wallet, {
      name: "sdk-e2e-agent",
      years: 1,
      records: {
        address: user.address,
        chainAddresses: { 8453: "0x000000000000000000000000000000000000bEEF" },
        solana: "AdjY2vkmKAQjK6Ddm68ZTf5wrSfrvBuYXjFBxx1gjwn1",
        texts: { description: "e2e", url: "https://example.com" },
        contenthash: "ipfs://QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4",
      },
    }, fastForward);
    expect(r).toMatchObject({ wrapped: true });
    expect(r.wrapError).toBeUndefined();
    expect(r.hashes.length).toBe(4); // commit, register, approve, wrap

    expect(await asi.getOwner("sdk-e2e-agent.asi")).toEqual({ owner: user.address, wrapped: true });
    expect(await asi.getAddress("sdk-e2e-agent.asi")).toBe(user.address);
    expect(await asi.getAddress("sdk-e2e-agent.asi", { chainId: 42161 })).toBe(user.address); // default record
    expect(await asi.getAddress("sdk-e2e-agent.asi", { chainId: 8453 })).toBe("0x000000000000000000000000000000000000bEEF");
    expect(await asi.getSolanaAddress("sdk-e2e-agent.asi")).toBe("AdjY2vkmKAQjK6Ddm68ZTf5wrSfrvBuYXjFBxx1gjwn1");
    expect(await asi.getText("sdk-e2e-agent.asi", "url")).toBe("https://example.com");
    expect(await asi.getText("sdk-e2e-agent.asi", "missing")).toBeNull();
    expect(await asi.getContenthash("sdk-e2e-agent.asi")).toMatch(/^ipfs:\/\/bafy/);
    expect(await asi.isAvailable("sdk-e2e-agent")).toBe(false);

    const uri = await pub.readContract({ address: ASI_CONTRACTS.nameWrapper, abi: parseAbi(["function uri(uint256) view returns (string)"]),
      functionName: "uri", args: [BigInt((await import("viem/ens")).namehash("sdk-e2e-agent.asi"))] });
    const meta = JSON.parse(Buffer.from(uri.split(",")[1]!, "base64").toString());
    expect(meta.name).toBe("sdk-e2e-agent.asi");
    expect(meta.image.startsWith("data:image/svg+xml;base64,")).toBe(true);
  }, 180_000);

  it("refuses before the commit when the owner cannot receive the wrapped token", async () => {
    expect(await asi.canReceiveWrapped(SWEPT)).toBe(false);
    expect(await asi.canReceiveWrapped(user.address)).toBe(true);
    expect(await asi.canReceiveWrapped(SAFE)).toBe(true); // Safe accepts ERC-1155
    await expect(registerName(asi, wallet, { name: "sdk-swept", owner: SWEPT }, fastForward)).rejects.toThrow(/does not accept ERC-1155/);
  }, 60_000);

  it("sets the primary name for every EVM chain", async () => {
    const tx = asi.prepareSetPrimaryName("sdk-e2e-agent.asi");
    const h = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value });
    expect((await pub.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    expect(await asi.getName(user.address)).toBe("sdk-e2e-agent.asi");
    expect(await asi.getName(user.address, { chainId: 42161 })).toBe("sdk-e2e-agent.asi");
  }, 60_000);

  it("ENSIP-25: attests an agent registration, verifies it, then withdraws it", async () => {
    const send = async (texts: Record<string, string>) => {
      const tx = asi.prepareSetRecords("sdk-e2e-agent.asi", { texts });
      const h = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value });
      expect((await pub.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    };
    expect((await asi.verifyAgentRegistration("sdk-e2e-agent.asi", { agentId: 167 })).verified).toBe(false);
    await send(agentRegistrationTexts([{ agentId: 167 }]));
    const v = await asi.verifyAgentRegistration("sdk-e2e-agent", { agentId: "167" });
    expect(v).toMatchObject({ name: "sdk-e2e-agent.asi", verified: true, value: "1", owner: user.address, wrapped: true });
    expect(v.key).toBe("agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]");
    expect((await asi.verifyAgentRegistration("sdk-e2e-agent.asi", { agentId: 168 })).verified).toBe(false);
    expect((await asi.verifyAgentRegistration("sdk-e2e-agent.asi", { agentId: 167, chainId: 8453 })).verified).toBe(false);
    await send(agentRegistrationTexts([{ agentId: 167, remove: true }]));
    expect((await asi.verifyAgentRegistration("sdk-e2e-agent.asi", { agentId: 167 })).verified).toBe(false);
  }, 60_000);

  it("registers with USDC (approve + register) and renews through the wrapper", async () => {
    // fund the user with USDC by impersonating a large holder is brittle; mint via storage instead
    const slot = (await import("viem")).keccak256((await import("viem")).encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [user.address, 9n]));
    await test.setStorageAt({ address: USDC, index: slot, value: ("0x" + (1_000_000_000n).toString(16).padStart(64, "0")) as `0x${string}` });
    const r = await registerName(asi, wallet, { name: "sdk-usdc", years: 1, token: "USDC", records: { address: user.address } }, fastForward);
    expect(r.hashes.length).toBe(5); // commit, approve, register, approve NameWrapper, wrap
    expect((await asi.getOwner("sdk-usdc")).owner).toBe(user.address);

    const before = await asi.getExpiry("sdk-usdc");
    for (const tx of await asi.prepareRenew({ name: "sdk-usdc", years: 1 })) {
      const h = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value });
      expect((await pub.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    }
    expect((await asi.getExpiry("sdk-usdc"))! - before!).toBe(365n * 86400n);
  }, 180_000);

  it("whoever sends the register tx, the name goes to the committed owner", async () => {
    const thief = privateKeyToAccount(generatePrivateKey());
    await test.setBalance({ address: thief.address, value: parseEther("1") });
    const thiefWallet = createWalletClient({ chain, account: thief, transport: http(RPC) });
    const p = { name: "sdk-frontrun", owner: user.address, records: { address: user.address } };
    const { tx, secret } = await asi.prepareCommit(p);
    await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value }) });
    await test.increaseTime({ seconds: 70 }); await test.mine({ blocks: 1 });

    const [reg] = await asi.prepareRegister({ ...p, secret });
    expect(reg!.to).toBe(ASI_CONTRACTS.controller);
    // same secret, different owner: not what was committed
    const [stolen] = await asi.prepareRegister({ ...p, owner: thief.address, secret });
    await expect(thiefWallet.sendTransaction({ to: stolen!.to, data: stolen!.data, value: stolen!.value })).rejects.toThrow();
    // the exact tx, sent first by someone else
    const h = await thiefWallet.sendTransaction({ to: reg!.to, data: reg!.data, value: reg!.value });
    expect((await pub.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    expect(await asi.getOwner("sdk-frontrun")).toEqual({ owner: user.address, wrapped: false });

    // nobody else can wrap it, even between the buyer's approval and wrap
    const [approve, wrap] = await asi.prepareWrap("sdk-frontrun", user.address);
    await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction({ to: approve!.to, data: approve!.data }) });
    await expect(thiefWallet.sendTransaction({ to: wrap!.to, data: wrap!.data })).rejects.toThrow();
    await pub.waitForTransactionReceipt({ hash: await wallet.sendTransaction({ to: wrap!.to, data: wrap!.data }) });
    const [owner, fuses] = await pub.readContract({ address: ASI_CONTRACTS.nameWrapper, abi: parseAbi(["function getData(uint256) view returns (address, uint32, uint64)"]), functionName: "getData", args: [BigInt(namehash("sdk-frontrun.asi"))] });
    expect(owner).toBe(user.address);
    expect(fuses & 0xffff).toBe(0);
  }, 120_000);

  it("registers for another owner, or with wrap: false, without wrapping; fuses only go to the wrap", async () => {
    const other = privateKeyToAccount(generatePrivateKey()).address;
    const r = await registerName(asi, wallet, { name: "sdk-gift", owner: other }, fastForward);
    expect(r).toMatchObject({ wrapped: false });
    expect(r.hashes.length).toBe(2);
    expect(await asi.getOwner("sdk-gift")).toEqual({ owner: other, wrapped: false });
    await expect(asi.prepareCommit({ name: "sdk-fuses", owner: user.address, fuses: 1 })).rejects.toThrow(/prepareWrap/);
    await expect(registerName(asi, wallet, { name: "sdk-fuses", owner: other, fuses: 1 }, fastForward)).rejects.toThrow(/Fuses/);
    const f = await registerName(asi, wallet, { name: "sdk-fuses", fuses: 1 }, fastForward);
    expect(f.wrapped).toBe(true);
    const [, fuses] = await pub.readContract({ address: ASI_CONTRACTS.nameWrapper, abi: parseAbi(["function getData(uint256) view returns (address, uint32, uint64)"]), functionName: "getData", args: [BigInt(namehash("sdk-fuses.asi"))] });
    expect(fuses & 0xffff).toBe(1);
  }, 180_000);

  it("wraps an unwrapped name (approve this token + wrapETH2LD) and points a resolver-less name at the PublicResolver", async () => {
    const { keccak256, toBytes } = await import("viem");
    const { namehash } = await import("viem/ens");
    const send = async (tx: { to: `0x${string}`; data: `0x${string}`; value: bigint }) => {
      const h = await wallet.sendTransaction(tx);
      expect((await pub.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    };
    // unwrap sdk-usdc back to a bare ERC-721 held by the user, then clear its resolver
    const nw = parseAbi(["function unwrapETH2LD(bytes32 labelhash, address registrant, address controller)"]);
    const reg = parseAbi(["function setResolver(bytes32 node, address resolver)", "function resolver(bytes32 node) view returns (address)"]);
    await send({ to: ASI_CONTRACTS.nameWrapper, value: 0n,
      data: encodeFunctionData({ abi: nw, functionName: "unwrapETH2LD", args: [keccak256(toBytes("sdk-usdc")), user.address, user.address] }) });
    await send({ to: ASI_CONTRACTS.registry, value: 0n,
      data: encodeFunctionData({ abi: reg, functionName: "setResolver", args: [namehash("sdk-usdc.asi"), "0x0000000000000000000000000000000000000000"] }) });
    expect(await asi.getOwner("sdk-usdc")).toEqual({ owner: user.address, wrapped: false });

    await expect(asi.prepareWrap("sdk-usdc", SWEPT)).rejects.toThrow(/held by/);
    await expect(asi.prepareWrap("never-registered-sdk-xyz", user.address)).rejects.toThrow(/not registered/);

    const txs = await asi.prepareWrap("sdk-usdc.asi", user.address);
    expect(txs.map((t) => t.to)).toEqual([ASI_CONTRACTS.baseRegistrar, ASI_CONTRACTS.nameWrapper]);
    for (const tx of txs) await send(tx);

    expect(await asi.getOwner("sdk-usdc")).toEqual({ owner: user.address, wrapped: true });
    expect(await pub.readContract({ address: ASI_CONTRACTS.registry, abi: reg, functionName: "resolver", args: [namehash("sdk-usdc.asi")] }))
      .toBe(ASI_CONTRACTS.publicResolver);
    expect(await asi.getAddress("sdk-usdc")).toBe(user.address); // records survive the round trip
    await expect(asi.prepareWrap("sdk-usdc", user.address)).rejects.toThrow(/already wrapped/);
  }, 120_000);

  it("proof of human: test.asi linked to Self's demo agent 5 (Celo Sepolia, read live) only counts once its owner holds the agent", async () => {
    // Fork only. test.asi's owner links it to agent 5, which belongs to Self's demo wallet.
    const NAME = "test.asi";
    const holder = (await asi.getOwner(NAME)).owner!;
    const SELF_DEMO = "0xa7f2b8a0ba50b099ee2ad16a91176bed96e103f7" as const;
    const STRANGER = "0x000000000000000000000000000000000000bEEF" as const;
    const node = namehash(NAME);
    const set = parseAbi(["function setText(bytes32,string,string)"]);
    const xfer = parseAbi(["function safeTransferFrom(address,address,uint256,uint256,bytes)"]);
    const send = async (from: `0x${string}`, to: `0x${string}`, data: `0x${string}`) => {
      await test.impersonateAccount({ address: from });
      await test.setBalance({ address: from, value: parseEther("1") });
      const h = await test.sendUnsignedTransaction({ from, to, data });
      expect((await test.waitForTransactionReceipt({ hash: h })).status).toBe("success");
    };
    const opts = { network: "celo-sepolia", agentId: 5 } as const;

    expect((await asi.getHumanProof(NAME, opts)).reason).toBe("not-linked");
    const [key, value] = Object.entries(selfAgentLinkTexts(5, "celo-sepolia"))[0]!;
    await send(holder, ASI_CONTRACTS.publicResolver, encodeFunctionData({ abi: set, functionName: "setText", args: [node, key, value] }));

    // Linked, but the agent is someone else's: a name can't borrow another person's proof.
    expect(await asi.getHumanProof(NAME, opts)).toMatchObject({ verified: false, reason: "owner-mismatch" });

    // The agent's owner holds the name: human-backed.
    const toDemo = encodeFunctionData({ abi: xfer, functionName: "safeTransferFrom", args: [holder, SELF_DEMO, BigInt(node), 1n, "0x"] });
    await send(holder, ASI_CONTRACTS.nameWrapper, toDemo);
    const v = await asi.getHumanProof(NAME, opts);
    expect(v).toMatchObject({ verified: true, reason: "human-verified", agentId: "5" });
    expect(v.proofExpiresAt! > BigInt(Math.floor(Date.now() / 1000))).toBe(true);

    // Sold on: the record stays, the soulbound proof doesn't move, so the badge drops.
    const toStranger = encodeFunctionData({ abi: xfer, functionName: "safeTransferFrom", args: [SELF_DEMO, STRANGER, BigInt(node), 1n, "0x"] });
    await send(SELF_DEMO, ASI_CONTRACTS.nameWrapper, toStranger);
    expect((await asi.getHumanProof(NAME, opts)).reason).toBe("owner-mismatch");
  }, 120_000);
});
