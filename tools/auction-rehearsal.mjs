// Runs both auction batches on a local mainnet fork, through the real Safe (2 owners), and plays out the auctions.
//   node tools/auction-rehearsal.mjs <auction> <setup.json> <list.json|--make-list>   (anvil on :8599)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { concat, createTestClient, encodeFunctionData, encodePacked, getAddress, http, keccak256, namehash, pad, parseAbi, parseEther, publicActions, size, toBytes, toHex, walletActions } from "viem";
import { mainnet } from "viem/chains";

const RPC = "http://127.0.0.1:8599", SAFE = "0x589198Af132Aa196866478677535EE2F343a945C", NW = "0xDbD333d657a56fA884Df3661B14460C8d9165b5E";
const MULTISEND = "0x9641d764fc13c8B624c04430C7356C1C7C8102e2", ZERO = `0x${"0".repeat(40)}`;
const [auction, setup, list] = process.argv.slice(2), A = getAddress(auction);
const t = createTestClient({ chain: mainnet, mode: "anvil", transport: http(RPC, { timeout: 60_000 }) }).extend(publicActions).extend(walletActions);
const safe = parseAbi(["function getOwners() view returns (address[])", "function nonce() view returns (uint256)", "function approveHash(bytes32)", "function getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256) view returns (bytes32)", "function execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes) payable returns (bool)", "event ExecutionSuccess(bytes32 indexed txHash, uint256 payment)"]);
const mk = parseAbi(["function bidInAuction(uint256,uint256) payable", "function collectAuctionTokens(uint256)", "function collectAuctionPayout(uint256)", "function cancelAuction(uint256)", "function totalAuctions() view returns (uint256)", "function hasRole(bytes32,address) view returns (bool)", "function grantRole(bytes32,address)"]);
const nw = parseAbi(["function balanceOf(address,uint256) view returns (uint256)", "function isApprovedForAll(address,address) view returns (bool)"]);
const ok = (c, m) => { console.log(c ? "PASS" : "FAIL", m); if (!c) process.exitCode = 1; };
const id = (l) => BigInt(namehash(`${l}.asi`));
const held = (who, l) => t.readContract({ address: NW, abi: nw, functionName: "balanceOf", args: [who, id(l)] });
const send = async (account, address, abi, functionName, args, value = 0n) => {
  const hash = await t.sendTransaction({ account, to: address, value, data: encodeFunctionData({ abi, functionName, args }), chain: null });
  const rc = await t.waitForTransactionReceipt({ hash }); if (rc.status !== "success") throw new Error(`${functionName} reverted`); return rc;
};
const reverts = (account, functionName, args, value) => t.simulateContract({ account, address: A, abi: mk, functionName, args, value }).then(() => false, () => true);

async function viaSafe(file) {
  const { transactions } = JSON.parse(readFileSync(file, "utf8"));
  const packed = concat(transactions.map((x) => encodePacked(["uint8", "address", "uint256", "uint256", "bytes"], [0, x.to, BigInt(x.value), BigInt(size(x.data)), x.data])));
  const data = encodeFunctionData({ abi: parseAbi(["function multiSend(bytes) payable"]), functionName: "multiSend", args: [packed] });
  const nonce = await t.readContract({ address: SAFE, abi: safe, functionName: "nonce" });
  const call = [MULTISEND, 0n, data, 1, 0n, 0n, 0n, ZERO, ZERO];
  const hash = await t.readContract({ address: SAFE, abi: safe, functionName: "getTransactionHash", args: [...call, nonce] });
  const owners = [...(await t.readContract({ address: SAFE, abi: safe, functionName: "getOwners" }))].sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1)).slice(0, 2);
  for (const o of owners) { await t.setBalance({ address: o, value: parseEther("1") }); await send(o, SAFE, safe, "approveHash", [hash]); }
  const sigs = concat(owners.map((o) => concat([pad(o), pad(toHex(0)), "0x01"])));
  return send(owners[0], SAFE, safe, "execTransaction", [...call, sigs]);
}

await t.request({ method: "anvil_autoImpersonateAccount", params: [true] });
const X = getAddress("0x1111000000000000000000000000000000a51a51"), Y = getAddress("0x2222000000000000000000000000000000b51b51");
for (const a of [X, Y]) await t.setBalance({ address: a, value: parseEther("50") });
const EXT = keccak256(toBytes("EXTENSION_ROLE"));

let rc = await viaSafe(setup);
ok(true, `setup batch executed through the Safe (${rc.gasUsed} gas)`);
ok(!(await t.readContract({ address: A, abi: mk, functionName: "hasRole", args: [EXT, SAFE] })), "upgrade role given up");
ok(await reverts(SAFE, "grantRole", [EXT, SAFE]), "the Safe can't take it back");
ok(!(await t.readContract({ address: NW, abi: nw, functionName: "isApprovedForAll", args: [SAFE, A] })), "approval over the Safe's names is off again");
ok((await held(A, "auctiontest")) === 1n && (await held(A, "ai")) === 0n, "only auctiontest.asi was moved");
await send(X, A, mk, "bidInAuction", [0n, parseEther("0.001")], parseEther("0.001"));
await send(Y, A, mk, "bidInAuction", [0n, parseEther("0.0011")], parseEther("0.0011"));
await t.increaseTime({ seconds: 6 * 3600 + 60 }); await t.mine({ blocks: 1 });
let before = await t.getBalance({ address: SAFE });
await send(Y, A, mk, "collectAuctionTokens", [0n]); await send(X, A, mk, "collectAuctionPayout", [0n]);
ok((await held(Y, "auctiontest")) === 1n && (await t.getBalance({ address: SAFE })) - before === parseEther("0.0010945"), "test auction: winner has the name, Safe has 99.5%");

const file = list === "--make-list" ? join(tmpdir(), "asi-auction-list-rehearsal.json") : list;
if (list === "--make-list") console.log(execFileSync("node", [new URL("./auction-batches.mjs", import.meta.url).pathname, "list", A, "--out", file], { env: { ...process.env, RPC_URL: RPC }, encoding: "utf8" }).trim());
rc = await viaSafe(file);
const TEN = ["ai", "agent", "wallet", "crypto", "nft", "pay", "id", "bot", "defi", "rwa"];
ok((await Promise.all(TEN.map((l) => held(A, l)))).every((n) => n === 1n) && (await t.readContract({ address: A, abi: mk, functionName: "totalAuctions" })) === 11n, `list batch executed: ten names listed (${rc.gasUsed} gas)`);
ok((await held(SAFE, "names")) === 1n && !(await t.readContract({ address: NW, abi: nw, functionName: "isApprovedForAll", args: [SAFE, A] })), "names.asi untouched, approval off");
const START = 1800633600n, bid = parseEther("0.75");
await t.setNextBlockTimestamp({ timestamp: START - 5n }); await t.mine({ blocks: 1 });
ok(await reverts(X, "bidInAuction", [1n, bid], bid), "a bid before the start is refused");
await t.setNextBlockTimestamp({ timestamp: START }); await t.mine({ blocks: 1 });
await send(X, A, mk, "bidInAuction", [1n, bid], bid);
ok(await reverts(SAFE, "cancelAuction", [1n]), "no cancelling once there is a bid");
await t.setNextBlockTimestamp({ timestamp: START + 172800n }); await t.mine({ blocks: 1 });
ok(await reverts(Y, "bidInAuction", [2n, bid], bid), "a bid after the end is refused");
before = await t.getBalance({ address: SAFE });
await send(X, A, mk, "collectAuctionTokens", [1n]); await send(X, A, mk, "collectAuctionPayout", [1n]); await send(SAFE, A, mk, "cancelAuction", [2n]);
ok((await held(X, "ai")) === 1n && (await held(SAFE, "agent")) === 1n && (await t.getBalance({ address: SAFE })) - before >= (bid * 99n) / 100n, "ai.asi sold and paid, unsold agent.asi back in the Safe");
