import { encodeFunctionData, encodePacked, getAddress, pad, parseAbi, size, type Hex, type PublicClient } from "viem";
import { ASI_CONTRACTS as C, ASI_TOKENS } from "@asi-names/sdk";
import { describe, expect, it } from "vitest";
import type { KvLike, StoredLog } from "../src/logIndex.js";
import { SAFE, buildTreasury, ethOut, treasuryOrSnapshot, treasurySource } from "../src/treasury.js";

const abi = parseAbi([
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)",
  "function multiSend(bytes transactions) payable",
]);
const A = getAddress("0x0104c88Ea4f55c26df89F5cd3eC62F3C8288D69b"), B = getAddress(pad("0xb0b", { size: 20 })), ZERO = pad("0x0", { size: 20 });
const exec = (to: Hex, value: bigint, data: Hex = "0x", op = 0) => encodeFunctionData({ abi, functionName: "execTransaction", args: [to, value, data, op, 0n, 0n, 0n, ZERO, ZERO, "0x"] });
const inner = (to: Hex, value: bigint, data: Hex = "0x") => encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [0, to, value, BigInt(size(data)), data]).slice(2);
const batch = (...x: string[]) => exec(B, 0n, encodeFunctionData({ abi, functionName: "multiSend", args: [`0x${x.join("")}`] }), 1);

describe("ETH leaving the Safe", () => {
  it("reads a plain payment and a contract call", () => {
    expect(ethOut(SAFE, exec(A, 5n))).toEqual([{ to: A, value: 5n }]);
    expect(ethOut(SAFE, exec(A, 0n, "0x1234"))).toEqual([]);
  });
  it("reads each payment in a batch, skipping calls without ETH", () => {
    expect(ethOut(SAFE, batch(inner(A, 1n), inner(B, 0n, "0xdeadbeef"), inner(B, 2n, "0x01")))).toEqual([{ to: A, value: 1n }, { to: B, value: 2n }]);
  });
  it("says so when it can't read the transaction", () => {
    expect(ethOut(B, exec(A, 5n))).toBeNull();
    expect(ethOut(SAFE, "0x12345678")).toBeNull();
    expect(ethOut(SAFE, batch(inner(A, 1n).slice(0, 60)))).toBeNull();
  });
});

const H = (n: number) => pad(`0x${n.toString(16)}`, { size: 32 }), L = H(99);
const log = (address: string, eventName: string, args: object, tx: number, logIndex: number) => ({ address, eventName, args, transactionHash: H(tx), blockNumber: 26_600_000n, logIndex });
function client(main: object[], tokensIn: object[] = [], tokensOut: object[] = [], input: Hex = exec(A, 0n)) {
  return {
    getLogs: async (q: { args?: { to?: string } }) => (!q.args ? main : q.args.to ? tokensIn : tokensOut),
    getTransaction: async () => ({ to: SAFE, input }),
    getBlock: async () => ({ timestamp: 1_800_000_000n }),
  } as unknown as PublicClient;
}
const zero = { ETH: "0", USDC: "0", USDT: "0" };
const live = (inSafe: object = {}) => ({ safe: { address: SAFE, threshold: 2, owners: [] }, ethUsd: 1500, waiting: zero, inSafe: { ...zero, ...inSafe } });
const run = async (c: PublicClient, inSafe = {}) => buildTreasury(await treasurySource(c).tail(1n, 2n), live(inSafe), 1);

describe("sales", () => {
  it("counts base + premium in ETH, and the token when one was used", async () => {
    const t = await run(client([
      log(C.controller, "NameRegistered", { label: "a", labelhash: L, baseCost: 3n, premium: 4n }, 1, 0),
      log(C.controller, "NameRegistered", { label: "b", labelhash: L, baseCost: 3_000_000n, premium: 0n }, 2, 1),
      log(C.controller, "PaidWithToken", { labelhash: L, token: ASI_TOKENS.USDC, amount: 3_000_000n }, 2, 2),
      log(C.wrappedRegistrar, "WrappedRenewed", { label: "c", labelhash: L, cost: 5n, token: ZERO }, 3, 3),
      log(C.wrappedRegistrar, "WrappedRenewed", { label: "d", labelhash: L, cost: 6n, token: ASI_TOKENS.USDT }, 4, 4),
    ]));
    expect(t.sales.map((s) => [s.name, s.kind, s.asset, s.amount])).toEqual([
      ["d.asi", "renew", "USDT", "6"], ["c.asi", "renew", "ETH", "5"], ["b.asi", "register", "USDC", "3000000"], ["a.asi", "register", "ETH", "7"],
    ]);
  });
  it("refuses a token it doesn't know instead of guessing", async () => {
    await expect(run(client([
      log(C.controller, "NameRegistered", { label: "b", labelhash: L, baseCost: 3n, premium: 0n }, 2, 1),
      log(C.controller, "PaidWithToken", { labelhash: L, token: B, amount: 3n }, 2, 2),
    ]))).rejects.toThrow("unknown token");
  });
});

describe("the Safe", () => {
  const transfer = (token: string, from: string, to: string, value: bigint, i: number) => log(token, "Transfer", { from, to, value }, i, i);
  it("separates withdrawals, deposits and payments, and reconciles", async () => {
    const t = await run(client(
      [log(SAFE, "SafeReceived", { sender: C.controller, value: 10n }, 1, 1), log(SAFE, "SafeReceived", { sender: A, value: 2n }, 2, 2), log(SAFE, "ExecutionSuccess", {}, 3, 3)],
      [transfer(ASI_TOKENS.USDC, C.wrappedRegistrar, SAFE, 50n, 4)],
      [transfer(ASI_TOKENS.USDC, SAFE, B, 20n, 5), transfer(ASI_TOKENS.USDT, SAFE, B, 0n, 6)], // 0 = poisoning spam
      batch(inner(A, 4n), inner(B, 1n)),
    ), { ETH: "7", USDC: "30" });
    expect(t.withdrawals.map((w) => [w.asset, w.amount])).toEqual([["USDC", "50"], ["ETH", "10"]]);
    expect(t.deposits.map((d) => [d.from, d.amount])).toEqual([[A, "2"]]);
    expect(t.payments.map((p) => [p.to, p.asset, p.amount])).toEqual([[B, "USDC", "20"], [B, "ETH", "1"], [A, "ETH", "4"]]);
    expect(t.unexplained).toEqual(zero);
  });
  it("treats change from a registration paid by the Safe as change, not a withdrawal", async () => {
    const t = await run(client([log(SAFE, "SafeReceived", { sender: C.controller, value: 1n }, 1, 1), log(SAFE, "ExecutionSuccess", {}, 1, 2)], [], [], exec(C.controller, 5n)));
    expect(t.withdrawals).toEqual([]);
    expect(t.deposits).toHaveLength(1);
  });
  it("reports money it can't explain", async () => {
    expect((await run(client([]), { ETH: "9" })).unexplained.ETH).toBe("9");
  });
});

it("serves the saved copy, marked stale, when Ethereum can't be read", async () => {
  const down = { getBlockNumber: async () => { throw new Error("429"); }, multicall: async () => { throw new Error("429"); } } as unknown as PublicClient;
  const saved = buildTreasury([] as StoredLog[], live(), 5);
  const kv = { get: async (k: string) => (k.includes("snapshot") ? saved : null), put: async () => {} } as KvLike;
  expect(await treasuryOrSnapshot(down, kv)).toEqual({ ...saved, stale: true });
  await expect(treasuryOrSnapshot(down, undefined)).rejects.toThrow("429");
});
