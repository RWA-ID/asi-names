import { afterEach, describe, expect, it, vi } from "vitest";

const getContenthash = vi.hoisted(() => vi.fn<(name: string) => Promise<string | null>>());
vi.mock("@asi-names/sdk", async (original) => ({ ...(await original<object>()), createAsiClient: () => ({ getContenthash }) }));

import worker, { matchRedirect, nameFromHost, parseContent, safePath, type Env } from "../src/worker.js";

const CID = "bafybeicjx3u4vnzyv3awmkin6k7s3cvmlv46og7e6g57ejk6umxlc5v42e";
const OURS = "https://ipfs.hectormorel.xyz";
const PUBLIC = "https://ipfs.filebase.io";

function setup(files: Record<string, () => Response>, blocked: string[] = []) {
  getContenthash.mockResolvedValue(`ipfs://${CID}`);
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (u: string) => {
    calls.push(u);
    return files[u]?.() ?? new Response("no", { status: u.startsWith(OURS) ? 403 : 404 });
  });
  const env = {
    ASSETS: { fetch: async () => new Response("home") },
    BLOCKLIST: { get: async (k: string) => (blocked.includes(k) ? "phishing" : null) },
  } as unknown as Env;
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const get = (url: string, init?: RequestInit) => worker.fetch(new Request(url, { headers: { accept: "text/html" }, ...init }) as never, env, ctx);
  return { get, calls };
}
const html = (s: string) => () => new Response(s, { headers: { "content-type": "text/html", "set-cookie": "x=1", "content-security-policy": "default-src 'self'" } });

afterEach(() => { vi.unstubAllGlobals(); getContenthash.mockReset(); });

describe("parsing", () => {
  it("maps hosts to names", () => {
    expect(nameFromHost("names.asi.limo")).toBe("names.asi");
    expect(nameFromHost("a.names.asi.limo")).toBe("a.names.asi");
    expect(nameFromHost("xn--ls8h.asi.limo")).toBe("💩.asi");
    expect(() => nameFromHost("a_b.asi.limo")).toThrow();
  });
  it("accepts only real IPFS/IPNS content", () => {
    expect(parseContent(null)).toBeNull();
    expect(parseContent(`ipfs://${CID}`)).toEqual({ proto: "ipfs", cid: CID });
    expect(parseContent("ipfs://../../evil")).toBe("unsupported");
    expect(parseContent("0xe40101fa")).toBe("unsupported");
  });
  it("rejects paths that climb out of the site", () => {
    expect(safePath("/a/b.html")).toBe(true);
    expect(safePath("/a..b")).toBe(true);
    expect(safePath("/%2e%2e%2fQmOther")).toBe(false);
    expect(safePath("/..%5cx")).toBe(false);
    expect(safePath("/%")).toBe(false);
  });
  it("reads _redirects", () => {
    const f = "# comment\n/old /new\n/blog/:slug /posts/:slug 302\n/app/* /x/:splat 200\n/* /index.html 200";
    expect(matchRedirect(f, "/old")).toEqual({ to: "/new", status: 301 });
    expect(matchRedirect(f, "/blog/hi")).toEqual({ to: "/posts/hi", status: 302 });
    expect(matchRedirect(f, "/app/a/b")).toEqual({ to: "/x/a/b", status: 200 });
    expect(matchRedirect(f, "/any/thing")).toEqual({ to: "/index.html", status: 200 });
    expect(matchRedirect("/old /new", "/old/more")).toBeNull();
  });
});

describe("gateway", () => {
  it("serves a pinned site, dropping the upstream's cookies and CSP", async () => {
    const { get, calls } = setup({ [`${OURS}/ipfs/${CID}/`]: html("hi") });
    const r = await get("https://names.asi.limo/");
    expect([r.status, await r.text()]).toEqual([200, "hi"]);
    expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(r.headers.get("content-security-policy")).toBeNull();
    expect(calls).toHaveLength(1);
    const again = await get("https://names.asi.limo/", { headers: { "if-none-match": r.headers.get("etag")! } });
    expect(again.status).toBe(304);
  });
  it("falls back to the public gateway for content we don't pin", async () => {
    const { get } = setup({ [`${PUBLIC}/ipfs/${CID}/`]: html("theirs") });
    expect(await (await get("https://names.asi.limo/")).text()).toBe("theirs");
  });
  it("rewrites directory redirects and refuses ones that leave the site", async () => {
    const to = (location: string) => () => new Response(null, { status: 301, headers: { location } });
    const a = setup({ [`${OURS}/ipfs/${CID}/dev`]: to(`/ipfs/${CID}/dev/`) });
    const r = await a.get("https://names.asi.limo/dev?x=1");
    expect([r.status, r.headers.get("location")]).toEqual([301, "/dev/?x=1"]);
    const b = setup({ [`${OURS}/ipfs/${CID}/dev`]: to("https://evil.example/"), [`${PUBLIC}/ipfs/${CID}/dev`]: to(`/ipfs/${CID}//evil.example/`) });
    const r2 = await b.get("https://names.asi.limo/dev");
    expect(r2.headers.get("location")).toBe("/evil.example/");
  });
  it("supports single-page apps and custom 404 pages", async () => {
    const spa = setup({ [`${PUBLIC}/ipfs/${CID}/_redirects`]: () => new Response("/* /index.html 200"), [`${PUBLIC}/ipfs/${CID}/index.html`]: html("app") });
    const r = await spa.get("https://names.asi.limo/deep/link");
    expect([r.status, await r.text()]).toEqual([200, "app"]);
    const own = setup({ [`${PUBLIC}/ipfs/${CID}/404.html`]: html("lost") });
    const r2 = await own.get("https://names.asi.limo/nope");
    expect([r2.status, await r2.text()]).toEqual([404, "lost"]);
  });
  it("tells an RPC failure apart from a name without a website", async () => {
    const { get } = setup({});
    getContenthash.mockResolvedValueOnce(null);
    expect((await get("https://names.asi.limo/")).status).toBe(404);
    getContenthash.mockRejectedValueOnce(new Error("429 https://rpc/key"));
    const r = await get("https://names.asi.limo/");
    expect(r.status).toBe(502);
    expect(await r.text()).not.toContain("rpc/key");
  });
  it("returns 504 when no gateway answers", async () => {
    const down = () => new Response("x", { status: 504 });
    const { get } = setup({ [`${OURS}/ipfs/${CID}/`]: down, [`${PUBLIC}/ipfs/${CID}/`]: down });
    expect((await get("https://names.asi.limo/")).status).toBe(504);
  });
  it("blocks by name, parent name and CID", async () => {
    for (const [key, host] of [["name:bad.asi", "bad"], ["name:bad.asi", "login.bad"], [`cid:${CID}`, "other"]] as const) {
      const { get, calls } = setup({}, [key]);
      expect((await get(`https://${host}.asi.limo/`)).status).toBe(451);
      expect(calls).toHaveLength(0);
    }
  });
  it("routes the apex, www, http and writes", async () => {
    const { get } = setup({});
    expect(await (await get("https://asi.limo/")).text()).toBe("home");
    expect((await get("https://www.asi.limo/a")).headers.get("location")).toBe("https://asi.limo/a");
    expect((await get("http://names.asi.limo/a?b=1")).headers.get("location")).toBe("https://names.asi.limo/a?b=1");
    expect((await get("https://names.asi.limo/", { method: "POST" })).status).toBe(405);
  });
});
