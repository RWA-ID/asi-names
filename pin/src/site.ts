// Reads an uploaded site as a stream of files and checks each one. A site can be larger than a
// Worker's memory, so file contents pass through in chunks and are never all held at once.
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { MAX_SITE_BYTES, MB } from "./config.js";

/** The upload itself is at fault: the message goes to the agent. */
export class SiteError extends Error {}

export interface Entry { path: string; type: string; body: AsyncIterable<Uint8Array> }
export interface Limits { maxBytes: number; maxFiles: number }
export interface Totals { bytes: number; files: number }

const TYPES: Record<string, string> = {
  html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", cjs: "text/javascript",
  json: "application/json", jsonld: "application/ld+json", geojson: "application/geo+json", webmanifest: "application/manifest+json", map: "application/json",
  txt: "text/plain", md: "text/markdown", csv: "text/csv", xml: "application/xml", rss: "application/rss+xml", atom: "application/atom+xml", yaml: "text/yaml", yml: "text/yaml",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", wav: "audio/wav",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", vtt: "text/vtt", pdf: "application/pdf", wasm: "application/wasm",
  glb: "model/gltf-binary", gltf: "model/gltf+json", bin: "application/octet-stream", hdr: "application/octet-stream", ktx2: "image/ktx2", glsl: "text/plain",
};
const MAX_HTML = 5 * MB;
const MAX_JSON_BODY = 15 * MB;

/** Throws unless `raw` is a plain relative path to a web file. null: junk to leave out (.DS_Store and friends). */
export function checkPath(raw: string): { path: string; type: string } | null {
  const path = raw.replace(/^(\.?\/)+/, "");
  const parts = path.split("/");
  const file = parts[parts.length - 1]!;
  if (file === ".DS_Store" || file === "Thumbs.db" || file.startsWith("._") || parts[0] === "__MACOSX") return null;
  if (!path || path.length > 300 || /[\x00-\x1f\x7f\\"]/.test(path) || parts.some((p) => p === "" || p === "." || p === "..")) {
    throw new SiteError(`Bad path "${raw.slice(0, 100)}". Use relative paths like "index.html" or "assets/logo.png".`);
  }
  if (parts.some((p) => p === ".git" || p === "node_modules" || p === ".env" || p.startsWith(".env."))) {
    throw new SiteError(`"${path}" should not be published. Upload only the built site folder (for example dist or out).`);
  }
  const ext = /^.+\.([^.]+)$/.exec(file)?.[1]?.toLowerCase();
  const type = ext === undefined ? "text/plain" : TYPES[ext]; // no extension: _redirects, CNAME, LICENSE
  if (!type) throw new SiteError(`"${path}": .${ext} files are not accepted. This hosts websites: HTML, CSS, JavaScript, images, fonts, audio, video and data files.`);
  return { path, type };
}

/** Pages asking for a password or wallet secret. A static page has no honest use for either. */
export function phishingReason(html: string): string | null {
  for (const tag of html.match(/<(input|textarea)\b[^>]*>/gi) ?? []) {
    if (/type\s*=\s*["']?password/i.test(tag)) return "it has a password field";
    if (/(seed|recovery|secret|mnemonic)[\s_-]*(phrase|words?)|private[\s_-]*key|mnemonic/i.test(tag)) return "it asks for a seed phrase or private key";
  }
  return null;
}

// ---------------------------------------------------------------- tar

/** Reads exact byte counts from a stream of chunks. */
class Reader {
  private it: AsyncIterator<Uint8Array>;
  private buf: Uint8Array = new Uint8Array(0);
  private seen = 0;
  constructor(src: AsyncIterable<Uint8Array>, private max: number) {
    this.it = src[Symbol.asyncIterator]();
  }
  /** Up to `n` bytes; null at the end of the stream. */
  async some(n: number): Promise<Uint8Array | null> {
    while (this.buf.length === 0) {
      const r = await this.it.next();
      if (r.done) return null;
      this.seen += r.value.length;
      // Counts unpacked bytes, so a tiny gzip that unpacks to gigabytes stops here.
      if (this.seen > this.max) throw new SiteError(tooLarge(this.max));
      this.buf = r.value;
    }
    const out = this.buf.subarray(0, n);
    this.buf = this.buf.subarray(out.length);
    return out;
  }
  async *take(n: number): AsyncGenerator<Uint8Array> {
    while (n > 0) {
      const c = await this.some(n);
      if (!c) throw new SiteError("The archive is cut off. Upload it again.");
      n -= c.length;
      yield c;
    }
  }
  async exactly(n: number): Promise<Uint8Array> {
    const out = new Uint8Array(n);
    let at = 0;
    for await (const c of this.take(n)) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const cstr = (b: Uint8Array) => text(b).split("\0")[0]!;

function tarNumber(b: Uint8Array): number {
  if (b[0]! & 0x80) return b.subarray(1).reduce((n, x) => n * 256 + x, 0);
  return parseInt(cstr(b).trim() || "0", 8);
}

/** Files in a tar stream (ustar, pax and GNU long names). Each body must be read before the next file. */
async function* tarEntries(src: AsyncIterable<Uint8Array>, max: number): AsyncGenerator<Entry> {
  const r = new Reader(src, max);
  let longName: string | null = null;
  let paxSize: number | null = null;
  for (;;) {
    const first = await r.some(512);
    // A complete archive ends with a block of zeros. Without it, files may be missing.
    if (!first) throw new SiteError("The archive is cut off. Upload it again.");
    const h = new Uint8Array(512);
    h.set(first);
    if (first.length < 512) h.set(await r.exactly(512 - first.length), first.length);
    if (h.every((x) => x === 0)) return;
    const sum = h.reduce((n, x, i) => n + (i >= 148 && i < 156 ? 32 : x), 0);
    if (sum !== tarNumber(h.subarray(148, 156))) throw new SiteError("That is not a tar archive. Send a .tar or .tar.gz of the site folder, or JSON.");

    const kind = String.fromCharCode(h[156]!);
    const size = paxSize ?? tarNumber(h.subarray(124, 136));
    if (!Number.isSafeInteger(size) || size < 0) throw new SiteError("The archive has a file with a bad size.");
    const pad = (512 - (size % 512)) % 512;

    if (kind === "x" || kind === "g" || kind === "L") {
      if (size > 65_536) throw new SiteError("The archive has an oversized header.");
      const data = await r.exactly(size);
      await r.exactly(pad);
      if (kind === "L") longName = cstr(data);
      if (kind === "x") {
        for (let at = 0; at < data.length; ) {
          const len = parseInt(text(data.subarray(at, at + 20)), 10);
          if (!(len > 0)) break;
          const rec = text(data.subarray(at, at + len - 1));
          const kv = rec.slice(rec.indexOf(" ") + 1);
          if (kv.startsWith("path=")) longName = kv.slice(5);
          if (kv.startsWith("size=")) paxSize = Number(kv.slice(5));
          at += len;
        }
      }
      continue;
    }
    const prefix = text(h.subarray(257, 262)) === "ustar" ? cstr(h.subarray(345, 500)) : "";
    const name: string = longName ?? (prefix ? `${prefix}/` : "") + cstr(h.subarray(0, 100));
    longName = paxSize = null;
    if (kind === "5") {
      await r.exactly(pad);
      continue;
    }
    if (kind !== "0" && kind !== "\0" && kind !== "7") throw new SiteError(`"${name.slice(0, 100)}" is a link or special file. Only plain files can be published.`);
    const ok = checkPath(name);
    if (ok) yield { ...ok, body: r.take(size) };
    else for await (const _ of r.take(size)); // left out
    await r.exactly(pad);
  }
}

// ---------------------------------------------------------------- JSON

async function* jsonEntries(src: AsyncIterable<Uint8Array>): AsyncGenerator<Entry> {
  const chunks: Uint8Array[] = [];
  let n = 0;
  for await (const c of src) {
    n += c.length;
    if (n > MAX_JSON_BODY) throw new SiteError("That JSON is too large. For sites over 10 MB send a .tar.gz instead.");
    chunks.push(c);
  }
  let body: { files?: unknown };
  try {
    body = JSON.parse(await new Blob(chunks).text());
  } catch {
    throw new SiteError("The body is not valid JSON.");
  }
  if (!body || !Array.isArray(body.files)) throw new SiteError('Send {"files": [{"path": "index.html", "content": "..."}]}.');
  for (const f of body.files as { path?: unknown; content?: unknown; encoding?: unknown }[]) {
    if (typeof f?.path !== "string" || typeof f.content !== "string") throw new SiteError("Every file needs a path and content, both strings.");
    const ok = checkPath(f.path);
    if (!ok) continue;
    if (f.encoding !== undefined && f.encoding !== "utf8" && f.encoding !== "base64") throw new SiteError(`"${ok.path}": encoding must be utf8 or base64.`);
    let bytes: Uint8Array;
    if (f.encoding === "base64") {
      const clean = f.content.replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new SiteError(`"${ok.path}": content is not valid base64.`);
      bytes = new Uint8Array(Buffer.from(clean, "base64"));
    } else bytes = new TextEncoder().encode(f.content);
    yield { ...ok, body: (async function* () { yield bytes; })() };
  }
}

// ---------------------------------------------------------------- checks

const tooLarge = (max: number) =>
  max >= MAX_SITE_BYTES ? `The site is larger than ${MAX_SITE_BYTES / MB} MB, the maximum.` : `There is only room for ${Math.floor(max / MB)} MB right now. Nothing was charged.`;

/** The upload's files, each checked on the way through. Fills `totals`; throws SiteError on the first problem. */
export async function* readSite(body: ReadableStream<Uint8Array>, limits: Limits, totals: Totals): AsyncGenerator<Entry> {
  let src = body;
  const [peek, rest] = await firstBytes(src);
  src = rest;
  let entries: AsyncGenerator<Entry>;
  // Headers, padding and left-out files also count here, so allow some room over the site limit.
  const rawMax = limits.maxBytes + 20 * MB;
  if (peek[0] === 0x1f && peek[1] === 0x8b) {
    entries = tarEntries(gunzip(src), rawMax);
  } else if (/^[\s\uFEFF]*\{/.test(text(peek))) entries = jsonEntries(iterate(src));
  else entries = tarEntries(iterate(src), rawMax);

  const seen = new Set<string>();
  for await (const e of entries) {
    if (seen.has(e.path)) throw new SiteError(`"${e.path}" appears twice.`);
    seen.add(e.path);
    totals.files++;
    if (totals.files > limits.maxFiles) throw new SiteError(`The site has too many files. The most we can take right now is ${limits.maxFiles}.`);
    yield { path: e.path, type: e.type, body: checkBody(e, limits, totals) };
  }
  if (totals.files === 0) throw new SiteError("No files. Send at least index.html.");
  if (!seen.has("index.html")) {
    throw new SiteError('The site needs an index.html at its top level. Pack the folder\'s contents, not the folder: tar -czf site.tar.gz -C dist .');
  }
}

async function* checkBody(e: Entry, limits: Limits, totals: Totals): AsyncGenerator<Uint8Array> {
  const html = e.type === "text/html" ? ([] as Uint8Array[]) : null;
  let size = 0;
  for await (const c of e.body) {
    size += c.length;
    totals.bytes += c.length;
    if (totals.bytes > limits.maxBytes) throw new SiteError(tooLarge(limits.maxBytes));
    if (!html) yield c;
    else {
      if (size > MAX_HTML) throw new SiteError(`"${e.path}" is larger than ${MAX_HTML / MB} MB, the maximum for one page.`);
      html.push(c.slice());
    }
  }
  if (html) {
    const page = new Uint8Array(await new Blob(html).arrayBuffer());
    const reason = phishingReason(text(page));
    if (reason) throw new SiteError(`"${e.path}" was refused because ${reason}. We don't host pages that collect secrets.`);
    yield page;
  }
}

/**
 * node:zlib, not DecompressionStream: tar pads a piped .tar.gz with zeros after the gzip data,
 * and the runtime's DecompressionStream fails on those, losing the end of the archive.
 */
async function* gunzip(s: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const z = createGunzip();
  const input = Readable.from(iterate(s));
  input.on("error", (e) => z.destroy(e));
  input.pipe(z);
  try {
    for await (const c of z as AsyncIterable<Buffer>) yield new Uint8Array(c.buffer, c.byteOffset, c.length);
  } catch (e) {
    if (e instanceof SiteError) throw e;
    console.warn("gunzip failed", String(e));
    throw new SiteError("The .tar.gz could not be unpacked. It may be cut off or damaged.");
  } finally {
    input.destroy();
    z.destroy();
  }
}

async function* iterate(s: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const r = s.getReader();
  try {
    for (;;) {
      let x;
      try {
        x = await r.read();
      } catch (e) {
        console.warn("upload read failed", String(e));
        throw new SiteError("The upload could not be read. It may be cut off or a damaged archive.");
      }
      if (x.done) return;
      yield x.value;
    }
  } finally {
    await r.cancel().catch(() => {});
  }
}

/** The first chunk, and a stream that still starts with it. */
async function firstBytes(s: ReadableStream<Uint8Array>): Promise<[Uint8Array, ReadableStream<Uint8Array>]> {
  const r = s.getReader();
  let head: Uint8Array = new Uint8Array(0);
  while (head.length < 2) {
    const x = await r.read();
    if (x.done) break;
    const joined = new Uint8Array(head.length + x.value.length);
    joined.set(head);
    joined.set(x.value, head.length);
    head = joined;
  }
  return [
    head,
    new ReadableStream<Uint8Array>({
      start(c) {
        if (head.length) c.enqueue(head);
      },
      async pull(c) {
        const x = await r.read();
        if (x.done) c.close();
        else c.enqueue(x.value);
      },
      cancel: (why) => r.cancel(why),
    }),
  ];
}
