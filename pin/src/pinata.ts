import type { Env } from "./config.js";
import type { Entry } from "./site.js";

const API = "https://api.pinata.cloud";
const auth = (env: Env) => ({ Authorization: `Bearer ${env.PINATA_JWT}` });

/** Uploads the files as one folder while they are still being read; returns its CID. */
export async function pin(env: Env, label: string, entries: AsyncGenerator<Entry>): Promise<string> {
  const boundary = `asi${crypto.randomUUID().replaceAll("-", "")}`;
  const enc = new TextEncoder();
  const field = (name: string, value: unknown) =>
    enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${JSON.stringify(value)}\r\n`);
  async function* parts(): AsyncGenerator<Uint8Array> {
    yield field("pinataMetadata", { name: label });
    yield field("pinataOptions", { cidVersion: 1 });
    for await (const e of entries) {
      yield enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="site/${e.path}"\r\nContent-Type: ${e.type}\r\n\r\n`);
      yield* e.body;
      yield enc.encode("\r\n");
    }
    yield enc.encode(`--${boundary}--\r\n`);
  }
  const it = parts();
  let failure: unknown = null; // why our side stopped; fetch would only say "network error"
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        let x = await it.next();
        while (!x.done && x.value.length === 0) x = await it.next();
        if (x.done) c.close();
        else c.enqueue(x.value);
      } catch (e) {
        failure = e;
        c.error(e);
      }
    },
  });
  let res: Response;
  let out: string;
  try {
    res = await fetch(`${API}/pinning/pinFileToIPFS`, {
      method: "POST",
      headers: { ...auth(env), "Content-Type": `multipart/form-data; boundary=${boundary}` },
      body,
      duplex: "half",
    } as RequestInit);
    out = await res.text();
  } catch (e) {
    throw failure ?? e;
  }
  if (failure) throw failure;
  const cid = res.ok ? (JSON.parse(out) as { IpfsHash?: string }).IpfsHash : null;
  if (!cid) throw new Error(`Pinata ${res.status}: ${out.slice(0, 200)}`);
  return cid;
}

export async function isPinned(env: Env, cid: string): Promise<boolean> {
  const res = await fetch(`${API}/v3/files/public?limit=1&cid=${cid}`, { headers: auth(env) });
  if (!res.ok) throw new Error(`Pinata ${res.status} on lookup`);
  const { data } = (await res.json()) as { data: { files: { cid: string }[] } };
  return data.files.some((f) => f.cid === cid);
}

/** Pinata unpins by CID, so call this only when no other site uses the same CID. */
export async function unpin(env: Env, cid: string): Promise<void> {
  const res = await fetch(`${API}/pinning/unpin/${cid}`, { method: "DELETE", headers: auth(env) });
  const out = await res.text();
  if (!res.ok && !/not.*(pinned|found)/i.test(out)) throw new Error(`Pinata ${res.status} on unpin: ${out.slice(0, 150)}`);
}
