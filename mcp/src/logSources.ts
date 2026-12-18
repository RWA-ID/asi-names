import { type Address, type Hex, type PublicClient, parseAbiItem } from "viem";
import { ASI_CONTRACTS as C, ASI_START_BLOCK } from "@asi-names/sdk";

import { type LogSource, type StoredLog } from "./logIndex.js";

/**
 * The .asi event logs this server reads, kept in KV (see logIndex.ts) so no tool asks the
 * RPC for more than 10,000 blocks of logs at once: Alchemy's eth_getLogs cap from 2027-02-01,
 * and public mainnet RPCs refuse old logs altogether. The worker's cron tops them up.
 */

/** Alchemy's PAYG eth_getLogs cap from 2027-02-01. */
const WINDOW = 10_000n;

const transferSingle = parseAbiItem("event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)");
const transferBatch = parseAbiItem("event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)");
const erc721Transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)");
const nameRegistered = parseAbiItem("event NameRegistered(string label, bytes32 indexed labelhash, address indexed owner, uint256 baseCost, uint256 premium, uint256 expires, bytes32 referrer)");
const claimed = parseAbiItem("event Claimed(string label, bytes32 indexed labelhash, bytes dnsName, address indexed owner, uint256 expires)");
const assigned = parseAbiItem("event Assigned(string label, bytes32 indexed labelhash, address indexed owner, uint256 expires)");
export const textChangedEvent = parseAbiItem("event TextChanged(bytes32 indexed node, string indexed indexedKey, string key, string value)");

type Log = { blockNumber: bigint | null; logIndex: number | null; transactionHash: string | null };
const stored = (log: Log, a: Record<string, string>): StoredLog => ({
  b: String(log.blockNumber ?? 0n),
  i: log.logIndex ?? 0,
  tx: log.transactionHash ?? "",
  a,
});

function source(client: PublicClient, name: string, read: (fromBlock: bigint, toBlock: bigint) => Promise<StoredLog[]>): LogSource {
  return {
    key: `asi:logs:${name}:v1`,
    fromBlock: ASI_START_BLOCK,
    confirmations: 64n,
    latest: () => client.getBlockNumber(),
    tail: read,
    tailWindow: WINDOW,
    // Public mainnet RPCs refuse old logs, so a catch-up uses the same RPC in the same windows.
    bulk: read,
    bulkWindow: WINDOW,
  };
}

export function logSources(client: PublicClient) {
  return {
    /** Wrapped names sent to an address: NameWrapper TransferSingle and TransferBatch. */
    wrapperTransfers: source(client, "wrapper-transfers", async (fromBlock, toBlock) => {
      const [s, b] = await Promise.all([
        client.getLogs({ address: C.nameWrapper as Address, event: transferSingle, fromBlock, toBlock }),
        client.getLogs({ address: C.nameWrapper as Address, event: transferBatch, fromBlock, toBlock }),
      ]);
      return [
        ...s.map((l) => stored(l, { to: l.args.to ?? "", ids: String(l.args.id ?? 0n) })),
        ...b.map((l) => stored(l, { to: l.args.to ?? "", ids: (l.args.ids ?? []).map(String).join(",") })),
      ];
    }),
    /** Unwrapped names sent to an address: BaseRegistrar Transfer. */
    baseTransfers: source(client, "base-transfers", async (fromBlock, toBlock) =>
      (await client.getLogs({ address: C.baseRegistrar as Address, event: erc721Transfer, fromBlock, toBlock })).map((l) =>
        stored(l, { to: l.args.to ?? "", tokenId: String(l.args.tokenId ?? 0n) }),
      ),
    ),
    /** Label for each labelhash: registrations and DNSSEC claims. */
    labels: source(client, "labels", async (fromBlock, toBlock) => {
      const [r, c, a] = await Promise.all([
        client.getLogs({ address: C.controller as Address, event: nameRegistered, fromBlock, toBlock }),
        client.getLogs({ address: C.dnsClaim as Address, event: claimed, fromBlock, toBlock }),
        client.getLogs({ address: C.dnsClaim as Address, event: assigned, fromBlock, toBlock }),
      ]);
      return [...r, ...c, ...a].map((l) => stored(l, { labelhash: (l.args.labelhash ?? "").toLowerCase(), label: l.args.label ?? "" }));
    }),
    /** Every text key set on the PublicResolver (values aren't needed: records are read live). */
    texts: source(client, "texts", async (fromBlock, toBlock) =>
      (await client.getLogs({ address: C.publicResolver as Address, event: textChangedEvent, fromBlock, toBlock })).map((l) =>
        stored(l, { node: (l.args.node ?? "").toLowerCase() as Hex, key: l.args.key ?? "" }),
      ),
    ),
  };
}
