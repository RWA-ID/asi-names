// asi.limo/api: an AI agent uploads a website, gets an exact price, pays it, and the site stays on
// IPFS for a year. Upload and payment are separate requests: a signed OUSD payment is only valid
// for 25 seconds, and nobody should pay before their files are safely stored.
import { asiTransaction } from "./name.js";
import { DRAFT_S, GRACE_S, MAX_DRAFT_BYTES, MAX_SITE_BYTES, MB, ORIGIN, TIERS, YEAR_S, now, priceCents, usd, type Env } from "./config.js";
import { PaymentError, lookUp, paidCents, paymentRequired, railLabels, readPayment, type Charge, type OpenPayment, type Payment } from "./payments.js";
import { isPinned, pin, unpin } from "./pinata.js";
import { SiteError, readSite, type Totals } from "./site.js";
import { Store } from "mppx/server";

export class MppxStore extends Store.DurableObjectStore {}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, PAYMENT-SIGNATURE, X-PAYMENT",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, WWW-Authenticate",
};
const json = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
const fail = (status: number, error: string) => json(status, { error });

interface Pin { id: string; status: "draft" | "settling" | "active" | "expired" | "removed"; cid: string; bytes: number; files: number; price_cents: number; name: string | null; created_at: number; expires_at: number }
type Kind = "new" | "renew";
interface PaymentRow extends OpenPayment { key: string; pin_id: string; kind: Kind; status: "settling" | "paid" }

const iso = (s: number) => new Date(s * 1000).toISOString();
const getPin = (env: Env, id: string) => env.DB.prepare("SELECT * FROM pins WHERE id = ?").bind(id).first<Pin>();

// ---------------------------------------------------------------- GET /api

function about(env: Env) {
  return {
    service: "asi.limo website hosting for AI agents",
    about: "Upload a static website, pay once, and it stays on IPFS for a year. Point a .asi name at it and it opens at https://<name>.asi.limo.",
    prices: TIERS.map((t) => ({ up_to_mb: t.maxMb, usd: usd(t.cents), hosted_for: "1 year" })),
    pay_with: railLabels(env),
    steps: [
      `1. Upload: tar -czf - -C dist . | curl --data-binary @- "${ORIGIN}/api/pin?name=yourname.asi"   (name is optional). Or POST JSON: {"files": [{"path": "index.html", "content": "...", "encoding": "utf8"}]}; use encoding base64 for images and fonts.`,
      "2. Pay: POST the returned pay_url with an x402 or MPP client. Without a payment it answers 402 with the exact price. Unpaid uploads are deleted after 30 minutes.",
      "3. Point your name at the site: sign the returned transaction (Ethereum mainnet).",
    ],
    endpoints: {
      "POST /api/pin": "Upload a site (free). index.html must be at the top level.",
      "POST /api/pin/{id}": "Pay for it.",
      "GET /api/pin/{id}": "Status.",
      "POST /api/pin/{id}/renew": "Pay for one more year, at the same price.",
      "POST /api/site": "Upload and pay in one x402 request (USDC on Base or USDG on Robinhood Chain). Without a payment: 402 with the price for the body's size.",
    },
    rules: "Static websites only. No phishing, malware or anything illegal: such sites are removed without a refund. Very heavy traffic may be limited. Report abuse: contact@asi.limo",
    mcp: "https://mcp.asinames.xyz/mcp",
  };
}

// ---------------------------------------------------------------- POST /api/pin

async function upload(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const p = await store(req, url, env, ctx, MAX_SITE_BYTES);
  if (p instanceof Response) return p;
  return json(201, {
    id: p.id, cid: p.cid, bytes: p.bytes, files: p.files, ...(p.name ? { name: p.name } : {}),
    price_usd: usd(p.price_cents), hosted_for: "1 year", pay_with: railLabels(env),
    pay_url: `${ORIGIN}/api/pin/${p.id}`,
    pay_before: iso(p.expires_at),
    next: "POST pay_url with an x402 or MPP client. Unpaid uploads are deleted at pay_before.",
  });
}

/** Reads, checks and pins the upload as an unpaid draft. A Response is the error to send. */
async function store(req: Request, url: URL, env: Env, ctx: ExecutionContext, cap: number): Promise<Response | Pin> {
  if (!req.body) return fail(400, "Send the site as a .tar.gz, .tar or JSON body. See https://asi.limo/api");
  const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
  if (env.UPLOADS && !(await env.UPLOADS.limit({ key: ip })).success) return fail(429, "Too many uploads. Wait a minute and try again.");
  if (Number(req.headers.get("Content-Length") ?? 0) > MAX_SITE_BYTES + 20 * MB) return fail(413, `The site is larger than ${MAX_SITE_BYTES / MB} MB, the maximum.`);

  let name: string | null = null;
  let transaction: ReturnType<typeof asiTransaction> | null = null;
  if (url.searchParams.get("name")) {
    try {
      // Any valid CID will do: this only checks the name before the upload starts.
      ({ name } = asiTransaction(url.searchParams.get("name")!, "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi"));
    } catch {
      return fail(400, "That is not a valid .asi name.");
    }
  }

  const used = (await env.DB.prepare(
    "SELECT COALESCE(SUM(bytes), 0) AS bytes, COALESCE(SUM(files), 0) AS files, COALESCE(SUM(CASE WHEN status = 'draft' THEN bytes END), 0) AS drafts FROM pins WHERE status IN ('draft', 'settling', 'active')",
  ).first<{ bytes: number; files: number; drafts: number }>())!;
  const room = Math.min(Number(env.MAX_TOTAL_MB) * MB - used.bytes, MAX_DRAFT_BYTES - used.drafts, cap);
  const roomFiles = Number(env.MAX_TOTAL_FILES) - used.files;
  if (room < MB || roomFiles < 1) return fail(503, "Hosting is full right now. Nothing was charged. Try again later, or write to contact@asi.limo.");

  const id = crypto.randomUUID().replaceAll("-", "");
  const totals: Totals = { bytes: 0, files: 0 };
  let cid: string;
  try {
    cid = await pin(env, `asi-${id}`, readSite(req.body, { maxBytes: room, maxFiles: roomFiles }, totals));
  } catch (e) {
    if (e instanceof SiteError) return fail(400, e.message);
    console.error("pin failed", String(e));
    return fail(502, "The upload could not be stored on IPFS. Nothing was charged. Try again.");
  }
  if ((await env.BLOCKLIST.get(`cid:${cid}`)) !== null) {
    await dropCid(env, cid);
    return fail(451, "This exact site was removed for abuse and can't be hosted again.");
  }
  const t = now();
  const cents = priceCents(totals.bytes);
  await env.DB.prepare("INSERT INTO pins (id, status, cid, bytes, files, price_cents, name, created_at, expires_at) VALUES (?, 'draft', ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, cid, totals.bytes, totals.files, cents, name, t, t + DRAFT_S).run();
  ctx.waitUntil(warm(cid));
  return (await getPin(env, id))!;
}

/** New content takes a while to be found on IPFS the first time: ask for it now, before a visitor does. */
async function warm(cid: string) {
  await fetch(`https://ipfs.filebase.io/ipfs/${cid}/`).then((r) => r.body?.cancel()).catch(() => {});
}

// ---------------------------------------------------------------- POST /api/pin/{id} and /renew

function describe(p: Pin) {
  const live = p.status === "active";
  return {
    id: p.id, status: p.status, cid: p.cid, bytes: p.bytes, files: p.files, price_usd: usd(p.price_cents),
    ...(live
      ? {
          hosted_until: iso(p.expires_at),
          ipfs: `ipfs://${p.cid}`,
          preview: `https://ipfs.filebase.io/ipfs/${p.cid}/`,
          renew_url: `${ORIGIN}/api/pin/${p.id}/renew`,
          ...(p.name
            ? { name: p.name, set_website: asiTransaction(p.name, p.cid), website: `https://${p.name}.limo`, next: "The wallet that controls the name signs set_website once. The site then opens at website within a minute or two." }
            : { next: "Set this CID as the website (contenthash) of your .asi name and it opens at https://<name>.asi.limo." }),
        }
      : p.status === "draft" ? { pay_url: `${ORIGIN}/api/pin/${p.id}`, pay_before: iso(p.expires_at) } : {}),
  };
}

async function pay(req: Request, env: Env, id: string, kind: Kind): Promise<Response> {
  const p = await getPin(env, id);
  if (!p || p.status === "expired") return fail(404, "No such upload. Unpaid uploads are deleted after 30 minutes: upload the site again. Nothing was charged.");
  if (p.status === "removed") return fail(451, "This site was removed.");
  if (kind === "new" && p.status === "active") return json(200, { ...describe(p), note: "Already paid. Nothing was charged this time." });
  if (kind === "renew" && p.status !== "active") return fail(409, "This site is not paid for yet.");
  if (p.status === "draft" && p.expires_at <= now()) return fail(410, "This upload was not paid for in time. Upload it again. Nothing was charged.");

  const charge: Charge = {
    url: `${ORIGIN}/api/pin/${id}${kind === "renew" ? "/renew" : ""}`,
    scope: `${kind}:${id}`,
    cents: p.price_cents,
    description: `${kind === "renew" ? "One more year" : "One year"} of IPFS hosting for a ${p.bytes < MB ? `${Math.ceil(p.bytes / 1024)} KB` : `${(p.bytes / MB).toFixed(1)} MB`} website`,
  };
  let payment: Payment | null;
  try {
    payment = readPayment(env, req, charge);
  } catch (e) {
    if (e instanceof PaymentError) return paymentRequired(env, charge, e.message);
    throw e;
  }
  if (!payment) return p.status === "settling" ? fail(409, SETTLING) : paymentRequired(env, charge);
  return take(env, p, kind, payment, charge);
}

/** Charges `payment` for the draft (or renewal) `p`: verify, lock, settle, record. */
async function take(env: Env, p: Pin, kind: Kind, payment: Payment, charge: Charge): Promise<Response> {
  const id = p.id;
  // The same payment again (a lost reply, a retry): answer with what it bought.
  const prior = await env.DB.prepare("SELECT * FROM payments WHERE key = ?").bind(payment.key).first<PaymentRow>();
  if (prior) {
    if (prior.pin_id !== id || prior.kind !== kind) return paymentRequired(env, charge, "This payment was already used for something else.");
    return prior.status === "paid" ? json(200, { ...describe(p), note: "This payment was already accepted." }) : fail(409, SETTLING);
  }
  if (!(await isPinned(env, p.cid))) return fail(410, "The files are no longer stored. Upload the site again. Nothing was charged.");

  const refusal = await payment.verify();
  if (refusal) return paymentRequired(env, charge, refusal);

  // From here on only one payment may go through: the draft can be taken once, the key inserted once.
  if (kind === "new") {
    const took = await env.DB.prepare("UPDATE pins SET status = 'settling' WHERE id = ? AND status = 'draft'").bind(id).run();
    if (!took.meta.changes) return fail(409, SETTLING);
  }
  const release = () =>
    env.DB.batch([
      env.DB.prepare("DELETE FROM payments WHERE key = ? AND status = 'settling'").bind(payment.key),
      ...(kind === "new" ? [env.DB.prepare("UPDATE pins SET status = 'draft' WHERE id = ? AND status = 'settling'").bind(id)] : []),
    ]);
  try {
    await env.DB.prepare("INSERT INTO payments (key, pin_id, kind, status, rail, payer, nonce, tx, amount_cents, created_at, settle_by) VALUES (?, ?, ?, 'settling', ?, ?, ?, ?, ?, ?, ?)")
      .bind(payment.key, id, kind, payment.rail, payment.payer, payment.nonce, payment.tx, p.price_cents, now(), payment.settleBy).run();
  } catch (e) {
    // The other request with this payment owns the row: give back only the draft we took.
    if (kind === "new") await env.DB.prepare("UPDATE pins SET status = 'draft' WHERE id = ? AND status = 'settling' AND NOT EXISTS (SELECT 1 FROM payments WHERE pin_id = ? AND status = 'settling')").bind(id, id).run();
    console.warn("payment row", String(e));
    return fail(409, SETTLING);
  }

  let result = await payment.settle();
  if (result.outcome !== "paid") {
    // Ask the chain before telling anyone their payment failed.
    const tx = await lookUp(env, { rail: payment.rail, payer: payment.payer, nonce: payment.nonce, tx: (result.outcome === "unknown" && result.tx) || payment.tx, settle_by: payment.settleBy }).catch((e) => void console.error("lookup failed", String(e)));
    if (tx && tx !== "never") result = { outcome: "paid", tx };
    else if (tx === undefined) result = { outcome: "unknown" };
  }
  if (result.outcome === "refused") {
    await release();
    return paymentRequired(env, charge, result.reason);
  }
  if (result.outcome === "unknown") {
    if (result.tx) await env.DB.prepare("UPDATE payments SET tx = ? WHERE key = ?").bind(result.tx, payment.key).run();
    return json(202, { id, status: "settling", error: SETTLING, status_url: `${ORIGIN}/api/pin/${id}` });
  }
  await finish(env, payment.key, id, kind, result.tx);
  return json(200, { ...describe((await getPin(env, id))!), payment: { tx: result.tx, usd: usd(p.price_cents), from: payment.payer } }, result.header ? Object.fromEntries([result.header]) : {});
}

// ---------------------------------------------------------------- POST /api/site (upload and pay at once)

const tierFor = (cents: number) => TIERS.find((t) => t.cents === cents);
const SITE_DESCRIPTION = `One year of IPFS hosting for a website, priced by size: ${TIERS.map((t) => `$${usd(t.cents)} up to ${t.maxMb} MB`).join(", ")}`;

/**
 * For x402 clients and marketplaces: one request carries the site and the payment. Without a
 * payment it answers 402 with the price for the body's size (the lowest tier when unknown).
 * A payment for a smaller tier than the site needs charges nothing and leaves a pay_url.
 */
async function uploadAndPay(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const length = Number(req.headers.get("Content-Length") ?? 0);
  const quoted = length > 0 && length <= MAX_SITE_BYTES ? priceCents(length) : TIERS[0].cents;
  const charge = (cents: number): Charge => ({ url: `${ORIGIN}/api/site`, scope: "site", cents, description: SITE_DESCRIPTION });
  if (!req.headers.get("PAYMENT-SIGNATURE") && !req.headers.get("X-PAYMENT")) {
    return paymentRequired(env, charge(quoted), "Payment required. Send the site in this body: a .tar.gz, .tar or {\"files\": [...]} JSON (see https://asi.limo/api).", { x402Only: true });
  }
  let paid: number;
  try {
    paid = paidCents(req);
  } catch (e) {
    if (e instanceof PaymentError) return paymentRequired(env, charge(quoted), e.message, { x402Only: true });
    throw e;
  }
  const tier = tierFor(paid);
  if (!tier) return paymentRequired(env, charge(quoted), "Pay one of the listed prices.", { x402Only: true });
  let payment: Payment;
  try {
    payment = readPayment(env, req, charge(paid))!;
  } catch (e) {
    if (e instanceof PaymentError) return paymentRequired(env, charge(quoted), e.message, { x402Only: true });
    throw e;
  }
  // A retry of a request that already paid: answer with what it bought, without a new upload.
  const prior = await env.DB.prepare("SELECT * FROM payments WHERE key = ?").bind(payment.key).first<PaymentRow>();
  if (prior) {
    if (prior.status !== "paid") return fail(409, SETTLING);
    return json(200, { ...describe((await getPin(env, prior.pin_id))!), note: "This payment was already accepted." });
  }
  // Check the payment before taking the upload, so a bad one costs no storage.
  const refusal = await payment.verify();
  if (refusal) return paymentRequired(env, charge(quoted), refusal, { x402Only: true });

  const p = await store(req, url, env, ctx, MAX_SITE_BYTES);
  if (p instanceof Response) return p;
  if (p.price_cents !== paid) {
    return json(402, {
      error: `The site is ${(p.bytes / MB).toFixed(1)} MB, so its price is $${usd(p.price_cents)}, not $${usd(paid)}. Nothing was charged. Pay pay_url before pay_before; the upload is kept until then.`,
      id: p.id, cid: p.cid, price_usd: usd(p.price_cents), pay_url: `${ORIGIN}/api/pin/${p.id}`, pay_before: iso(p.expires_at),
    });
  }
  return take(env, p, "new", payment, charge(paid));
}

const SETTLING = "A payment for this is being confirmed. Do not pay again: check the status with GET in a few minutes.";

/** Records a payment that landed. Safe to run twice: only the first run changes anything. */
async function finish(env: Env, key: string, id: string, kind: Kind, tx: string) {
  const unpaid = "EXISTS (SELECT 1 FROM payments WHERE key = ? AND status = 'settling')";
  await env.DB.batch([
    kind === "new"
      ? env.DB.prepare(`UPDATE pins SET status = 'active', expires_at = ? WHERE id = ? AND status IN ('draft', 'settling') AND ${unpaid}`).bind(now() + YEAR_S, id, key)
      : env.DB.prepare(`UPDATE pins SET expires_at = MAX(expires_at, ?) + ${YEAR_S} WHERE id = ? AND ${unpaid}`).bind(now(), id, key),
    env.DB.prepare("UPDATE payments SET status = 'paid', tx = ? WHERE key = ?").bind(tx, key),
  ]);
}

// ---------------------------------------------------------------- every 5 minutes

/** Unpins a CID unless another live site has the same content. */
async function dropCid(env: Env, cid: string) {
  const other = await env.DB.prepare("SELECT 1 FROM pins WHERE cid = ? AND status IN ('draft', 'settling', 'active') LIMIT 1").bind(cid).first();
  if (!other) await unpin(env, cid);
}

export async function tidy(env: Env) {
  const t = now();
  const each = async <T>(what: string, rows: T[], fn: (row: T) => Promise<void>) => {
    for (const r of rows) await fn(r).catch((e) => console.error(what, String(e)));
  };
  // Payments whose outcome was unclear, or whose request died halfway: the chain decides.
  const open = await env.DB.prepare("SELECT * FROM payments WHERE status = 'settling' AND created_at < ? LIMIT 50").bind(t - 90).all<PaymentRow>();
  await each("reconcile", open.results, async (p) => {
    const tx = await lookUp(env, p);
    if (tx === null) return;
    if (tx !== "never") return finish(env, p.key, p.pin_id, p.kind, tx);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM payments WHERE key = ? AND status = 'settling'").bind(p.key),
      ...(p.kind === "new" ? [env.DB.prepare("UPDATE pins SET status = 'draft', expires_at = ? WHERE id = ? AND status = 'settling'").bind(t + DRAFT_S, p.pin_id)] : []),
    ]);
  });
  // A request that died between taking the draft and recording its payment.
  await env.DB.prepare("UPDATE pins SET status = 'draft' WHERE status = 'settling' AND created_at < ? AND NOT EXISTS (SELECT 1 FROM payments WHERE pin_id = pins.id AND status = 'settling')").bind(t - DRAFT_S - 600).run();

  const drafts = await env.DB.prepare("SELECT * FROM pins WHERE status = 'draft' AND expires_at < ? LIMIT 50").bind(t - 60).all<Pin>();
  await each("drop draft", drafts.results, async (p) => {
    const gone = await env.DB.prepare("DELETE FROM pins WHERE id = ? AND status = 'draft'").bind(p.id).run();
    if (gone.meta.changes) await dropCid(env, p.cid);
  });
  const ended = await env.DB.prepare("SELECT * FROM pins WHERE status = 'active' AND expires_at < ? LIMIT 50").bind(t - GRACE_S).all<Pin>();
  await each("expire", ended.results, async (p) => {
    const gone = await env.DB.prepare("UPDATE pins SET status = 'expired' WHERE id = ? AND status = 'active' AND expires_at < ?").bind(p.id, t - GRACE_S).run();
    if (gone.meta.changes) await dropCid(env, p.cid);
  });
}

// ---------------------------------------------------------------- routes

async function route(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (path === "/api" && req.method === "GET") return json(200, about(env));
  if (path === "/api/site") {
    if (req.method === "POST") return uploadAndPay(req, url, env, ctx);
    return req.method === "GET" ? json(200, about(env)) : fail(405, "Use POST with the site as the body.");
  }
  if (path === "/api/pin") {
    if (req.method === "POST") return upload(req, url, env, ctx);
    return req.method === "GET" ? json(200, about(env)) : fail(405, "Use POST to upload a site.");
  }
  const m = /^\/api\/pin\/([0-9a-f]{32})(\/renew)?$/.exec(path);
  if (!m) return fail(404, "Not found. See https://asi.limo/api");
  if (req.method === "POST") return pay(req, env, m[1]!, m[2] ? "renew" : "new");
  if (req.method !== "GET" || m[2]) return fail(405, "Use POST to pay.");
  const p = await getPin(env, m[1]!);
  return p ? json(200, describe(p)) : fail(404, "No such upload. Unpaid uploads are deleted after 30 minutes.");
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    let res: Response;
    try {
      res = await route(req, env, ctx);
    } catch (e) {
      console.error("unhandled", String(e));
      res = fail(502, "Something went wrong on our side. If you had already sent a payment, check the status with GET before paying again.");
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
    return out;
  },
  scheduled: (_c, env) => tidy(env),
} satisfies ExportedHandler<Env>;
