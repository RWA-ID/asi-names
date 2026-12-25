// asi.limo: <name>.asi.limo serves the website of <name>.asi.
// Host -> .asi contenthash (read from Ethereum mainnet) -> IPFS -> browser. Holds no keys.
import { toUnicode } from "node:punycode";
import { createAsiClient, normalizeAsiName } from "@asi-names/sdk";
import { page } from "./pages.js";
import { mainnetClient } from "./rpc.js";

export interface Env {
  ASSETS: Fetcher;
  /** "name:<name.asi>" or "cid:<cid>" -> reason. A blocked name also blocks its subnames. */
  BLOCKLIST: KVNamespace;
  /** Secret. Falls back to a public RPC. */
  RPC_URL?: string;
}

const APEX = "asi.limo";
const FRESH_MS = 60_000; // how long a contenthash read is trusted
const STALE_MS = 24 * 3600_000; // how long an old read may stand in while the RPC is down

/** Tried in order. The first only serves what we pin ourselves (403 for the rest). */
const GATEWAYS = [
  { base: "https://ipfs.hectormorel.xyz", ipns: false, timeoutMs: 10_000 },
  { base: "https://ipfs.filebase.io", ipns: true, timeoutMs: 30_000 },
];

const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,})$/;

// ---------------------------------------------------------------- name -> content

interface Site { proto: "ipfs" | "ipns"; cid: string }
/** null: the name has no website. "unsupported": it has one, but not on IPFS. */
type Resolved = Site | "unsupported" | null;

/** "names.asi.limo" -> "names.asi". Throws when the label is not a valid .asi name. */
export function nameFromHost(host: string): string {
  return normalizeAsiName(`${toUnicode(host.slice(0, -(APEX.length + 1)))}.asi`);
}

export function parseContent(uri: string | null): Resolved {
  if (uri === null) return null;
  const m = /^(ipfs|ipns):\/\/(.+)$/.exec(uri);
  return m && CID.test(m[2]!) ? { proto: m[1] as Site["proto"], cid: m[2]! } : "unsupported";
}

/** Throws when the chain can't be read and no recent answer is cached: an RPC failure is never "no website". */
async function resolve(name: string, env: Env, ctx: ExecutionContext): Promise<Resolved> {
  const cache = typeof caches === "undefined" ? null : caches.default;
  const key = `https://${APEX}/__resolve/${encodeURIComponent(name)}`;
  const hit = await cache?.match(key);
  const old = hit ? ((await hit.json()) as { at: number; uri: string | null }) : null;
  if (old && Date.now() - old.at < FRESH_MS) return parseContent(old.uri);
  try {
    const uri = await createAsiClient({ publicClient: mainnetClient(env.RPC_URL) }).getContenthash(name);
    if (cache) {
      const body = JSON.stringify({ at: Date.now(), uri });
      ctx.waitUntil(cache.put(key, new Response(body, { headers: { "Cache-Control": `max-age=${STALE_MS / 1000}` } })));
    }
    return parseContent(uri);
  } catch (e) {
    if (old && Date.now() - old.at < STALE_MS) return parseContent(old.uri);
    throw e;
  }
}

async function isBlocked(name: string, site: Site | null, env: Env): Promise<boolean> {
  const labels = name.split(".");
  const keys = labels.slice(0, -1).map((_, i) => `name:${labels.slice(i).join(".")}`);
  if (site) keys.push(`cid:${site.cid}`);
  const found = await Promise.all(keys.map((k) => env.BLOCKLIST.get(k, { cacheTtl: 60 })));
  return found.some((v) => v !== null);
}

// ---------------------------------------------------------------- content -> response

/** null: every gateway failed. A 404 is a real answer: the site has no such file. */
async function fetchContent(site: Site, path: string, req: Request): Promise<Response | null> {
  const headers = new Headers();
  const range = req.headers.get("range");
  if (range) headers.set("range", range);
  const ok = site.proto === "ipfs" ? 31_536_000 : 60;
  for (const g of GATEWAYS) {
    if (site.proto === "ipns" && !g.ipns) continue;
    // Only the wait for headers is limited; a large body may stream for as long as it needs.
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), g.timeoutMs);
    try {
      const res = await fetch(`${g.base}/${site.proto}/${site.cid}${path}`, {
        headers,
        redirect: "manual",
        signal: abort.signal,
        cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": ok, "301-308": 300, "403": 300, "404": 60, "429": 0, "500-599": 0 } },
      } as RequestInit);
      if (res.ok || res.status === 404 || res.status === 416) return res;
      if (res.status >= 300 && res.status < 400) {
        // Gateways redirect /dir to /dir/. Anything that leaves the site itself is a gateway quirk: try the next one.
        const to = new URL(res.headers.get("location") ?? "", g.base);
        const root = `/${site.proto}/${site.cid}/`;
        if (to.origin === g.base && to.pathname.startsWith(root)) {
          return new Response(null, { status: 301, headers: { Location: `/${to.pathname.slice(root.length).replace(/^\/+/, "")}` } });
        }
      }
      await res.body?.cancel();
    } catch (e) {
      console.warn("gateway failed", g.base, site.cid, String(e));
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export interface Rule { to: string; status: number }

/** The IPFS `_redirects` file (same format as Netlify): first rule that matches `path`. */
export function matchRedirect(file: string, path: string): Rule | null {
  for (const line of file.slice(0, 65_536).split("\n")) {
    const [from, to, code] = line.replace(/(^|\s)#.*$/, "").trim().split(/\s+/);
    if (!from?.startsWith("/") || !to) continue;
    const status = code ? Number(code) : 301;
    if (![200, 301, 302, 303, 307, 308, 404, 410, 451].includes(status)) continue;
    const want = from.split("/").slice(1);
    const have = path.split("/").slice(1);
    const vars: Record<string, string> = {};
    let hit = true;
    for (let i = 0; i < want.length && hit; i++) {
      if (want[i] === "*" && i === want.length - 1) {
        vars.splat = have.slice(i).join("/");
        have.length = want.length;
      } else if (want[i]!.startsWith(":") && have[i]) vars[want[i]!.slice(1)] = have[i]!;
      else hit = want[i] === have[i];
    }
    if (!hit || have.length !== want.length) continue;
    const target = to.replace(/:([a-zA-Z]\w*)/g, (all, k: string) => vars[k] ?? all);
    return { to: target, status };
  }
  return null;
}

const COPY = ["content-type", "content-range", "accept-ranges", "last-modified"];

function deliver(res: Response, status: number, name: string, site: Site, etag: string | null, req: Request): Response {
  const h = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, max-age=60",
    "Strict-Transport-Security": "max-age=31536000",
    "X-Asi-Name": encodeURI(name),
    "X-Ipfs-Path": `/${site.proto}/${site.cid}`,
  });
  for (const k of COPY) if (res.headers.has(k)) h.set(k, res.headers.get(k)!);
  const type = h.get("content-type");
  if (type && /^text\/[\w.+-]+$/.test(type)) h.set("content-type", `${type}; charset=utf-8`);
  // The runtime has already decoded a compressed body, so its length no longer applies.
  if (!res.headers.has("content-encoding") && res.headers.has("content-length")) h.set("content-length", res.headers.get("content-length")!);
  if (etag && status === 200) h.set("ETag", etag);
  return new Response(req.method === "HEAD" ? null : res.body, { status, headers: h });
}

function redirect(to: string, status: number, search = ""): Response {
  const location = search && !to.includes("?") ? to + search : to;
  return new Response(null, { status, headers: { Location: location, "Cache-Control": "public, max-age=60" } });
}

/** Rejects "..", also hidden behind %2f or \, so a link can't climb out into other people's content. */
export function safePath(pathname: string): boolean {
  try {
    return !decodeURIComponent(pathname).split(/[/\\]/).includes("..") && !pathname.includes("\0");
  } catch {
    return false;
  }
}

async function serveName(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });

  let name: string;
  try {
    name = nameFromHost(url.hostname);
  } catch {
    return page(req, 400, "That is not a valid .asi name", "Check the spelling of the address and try again.");
  }
  if (!safePath(url.pathname)) return page(req, 400, "That link is not valid", "The address contains a path this gateway does not accept.");

  let site: Resolved;
  try {
    site = await resolve(name, env, ctx);
  } catch (e) {
    console.error("resolve failed", name, e instanceof Error ? e.name : "error"); // never the message: it can contain the RPC key
    return page(req, 502, `We could not look up ${name}`, "Reading the name from Ethereum failed. This is usually brief: try again in a minute.");
  }
  if (await isBlocked(name, site && site !== "unsupported" ? site : null, env)) {
    return page(req, 451, `${name} is blocked on asi.limo`, "This site was reported for abuse, so this gateway does not serve it. The name itself still belongs to its owner.");
  }
  if (site === null) {
    return page(req, 404, `${name} has no website yet`, "If this is your name, set its website record to an IPFS address and it will open here.", {
      label: `Open ${name} on ASI Names`,
      href: `https://asinames.xyz/name/?n=${encodeURIComponent(name)}`,
    });
  }
  if (site === "unsupported") return page(req, 415, `${name} uses a website type we can't open`, "This gateway opens IPFS and IPNS websites.");

  const unreachable = () => page(req, 504, `The website of ${name} is not reachable`, "Its files did not load from IPFS. They may be newly published, or no longer hosted by anyone.");

  // IPFS content never changes under its CID, so CID + path identifies the bytes.
  const etag = site.proto === "ipfs" ? `W/"${site.cid}:${encodeURIComponent(url.pathname)}"` : null;
  if (etag && !req.headers.has("range") && req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": "public, max-age=60" } });
  }

  const res = await fetchContent(site, url.pathname, req);
  if (!res) return unreachable();
  if (res.status === 301) return redirect(res.headers.get("location")!, 301, url.search);
  if (res.status !== 404) return deliver(res, res.status, name, site, etag, req);

  // Missing file: the site's own _redirects (single-page apps), then its own 404 page.
  const plain = new Request(url, { method: "GET" });
  const rules = await fetchContent(site, "/_redirects", plain);
  if (rules?.ok) {
    const rule = matchRedirect(await rules.text(), url.pathname);
    if (rule && rule.status >= 300 && rule.status < 400) return redirect(rule.to, rule.status, url.search);
    if (rule && rule.to.startsWith("/") && safePath(rule.to)) {
      const target = await fetchContent(site, rule.to.split(/[?#]/)[0]!, plain);
      if (target?.ok) return deliver(target, rule.status, name, site, etag, req);
    }
  }
  const own = await fetchContent(site, "/404.html", plain);
  if (own?.ok) return deliver(own, 404, name, site, null, req);
  return page(req, 404, "Page not found", `${name} has a website, but not this page.`, { label: `Go to ${name}`, href: "/" });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const host = url.hostname.toLowerCase();
    if (host === `www.${APEX}`) return Response.redirect(`https://${APEX}${url.pathname}${url.search}`, 301);
    if (url.protocol === "http:" && host.endsWith(APEX)) {
      url.protocol = "https:";
      return Response.redirect(url.href, 301);
    }
    return host.endsWith(`.${APEX}`) ? serveName(req, url, env, ctx) : env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
