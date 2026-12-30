// Live run against api.turnkey.com and Ethereum mainnet / Base, using .env.live.
// Steps (pass names as args to run a subset): docs-domain policies deny register pay
//   docs-domain: root-signed x402 payload via new ExactEvmScheme(account); paid retry intercepted, nothing settles
//   policies:    create the guide's two policies (root key)
//   deny:        agent signs a USDC authorization to a non-allowlisted address -> Turnkey must refuse
//   register:    agent registers $NAME (default tkdemo.asi) under the policy  -> REAL ETH
//   pay:         agent pays https://test.asinames.xyz/hello $0.001 with the payee check -> REAL USDC
import { readFileSync } from "node:fs";
import { Turnkey } from "@turnkey/sdk-server";
import { createAccount } from "@turnkey/viem";
import { getAddress, isAddressEqual, recoverTypedDataAddress, type Hex } from "viem";
import { registerName } from "@asi-names/sdk";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";

const env = Object.fromEntries(
  readFileSync(new URL("./.env.live", import.meta.url), "utf8").split("\n").filter(Boolean)
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const alchemy = readFileSync(`${process.env.HOME}/Downloads/ASIalchemyKey`, "utf8").trim();
Object.assign(process.env, env, {
  MAINNET_RPC_URL: alchemy.startsWith("http") ? alchemy : `https://eth-mainnet.g.alchemy.com/v2/${alchemy}`,
});
const { createAgent, createAgentPolicies, payWithPayeeCheck } = await import("./guide.ts");

const steps = process.argv.slice(2);
const want = (s: string) => steps.length === 0 || steps.includes(s);
const NAME = process.env.NAME ?? "tkdemo.asi";
const DEMO = "https://test.asinames.xyz/hello";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const AUTH_TYPES = { TransferWithAuthorization: [
  { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
  { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] } as const;
const log = (s: string) => console.log(s);

const { account, publicClient, walletClient, asi } = await createAgent();
log(`agent ${account.address}`);

if (want("docs-domain")) {
  // Root bypasses policies, so this isolates what Turnkey signs for an empty-domain payload.
  const rootClient = new Turnkey({
    apiBaseUrl: env.TURNKEY_API_BASE_URL, apiPublicKey: env.TURNKEY_ROOT_API_PUBLIC_KEY,
    apiPrivateKey: env.TURNKEY_ROOT_API_PRIVATE_KEY, defaultOrganizationId: env.TURNKEY_ORGANIZATION_ID,
  }).apiClient();
  const rootAccount = await createAccount({ client: rootClient, organizationId: env.TURNKEY_ORGANIZATION_ID, signWith: env.TURNKEY_SIGN_WITH });
  let captured: string | null = null;
  const intercept: typeof fetch = async (input, init) => {
    const req = new Request(input as RequestInfo, init);
    const sig = req.headers.get("PAYMENT-SIGNATURE") ?? req.headers.get("X-PAYMENT");
    if (sig) { captured = sig; return new Response("{}", { status: 200 }); }
    return fetch(req);
  };
  const c = new x402Client();
  c.register("eip155:*", new ExactEvmScheme(rootAccount));
  await wrapFetchWithPayment(intercept, c)(DEMO);
  const p = JSON.parse(Buffer.from(captured!, "base64").toString("utf8"));
  const a = p.payload.authorization;
  const extra = p.accepted?.extra ?? { name: "USD Coin", version: "2" };
  const msg = { from: getAddress(a.from), to: getAddress(a.to), value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce as Hex };
  const real = await recoverTypedDataAddress({ domain: { name: extra.name, version: extra.version, chainId: 8453, verifyingContract: USDC_BASE }, types: AUTH_TYPES, primaryType: "TransferWithAuthorization", message: msg, signature: p.payload.signature });
  const empty = await recoverTypedDataAddress({ domain: {}, types: AUTH_TYPES, primaryType: "TransferWithAuthorization", message: msg, signature: p.payload.signature });
  log(`docs-domain: vs USDC's real domain -> ${real} ${isAddressEqual(real, account.address) ? "(VALID: Turnkey fills the domain)" : "(INVALID)"}`);
  log(`docs-domain: vs an empty domain     -> ${empty} ${isAddressEqual(empty, account.address) ? "(Turnkey signed the EMPTY domain)" : ""}`);
}

if (want("policies")) {
  const { payees, policies } = await createAgentPolicies(asi, ["test.asi", "x402.asi"]);
  log(`policies: created ${policies.length}; payees ${JSON.stringify(payees)}`);
}

if (want("deny")) {
  const now = BigInt(Math.floor(Date.now() / 1000));
  try {
    const sig = await walletClient.signTypedData({
      domain: { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: USDC_BASE },
      types: AUTH_TYPES, primaryType: "TransferWithAuthorization",
      message: { from: account.address, to: "0x000000000000000000000000000000000000dEaD", value: 1000n, validAfter: 0n, validBefore: now + 300n, nonce: `0x${"11".repeat(32)}` },
    });
    log(`deny: FAIL - Turnkey signed a payment to a non-allowlisted address: ${sig.slice(0, 20)}…`);
  } catch (e) {
    log(`deny: PASS - refused: ${(e as Error).message.split("\n")[0].slice(0, 200)}`);
  }
}

if (want("register")) {
  if (!(await asi.isAvailable(NAME))) throw new Error(`${NAME} is not available`);
  const r = await registerName(asi, walletClient, { name: NAME, years: 1, records: { address: account.address }, wrap: false }, (p) => {
    if (p.step === "tx-sent" || p.step === "tx-mined") log(`register: ${p.step} ${p.description} ${p.hash}`);
  });
  const owner = await asi.getOwner(NAME);
  log(`register: ${NAME} owner ${owner.owner} wrapped ${owner.wrapped}; resolves on Base to ${await asi.getAddress(NAME, { chainId: 8453 })}; txs ${r.hashes.join(", ")}`);
}

if (want("pay")) {
  const res = await payWithPayeeCheck(walletClient, publicClient, DEMO);
  const settle = res.headers.get("PAYMENT-RESPONSE");
  log(`pay: status ${res.status}; body ${(await res.text()).slice(0, 200)}`);
  if (settle) log(`pay: settlement ${Buffer.from(settle, "base64").toString("utf8").slice(0, 400)}`);
}
