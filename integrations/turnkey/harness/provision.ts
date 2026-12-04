// One-time setup for the live run: with the ROOT API key, create a non-root agent user (API key
// generated here, private half never leaves this machine) and an Ethereum wallet for it.
// Writes everything to .env.live (gitignored). Prints no secrets.
// Usage: npx tsx provision.ts ~/Downloads/ASIturnkeyRoot
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Turnkey, DEFAULT_ETHEREUM_ACCOUNTS } from "@turnkey/sdk-server";
import { generateP256KeyPair } from "@turnkey/crypto";

const OUT = new URL("./.env.live", import.meta.url).pathname;
if (existsSync(OUT)) throw new Error(`${OUT} exists: already provisioned, refusing to create a second agent`);

const rootFile = process.argv[2];
if (!rootFile) throw new Error("usage: npx tsx provision.ts <root key file>");
const env: Record<string, string> = {};
for (const line of readFileSync(rootFile, "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"\s]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}
for (const k of ["TURNKEY_ORGANIZATION_ID", "TURNKEY_ROOT_API_PUBLIC_KEY", "TURNKEY_ROOT_API_PRIVATE_KEY"])
  if (!env[k]) throw new Error(`${k} missing in ${rootFile}`);

const API = "https://api.turnkey.com";
const root = new Turnkey({
  apiBaseUrl: API,
  apiPublicKey: env.TURNKEY_ROOT_API_PUBLIC_KEY,
  apiPrivateKey: env.TURNKEY_ROOT_API_PRIVATE_KEY,
  defaultOrganizationId: env.TURNKEY_ORGANIZATION_ID,
}).apiClient();

const me = await root.getWhoami({ organizationId: env.TURNKEY_ORGANIZATION_ID });
console.log(`root key OK: organization "${me.organizationName}", user "${me.username}"`);

const agentKey = generateP256KeyPair();
const { userIds } = await root.createUsers({
  users: [{
    userName: "asi-agent",
    apiKeys: [{ apiKeyName: "asi-agent-key", publicKey: agentKey.publicKey, curveType: "API_KEY_CURVE_P256" }],
    authenticators: [],
    oauthProviders: [],
    userTags: [],
  }],
});
const agentUserId = userIds[0];
console.log(`agent user created (non-root): ${agentUserId}`);

const { walletId, addresses } = await root.createWallet({
  walletName: "asi-agent-wallet",
  accounts: DEFAULT_ETHEREUM_ACCOUNTS,
});
const signWith = addresses[0];
console.log(`agent wallet created: ${walletId}, Ethereum address ${signWith}`);

writeFileSync(OUT, [
  `TURNKEY_API_BASE_URL=${API}`,
  `TURNKEY_ORGANIZATION_ID=${env.TURNKEY_ORGANIZATION_ID}`,
  `TURNKEY_ROOT_API_PUBLIC_KEY=${env.TURNKEY_ROOT_API_PUBLIC_KEY}`,
  `TURNKEY_ROOT_API_PRIVATE_KEY=${env.TURNKEY_ROOT_API_PRIVATE_KEY}`,
  `TURNKEY_AGENT_API_PUBLIC_KEY=${agentKey.publicKey}`,
  `TURNKEY_AGENT_API_PRIVATE_KEY=${agentKey.privateKey}`,
  `TURNKEY_AGENT_USER_ID=${agentUserId}`,
  `TURNKEY_WALLET_ID=${walletId}`,
  `TURNKEY_SIGN_WITH=${signWith}`,
  "",
].join("\n"), { mode: 0o600 });
console.log(`wrote ${OUT} (mode 600)`);
