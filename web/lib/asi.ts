import { createPublicClient, encodeFunctionData, getAddress, http, parseAbi, parseAbiItem, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { mainnet } from "viem/chains";
import { ASI_CONTRACTS as C, createAsiClient, namehash, normalizeAsiName, type TxRequest } from "@asi-names/sdk";
import { RPC_URL } from "./wagmi";

export const publicClient = createPublicClient({ chain: mainnet, transport: http(RPC_URL) }) as PublicClient;
export const asi = createAsiClient({ publicClient });
export { C };

/** First block of the .asi deployment; log scans start here. */
const START_BLOCK = 26_517_023n;

const metaAbi = parseAbi(["function svg(string name) view returns (string)"]);
const wrapperAbi = parseAbi([
  "function wrapETH2LD(string label, address wrappedOwner, uint16 ownerControlledFuses, address resolver) returns (uint64)",
  "function setResolver(bytes32 node, address resolver)",
  "function getData(uint256 id) view returns (address owner, uint32 fuses, uint64 expiry)",
  "function names(bytes32) view returns (bytes)",
]);
const baseAbi = parseAbi([
  "function setApprovalForAll(address operator, bool approved)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
  "function ownerOf(uint256 id) view returns (address)",
  "function nameExpires(uint256 id) view returns (uint256)",
]);
const registryAbi = parseAbi(["function resolver(bytes32 node) view returns (address)", "function setResolver(bytes32 node, address resolver)"]);

/** The onchain card SVG for any name (same art the NameWrapper serves to OpenSea). */
export async function cardSvg(name: string): Promise<string> {
  return publicClient.readContract({ address: C.metadataService, abi: metaAbi, functionName: "svg", args: [name] });
}

/** Steps to wrap an unwrapped .asi 2LD so it carries the card art (approval only if missing). */
export async function prepareWrap(name: string, owner: Address): Promise<TxRequest[]> {
  const label = name.split(".")[0]!;
  const approved = await publicClient.readContract({ address: C.baseRegistrar, abi: baseAbi, functionName: "isApprovedForAll", args: [owner, C.nameWrapper] });
  const txs: TxRequest[] = [];
  if (!approved) {
    txs.push({ to: C.baseRegistrar, value: 0n, chainId: 1, description: "Allow the NameWrapper to wrap your names",
      data: encodeFunctionData({ abi: baseAbi, functionName: "setApprovalForAll", args: [C.nameWrapper, true] }) });
  }
  txs.push({ to: C.nameWrapper, value: 0n, chainId: 1, description: `Wrap ${name}`,
    data: encodeFunctionData({ abi: wrapperAbi, functionName: "wrapETH2LD", args: [label, owner, 0, C.publicResolver] }) });
  return txs;
}

/** setResolver step if the name has no resolver yet (e.g. names claimed via DNSSEC). Null if not needed. */
export async function resolverStep(name: string, wrapped: boolean): Promise<TxRequest | null> {
  const node = namehash(name);
  const current = await publicClient.readContract({ address: C.registry, abi: registryAbi, functionName: "resolver", args: [node] });
  if (current !== zeroAddress && getAddress(current) === getAddress(C.publicResolver)) return null;
  if (current !== zeroAddress) throw new Error(`${name} uses a custom resolver (${current}); change it yourself first.`);
  return { to: wrapped ? C.nameWrapper : C.registry, value: 0n, chainId: 1, description: `Point ${name} at the .asi PublicResolver`,
    data: encodeFunctionData({ abi: wrapped ? wrapperAbi : registryAbi, functionName: "setResolver", args: [node, C.publicResolver] }) };
}

function decodeDns(hex: Hex): string {
  const b = hex.slice(2).match(/../g)?.map((x) => parseInt(x, 16)) ?? [];
  const out: string[] = [];
  let i = 0;
  while (i < b.length && b[i] !== 0) {
    const len = b[i]!;
    out.push(new TextDecoder().decode(Uint8Array.from(b.slice(i + 1, i + 1 + len))));
    i += 1 + len;
  }
  return out.join(".");
}

export type OwnedName = { name: string; wrapped: boolean; expires: number };

/** Names an address holds now: transfer logs, then each owner re-checked onchain. */
export async function listNames(address: Address): Promise<OwnedName[]> {
  const latest = await publicClient.getBlockNumber();
  const single = parseAbiItem("event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)");
  const erc721 = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)");
  const registered = parseAbiItem("event NameRegistered(string label, bytes32 indexed labelhash, address indexed owner, uint256 baseCost, uint256 premium, uint256 expires, bytes32 referrer)");
  const claimed = parseAbiItem("event Claimed(string label, bytes32 indexed labelhash, bytes dnsName, address indexed owner, uint256 expires)");
  const assigned = parseAbiItem("event Assigned(string label, bytes32 indexed labelhash, address indexed owner, uint256 expires)");
  const wrappedIds = new Set<bigint>(), baseIds = new Set<bigint>(), labels = new Map<string, string>();
  for (let from = START_BLOCK; from <= latest; from += 50_000n) {
    const to = from + 49_999n > latest ? latest : from + 49_999n;
    const [s, t, r, c, a] = await Promise.all([
      publicClient.getLogs({ address: C.nameWrapper, event: single, args: { to: address }, fromBlock: from, toBlock: to }),
      publicClient.getLogs({ address: C.baseRegistrar, event: erc721, args: { to: address }, fromBlock: from, toBlock: to }),
      publicClient.getLogs({ address: C.controller, event: registered, fromBlock: from, toBlock: to }),
      publicClient.getLogs({ address: C.dnsClaim, event: claimed, fromBlock: from, toBlock: to }),
      publicClient.getLogs({ address: C.dnsClaim, event: assigned, fromBlock: from, toBlock: to }),
    ]);
    s.forEach((l) => wrappedIds.add(l.args.id!));
    t.forEach((l) => baseIds.add(l.args.tokenId!));
    [...r, ...c, ...a].forEach((l) => labels.set(l.args.labelhash!.toLowerCase(), l.args.label!));
  }
  const out: OwnedName[] = [];
  const me = getAddress(address);
  await Promise.all([
    ...[...wrappedIds].map(async (id) => {
      const [owner, , expiry] = await publicClient.readContract({ address: C.nameWrapper, abi: wrapperAbi, functionName: "getData", args: [id] });
      if (getAddress(owner) !== me) return;
      const dns = await publicClient.readContract({ address: C.nameWrapper, abi: wrapperAbi, functionName: "names", args: [`0x${id.toString(16).padStart(64, "0")}` as Hex] });
      out.push({ name: decodeDns(dns), wrapped: true, expires: Number(expiry) - 90 * 86400 });
    }),
    ...[...baseIds].map(async (id) => {
      const owner = await publicClient.readContract({ address: C.baseRegistrar, abi: baseAbi, functionName: "ownerOf", args: [id] }).catch(() => zeroAddress);
      if (getAddress(owner) !== me) return;
      const lh = `0x${id.toString(16).padStart(64, "0")}`;
      const exp = await publicClient.readContract({ address: C.baseRegistrar, abi: baseAbi, functionName: "nameExpires", args: [id] });
      out.push({ name: `${labels.get(lh) ?? lh.slice(0, 10) + "…"}.asi`, wrapped: false, expires: Number(exp) });
    }),
  ]);
  return out.sort((x, y) => x.name.localeCompare(y.name));
}

/** "alice" / "ALICE.asi" -> {name, label} or an error message (other TLDs refused, never rewritten). */
export function parseInput(input: string): { name: string; label: string } | { error: string } {
  try {
    const name = normalizeAsiName(input);
    const parts = name.split(".");
    if (parts.length !== 2) return { error: "Subnames are created by their parent's owner, not registered here." };
    return { name, label: parts[0]! };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export const tierPrice = (len: number) => (len >= 4 ? 3 : len === 3 ? 25 : len === 2 ? 100 : 300);
export const shortAddr = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const fmtDate = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);
