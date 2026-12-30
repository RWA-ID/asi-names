// Runs every step of the guide against an anvil fork of Ethereum mainnet, with the local Turnkey
// stand-in (fake-turnkey.ts). Usage: FORK_URL=<mainnet rpc> npx tsx run.ts
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { generateP256KeyPair } from "@turnkey/crypto";
import { createTestClient, getAddress, http, isAddressEqual, parseEther, recoverTypedDataAddress, type Hex } from "viem";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";
import { registerName } from "@asi-names/sdk";
import { startFakeTurnkey } from "./fake-turnkey.ts";

const FORK_PORT = 8611;
const TK_PORT = 8612;
const LOCAL_402_PORT = 8613;
const LIVE_DEMO = "https://test.asinames.xyz/hello";

const results: Array<[string, boolean, string?]> = [];
const check = (name: string, ok: boolean, info?: string) => {
  results.push([name, ok, info]);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? `  (${info})` : ""}`);
};

const forkUrl = process.env.FORK_URL;
if (!forkUrl) throw new Error("FORK_URL (a mainnet RPC) is required");

const anvil = spawn("anvil", ["--fork-url", forkUrl, "--port", String(FORK_PORT), "--block-time", "1", "--silent"], { stdio: "ignore" });
const rpc = `http://127.0.0.1:${FORK_PORT}`;
const testClient = createTestClient({ chain: mainnet, mode: "anvil", transport: http(rpc) });
for (let i = 0; ; i++) {
  try { await testClient.request({ method: "eth_chainId" }); break; } catch { if (i > 60) throw new Error("anvil did not start"); await new Promise((r) => setTimeout(r, 1000)); }
}

// Keys: the agent's wallet key (inside the stand-in "enclave") and two API keys (root + agent).
const walletKey = generatePrivateKey();
const agentAddress = privateKeyToAccount(walletKey).address;
const rootKey = generateP256KeyPair();
const agentKey = generateP256KeyPair();
const fake = await startFakeTurnkey({
  port: TK_PORT,
  organizationId: "org-harness",
  apiPublicKeys: [rootKey.publicKey, agentKey.publicKey],
  walletKey,
});
Object.assign(process.env, {
  TURNKEY_API_BASE_URL: fake.url,
  TURNKEY_ORGANIZATION_ID: "org-harness",
  TURNKEY_ROOT_API_PUBLIC_KEY: rootKey.publicKey,
  TURNKEY_ROOT_API_PRIVATE_KEY: rootKey.privateKey,
  TURNKEY_AGENT_API_PUBLIC_KEY: agentKey.publicKey,
  TURNKEY_AGENT_API_PRIVATE_KEY: agentKey.privateKey,
  TURNKEY_AGENT_USER_ID: "user-agent-harness",
  TURNKEY_SIGN_WITH: agentAddress,
  MAINNET_RPC_URL: rpc,
});
await testClient.setBalance({ address: agentAddress, value: parseEther("0.05") });

const { createAgent, createAgentPolicies, payWithPayeeCheck } = await import("./guide.ts");

let exitCode = 0;
try {
  // 1. Turnkey account
  const { account, publicClient, walletClient, asi } = await createAgent();
  check("createAccount returns the Turnkey wallet address", isAddressEqual(account.address, agentAddress), account.address);

  // 2. Register a name, signed through Turnkey
  const label = `turnkey-demo-${Math.random().toString(16).slice(2, 6)}`;
  const name = `${label}.asi`;
  const price = await asi.getPrice(name, { years: 1 });
  const t0 = Date.now();
  const reg = await registerName(asi, walletClient, { name, years: 1, records: { address: account.address }, wrap: false }, (p) => {
    if (p.step === "tx-mined") console.log(`      mined: ${p.description}`);
  });
  const owner = await asi.getOwner(name);
  check("register: owner is the Turnkey wallet", !!owner.owner && isAddressEqual(owner.owner, agentAddress) && !owner.wrapped,
    `${name}, ${reg.hashes.length} txs, ${Math.round((Date.now() - t0) / 1000)}s, price ${price.total} wei`);
  const resolved = await asi.getAddress(name, { chainId: 8453 });
  check("register: name resolves to the wallet on Base", !!resolved && isAddressEqual(resolved, agentAddress));
  check("register: every tx went through Turnkey sign_transaction",
    fake.activities.filter((a) => a.endsWith("/sign_transaction")).length === reg.hashes.length, `${reg.hashes.length}`);

  // 3. Policies from names
  const { payees, policies } = await createAgentPolicies(asi, ["test.asi", name]);
  const payeeCondition = policies[1].condition;
  check("policy: test.asi resolved into the allowlist",
    payeeCondition.includes("0x924F200B13B25Eef95022a8903CB428cF6371124"), payees["test.asi"]);
  check("policy: the new name resolved into the allowlist", payeeCondition.includes(account.address));
  check("policy: both policies sent with the root key", fake.policies.length === 2);
  let refused = "";
  try { await createAgentPolicies(asi, ["no-such-name-zz9.asi"]); } catch (e) { refused = (e as Error).message; }
  check("policy: an unresolvable name stops the setup", refused.includes("has no address for Base"), refused);

  // 4a. Live 402 from test.asinames.xyz. The paid retry is intercepted, so nothing settles and no USDC moves.
  let captured: string | null = null;
  const intercept: typeof fetch = async (input, init) => {
    const req = new Request(input as RequestInfo, init);
    const sig = req.headers.get("PAYMENT-SIGNATURE") ?? req.headers.get("X-PAYMENT");
    if (sig) { captured = sig; return new Response('{"intercepted":true}', { status: 200 }); }
    return fetch(req);
  };
  const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
  // Recover against the domain USDC on Base actually uses, never the one the signer received.
  const recoverReal = (p: { payload: { authorization: Record<string, string>; signature: Hex } }, extra: { name: string; version: string }) => {
    const a = p.payload.authorization;
    return recoverTypedDataAddress({
      domain: { name: extra.name, version: extra.version, chainId: 8453, verifyingContract: USDC_BASE },
      types: { TransferWithAuthorization: [
        { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
      primaryType: "TransferWithAuthorization",
      message: { from: getAddress(a.from), to: getAddress(a.to), value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce as Hex },
      signature: p.payload.signature,
    });
  };
  const extraOf = (p: { accepted?: { extra?: { name: string; version: string } } }) => p.accepted?.extra ?? { name: "USD Coin", version: "2" };

  // Baseline: the pattern in Turnkey's agentic-payments docs, new ExactEvmScheme(turnkeyAccount).
  {
    const b = fake.signed712.length;
    const c = new x402Client();
    c.register("eip155:*", new ExactEvmScheme(account));
    await wrapFetchWithPayment(intercept, c)(LIVE_DEMO);
    const got = JSON.parse(fake.signed712.slice(b).find((p) => p.encoding === "PAYLOAD_ENCODING_EIP712")!.payload as string);
    const p = JSON.parse(Buffer.from(captured!, "base64").toString("utf8"));
    const rec = await recoverReal(p, extraOf(p));
    check("baseline (docs pattern): Turnkey receives an EMPTY EIP-712 domain", JSON.stringify(got.domain) === "{}", JSON.stringify(got.domain));
    check("baseline (docs pattern): signature does NOT verify against USDC's real domain", !isAddressEqual(rec, agentAddress), `recovers to ${rec}`);
    captured = null;
  }

  const before = fake.signed712.length;
  const res = await payWithPayeeCheck(walletClient, publicClient, LIVE_DEMO, undefined, intercept);
  check("x402 live: payee check passed and a payment was signed", res.status === 200 && !!captured);
  const payload = JSON.parse(Buffer.from(captured!, "base64").toString("utf8"));
  const auth = payload.payload.authorization;
  check("x402 live: authorization pays test.asi's address", isAddressEqual(auth.to, "0x924F200B13B25Eef95022a8903CB428cF6371124"), auth.to);
  const sent = fake.signed712.slice(before).find((p) => p.encoding === "PAYLOAD_ENCODING_EIP712");
  check("x402 live: Turnkey received the typed data (EIP712 encoding, parseable by policies)", !!sent);
  const typed = JSON.parse(sent!.payload as string);
  const signer = await recoverReal(payload, extraOf(payload));
  check("x402 live: signature verifies against USDC's real domain (Turnkey wallet)", isAddressEqual(signer, agentAddress), signer);
  // The fields the payee policy reads, checked against the condition that was created.
  const fields = {
    chain_id: Number(typed.domain.chainId),
    verifying_contract: typed.domain.verifyingContract,
    primary_type: typed.primaryType,
    to: typed.message.to as string,
    value: BigInt(typed.message.value),
  };
  check("x402 live: typed data matches the payee policy fields",
    fields.chain_id === 8453 && !!fields.verifying_contract && isAddressEqual(fields.verifying_contract, USDC_BASE) &&
    fields.primary_type === "TransferWithAuthorization" &&
    payeeCondition.toLowerCase().includes(`'${fields.to.toLowerCase()}'`) && fields.value <= 1_000_000n,
    JSON.stringify({ ...fields, value: String(fields.value) }));

  // 4b/4c. Same 402 served from another origin, and a 402 with no payee name: refused before signing.
  const live402 = await fetch(LIVE_DEMO);
  const header = live402.headers.get("payment-required")!;
  const noName = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(header, "base64").toString()), extensions: {} })).toString("base64");
  const server = createServer((req, res) => {
    res.writeHead(402, { "content-type": "application/json", "PAYMENT-REQUIRED": req.url === "/noname" ? noName : header });
    res.end("{}");
  });
  await new Promise<void>((r) => server.listen(LOCAL_402_PORT, "127.0.0.1", r));
  for (const [path, want] of [["/hello", "origin-not-listed"], ["/noname", "names no payee"]] as const) {
    const n = fake.signed712.length;
    let err = "";
    try {
      const r = await payWithPayeeCheck(walletClient, publicClient, `http://127.0.0.1:${LOCAL_402_PORT}${path}`);
      err = `status ${r.status}`;
    } catch (e) { err = (e as Error).message; }
    check(`x402 refuse ${path}: aborted before Turnkey signed`, err.includes(want) && fake.signed712.length === n, err.slice(0, 140));
  }
  server.close();
} catch (e) {
  console.error(e);
  exitCode = 1;
} finally {
  await fake.close();
  anvil.kill();
}
const failed = results.filter((r) => !r[1]).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed || exitCode ? 1 : 0);
