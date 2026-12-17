export interface Env {
  DB: D1Database;
  BLOCKLIST: KVNamespace;
  MPPX_STORE: DurableObjectNamespace;
  UPLOADS?: RateLimit;
  PAY_TO: string;
  MAX_TOTAL_MB: string;
  MAX_TOTAL_FILES: string;
  USDG_ENABLED: string;
  PINATA_JWT: string;
  MPP_SECRET_KEY: string;
  BASE_RPC_URL?: string;
  /** Local testing only: takes pathUSD on Tempo's test network instead of OUSD. */
  MPP_TESTNET?: string;
}

export const ORIGIN = "https://asi.limo";
export const MB = 1024 * 1024;

/** One price per size, the same in every currency, for one year. */
export const TIERS = [
  { maxMb: 10, cents: 25 },
  { maxMb: 25, cents: 50 },
  { maxMb: 50, cents: 100 },
  { maxMb: 100, cents: 200 },
] as const;
export const MAX_SITE_BYTES = TIERS[TIERS.length - 1]!.maxMb * MB;

export function priceCents(bytes: number): number {
  const tier = TIERS.find((t) => bytes <= t.maxMb * MB);
  if (!tier) throw new Error("larger than the largest tier");
  return tier.cents;
}
export const usd = (cents: number) => (cents / 100).toFixed(2);

export const YEAR_S = 365 * 86400;
/** Unpaid uploads are deleted after this. */
export const DRAFT_S = 30 * 60;
/** An expired site stays up this long, so a late renewal still works. */
export const GRACE_S = 30 * 86400;
/** Room for unpaid uploads, so they can't crowd out paying ones. */
export const MAX_DRAFT_BYTES = 250 * MB;

export const now = () => Math.floor(Date.now() / 1000);
