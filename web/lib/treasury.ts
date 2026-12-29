import { SITE } from "./site";

/** The page starts here. Everything earlier was testing; what it left in the Safe is the opening balance. */
export const LIST_START = Date.UTC(2026, 11, 17) / 1000;

/** The published 2027 plan. It applies to fees paid from `start` on; earlier fees are shown but not split. */
export const PLAN = {
  year: 2027,
  start: Date.UTC(2027, 0, 1) / 1000,
  end: Date.UTC(2028, 0, 1) / 1000,
} as const;

export type BucketId = "builders" | "reserve" | "team" | "marketing" | "infra";
/** Order and colors match the graphic posted on X. Percentages must add up to 100. */
export const BUCKETS: { id: BucketId; name: string; what: string; pct: number; atLeast?: true; color: string }[] = [
  { id: "builders", name: "Builders & supporters", what: "Grants, hackathons and community", pct: 30, atLeast: true, color: "#ff6a3d" },
  { id: "reserve", name: "Treasury", what: "Reserve kept in the Safe", pct: 20, color: "#4f6bff" },
  { id: "team", name: "Team", what: "The people building .asi", pct: 20, color: "#8f9fff" },
  { id: "marketing", name: "Marketing", what: "Reach and community growth", pct: 15, color: "#ffb088" },
  { id: "infra", name: "Infrastructure & security", what: "Audits, gateway and MCP uptime, bug bounties", pct: 15, color: "#22d3ee" },
];

/** How the team's share is divided. Shares are percentages of that share and must add up to 100. */
export const TEAM: { role: string; share: number }[] = [{ role: "Founder", share: 100 }];

/**
 * What each payment out of the Safe was for. The chain records the amount and the recipient, not
 * the reason, so add a line here for every payment. One without a line shows as "Not labelled yet".
 * Bucket "auction": paid with auction money, which is kept apart from the yearly split.
 * Key: transaction hash, or "hash:recipient" when one transaction pays several people. Lowercase.
 */
export const LABELS: Record<string, { bucket?: BucketId | "auction"; note: string }> = {};

export type Asset = "ETH" | "USDC" | "USDT";
export const ASSETS: Asset[] = ["ETH", "USDC", "USDT"];
export type Balances = Record<Asset, string>;
export type Move = { tx: string; ts: number; asset: Asset; amount: string };
export type Sale = Move & { name: string; kind: "register" | "renew" };
export type Payment = Move & { to: string };
/** Served by mcp/src/treasury.ts, with the full history. */
type Feed = {
  updatedAt: number; stale: boolean; ethUsd: number;
  safe: { address: string; threshold: number; owners: string[] };
  waiting: Balances; inSafe: Balances; unexplained: Balances;
  sales: Sale[]; withdrawals: (Move & { from: string })[]; deposits: (Move & { from: string })[]; payments: Payment[];
};
/** The feed from LIST_START on. */
export type Treasury = Feed & { opening: Balances };

export function fromListStart(f: Feed): Treasury {
  const before = (m: Move) => m.ts < LIST_START, after = (m: Move) => !before(m);
  const plus = sumByAsset([...f.withdrawals, ...f.deposits].filter(before)), minus = sumByAsset(f.payments.filter(before));
  return {
    ...f,
    sales: f.sales.filter(after), withdrawals: f.withdrawals.filter(after), deposits: f.deposits.filter(after), payments: f.payments.filter(after),
    opening: Object.fromEntries(ASSETS.map((a) => [a, String(BigInt(plus[a]) - BigInt(minus[a]))])) as Balances,
  };
}

export async function fetchTreasury(signal?: AbortSignal): Promise<Treasury> {
  const res = await fetch(process.env.NEXT_PUBLIC_TREASURY_URL ?? new URL("/treasury", SITE.mcp).href, { signal });
  const body = (await res.json().catch(() => null)) as (Feed & { error?: string }) | null;
  if (!res.ok || !body?.sales) throw new Error(body?.error ?? `The treasury feed answered HTTP ${res.status}.`);
  return fromListStart(body);
}

export const labelOf = (p: Payment) => LABELS[`${p.tx}:${p.to}`.toLowerCase()] ?? LABELS[p.tx.toLowerCase()];
export const inPlan = (m: Move) => m.ts >= PLAN.start && m.ts < PLAN.end;

export const units = (amount: string, asset: Asset) => Number(amount) / (asset === "ETH" ? 1e18 : 1e6);
/** Approximate: ETH at today's price, stablecoins at $1. */
export const usdOf = (m: { asset: Asset; amount: string }, ethUsd: number) => units(m.amount, m.asset) * (m.asset === "ETH" ? ethUsd : 1);
export const usdTotal = (list: Move[], ethUsd: number) => list.reduce((n, m) => n + usdOf(m, ethUsd), 0);
export const usdBalance = (b: Balances, ethUsd: number) => ASSETS.reduce((n, asset) => n + usdOf({ asset, amount: b[asset] }, ethUsd), 0);
export const sumByAsset = (list: Move[]): Balances =>
  Object.fromEntries(ASSETS.map((a) => [a, String(list.filter((m) => m.asset === a).reduce((n, m) => n + BigInt(m.amount), 0n))])) as Balances;

/** A percentage of each asset, rounded down. */
export const shareOf = (b: Balances, pct: number): Balances => Object.fromEntries(ASSETS.map((a) => [a, String((BigInt(b[a]) * BigInt(pct)) / 100n)])) as Balances;

export const fmtUsd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtAmount = (amount: string, asset: Asset) =>
  `${units(amount, asset).toLocaleString("en-US", asset === "ETH" ? { maximumFractionDigits: 6 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${asset}`;
/** "0.0096 ETH + 3.00 USDC"; assets with nothing are left out. */
export const fmtBalances = (b: Balances) => ASSETS.filter((a) => b[a] !== "0").map((a) => fmtAmount(b[a], a)).join(" + ") || "0 ETH";
