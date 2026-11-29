// Pin out/ to IPFS via Pinata (shared local pin key, PINATA_JWT in .env.local; never in the bundle).
// Usage: npm run build && node scripts/pin.mjs
// Root-absolute paths (/_next/...) are fine: the names.asi mirror is served from SUBDOMAIN gateways
// (https://<cid>.ipfs.dweb.link/), where the site sits at "/". Path gateways (/ipfs/<cid>/) won't work.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const envFile = join(root, ".env.local");
const env = existsSync(envFile)
  ? Object.fromEntries(readFileSync(envFile, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]))
  : {};
const JWT = process.env.PINATA_JWT || env.PINATA_JWT;
if (!JWT) { console.error("PINATA_JWT not set (.env.local)"); process.exit(1); }

const OUT = join(root, "out");
if (!existsSync(join(OUT, "index.html"))) { console.error("out/index.html missing: run npm run build"); process.exit(1); }
const walk = (dir, acc = []) => { for (const n of readdirSync(dir)) { if (n.startsWith(".")) continue; const f = join(dir, n); statSync(f).isDirectory() ? walk(f, acc) : acc.push(f); } return acc; };
const files = walk(OUT);
for (const f of files) {
  if (!/\.(js|html|css|json|txt)$/.test(f)) continue;
  if (readFileSync(f, "utf8").includes(JWT.slice(-24))) { console.error("Pinata JWT found in", f); process.exit(1); }
}
const form = new FormData();
for (const f of files) form.append("file", new Blob([readFileSync(f)]), `asinames/${relative(OUT, f)}`);
form.append("pinataMetadata", JSON.stringify({ name: `names.asi ${new Date().toISOString().slice(0, 16)}` }));
form.append("pinataOptions", JSON.stringify({ cidVersion: 1, wrapWithDirectory: false }));
console.log(`Pinning ${files.length} files…`);
const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", { method: "POST", headers: { Authorization: `Bearer ${JWT}` }, body: form });
const text = await res.text();
if (!res.ok) { console.error("Pin failed:", res.status, text); process.exit(1); }
const { IpfsHash } = JSON.parse(text);
console.log(`CID: ${IpfsHash}`);
console.log(`Mirror: https://${IpfsHash}.ipfs.dweb.link/`);
console.log(`contenthash: ipfs://${IpfsHash}`);
