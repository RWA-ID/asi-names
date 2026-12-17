import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodePaymentSignatureHeader } from "@x402/core/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { tidy } from "../src/worker.js";
import { MB, priceCents, type Env } from "../src/config.js";
import { SiteError, checkPath, phishingReason, readSite } from "../src/site.js";

// vite can't resolve node:sqlite by itself
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as any;

// ---------------------------------------------------------------- stand-ins

/** D1 over node:sqlite: same SQL, same constraints. */
function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8"));
  const stmt = (sql: string, args: unknown[] = []): any => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...(args as never[])) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } }),
  });
  return { prepare: (sql: string) => stmt(sql), batch: async (s: any[]) => { for (const x of s) await x.run(); }, raw: db };
}

const pinned = new Set<string>();
let settle: () => unknown, verify: () => unknown, authUsed: boolean, settles: number, uploaded: string, cidNo: number, logs: unknown[], pinataDown: boolean;
let env: Env & { DB: any };
const blocked = new Set<string>();
const TX = `0x${"ab".repeat(32)}`;
const cidFor = (n: number) => `bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fb${"abcdefghij"[n % 10]}di`;

beforeEach(() => {
  pinned.clear(); blocked.clear();
  settles = 0; cidNo = 0; authUsed = false; logs = []; uploaded = ""; pinataDown = false;
  verify = () => ({ isValid: true });
  settle = () => ({ success: true, transaction: TX, network: "eip155:8453" });
  env = { DB: d1(), BLOCKLIST: { get: async (k: string) => (blocked.has(k) ? "x" : null) }, PAY_TO: "0xBa642228ae604eC038B2f73017C7492E245350fe", MAX_TOTAL_MB: "900", MAX_TOTAL_FILES: "450", USDG_ENABLED: "false", PINATA_JWT: "j", MPP_SECRET_KEY: "k".repeat(40), MPPX_STORE: {} } as never;
  vi.stubGlobal("fetch", async (input: any, init: any = {}) => {
    const url = String(input?.url ?? input);
    if (url.includes("pinFileToIPFS")) {
      uploaded = await new Response(init.body).text();
      if (pinataDown) return new Response("no", { status: 500 });
      const cid = cidFor(cidNo); pinned.add(cid);
      return Response.json({ IpfsHash: cid });
    }
    if (url.includes("/pinning/unpin/")) { pinned.delete(url.split("/").pop()!); return new Response("OK"); }
    if (url.includes("/v3/files/public")) { const cid = new URL(url).searchParams.get("cid")!; return Response.json({ data: { files: pinned.has(cid) ? [{ cid }] : [] } }); }
    if (url.endsWith("/verify")) return Response.json(verify());
    if (url.endsWith("/settle")) { settles++; const r = settle(); if (r instanceof Error) throw r; return Response.json({ network: "eip155:8453", ...(r as object) }); }
    if (url.includes("base-rpc.publicnode.com")) {
      const b = JSON.parse(init.body);
      const result = b.method === "eth_call" ? `0x${(authUsed ? "1" : "0").padStart(64, "0")}` : b.method === "eth_blockNumber" ? "0xfffff" : b.params[0].topics[0] === (logs[0] as any)?.topics?.[0] ? logs.map((l: any) => ({ ...l, topics: b.params[0].topics })) : [];
      return Response.json({ jsonrpc: "2.0", id: b.id, result });
    }
    return new Response("");
  });
});
afterEach(() => vi.unstubAllGlobals());

const ctx = { waitUntil() {}, passThroughOnException() {} } as never;
const call = (path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://asi.limo${path}`, init) as never, env, ctx);
const site = (files: unknown[]) => JSON.stringify({ files });
const HOME = { path: "index.html", content: "<h1>hi</h1>" };
const put = async (q = "") => (await (await call(`/api/pin${q}`, { method: "POST", body: site([HOME]) })).json()) as any;
let n = 1;
const proof = (over: any = {}, auth: any = {}) =>
  encodePaymentSignatureHeader({
    x402Version: 2,
    accepted: { scheme: "exact", network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", amount: "250000", payTo: env.PAY_TO, maxTimeoutSeconds: 600, extra: {}, ...over },
    payload: { signature: "0x00", authorization: { from: `0x${"11".repeat(20)}`, to: env.PAY_TO, value: "250000", validAfter: "0", validBefore: String(Math.floor(Date.now() / 1000) + 300), nonce: `0x${String(n++).padStart(64, "0")}`, ...auth } },
  } as never);
const payFor = (id: string, p = proof(), tail = "") => call(`/api/pin/${id}${tail}`, { method: "POST", headers: { "PAYMENT-SIGNATURE": p } });
const status = (id: string) => env.DB.raw.prepare("SELECT * FROM pins WHERE id = ?").get(id) as any;

// ---------------------------------------------------------------- reading a site

const read = async (body: BodyInit, limits = { maxBytes: 100 * MB, maxFiles: 450 }) => {
  const totals = { bytes: 0, files: 0 };
  const out: Record<string, string> = {};
  for await (const e of readSite(new Response(body).body!, limits, totals)) {
    const parts: Uint8Array[] = [];
    for await (const c of e.body) parts.push(c.slice());
    out[e.path] = Buffer.concat(parts).toString("latin1");
  }
  return { out, totals };
};
function tar(files: Record<string, string | Buffer>, flags = "-cf", dir = ".") {
  const root = mkdtempSync(join(tmpdir(), "site-"));
  for (const [p, c] of Object.entries(files)) { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), c); }
  return execFileSync("tar", [flags, "-", "-C", root, dir], { maxBuffer: 1 << 28 });
}

describe("reading a site", () => {
  const long = `assets/${"deep-folder-name/".repeat(8)}${"x".repeat(60)}.js`;
  const files = { "index.html": "<h1>hé</h1>", "a/logo.png": Buffer.from([0, 255, 1, 2]), [long]: "1", _redirects: "/* /index.html 200", "big.txt": "z".repeat(300_000) };
  for (const flags of ["-cf", "-czf"]) {
    it(`tar ${flags}: exact bytes, long names, no directories`, async () => {
      const { out, totals } = await read(tar(files, flags));
      expect(Object.keys(out).sort()).toEqual(Object.keys(files).sort());
      for (const [p, c] of Object.entries(files)) expect(out[p]).toBe(Buffer.from(c as string).toString("latin1"));
      expect(totals).toEqual({ files: 5, bytes: Object.values(files).reduce((s, c) => s + Buffer.from(c as string).length, 0) });
    });
  }
  it("a piped .tar.gz with zero padding after the gzip data", async () => {
    const z = Buffer.concat([tar({ "index.html": "padded" }, "-czf"), Buffer.alloc(3000)]);
    const s = new ReadableStream({
      start(c) { c.enqueue(new Uint8Array(z)); c.close(); },
    }).pipeThrough(new TransformStream()); // stand-in: Node ignores the padding, workerd throws "Trailing bytes"
    expect((await read(s as never)).out["index.html"]).toBe("padded");
  });
  it("tar split into one-byte chunks", async () => {
    const raw = tar({ "index.html": "hello" });
    const s = new ReadableStream({ start(c) { for (const b of raw) c.enqueue(new Uint8Array([b])); c.close(); } });
    expect((await read(s as never)).out["index.html"]).toBe("hello");
  });
  it("JSON with utf8 and base64", async () => {
    expect((await read(site([HOME, { path: "./a.png", content: "AP8=", encoding: "base64" }]))).out).toEqual({ "index.html": "<h1>hi</h1>", "a.png": "\x00\xff" });
  });
  const bad: [string, () => BodyInit][] = [
    ["no index.html at the top", () => tar({ "dist/index.html": "x" })],
    ["cut off", () => tar({ "index.html": "x".repeat(5000) }).subarray(0, 2000)],
    ["cut off between two files", () => tar({ "index.html": "x".repeat(512), "b.txt": "y" }).subarray(0, 2048)],
    ["cut-off gzip", () => { const z = tar({ "index.html": randomBytes(9000) }, "-czf"); return z.subarray(0, z.length / 2); }],
    ["not an archive", () => "x".repeat(2000)],
    ["empty", () => site([])],
    ["twice", () => site([HOME, HOME])],
    ["climbs out", () => site([HOME, { path: "a/../../b.html", content: "" }])],
    ["executable", () => site([HOME, { path: "setup.exe", content: "" }])],
    ["secrets", () => site([HOME, { path: ".env", content: "KEY=1" }])],
    ["password page", () => site([{ path: "index.html", content: '<input type="password">' }])],
    ["bad base64", () => site([HOME, { path: "a.png", content: "@@", encoding: "base64" }])],
    ["bad JSON", () => "{nope"],
  ];
  it.each(bad)("refuses: %s", async (_n, body) => { await expect(read(body())).rejects.toBeInstanceOf(SiteError); });
  it("stops at the size and file limits, also for a gzip bomb", async () => {
    await expect(read(tar({ "index.html": "x", "a.txt": "y".repeat(2 * MB) }, "-czf"), { maxBytes: MB, maxFiles: 9 })).rejects.toThrow(/room for 1 MB/);
    await expect(read(tar({ "index.html": "x", ".DS_Store": "y".repeat(30 * MB) }, "-czf"), { maxBytes: MB, maxFiles: 9 })).rejects.toBeInstanceOf(SiteError);
    await expect(read(site([HOME, { path: "a.txt", content: "" }]), { maxBytes: MB, maxFiles: 1 })).rejects.toThrow(/too many files/);
  });
  it("refuses links, skips junk, and lets honest pages through", async () => {
    const root = mkdtempSync(join(tmpdir(), "ln-"));
    execFileSync("ln", ["-s", "/etc/passwd", join(root, "index.html")]);
    await expect(read(execFileSync("tar", ["-cf", "-", "-C", root, "."]))).rejects.toThrow(/link/);
    expect(checkPath("a/._x.png")).toBeNull();
    expect(phishingReason("<p>We never ask for your private key.</p><input name=q>")).toBeNull();
    expect(phishingReason('<textarea placeholder="Enter your seed phrase">')).toBeTruthy();
  });
});

// ---------------------------------------------------------------- the service

describe("price", () => {
  it("follows the size", () => {
    expect([1, 10 * MB, 10 * MB + 1, 25 * MB, 50 * MB, 100 * MB].map(priceCents)).toEqual([25, 25, 50, 50, 100, 200]);
    expect(() => priceCents(100 * MB + 1)).toThrow();
  });
});

describe("upload and pay", () => {
  it("quotes, takes one payment, and hosts for a year", async () => {
    const up = await put("?name=Alice.asi");
    expect(up).toMatchObject({ price_usd: "0.25", files: 1, name: "alice.asi" });
    expect(uploaded).toContain('filename="site/index.html"');

    const ask = await call(`/api/pin/${up.id}`, { method: "POST" });
    expect(ask.status).toBe(402);
    expect(ask.headers.get("WWW-Authenticate")).toMatch(/^Payment /);
    const req = JSON.parse(atob(ask.headers.get("PAYMENT-REQUIRED")!));
    expect(req.resource.url).toBe(up.pay_url);
    expect(req.accepts).toHaveLength(1);
    expect(req.accepts[0]).toMatchObject({ amount: "250000", payTo: env.PAY_TO, network: "eip155:8453" });

    const p = proof();
    const paid = await payFor(up.id, p);
    expect(paid.status).toBe(200);
    expect(paid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const body = (await paid.json()) as any;
    expect(body).toMatchObject({ status: "active", website: "https://alice.asi.limo", payment: { tx: TX } });
    expect(body.set_website.data).toMatch(/^0x304e6ade/); // setContenthash(bytes32,bytes)
    expect(Date.parse(body.hosted_until) - Date.now()).toBeGreaterThan(364 * 86400_000);
    // Paying again, with the same or a new payment, never charges twice.
    expect((await payFor(up.id, p)).status).toBe(200);
    expect((await payFor(up.id)).status).toBe(200);
    expect(settles).toBe(1);
  });

  it("two payments at once: one is charged", async () => {
    const up = await put();
    const r = await Promise.all([payFor(up.id), payFor(up.id), payFor(up.id)]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409, 409]);
    expect(settles).toBe(1);
  });

  it("one payment can't buy two sites, also at the same moment", async () => {
    const [a, b] = [await put(), await put()];
    const p = proof();
    const r = await Promise.all([payFor(a.id, p), payFor(b.id, p)]);
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    expect(settles).toBe(1);
    expect([status(a.id).status, status(b.id).status].sort()).toEqual(["active", "draft"]);
    expect((await payFor(status(a.id).status === "draft" ? a.id : b.id, p)).status).toBe(402);
  });

  it("refuses a payment for less, another token, another wallet, another chain, or weeks ahead", async () => {
    const up = await put();
    for (const p of [proof({ amount: "1" }), proof({ asset: `0x${"22".repeat(20)}` }), proof({ payTo: `0x${"22".repeat(20)}` }), proof({ network: "eip155:4663" }), proof({}, { validBefore: "9999999999" }), "junk"]) {
      expect((await payFor(up.id, p)).status).toBe(402);
    }
    verify = () => ({ isValid: false, invalidReason: "insufficient_funds" });
    expect(((await (await payFor(up.id)).json()) as any).error).toBe("insufficient_funds");
    expect(settles).toBe(0);
    expect(status(up.id).status).toBe("draft");
  });

  it("a refused settlement charges nothing and can be tried again", async () => {
    const up = await put();
    settle = () => ({ success: false, errorReason: "no", transaction: "" });
    expect((await payFor(up.id)).status).toBe(402);
    expect(status(up.id).status).toBe("draft");
    settle = () => ({ success: true, transaction: TX });
    expect((await payFor(up.id)).status).toBe(200);
  });

  it("believes the chain when the facilitator says no but the money moved", async () => {
    const up = await put();
    settle = () => ({ success: false, errorReason: "timeout", transaction: "" });
    authUsed = true;
    logs = [{ address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", topics: ["0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5", `0x${"11".repeat(20).padStart(64, "0")}`, `0x${"0".repeat(64)}`], data: "0x", blockNumber: "0x1", transactionHash: TX, transactionIndex: "0x0", blockHash: TX, logIndex: "0x0", removed: false }];
    expect((await payFor(up.id)).status).toBe(200);
  });

  it("an unclear settlement waits for the chain, then resolves either way", async () => {
    const [a, b] = [await put(), await put()];
    settle = () => new Error("gateway timeout");
    expect((await payFor(a.id)).status).toBe(202);
    expect((await payFor(a.id)).status).toBe(409); // a second payment is not taken meanwhile
    expect((await payFor(b.id)).status).toBe(202);
    env.DB.raw.exec("UPDATE payments SET created_at = created_at - 200");
    await tidy(env);
    expect(status(a.id).status).toBe("settling"); // still could land
    env.DB.raw.exec(`UPDATE payments SET settle_by = settle_by - 1000 WHERE pin_id = '${b.id}'`);
    await tidy(env);
    expect([status(a.id).status, status(b.id).status]).toEqual(["settling", "draft"]);
    expect(settles).toBe(2);
  });

  it("takes no money once the files are gone", async () => {
    const up = await put();
    pinned.clear();
    expect((await payFor(up.id)).status).toBe(410);
    expect(settles).toBe(0);
  });

  it("renews for a year from the old end date", async () => {
    const up = await put();
    expect((await payFor(up.id, proof(), "/renew")).status).toBe(409);
    await payFor(up.id);
    const before = status(up.id).expires_at;
    expect((await call(`/api/pin/${up.id}/renew`, { method: "POST" })).status).toBe(402);
    const p = proof();
    await Promise.all([payFor(up.id, p, "/renew"), payFor(up.id, p, "/renew")]);
    expect(status(up.id).expires_at - before).toBe(365 * 86400);
  });
});

describe("upload and pay in one request (/api/site)", () => {
  const send = (body: BodyInit, p?: string) => call("/api/site", { method: "POST", body, headers: p ? { "PAYMENT-SIGNATURE": p } : {} });
  it("402 without a payment, x402 only, priced by size", async () => {
    const r = await send(site([HOME]));
    expect(r.status).toBe(402);
    expect(r.headers.get("WWW-Authenticate")).toBeNull();
    expect(JSON.parse(atob(r.headers.get("PAYMENT-REQUIRED")!)).accepts[0]).toMatchObject({ amount: "250000" });
    expect(pinned.size).toBe(0);
  });
  it("uploads and charges once", async () => {
    const p = proof({}, {});
    const r = await send(site([HOME]), p);
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).status).toBe("active");
    expect(settles).toBe(1);
    expect((await send(site([HOME]), p)).status).toBe(200); // retry: same answer
    expect(settles).toBe(1);
  });
  it("a bad payment costs no storage", async () => {
    verify = () => ({ isValid: false, invalidReason: "insufficient_funds" });
    expect((await send(site([HOME]), proof())).status).toBe(402);
    expect(pinned.size).toBe(0);
  });
  it("paid too little for the size: nothing charged, pay_url left", async () => {
    const big = site([HOME, { path: "a.txt", content: "z".repeat(11 * MB) }]);
    const r = await send(big, proof());
    expect(r.status).toBe(402);
    const b = (await r.json()) as any;
    expect(b).toMatchObject({ price_usd: "0.50" });
    expect(b.pay_url).toContain(b.id);
    expect(settles).toBe(0);
  });
});

describe("limits and cleanup", () => {
  it("stops uploads before the Pinata plan is full", async () => {
    env.MAX_TOTAL_FILES = "1";
    expect((await put()).id).toBeTruthy();
    const r = await call("/api/pin", { method: "POST", body: site([HOME]) });
    expect(r.status).toBe(503);
  });
  it("refuses a blocked site, a bad name, and reports a storage failure", async () => {
    blocked.add(`cid:${cidFor(0)}`);
    expect((await call("/api/pin", { method: "POST", body: site([HOME]) })).status).toBe(451);
    expect(pinned.size).toBe(0);
    expect((await call("/api/pin?name=vitalik.eth", { method: "POST", body: site([HOME]) })).status).toBe(400);
    pinataDown = true;
    expect((await call("/api/pin", { method: "POST", body: site([HOME]) })).status).toBe(502);
  });
  it("a bad file in a tar is reported as such, not as a storage failure", async () => {
    const r = await call("/api/pin", { method: "POST", body: tar({ "index.html": "x", "a.exe": "x" }) });
    expect(r.status).toBe(400);
    expect(((await r.json()) as any).error).toContain(".exe");
  });
  it("deletes unpaid uploads, but never files a paid site shares", async () => {
    const [paid, unpaid] = [await put(), await put()]; // same content, same CID
    await payFor(paid.id);
    cidNo = 1;
    const other = await put();
    env.DB.raw.exec("UPDATE pins SET expires_at = 1 WHERE status = 'draft'");
    await tidy(env);
    expect([status(unpaid.id), status(other.id)]).toEqual([undefined, undefined]);
    expect([...pinned]).toEqual([cidFor(0)]);
  });
  it("keeps an expired site for 30 more days, then removes it", async () => {
    const up = await put();
    await payFor(up.id);
    const t = Math.floor(Date.now() / 1000);
    env.DB.raw.exec(`UPDATE pins SET expires_at = ${t - 29 * 86400}`);
    await tidy(env);
    expect(status(up.id).status).toBe("active");
    env.DB.raw.exec(`UPDATE pins SET expires_at = ${t - 31 * 86400}`);
    await tidy(env);
    expect(status(up.id).status).toBe("expired");
    expect(pinned.size).toBe(0);
  });
});
