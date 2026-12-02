#!/usr/bin/env node
// Standard Safe batch for a MANUAL claim of a reserved .asi name, delivered WRAPPED (card art).
//
//   node tools/safe-claim-batch.mjs <label> <recipient> [--out file.json] [--simulate <anvil-fork-rpc>]
//
// Transactions (all from the ASI Safe):
//   1. ASIDNSClaim.assign(label, Safe)           Safe receives the reserved name (+claimDuration)
//   2. NameWrapper.wrapETH2LD(label, Safe, 0, PR) wrap it (card art lives in the NameWrapper)
//   3. PublicResolver.multicall(setAddr x2)       point the name at the recipient (ETH + default EVM)
//   4. NameWrapper.safeTransferFrom(Safe, recipient, id, 1, "")  hand over the wrapped name
//
// BaseRegistrar.setApprovalForAll(NameWrapper) from batch 03 must still be on (checked below).
// A contract recipient must implement onERC1155Received, otherwise step 4 reverts (safe failure).
// assign() renews through the BaseRegistrar, so it works until sunriseEnd + 90 days grace.
// Read-only checks go to RPC_URL (default publicnode). Nothing is signed or sent to mainnet.

import { createPublicClient, createTestClient, http, encodeFunctionData, parseAbi, getAddress, keccak256, toBytes, namehash, publicActions, walletActions } from "viem";
import { mainnet } from "viem/chains";
import { readFileSync, writeFileSync } from "node:fs";

for (const ev of ["uncaughtException", "unhandledRejection"])
  process.on(ev, (e) => { console.error(`error: ${e?.shortMessage ?? e?.message ?? e}`); process.exit(1); });

const D = JSON.parse(readFileSync(new URL("../deployments/mainnet.json", import.meta.url)));
const SAFE = getAddress(D.safe ?? "0x589198Af132Aa196866478677535EE2F343a945C");
const CLAIM = getAddress(D.ASIDNSClaim), NW = getAddress(D.NameWrapper), PR = getAddress(D.PublicResolver);
const BASE = getAddress(D.BaseRegistrar ?? D.BaseRegistrarImplementation);
const COIN_ETH = 60n, COIN_DEFAULT_EVM = 0x80000000n;

const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const out = flag("--out"), forkRpc = flag("--simulate");
const [label, rcptRaw] = args;
if (!label || !rcptRaw || label.includes(".")) {
  console.error("usage: node tools/safe-claim-batch.mjs <label (no .asi)> <recipient 0x…> [--out file.json] [--simulate http://127.0.0.1:8545]");
  process.exit(2);
}
const recipient = getAddress(rcptRaw);
if (recipient === SAFE) throw new Error("recipient is the Safe itself; use a plain assign + wrap instead");

const node = namehash(`${label}.asi`), labelhash = keccak256(toBytes(label));
const A = {
  claim: parseAbi(["function assign(string label, address to)", "function claimDomain(bytes32) view returns (bytes32)", "function sunriseEnd() view returns (uint256)"]),
  nw: parseAbi([
    "function wrapETH2LD(string label, address wrappedOwner, uint16 ownerControlledFuses, address resolver)",
    "function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)",
    "function getData(uint256) view returns (address owner, uint32 fuses, uint64 expiry)",
    "function uri(uint256) view returns (string)",
  ]),
  pr: parseAbi(["function setAddr(bytes32 node, uint256 coinType, bytes a)", "function multicall(bytes[] data) returns (bytes[])", "function addr(bytes32 node, uint256 coinType) view returns (bytes)"]),
  base: parseAbi(["function ownerOf(uint256) view returns (address)", "function isApprovedForAll(address,address) view returns (bool)"]),
};

// ---- preflight (live mainnet, read-only)
const c = createPublicClient({ chain: mainnet, transport: http(process.env.RPC_URL ?? "https://ethereum-rpc.publicnode.com", { timeout: 20_000 }) });
const holder = await c.readContract({ address: BASE, abi: A.base, functionName: "ownerOf", args: [BigInt(labelhash)] }).catch(() => null);
if (holder !== CLAIM) throw new Error(`${label}.asi is not held by ASIDNSClaim (holder: ${holder ?? "none"}): not a reserved name, or already claimed`);
if (!(await c.readContract({ address: BASE, abi: A.base, functionName: "isApprovedForAll", args: [SAFE, NW] })))
  throw new Error("Safe's BaseRegistrar approval for the NameWrapper is OFF: prepend setApprovalForAll(NameWrapper, true)");
const domain = await c.readContract({ address: CLAIM, abi: A.claim, functionName: "claimDomain", args: [labelhash] });
const code = await c.getCode({ address: recipient });
const kind = !code || code === "0x" ? "EOA" : code.startsWith("0xef0100") ? "EOA with EIP-7702 delegation" : "CONTRACT (must accept ERC-1155)";

const tx = (to, data) => ({ to, value: "0", data, contractMethod: null, contractInputsValues: null });
const transactions = [
  tx(CLAIM, encodeFunctionData({ abi: A.claim, functionName: "assign", args: [label, SAFE] })),
  tx(NW, encodeFunctionData({ abi: A.nw, functionName: "wrapETH2LD", args: [label, SAFE, 0, PR] })),
  tx(PR, encodeFunctionData({ abi: A.pr, functionName: "multicall", args: [[
    encodeFunctionData({ abi: A.pr, functionName: "setAddr", args: [node, COIN_ETH, recipient] }),
    encodeFunctionData({ abi: A.pr, functionName: "setAddr", args: [node, COIN_DEFAULT_EVM, recipient] }),
  ]] })),
  tx(NW, encodeFunctionData({ abi: A.nw, functionName: "safeTransferFrom", args: [SAFE, recipient, BigInt(node), 1n, "0x"] })),
];
const batch = { version: "1.0", chainId: "1", createdAt: Date.now(), meta: {
  name: `.asi claim: ${label}.asi -> ${recipient} (wrapped)`,
  description: `ASIDNSClaim.assign(${label}, Safe); NameWrapper.wrapETH2LD(${label}, Safe, 0, PublicResolver); PublicResolver.multicall(setAddr ETH + default EVM -> ${recipient}); NameWrapper.safeTransferFrom(Safe, ${recipient}, ${BigInt(node)}, 1). Recipient: ${kind}.`,
  txBuilderVersion: "1.16.5", createdFromSafeAddress: SAFE, createdFromOwnerAddress: "", checksum: "" }, transactions };

console.log(`${label}.asi  reserved for: ${domain === "0x" + "0".repeat(64) ? "(no domain)" : "domain hash " + domain.slice(0, 10) + "…"}`);
console.log(`recipient     ${recipient}  [${kind}]`);
console.log(`token id      ${BigInt(node)}`);
if (out) { writeFileSync(out, JSON.stringify(batch, null, 2) + "\n"); console.log(`wrote ${out} (${transactions.length} txs)`); }

// ---- optional fork simulation as the Safe
if (forkRpc) {
  const t = createTestClient({ chain: mainnet, mode: "anvil", transport: http(forkRpc) }).extend(publicActions).extend(walletActions);
  await t.impersonateAccount({ address: SAFE });
  await t.setBalance({ address: SAFE, value: 10n ** 18n });
  let gas = 0n;
  for (const [i, x] of transactions.entries()) {
    const r = await t.waitForTransactionReceipt({ hash: await t.sendTransaction({ account: SAFE, to: x.to, data: x.data }) });
    console.log(`  sim tx ${i + 1}: ${r.status} (${r.gasUsed} gas)`);
    if (r.status !== "success") process.exit(1);
    gas += r.gasUsed;
  }
  const [owner, , expiry] = await t.readContract({ address: NW, abi: A.nw, functionName: "getData", args: [BigInt(node)] });
  const a60 = await t.readContract({ address: PR, abi: A.pr, functionName: "addr", args: [node, COIN_ETH] });
  const aDef = await t.readContract({ address: PR, abi: A.pr, functionName: "addr", args: [node, COIN_DEFAULT_EVM] });
  const uri = await t.readContract({ address: NW, abi: A.nw, functionName: "uri", args: [BigInt(node)] });
  const meta = uri.startsWith("data:application/json;base64,") ? JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString()) : {};
  const ok = owner === recipient && getAddress(a60) === recipient && getAddress(aDef) === recipient && meta.name === `${label}.asi` && meta.image?.startsWith("data:image/svg+xml");
  console.log(`  wrapped owner ${owner === recipient ? "= recipient" : owner} | addr ETH ${getAddress(a60) === recipient ? "ok" : a60} | addr default EVM ${getAddress(aDef) === recipient ? "ok" : aDef} | expiry ${new Date(Number(expiry) * 1000).toISOString().slice(0, 10)} | art ${meta.image ? "SVG" : "none"}`);
  console.log(`  ${ok ? "SIMULATION OK" : "SIMULATION FAILED"}, total gas ${gas}`);
  process.exit(ok ? 0 : 1);
}
process.exit(0);
