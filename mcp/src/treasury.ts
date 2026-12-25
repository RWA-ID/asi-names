import { decodeFunctionData, getAddress, parseAbi, parseAbiItem, type Address, type Hex, type PublicClient } from "viem";
import { ASI_CONTRACTS as C, ASI_TOKENS } from "@asi-names/sdk";

import { readLogs, type KvLike, type LogSource, type StoredLog } from "./logIndex.js";

/**
 * Every fee paid for a .asi name and every movement of the Safe that receives them, read from
 * Ethereum. Served as JSON at /treasury for asinames.xyz/treasury.
 */

export const SAFE: Address = "0x589198Af132Aa196866478677535EE2F343a945C";
const ETH_USD_FEED: Address = "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419";
const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
/** The Safe's first deposit is a few hundred blocks before the .asi contracts. */
const SAFE_START_BLOCK = 26_516_700n;
const WINDOW = 10_000n;

export type Asset = "ETH" | "USDC" | "USDT";
export const ASSETS: Asset[] = ["ETH", "USDC", "USDT"];
const TOKENS = [ASI_TOKENS.USDC, ASI_TOKENS.USDT] as Address[];
const assetOf = (token: string): Asset | null =>
  BigInt(token) === 0n ? "ETH" : token.toLowerCase() === ASI_TOKENS.USDC.toLowerCase() ? "USDC" : token.toLowerCase() === ASI_TOKENS.USDT.toLowerCase() ? "USDT" : null;

const events = parseAbi([
  "event NameRegistered(string label, bytes32 indexed labelhash, address indexed owner, uint256 baseCost, uint256 premium, uint256 expires, bytes32 referrer)",
  "event NameRenewed(string label, bytes32 indexed labelhash, uint256 cost, uint256 expires, bytes32 referrer)",
  "event PaidWithToken(bytes32 indexed labelhash, address indexed token, uint256 amount)",
  "event WrappedRenewed(string label, bytes32 indexed labelhash, uint256 cost, address token, uint256 expires)",
  "event SafeReceived(address indexed sender, uint256 value)",
  "event ExecutionSuccess(bytes32 indexed txHash, uint256 payment)",
]);
const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const safeAbi = parseAbi([
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)",
  "function multiSend(bytes transactions) payable",
]);

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const isRegistrar = (a: string) => same(a, C.controller) || same(a, C.wrappedRegistrar);

type EthOut = { to: Address; value: bigint };

/** The ETH a Safe transaction sends, including inside a MultiSend batch. Null: not readable. */
export function ethOut(txTo: string | null, input: Hex): EthOut[] | null {
  if (!txTo || !same(txTo, SAFE)) return null; // executed through another contract
  try {
    const call = decodeFunctionData({ abi: safeAbi, data: input });
    if (call.functionName !== "execTransaction") return null;
    const [to, value, data, operation] = call.args;
    if (operation === 0) return value > 0n ? [{ to, value }] : [];
    const batch = decodeFunctionData({ abi: safeAbi, data });
    if (batch.functionName !== "multiSend") return null;
    // Packed: operation (1) | to (20) | value (32) | data length (32) | data
    const hex = batch.args[0].slice(2);
    const out: EthOut[] = [];
    let i = 0;
    while (i < hex.length) {
      if (hex.length - i < 170) return null;
      const v = BigInt(`0x${hex.slice(i + 42, i + 106)}`);
      if (v > 0n) out.push({ to: getAddress(`0x${hex.slice(i + 2, i + 42)}`), value: v });
      i += 170 + Number(BigInt(`0x${hex.slice(i + 106, i + 170)}`)) * 2;
    }
    return i === hex.length ? out : null;
  } catch {
    return null;
  }
}

async function readRange(client: PublicClient, fromBlock: bigint, toBlock: bigint): Promise<StoredLog[]> {
  const [logs, tokensIn, tokensOut] = await Promise.all([
    client.getLogs({ address: [C.controller, C.wrappedRegistrar, SAFE], events, strict: true, fromBlock, toBlock }),
    // `event`, not `events`: viem drops `args` for a list, which would ask for every USDC transfer.
    client.getLogs({ address: TOKENS, event: transfer, args: { to: SAFE }, strict: true, fromBlock, toBlock }),
    client.getLogs({ address: TOKENS, event: transfer, args: { from: SAFE }, strict: true, fromBlock, toBlock }),
  ]);
  const ordered = [...logs].sort((x, y) => (x.blockNumber === y.blockNumber ? x.logIndex - y.logIndex : x.blockNumber < y.blockNumber ? -1 : 1));

  type Row = { b: bigint; i: number; tx: Hex; a: Record<string, string> };
  const rows: Row[] = [];
  const add = (l: { blockNumber: bigint; logIndex: number; transactionHash: Hex }, a: Record<string, string>) => {
    const row = { b: l.blockNumber, i: l.logIndex, tx: l.transactionHash, a };
    rows.push(row);
    return row;
  };
  /** Last sale per tx + labelhash: PaidWithToken follows it and says which token it was paid in. */
  const sales = new Map<string, Row>();
  /** Registrars the Safe itself paid in a tx: ETH coming back from them is change, not a withdrawal. */
  const paidRegistrar = new Set<string>();

  for (const l of ordered) {
    const from = l.address;
    if (l.eventName === "ExecutionSuccess" && same(from, SAFE)) {
      const tx = await client.getTransaction({ hash: l.transactionHash });
      const outs = ethOut(tx.to, tx.input);
      if (outs === null) add(l, { k: "opaque" });
      else if (outs.length) {
        add(l, { k: "out", outs: JSON.stringify(outs.map((o) => [o.to, String(o.value)])) });
        for (const o of outs) if (isRegistrar(o.to)) paidRegistrar.add(`${l.transactionHash}:${o.to.toLowerCase()}`);
      }
    } else if (l.eventName === "SafeReceived" && same(from, SAFE)) {
      if (l.args.value > 0n) add(l, { k: "in", from: l.args.sender, asset: "ETH", amount: String(l.args.value) });
    } else if (l.eventName === "NameRegistered" && same(from, C.controller)) {
      sales.set(`${l.transactionHash}:${l.args.labelhash}`, add(l, { k: "register", label: l.args.label, asset: "ETH", amount: String(l.args.baseCost + l.args.premium) }));
    } else if (l.eventName === "NameRenewed" && same(from, C.controller)) {
      sales.set(`${l.transactionHash}:${l.args.labelhash}`, add(l, { k: "renew", label: l.args.label, asset: "ETH", amount: String(l.args.cost) }));
    } else if (l.eventName === "PaidWithToken" && same(from, C.controller)) {
      const sale = sales.get(`${l.transactionHash}:${l.args.labelhash}`);
      const asset = assetOf(l.args.token);
      if (!sale || !asset) throw new Error(`payment in an unknown token: ${l.args.token} (${l.transactionHash})`);
      Object.assign(sale.a, { asset, amount: String(l.args.amount) });
    } else if (l.eventName === "WrappedRenewed" && same(from, C.wrappedRegistrar)) {
      const asset = assetOf(l.args.token);
      if (!asset) throw new Error(`payment in an unknown token: ${l.args.token} (${l.transactionHash})`);
      add(l, { k: "renew", label: l.args.label, asset, amount: String(l.args.cost) });
    }
  }
  for (const r of rows) if (r.a.k === "in" && paidRegistrar.has(`${r.tx}:${r.a.from!.toLowerCase()}`)) r.a.change = "1";
  // Zero-value transfers are address-poisoning spam: anyone can emit one "from" the Safe.
  for (const l of tokensIn) if (l.args.value > 0n) add(l, { k: "in", from: l.args.from, asset: assetOf(l.address)!, amount: String(l.args.value) });
  for (const l of tokensOut) if (l.args.value > 0n) add(l, { k: "tokenOut", to: l.args.to, asset: assetOf(l.address)!, amount: String(l.args.value) });

  const times = new Map<bigint, string>();
  await Promise.all([...new Set(rows.map((r) => r.b))].map(async (b) => times.set(b, String((await client.getBlock({ blockNumber: b })).timestamp))));
  return rows.map((r) => ({ b: String(r.b), i: r.i, tx: r.tx, a: { ...r.a, ts: times.get(r.b)! } }));
}

export function treasurySource(client: PublicClient): LogSource {
  const read = (from: bigint, to: bigint) => readRange(client, from, to);
  return { key: "asi:logs:treasury:v1", fromBlock: SAFE_START_BLOCK, confirmations: 64n, latest: () => client.getBlockNumber(), tail: read, tailWindow: WINDOW, bulk: read, bulkWindow: WINDOW };
}

export interface Move { tx: string; ts: number; asset: Asset; amount: string }
export type Balances = Record<Asset, string>;
export interface Treasury {
  updatedAt: number;
  /** True when Ethereum could not be read and this is the last saved copy. */
  stale: boolean;
  safe: { address: Address; threshold: number; owners: Address[] };
  /** USD per ETH (Chainlink), today. */
  ethUsd: number;
  /** Fees still in the registrar contracts, not yet withdrawn to the Safe. */
  waiting: Balances;
  inSafe: Balances;
  sales: (Move & { name: string; kind: "register" | "renew" })[];
  withdrawals: (Move & { from: string })[];
  /** Money sent to the Safe by anyone else. Not revenue. */
  deposits: (Move & { from: string })[];
  payments: (Move & { to: string })[];
  /** Safe balance minus everything listed. Anything but zero is a movement this page can't explain. */
  unexplained: Balances;
}

export function buildTreasury(logs: StoredLog[], live: Pick<Treasury, "safe" | "ethUsd" | "waiting" | "inSafe">, now: number): Treasury {
  const t: Treasury = { updatedAt: now, stale: false, ...live, sales: [], withdrawals: [], deposits: [], payments: [], unexplained: { ETH: "0", USDC: "0", USDT: "0" } };
  for (const { tx, a } of logs) {
    const move = { tx, ts: Number(a.ts), asset: a.asset as Asset, amount: a.amount! };
    if (a.k === "register" || a.k === "renew") t.sales.push({ ...move, name: `${a.label}.asi`, kind: a.k });
    else if (a.k === "in") (isRegistrar(a.from!) && !a.change ? t.withdrawals : t.deposits).push({ ...move, from: a.from! });
    else if (a.k === "tokenOut") t.payments.push({ ...move, to: a.to! });
    else if (a.k === "out") for (const [to, amount] of JSON.parse(a.outs!) as [string, string][]) t.payments.push({ ...move, asset: "ETH", amount, to });
  }
  for (const asset of ASSETS) {
    const sum = (m: Move[]) => m.filter((x) => x.asset === asset).reduce((n, x) => n + BigInt(x.amount), 0n);
    t.unexplained[asset] = String(BigInt(live.inSafe[asset]) - sum(t.withdrawals) - sum(t.deposits) + sum(t.payments));
  }
  for (const list of [t.sales, t.withdrawals, t.deposits, t.payments]) list.reverse(); // newest first
  return t;
}

async function readLive(client: PublicClient): Promise<Pick<Treasury, "safe" | "ethUsd" | "waiting" | "inSafe">> {
  const mc = parseAbi(["function getEthBalance(address) view returns (uint256)"]);
  const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
  const safe = parseAbi(["function getThreshold() view returns (uint256)", "function getOwners() view returns (address[])"]);
  const feed = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);
  const eth = (a: Address) => ({ address: MULTICALL3, abi: mc, functionName: "getEthBalance", args: [a] }) as const;
  const tok = (t: Address, a: Address) => ({ address: t, abi: erc20, functionName: "balanceOf", args: [a] }) as const;
  const [U, T] = TOKENS as [Address, Address];
  const r = await client.multicall({
    allowFailure: false,
    contracts: [
      eth(C.controller), eth(C.wrappedRegistrar), eth(SAFE),
      tok(U, C.controller), tok(U, C.wrappedRegistrar), tok(U, SAFE),
      tok(T, C.controller), tok(T, C.wrappedRegistrar), tok(T, SAFE),
      { address: SAFE, abi: safe, functionName: "getThreshold" },
      { address: SAFE, abi: safe, functionName: "getOwners" },
      { address: ETH_USD_FEED, abi: feed, functionName: "latestRoundData" },
    ],
  });
  return {
    waiting: { ETH: String(r[0] + r[1]), USDC: String(r[3] + r[4]), USDT: String(r[6] + r[7]) },
    inSafe: { ETH: String(r[2]), USDC: String(r[5]), USDT: String(r[8]) },
    safe: { address: SAFE, threshold: Number(r[9]), owners: [...r[10]] },
    ethUsd: Number(r[11][1]) / 1e8,
  };
}

const SNAPSHOT = "asi:treasury:snapshot:v1";

export async function readTreasury(client: PublicClient, kv: KvLike | undefined, opts: { persist?: boolean } = {}): Promise<Treasury> {
  const [logs, live] = await Promise.all([readLogs(treasurySource(client), kv, opts), readLive(client)]);
  const t = buildTreasury(logs, live, Math.floor(Date.now() / 1000));
  if (kv && opts.persist) await kv.put(SNAPSHOT, JSON.stringify(t));
  return t;
}

/** Live data, or the last saved copy marked stale when Ethereum can't be read. Throws with neither. */
export async function treasuryOrSnapshot(client: PublicClient, kv: KvLike | undefined): Promise<Treasury> {
  try {
    return await readTreasury(client, kv);
  } catch (e) {
    const saved = (await kv?.get(SNAPSHOT, "json").catch(() => null)) as Treasury | null | undefined;
    if (!saved) throw e;
    return { ...saved, stale: true };
  }
}
