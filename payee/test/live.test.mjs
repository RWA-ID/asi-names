// Live reads against the .asi contracts on Ethereum mainnet. RPC: ASI_RPC or publicnode.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicClient, http } from "viem";
import { mainnet } from "viem/chains";
import { verifyAsiPayee, asiReader } from "../dist/index.js";

const client = createPublicClient({ chain: mainnet, transport: http(process.env.ASI_RPC ?? "https://ethereum-rpc.publicnode.com") });
const PAY = "0x209693Bc6afc0C5328bA36FaF03C514EF312287C";
const challenge = (name) => ({ accepts: [{ network: "eip155:8453", payTo: PAY }], extensions: { "payee-name": { info: { name } } } });

test("live: a registered .asi name reads its expiry from the .asi registrar", async () => {
  const exp = await asiReader(client).nameExpires("alliance");
  assert.ok(exp > 0n, "alliance.asi has an expiry");
  const [v] = await verifyAsiPayee(challenge("alliance.asi"), "https://example.com", client);
  assert.notEqual(v.reason, "resolution-failed", JSON.stringify(v));
  assert.notEqual(v.reason, "name-expired", JSON.stringify(v));
  console.log("alliance.asi →", v);
});

test("live: an unregistered .asi name is expired, detail says not registered", async () => {
  const [v] = await verifyAsiPayee(challenge("zz9q7x-not-registered-402.asi"), "https://example.com", client);
  assert.equal(v.reason, "name-expired");
  assert.equal(v.detail?.got, "not registered");
});

test("live: a .eth name is refused as unsupported", async () => {
  const [v] = await verifyAsiPayee(challenge("x402id.402api.eth"), "https://api.x402id.dev", client);
  assert.equal(v.reason, "unsupported-name");
});

test("live: x402.asi resolves its default EVM address through the .asi UniversalResolver", async () => {
  const r = asiReader(client);
  const addr = await r.addr("x402.asi", 0x80000000n);
  assert.match(addr ?? "", /^0x[0-9a-fA-F]{40}$/, "x402.asi has a default EVM record");
  // Base has no record of its own, so the verifier falls back to the default:
  // a payTo equal to it on Base is payee-bound once the origin is listed.
  const reader = { ...r, text: async (n, key) => (key === "org.x402.origins" ? "https://api.example.com" : r.text(n, key)) };
  const pr = { accepts: [{ network: "eip155:8453", payTo: addr }], extensions: { "payee-name": { info: { name: "x402.asi" } } } };
  const [v] = await verifyAsiPayee(pr, "https://api.example.com", reader);
  assert.equal(v.verdict, true, JSON.stringify(v));
  assert.equal(v.matched_by, "addr");
  const [w] = await verifyAsiPayee({ ...pr, accepts: [{ network: "eip155:8453", payTo: PAY }] }, "https://api.example.com", reader);
  assert.equal(w.reason, "payto-not-listed");
});

test("live: human adds a proof-of-human field and leaves the verdict alone", async () => {
  const pr = { accepts: [{ network: "eip155:8453", payTo: PAY }], extensions: { "payee-name": { info: { name: "test.asi" } } } };
  const [v] = await verifyAsiPayee(pr, "https://test.asinames.xyz", client, { human: true });
  assert.notEqual(v.reason, "resolution-failed", JSON.stringify(v));
  assert.equal(v.human?.name, "test.asi");
  assert.equal(v.human?.network, "celo");
  assert.notEqual(v.human?.verified, true); // no mainnet Self agent for test.asi
  console.log("test.asi human →", v.human?.reason);
});
