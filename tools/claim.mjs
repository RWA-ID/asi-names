// Claim a reserved .asi name with a DNSSEC proof of `_asi.<domain> TXT "a=0x<owner>"`.
//
//   node claim.mjs <label> <domain>            # build the proof and simulate (no tx)
//   node claim.mjs <label> <domain> --send     # also send proveAndClaim (needs PRIVATE_KEY)
//
// Env: RPC_URL (default publicnode), ASI_DNS_CLAIM (default: read from the mainnet broadcast),
//      PRIVATE_KEY (only for --send; any wallet can submit, the name goes to the TXT owner).
import { proofFor } from "./dnssec.mjs";
import { createPublicClient, createWalletClient, http, toHex, parseAbi, getAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const [label, domain, flag] = process.argv.slice(2);
if (!label || !domain) {
  console.error("usage: node claim.mjs <label> <domain> [--send]");
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
function claimAddress() {
  if (process.env.ASI_DNS_CLAIM) return getAddress(process.env.ASI_DNS_CLAIM);
  const run = JSON.parse(readFileSync(join(here, "../broadcast/DeployASI.s.sol/1/run-latest.json"), "utf8"));
  const tx = run.transactions.find((t) => t.contractName === "ASIDNSClaim" && t.transactionType === "CREATE");
  return getAddress(tx.contractAddress);
}

// DNS wire format: "acme.com" -> 0x04 acme 03 com 00
function dnsEncode(name) {
  const parts = name.replace(/\.$/, "").split(".");
  const bytes = [];
  for (const p of parts) {
    const b = Buffer.from(p, "utf8");
    bytes.push(b.length, ...b);
  }
  bytes.push(0);
  return toHex(Uint8Array.from(bytes));
}

const abi = parseAbi([
  "function proveAndClaim(string label, bytes dnsName, (bytes rrset, bytes sig)[] input) returns (address)",
  "function claimDomain(bytes32) view returns (bytes32)",
  "function sunriseEnd() view returns (uint256)",
]);

const rpc = process.env.RPC_URL || "https://ethereum-rpc.publicnode.com";
const pub = createPublicClient({ chain: mainnet, transport: http(rpc) });
const address = claimAddress();

const qname = `_asi.${domain}`;
console.log(`querying ${qname} TXT with DNSSEC proof...`);
const { answer, input } = await proofFor("TXT", qname);
console.log("TXT:", answer.records.map((r) => r.data.map((d) => Buffer.from(d).toString()).join("")));
const args = [label, dnsEncode(domain), input];

const { result: owner } = await pub.simulateContract({ address, abi, functionName: "proveAndClaim", args });
console.log(`simulation OK: ${label}.asi -> ${owner}  (ASIDNSClaim ${address})`);

if (flag !== "--send") {
  console.log("dry run only; add --send to submit");
  process.exit(0);
}
const account = privateKeyToAccount(process.env.PRIVATE_KEY);
const wallet = createWalletClient({ account, chain: mainnet, transport: http(rpc) });
const hash = await wallet.writeContract({ address, abi, functionName: "proveAndClaim", args });
console.log("tx", hash);
const rc = await pub.waitForTransactionReceipt({ hash });
if (rc.status !== "success") {
  console.error("REVERTED", rc);
  process.exit(1);
}
console.log(`claimed ${label}.asi -> ${owner} in block ${rc.blockNumber}`);
