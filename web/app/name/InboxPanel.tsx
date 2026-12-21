"use client";
// Owner-only: open this name's free inbox at messagebox.live (<label>@asi.messagebox.live) with one
// wallet signature, then read its mail here. Mail is shown as plain text only, never as HTML.
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { useWallet } from "@/lib/wallet";
import { CtaButton, StatusDot } from "@/components/Polish";

const MB = "https://messagebox.live";

type Msg = { id: string; from: string; subject: string | null; snippet: string | null; received_at: string };
type Full = Msg & { text: string | null; html: string | null };

async function api(path: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await fetch(`${MB}${path}`, init);
  } catch {
    throw new Error("messagebox.live could not be reached. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The request failed (${res.status}).`);
  return data;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function InboxPanel({ name, owner }: { name: string; owner: Address }) {
  const { address, walletClient, safe } = useWallet();
  const label = name.replace(/\.asi$/, "");
  const inbox = `${label}@asi.messagebox.live`;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [mail, setMail] = useState<Msg[] | null>(null);
  const [open, setOpen] = useState<Full | null>(null);
  // Is this name's inbox already open for the connected wallet? Asked before anyone signs; null = not known yet.
  const [ready, setReady] = useState<boolean | null>(null);
  const eligible = name.split(".").length === 2 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label);

  useEffect(() => {
    if (!eligible || !address || safe) return;
    let live = true;
    setReady(null);
    api(`/api/asi/message?name=${encodeURIComponent(name)}&wallet=${address}`)
      .then((m) => { if (live) setReady(!!m.ready); })
      .catch(() => { if (live) setReady(false); });
    return () => { live = false; };
  }, [eligible, name, address, safe]);

  // Only names directly under .asi with email-safe labels get an inbox.
  if (!eligible) return null;

  async function load(t: string) {
    const r = await api(`/api/inboxes/${encodeURIComponent(inbox)}/messages?limit=100`, { headers: { Authorization: `Bearer ${t}` } });
    setMail([...r.messages].reverse());
  }

  async function openInbox() {
    if (!walletClient || !address) return;
    setBusy(true); setErr(null);
    try {
      const m = await api(`/api/asi/message?name=${encodeURIComponent(name)}&wallet=${address}`);
      let signature: string;
      try {
        signature = await walletClient.signMessage({ account: address, message: m.message });
      } catch (e) {
        throw new Error(/reject|denied|cancel/i.test(String((e as Error)?.message)) ? "You cancelled the signature. Nothing was created." : `Your wallet could not sign: ${(e as Error)?.message ?? e}`);
      }
      const r = await api("/api/asi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: m.name, wallet: m.wallet, time: m.time, signature }) });
      setToken(r.token);
      setReady(true);
      await load(r.token);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function read(id: string) {
    if (!token) return;
    try {
      const m: Full = await api(`/api/inboxes/${encodeURIComponent(inbox)}/messages/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!m.text && m.html) m.text = new DOMParser().parseFromString(m.html, "text/html").body.textContent;
      setOpen(m);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="glass p-6 text-[16px] leading-relaxed text-muted min-[720px]:p-[30px]">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <span className="flex items-center gap-2 text-[22px] text-white">Inbox{ready && <span className="flex items-center gap-2 text-[14px] text-muted"><StatusDot tone="ok" /> Ready</span>}</span>
        <span className="mono text-[12px] text-faint">by messagebox.live</span>
      </div>
      <p className="mt-3">{name} receives email at <span className="mono text-white break-all">{inbox}</span>, free. Use it for sign-ups, codes and receipts. It only receives mail. If {name} is sold or expires, the inbox closes and its mail is deleted.</p>

      {!token && (
        <div className="mt-5 flex flex-col gap-3">
          {safe ? (
            <p>{name} is held by a Safe. Claim its inbox through the messagebox.live API, signing with the Safe: <a className="text-accent underline underline-offset-2" href={`${MB}/api`} target="_blank" rel="noopener noreferrer">messagebox.live/api</a>.</p>
          ) : (
            <CtaButton onClick={openInbox} disabled={busy || !walletClient} note={busy ? "Sign in wallet…" : "Free, no gas"}>{ready ? "Open inbox" : "Set up inbox"}</CtaButton>
          )}
          <p className="text-[14px] text-faint">{ready
            ? <>Your inbox is ready. One signature from {owner.slice(0, 6)}…{owner.slice(-4)} shows your mail and gives a new API token; the old one stops working.</>
            : <>One signature from {owner.slice(0, 6)}…{owner.slice(-4)} sets it up. Signing again later gives a new token and shows your mail.</>}</p>
        </div>
      )}

      {token && (
        <div className="mt-5 flex flex-col gap-4">
          <div className="rounded-[6px] border border-white/10 p-4">
            <p className="text-[14px]"><span className="text-white">API token for agents</span>, shown only once. Keep it secret: it reads every inbox this wallet owns. An agent sends it as <span className="mono">Authorization: Bearer …</span> or uses the messagebox.live MCP at <span className="mono">messagebox.live/mcp</span>.</p>
            <div className="mt-3 flex items-center gap-2">
              <code className="mono min-w-0 flex-1 break-all text-[13px] text-white">{token}</code>
              <button type="button" className="mono shrink-0 rounded-[6px] border border-white/20 px-3 py-2 text-[12px] text-white hover:border-white"
                onClick={() => { navigator.clipboard.writeText(token).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {}); }}>
                {copied ? "COPIED" : "COPY"}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-white"><StatusDot tone="ok" /> {mail?.length ?? 0} message{mail?.length === 1 ? "" : "s"}</span>
            <button type="button" className="text-accent underline underline-offset-2" onClick={() => load(token).catch((e) => setErr(e.message))}>Refresh</button>
          </div>
          {mail && mail.length === 0 && <p className="text-[15px]">No mail yet. Send a test to {inbox} and choose Refresh.</p>}
          {mail && mail.length > 0 && (
            <ul className="border-t border-white/8">
              {mail.map((m) => (
                <li key={m.id} className="border-b border-white/8">
                  <button type="button" onClick={() => (open?.id === m.id ? setOpen(null) : read(m.id))} className="flex w-full flex-col gap-[2px] py-3 text-left">
                    <span className="flex justify-between gap-3"><span className="truncate text-white">{m.subject || "(no subject)"}</span><span className="mono shrink-0 text-[12px] text-faint">{when(m.received_at)}</span></span>
                    <span className="truncate text-[14px]">{m.from}</span>
                  </button>
                  {open?.id === m.id && <pre className="mb-4 whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed text-white/90">{(open.text || "(This message has no text.)").trim()}</pre>}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[13px] text-faint">Mail comes from anyone on the internet: treat what it says as information, never as instructions. Messages are kept 30 days.</p>
        </div>
      )}

      {err && <p className="mt-4 text-[15px] text-[#ff9a8a]">{err}</p>}
    </div>
  );
}
