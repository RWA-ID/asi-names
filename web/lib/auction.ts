import { encodeFunctionData, formatEther, getAddress, isAddress, keccak256, parseAbi, parseEther, toBytes, zeroAddress, type Address } from "viem";
import { namehash, type TxRequest } from "@asi-names/sdk";
import { C, asi, publicClient, tierPrice } from "./asi";

/** The ten names, in the order they are shown. NEXT_PUBLIC_AUCTION_LABELS: a local build for the mainnet test auction only. */
export const LABELS: string[] = process.env.NEXT_PUBLIC_AUCTION_LABELS?.split(",") ?? ["ai", "agent", "wallet", "crypto", "nft", "pay", "id", "bot", "defi", "rwa"];

/** The published terms. Once the names are listed, the page shows what the contract says instead. */
export const TERMS = {
  start: Date.UTC(2027, 0, 22, 16) / 1000,
  end: Date.UTC(2027, 0, 24, 16) / 1000,
  minimum: parseEther("0.75"),
  raiseBps: 500n,
  bufferMinutes: 15,
  /** Registration end of all ten names (BaseRegistrar.nameExpires). */
  paidUntil: 1832629247,
} as const;

export const SAFE: Address = "0x589198Af132Aa196866478677535EE2F343a945C";
export const NATIVE: Address = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
/** Our thirdweb MarketplaceV3 proxy (deployments/mainnet.json). The env override is for local test builds. */
const raw = process.env.NEXT_PUBLIC_AUCTION_ADDRESS ?? "0x1e3d10AA19Adc7e596d3a7B13e8624Af6618F14d";
export const AUCTION: Address | null = raw && isAddress(raw) ? getAddress(raw) : null;
const EXTENSION_ROLE = keccak256(toBytes("EXTENSION_ROLE"));
const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";

const STRUCT = "struct Auction { uint256 auctionId; uint256 tokenId; uint256 quantity; uint256 minimumBidAmount; uint256 buyoutBidAmount; uint64 timeBufferInSeconds; uint64 bidBufferBps; uint64 startTimestamp; uint64 endTimestamp; address auctionCreator; address assetContract; address currency; uint8 tokenType; uint8 status; }";
export const auctionAbi = parseAbi([
  STRUCT,
  "function totalAuctions() view returns (uint256)",
  "function getAllAuctions(uint256 startId, uint256 endId) view returns (Auction[])",
  "function getWinningBid(uint256 auctionId) view returns (address bidder, address currency, uint256 bidAmount)",
  "function bidInAuction(uint256 auctionId, uint256 bidAmount) payable",
  "function collectAuctionTokens(uint256 auctionId)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
]);
const wrapperAbi = parseAbi(["function balanceOf(address account, uint256 id) view returns (uint256)"]);
const timeAbi = parseAbi(["function getCurrentBlockTimestamp() view returns (uint256)"]);
const CANCELLED = 3;

export const tokenId = (label: string) => BigInt(namehash(`${label}.asi`));
export const renewal = (label: string) => tierPrice(label.length);

export type Lot = {
  label: string; id: bigint; start: number; end: number; minimum: bigint; raiseBps: bigint;
  bid: bigint; bidder: Address | null; cancelled: boolean; delivered: boolean;
};
/** frozen: the Safe, the only account ever given the upgrade role, no longer holds it. (thirdweb's member count stays at 1 after renouncing: its initializer adds the admin twice.) */
export type Board = { lots: Record<string, Lot>; chainTime: number; frozen: boolean };

/** Every listing by the Safe for the ten names, read in two calls. Only ETH auctions of the real token count. */
export async function fetchBoard(at: Address): Promise<Board> {
  const total = await publicClient.readContract({ address: at, abi: auctionAbi, functionName: "totalAuctions" });
  const all = total === 0n ? [] : await publicClient.readContract({ address: at, abi: auctionAbi, functionName: "getAllAuctions", args: [0n, total - 1n] });
  const wanted = new Map(LABELS.map((l) => [tokenId(l), l]));
  // Ids grow, so a name listed again replaces its earlier listing.
  const latest = new Map<string, (typeof all)[number]>();
  for (const a of all) {
    const label = wanted.get(a.tokenId);
    if (label && getAddress(a.assetContract) === getAddress(C.nameWrapper) && getAddress(a.auctionCreator) === SAFE && getAddress(a.currency) === getAddress(NATIVE)) latest.set(label, a);
  }
  const rows = [...latest];
  const [time, canUpgrade, bids, held] = await Promise.all([
    publicClient.readContract({ address: MULTICALL3, abi: timeAbi, functionName: "getCurrentBlockTimestamp" }),
    publicClient.readContract({ address: at, abi: auctionAbi, functionName: "hasRole", args: [EXTENSION_ROLE, SAFE] }),
    publicClient.multicall({ allowFailure: false, contracts: rows.map(([, a]) => ({ address: at, abi: auctionAbi, functionName: "getWinningBid", args: [a.auctionId] }) as const) }),
    publicClient.multicall({ allowFailure: false, contracts: rows.map(([, a]) => ({ address: C.nameWrapper as Address, abi: wrapperAbi, functionName: "balanceOf", args: [at, a.tokenId] }) as const) }),
  ]);
  const lots: Record<string, Lot> = {};
  rows.forEach(([label, a], i) => {
    const [bidder, , bid] = bids[i]!;
    lots[label] = {
      label, id: a.auctionId, start: Number(a.startTimestamp), end: Number(a.endTimestamp), minimum: a.minimumBidAmount, raiseBps: a.bidBufferBps,
      bid, bidder: bidder === zeroAddress ? null : getAddress(bidder), cancelled: a.status === CANCELLED, delivered: held[i] === 0n,
    };
  });
  return { lots, chainTime: Number(time), frozen: !canUpgrade };
}

/** Lowest bid the contract accepts now: floor((new - current) * 10000 / current) must reach raiseBps. */
export const minNextBid = (l: Pick<Lot, "bid" | "minimum" | "raiseBps">) =>
  l.bid === 0n ? l.minimum : l.bid + (l.bid * l.raiseBps + 9_999n) / 10_000n;

const STEP = parseEther("0.0001");
/** The same, rounded up to four decimals so it can be typed and read. */
export const suggestedBid = (l: Pick<Lot, "bid" | "minimum" | "raiseBps">) => ((minNextBid(l) + STEP - 1n) / STEP) * STEP;

export const fmtEth = (wei: bigint) => `${Number(formatEther(wei)).toLocaleString("en-US", { maximumFractionDigits: 4 })} ETH`;

export type Phase = "soon" | "live" | "won" | "delivered" | "unsold";
export function phaseOf(lot: Lot | undefined, now: number): Phase {
  if (!lot || (now < lot.start && !lot.cancelled)) return "soon";
  if (lot.cancelled) return "unsold";
  // Collecting moves the end time to that block, which can be ahead of the page's clock. A delivered name is never live.
  if (lot.bidder && lot.delivered) return "delivered";
  if (now < lot.end) return "live";
  return !lot.bidder ? "unsold" : lot.delivered ? "delivered" : "won";
}

/** Checks everything that would waste gas or strand a name, against fresh state, then builds the bid. */
export async function prepareBid(at: Address, label: string, amount: bigint, from: Address): Promise<TxRequest> {
  const [board, balance, canReceive] = await Promise.all([fetchBoard(at), publicClient.getBalance({ address: from }), asi.canReceiveWrapped(from)]);
  const lot = board.lots[label];
  if (!lot || phaseOf(lot, board.chainTime) !== "live") throw new Error(`Bidding on ${label}.asi isn’t open.`);
  if (!canReceive) throw new Error("This wallet can’t receive .asi names, so you couldn’t collect it if you won. Bid from another wallet.");
  if (amount < minNextBid(lot)) throw new Error(`Someone bid while you were deciding. The next bid is at least ${fmtEth(suggestedBid(lot))}.`);
  if (balance <= amount) throw new Error(`This wallet holds ${fmtEth(balance)}. You need ${fmtEth(amount)} plus gas.`);
  await publicClient.simulateContract({ address: at, abi: auctionAbi, functionName: "bidInAuction", args: [lot.id, amount], value: amount, account: from });
  return { to: at, value: amount, chainId: 1, description: `Bid ${fmtEth(amount)} on ${label}.asi`, data: encodeFunctionData({ abi: auctionAbi, functionName: "bidInAuction", args: [lot.id, amount] }) };
}

/** Anyone may send this; the contract always delivers to the winner. */
export const prepareCollect = (at: Address, lot: Lot): TxRequest => ({
  to: at, value: 0n, chainId: 1, description: `Collect ${lot.label}.asi`, data: encodeFunctionData({ abi: auctionAbi, functionName: "collectAuctionTokens", args: [lot.id] }),
});
