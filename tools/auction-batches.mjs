// Safe Transaction Builder batches for the .asi name auction. Nothing is sent.
//   node tools/auction-batches.mjs setup <auction> --out f.json   roles, freeze the code, list auctiontest.asi for 6 hours
//   node tools/auction-batches.mjs list  <auction> --out f.json   list the ten names for Jan 22 to 24, 2027
// Reads mainnet (or RPC_URL) first and stops if anything isn't as expected.
import { writeFileSync } from "node:fs";
import { createPublicClient, encodeFunctionData, getAddress, http, keccak256, namehash, parseAbi, parseEther, toBytes, zeroAddress } from "viem";
import { mainnet } from "viem/chains";

const SAFE = "0x589198Af132Aa196866478677535EE2F343a945C";
const NW = "0xDbD333d657a56fA884Df3661B14460C8d9165b5E";
const PR = "0xf8583956Da77F2f69162056DE9c029D264dC761E";
const BASE = "0x961a030ED67F52Ab0589C6E0F41c9B50D16e3e12";
const CLAIM = "0xe78eC9D71AB25A62821Ae2f6473f4F628ED3afC0";
const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const TEN = ["ai", "agent", "wallet", "crypto", "nft", "pay", "id", "bot", "defi", "rwa"];
const TEST = "auctiontest";
const START = Date.UTC(2027, 0, 22, 16) / 1000, END = START + 48 * 3600;
const role = (r) => keccak256(toBytes(r));
const LISTER = role("LISTER_ROLE"), ASSET = role("ASSET_ROLE"), EXT = role("EXTENSION_ROLE");

const args = process.argv.slice(2);
const i = args.indexOf("--out"), out = i >= 0 ? args.splice(i, 2)[1] : undefined;
const [mode, raw] = args;
if (!["setup", "list"].includes(mode) || !raw || !out) { console.error("usage: node tools/auction-batches.mjs setup|list <auction address> --out file.json"); process.exit(2); }
const AUCTION = getAddress(raw);

const mk = parseAbi([
  "function grantRole(bytes32 role, address account)", "function revokeRole(bytes32 role, address account)", "function renounceRole(bytes32 role, address account)",
  "function hasRole(bytes32 role, address account) view returns (bool)", "function totalAuctions() view returns (uint256)",
  "function createAuction((address assetContract, uint256 tokenId, uint256 quantity, address currency, uint256 minimumBidAmount, uint256 buyoutBidAmount, uint64 timeBufferInSeconds, uint64 bidBufferBps, uint64 startTimestamp, uint64 endTimestamp) params) returns (uint256)",
]);
const nw = parseAbi(["function setApprovalForAll(address operator, bool approved)", "function balanceOf(address, uint256) view returns (uint256)", "function wrapETH2LD(string label, address wrappedOwner, uint16 ownerControlledFuses, address resolver)"]);
const claim = parseAbi(["function reserve(string[] labels, bytes[] dnsNames)", "function assign(string label, address to)"]);
const base = parseAbi(["function available(uint256) view returns (bool)", "function isApprovedForAll(address, address) view returns (bool)"]);

const c = createPublicClient({ chain: mainnet, transport: http(process.env.RPC_URL ?? "https://ethereum-rpc.publicnode.com", { timeout: 20_000 }) });
const read = (address, abi, functionName, a = []) => c.readContract({ address, abi, functionName, args: a });
const need = (ok, msg) => { if (!ok) { console.error(`STOP: ${msg}`); process.exit(1); } };
const id = (label) => BigInt(namehash(`${label}.asi`));
const tx = (to, abi, functionName, a) => ({ to, value: "0", data: encodeFunctionData({ abi, functionName, args: a }), contractMethod: null, contractInputsValues: null });
const list = (label, minimum, buffer, start, end) =>
  tx(AUCTION, mk, "createAuction", [{ assetContract: NW, tokenId: id(label), quantity: 1n, currency: NATIVE, minimumBidAmount: parseEther(minimum), buyoutBidAmount: 0n, timeBufferInSeconds: BigInt(buffer), bidBufferBps: 500n, startTimestamp: BigInt(start), endTimestamp: BigInt(end) }]);
const approve = (on) => tx(NW, nw, "setApprovalForAll", [AUCTION, on]);

need((await c.getChainId()) === 1, "not Ethereum mainnet");
need(await read(AUCTION, mk, "hasRole", [`0x${"0".repeat(64)}`, SAFE]), "the Safe is not the auction contract's admin");
const now = Number((await c.getBlock()).timestamp);
const total = await read(AUCTION, mk, "totalAuctions");

let transactions, name, description;
if (mode === "setup") {
  need(total === 0n, "this contract already has auctions");
  need(await read(AUCTION, mk, "hasRole", [EXT, SAFE]), "the upgrade role was already given up");
  need(await read(BASE, base, "available", [BigInt(keccak256(toBytes(TEST)))]), `${TEST}.asi is taken`);
  need(await read(BASE, base, "isApprovedForAll", [SAFE, NW]), "the Safe's approval for the NameWrapper is off");
  transactions = [
    tx(CLAIM, claim, "reserve", [[TEST], ["0x086173696e616d65730378797a00"]]), // asinames.xyz
    tx(CLAIM, claim, "assign", [TEST, SAFE]),
    tx(NW, nw, "wrapETH2LD", [TEST, SAFE, 0, PR]),
    tx(AUCTION, mk, "revokeRole", [LISTER, zeroAddress]), // address(0) = everyone
    tx(AUCTION, mk, "revokeRole", [ASSET, zeroAddress]),
    tx(AUCTION, mk, "grantRole", [LISTER, SAFE]),
    tx(AUCTION, mk, "grantRole", [ASSET, NW]),
    approve(true),
    list(TEST, "0.001", 300, now, now + 6 * 3600),
    approve(false),
    tx(AUCTION, mk, "renounceRole", [EXT, SAFE]),
  ];
  name = ".asi batch 21: auction setup + auctiontest.asi";
  description = `Only the Safe can list, only wrapped .asi names. Lists auctiontest.asi (0.001 ETH, 6 hours) as a real test, then gives up the upgrade role for good. Execute before ${new Date((now + 3600) * 1000).toISOString().slice(0, 16)}Z or make a new file.`;
} else {
  need(!(await read(AUCTION, mk, "hasRole", [EXT, SAFE])), "run the setup batch first: the upgrade role is still held");
  need((await read(AUCTION, mk, "hasRole", [LISTER, SAFE])) && !(await read(AUCTION, mk, "hasRole", [LISTER, zeroAddress])), "listing is not restricted to the Safe");
  need((await read(AUCTION, mk, "hasRole", [ASSET, NW])) && !(await read(AUCTION, mk, "hasRole", [ASSET, zeroAddress])), "assets are not restricted to .asi names");
  need(now < START, "the start time has passed");
  for (const l of TEN) need((await read(NW, nw, "balanceOf", [SAFE, id(l)])) === 1n, `the Safe does not hold ${l}.asi`);
  transactions = [approve(true), ...TEN.map((l) => list(l, "0.75", 900, START, END)), approve(false)];
  name = ".asi batch 22: list the ten auction names";
  description = `${TEN.map((l) => `${l}.asi`).join(", ")}. From 0.75 ETH, raises of 5%, 15-minute extension. ${new Date(START * 1000).toISOString()} to ${new Date(END * 1000).toISOString()}. The names move to the auction contract now. Execute before the start.`;
}
writeFileSync(out, JSON.stringify({ version: "1.0", chainId: "1", createdAt: Date.now(), meta: { name, description, txBuilderVersion: "1.16.5", createdFromSafeAddress: SAFE, createdFromOwnerAddress: "", checksum: "" }, transactions }, null, 2) + "\n");
console.log(`${name}\n${description}\nwrote ${out} (${transactions.length} transactions)`);
