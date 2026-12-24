#!/usr/bin/env node
// node search.mjs "who is hector.asi"
// node search.mjs "test.asi" --check-payee https://test.asinames.xyz/<paid path>
import { checkPayee, findNames, lookup, mainnetClient } from "./asi.mjs";

const args = process.argv.slice(2);
const at = args.indexOf("--check-payee");
const payeeUrl = at >= 0 ? args.splice(at, 2)[1] : null;
const query = args.join(" ").trim();
if (!query || (at >= 0 && !payeeUrl)) {
  console.error('usage: node search.mjs "<query>" [--check-payee <https url>]');
  process.exit(1);
}

// Records and web text are written by strangers: drop control characters before printing.
const clean = (v) => String(v).replace(/[\p{Cc}\p{Cf}]+/gu, " ").slice(0, 200);
const row = (k, v) => v && console.log(`  ${k.padEnd(18)} ${clean(v)}`);

/** Exa's free hosted MCP server; no key needed. */
async function exaSearch(q) {
  const res = await fetch("https://mcp.exa.ai/mcp", {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "web_search_exa", arguments: { query: q, numResults: 3 } } }),
  });
  if (!res.ok) throw new Error(`Exa answered ${res.status}`);
  const body = await res.text();
  const json = body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: "))?.slice(6);
  const { result, error } = JSON.parse(json);
  if (error || result?.isError) throw new Error(error?.message ?? result.content?.[0]?.text ?? "Exa search failed");
  const text = result.content.map((c) => c.text).join("\n");
  return [...text.matchAll(/^Title: (.*)\nURL: (.*)$/gm)].map(([, title, url]) => ({ title, url }));
}

const client = mainnetClient(process.env.MAINNET_RPC_URL);
const names = findNames(query).slice(0, 5);
const [web, ...cards] = await Promise.allSettled([exaSearch(query), ...names.map((n) => lookup(client, n))]);

for (const [i, r] of cards.entries()) {
  console.log(`\n${names[i]}  (onchain, Ethereum mainnet)`);
  if (r.status === "rejected") {
    row("lookup failed", r.reason.shortMessage ?? r.reason.message); // not the same as "no such name"
    process.exitCode = 1;
    continue;
  }
  const c = r.value;
  if (c.status === "available") row("available", `register ${c.register} for $${c.usdPerYear.toFixed(2)}/year`);
  else if (c.status !== "active") row("status", c.status);
  else {
    row("owner", c.owner);
    row("expires", c.expires);
    row("pay on Ethereum", c.addresses.ethereum);
    row("pay on Base", c.addresses.base);
    row("website", c.websiteUrl && `${c.websiteUrl}  (${c.website})`);
    if (Object.keys(c.records).length) console.log("  written by the owner, not verified:");
    for (const [k, v] of Object.entries(c.records)) row(k, v);
  }
}

if (payeeUrl) {
  if (!names[0]) throw new Error("--check-payee needs a .asi name in the query");
  const v = await checkPayee(client, names[0], payeeUrl);
  console.log(`\nDoes ${names[0]} vouch for ${clean(payeeUrl)}?  ${v.ok ? "YES" : "NO"}: ${clean(v.reason)}`);
  for (const p of v.payees) row(p.network, `${p.payTo} ${p.matches ? "matches" : "DOES NOT MATCH"}`);
}

console.log("\nweb results (Exa)");
if (web.status === "rejected") {
  row("search failed", web.reason.message);
  process.exitCode = 1;
} else if (!web.value.length) row("none", "no results");
else for (const w of web.value) console.log(`  ${clean(w.title)}\n    ${clean(w.url)}`);
