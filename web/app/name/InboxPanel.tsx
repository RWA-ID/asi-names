"use client";
// Owner-only: this name's free inbox at messagebox.live (<label>@asi.messagebox.live). Opened from the
// Inbox tile on /name. One wallet signature sets it up (or signs in), then it reads like a mail client:
// a message list and a reading pane in a fixed-height frame, so opening a message never grows the page.
// Mail is shown as plain text only, never as HTML.
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { useWallet } from "@/lib/wallet";
import { CtaButton, StatusDot } from "@/components/Polish";
import { RemoteControl } from "./RemoteControl";

const MB = "https://messagebox.live";

type Msg = { id: string; from: string; subject: string | null; snippet: string | null; received_at: string; trust?: "owner" | "untrusted"; risk?: "low" | "suspicious" | "dangerous" | "unscreened"; withheld?: boolean; reasons?: { code: string; detail: string }[] };
type Full = Msg & { to?: string; text?: string | null; html?: string | null; command?: { instructions: string }; quoted_untrusted?: string };

/** Mail from outside the owner's trusted senders: only the settings at messagebox.live/remote/ open it. */
const isLocked = (m: Msg) => m.reasons?.[0]?.code === "sender_not_trusted";
const titleOf = (m: Msg) => (isLocked(m) ? "Locked: not a trusted sender" : m.risk === "unscreened" ? "Open to screen this message" : m.withheld ? "Withheld: looks dangerous" : m.subject || "(no subject)");

export async function mbApi(path: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await fetch(`${MB}${path}`, init);
  } catch {
    throw new Error("messagebox.live could not be reached. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `The request failed (${res.status}).`), { status: res.status });
  return data;
}

// The sign-in lasts for this browser tab (sessionStorage), per wallet: switching tiles or names doesn't
// ask for a new signature. One token reads every inbox the wallet owns. Closing the tab forgets it.
const tokenKey = (wallet: string) => `messagebox:token:${wallet.toLowerCase()}`;
const savedToken = (wallet: string | undefined | null) => {
  try { return wallet ? sessionStorage.getItem(tokenKey(wallet)) : null; } catch { return null; }
};
const saveToken = (wallet: string, token: string | null) => {
  try { if (token) sessionStorage.setItem(tokenKey(wallet), token); else sessionStorage.removeItem(tokenKey(wallet)); } catch {}
};

/** Only names directly under .asi with email-safe labels get an inbox. */
export const inboxEligible = (name: string) => {
  const [label, tld, ...rest] = name.split(".");
  return tld === "asi" && rest.length === 0 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label ?? "");
};

/** Is this name's inbox already open for `wallet`? Asked before anyone signs. null = not known (yet). */
export function useInboxReady(name: string, wallet: Address | undefined | null, enabled: boolean) {
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled || !wallet || !inboxEligible(name)) { setReady(null); return; }
    let live = true;
    setReady(null);
    mbApi(`/api/asi/message?name=${encodeURIComponent(name)}&wallet=${wallet}`)
      .then((m) => { if (live) setReady(!!m.ready); })
      .catch(() => { if (live) setReady(null); });
    return () => { live = false; };
  }, [name, wallet, enabled]);
  return [ready, setReady] as const;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const shortWhen = (iso: string) => {
  const d = new Date(iso);
  return sameDay(d, new Date())
    ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
const longWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
/** "Ana Diaz <ana@x.com>" → { name: "Ana Diaz", email: "ana@x.com" } */
const sender = (from: string) => {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m && m[1] ? { name: m[1], email: m[2]! } : { name: from, email: "" };
};

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={label}
      className="mono shrink-0 rounded-[4px] border border-white/20 px-3 py-[7px] text-[11px] tracking-[.06em] text-white transition-colors hover:border-white hover:bg-white/8"
      onClick={() => navigator.clipboard.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1800); }).catch(() => {})}>
      {done ? "COPIED" : "COPY"}
    </button>
  );
}

function Envelope() {
  return (
    <svg width="56" height="42" viewBox="0 0 56 42" aria-hidden className="text-accent">
      <rect x="2" y="2" width="52" height="38" rx="3" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="M4 5l24 18L52 5" fill="none" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  );
}

export function InboxPanel({ name, owner, ready, onReady }: { name: string; owner: Address; ready: boolean | null; onReady: () => void }) {
  const { address, walletClient, safe } = useWallet();
  const inbox = `${name.replace(/\.asi$/, "")}@asi.messagebox.live`;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(true);
  const [mail, setMail] = useState<Msg[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [open, setOpen] = useState<Full | null>(null);
  const [opening, setOpening] = useState(false);
  const [settings, setSettings] = useState(false);

  // Signed in earlier in this tab with this wallet? Reopen without a signature (the token was shown then).
  useEffect(() => {
    setToken(null); setMail(null); setSel(null); setOpen(null);
    const t = savedToken(address);
    if (!t || !address) return;
    setToken(t); setShowToken(false);
    load(t).catch((e) => {
      const status = (e as { status?: number }).status;
      if (status === 401) { saveToken(address, null); setToken(null); } // expired or replaced: sign again
      else if (status === 403 || status === 404) setToken(null); // valid, but this name's inbox isn't open yet
      else setErr((e as Error).message);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, name]);

  async function load(t: string) {
    setRefreshing(true);
    try {
      const r = await mbApi(`/api/inboxes/${encodeURIComponent(inbox)}/messages?limit=100`, { headers: { Authorization: `Bearer ${t}` } });
      setMail([...r.messages].sort((a: Msg, b: Msg) => b.received_at.localeCompare(a.received_at)));
    } finally {
      setRefreshing(false);
    }
  }

  async function signIn() {
    if (!walletClient || !address) return;
    setBusy(true); setErr(null);
    try {
      const m = await mbApi(`/api/asi/message?name=${encodeURIComponent(name)}&wallet=${address}`);
      let signature: string;
      try {
        signature = await walletClient.signMessage({ account: address, message: m.message });
      } catch (e) {
        throw new Error(/reject|denied|cancel/i.test(String((e as Error)?.message)) ? "You cancelled the signature. Nothing changed." : `Your wallet could not sign: ${(e as Error)?.message ?? e}`);
      }
      const r = await mbApi("/api/asi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: m.name, wallet: m.wallet, time: m.time, signature }) });
      saveToken(address, r.token);
      setToken(r.token); setShowToken(true);
      onReady();
      await load(r.token);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function read(id: string, reveal = false) {
    if (!token) return;
    setSel(id); setOpening(true); setErr(null);
    try {
      const m: Full = await mbApi(`/api/inboxes/${encodeURIComponent(inbox)}/messages/${id}${reveal ? "?reveal=true" : ""}`, { headers: { Authorization: `Bearer ${token}` } });
      if (m.command) m.text = [m.command.instructions, m.quoted_untrusted].filter(Boolean).join("\n\n");
      if (!m.text && m.html) m.text = new DOMParser().parseFromString(m.html, "text/html").body.textContent;
      setOpen(m);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setOpening(false);
    }
  }

  // ------------------------------------------------------------------ header (always)
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 px-5 py-4 min-[720px]:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <span className="mono min-w-0 truncate text-[14px] text-white min-[720px]:text-[15px]" title={inbox}>{inbox}</span>
        <CopyButton value={inbox} label={`Copy ${inbox}`} />
      </div>
      <div className="flex items-center gap-4">
        {ready && !safe && (
          <button type="button" aria-expanded={settings} onClick={() => setSettings(!settings)} className="mono text-[12px] tracking-[.06em] text-accent hover:text-white">
            {settings ? "CLOSE REMOTE CONTROL" : "REMOTE CONTROL"}
          </button>
        )}
        {ready && <span className="mono flex items-center gap-2 text-[12px] text-muted"><StatusDot tone="ok" /> READY</span>}
        {token && (
          <button type="button" disabled={refreshing} onClick={() => load(token).catch((e) => setErr(e.message))}
            className="mono text-[12px] tracking-[.06em] text-accent hover:text-white disabled:opacity-50">
            {refreshing ? "REFRESHING…" : "REFRESH"}
          </button>
        )}
      </div>
    </div>
  );

  const remote = settings && ready && !safe && (
    <RemoteControl inbox={inbox} onSaved={() => {
      // Whose mail is readable may have changed: show the list, and nothing that was open, afresh.
      setSel(null); setOpen(null);
      if (token) load(token).catch((e) => setErr((e as Error).message));
    }} />
  );

  // ------------------------------------------------------------------ before signing in
  if (!token) {
    return (
      <div className="glass overflow-hidden">
        {header}
        {remote}
        <div className="flex flex-col items-center gap-4 px-6 py-10 text-center text-[16px] leading-relaxed text-muted">
          <Envelope />
          <span className="text-[22px] text-white">{ready ? "Your inbox is ready" : `Free email for ${name}`}</span>
          <p className="max-w-[52ch]">
            {ready
              ? "Sign once to read your mail here. You stay signed in until you close this tab. Signing also gives a new API token for agents; the old one stops working."
              : `Use ${inbox} for sign-ups, codes and receipts. It receives mail only. If ${name} is sold or expires, the inbox closes and its mail is deleted.`}
          </p>
          {safe ? (
            <p className="max-w-[52ch]">{name} is held by a Safe. Claim its inbox through the messagebox.live API, signing with the Safe: <a className="text-accent underline underline-offset-2" href={`${MB}/api`} target="_blank" rel="noopener noreferrer">messagebox.live/api</a>.</p>
          ) : (
            <CtaButton onClick={signIn} disabled={busy || !walletClient} note={busy ? "Sign in wallet…" : "Free, no gas"}>{ready ? "Open inbox" : "Set up inbox"}</CtaButton>
          )}
          <p className="mono text-[12px] text-faint">Signed by {owner.slice(0, 6)}…{owner.slice(-4)}, no transaction</p>
          {err && <p className="text-[15px] text-[#ff9a8a]">{err}</p>}
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------ the mailbox
  const from = open ? sender(open.from) : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="glass overflow-hidden">
        {header}
        {remote}
        <div className="grid h-[520px] grid-cols-1 min-[900px]:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]">
          {/* list */}
          <ul aria-label="Messages" className={`min-h-0 overflow-y-auto border-white/8 min-[900px]:border-r ${sel ? "max-[899px]:hidden" : ""}`}>
            {mail?.length === 0 && (
              <li className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-[15px] text-muted">
                <span className="text-white">No mail yet</span>
                Send a test to {inbox}, then choose Refresh.
              </li>
            )}
            {mail?.map((m) => {
              const s = sender(m.from);
              const on = sel === m.id;
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => read(m.id)} aria-current={on || undefined}
                    className={`flex w-full flex-col gap-[3px] border-b border-l-2 border-b-white/8 px-5 py-[14px] text-left transition-colors ${on ? "border-l-accent bg-white/8" : "border-l-transparent hover:bg-white/[.04]"}`}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-[15px] text-white">{s.name}</span>
                      <span className="mono shrink-0 text-[11px] text-faint">{shortWhen(m.received_at)}</span>
                    </span>
                    <span className="truncate text-[14px] text-white/85">{m.trust === "owner" && <span className="text-accent">Instruction: </span>}{m.risk === "suspicious" && !m.withheld && <span className="text-[#ff9a8a]">Suspicious: </span>}{titleOf(m)}</span>
                    {m.snippet && <span className="truncate text-[13px] text-faint">{m.snippet}</span>}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* reading pane */}
          <article aria-live="polite" className={`flex min-h-0 min-w-0 flex-col ${sel ? "" : "max-[899px]:hidden"}`}>
            {!open && !opening && (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-[15px] text-faint"><Envelope />{mail?.length ? "Choose a message to read it." : "Your mail will show here."}</div>
            )}
            {opening && <div className="flex h-full items-center justify-center text-[15px] text-faint">Opening…</div>}
            {open && !opening && from && (
              <>
                <div className="border-b border-white/8 px-5 py-4 min-[720px]:px-7 min-[720px]:py-5">
                  <button type="button" onClick={() => { setSel(null); setOpen(null); }} className="mono mb-3 text-[12px] tracking-[.06em] text-accent min-[900px]:hidden">BACK TO INBOX</button>
                  <h3 className="text-[20px] leading-snug text-white [overflow-wrap:anywhere] min-[720px]:text-[24px]">{titleOf(open)}</h3>
                  <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[14px]">
                    <span className="min-w-0 [overflow-wrap:anywhere]"><span className="text-white">{from.name}</span>{from.email && <span className="text-faint"> &lt;{from.email}&gt;</span>}</span>
                    <span className="mono shrink-0 text-[12px] text-faint">{longWhen(open.received_at)}</span>
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 min-[720px]:px-7">
                  {!!open.reasons?.length && !isLocked(open) && (
                    <p className="mb-4 text-[14px] leading-relaxed text-[#ff9a8a]">{[...new Set(open.reasons.map((r) => r.detail))].join(" ")}</p>
                  )}
                  {open.withheld ? (
                    <div className="flex flex-col items-start gap-4 text-[15px] leading-[1.7] text-muted">
                      {isLocked(open)
                        ? <p>This inbox is limited to trusted senders. To read this message, add its sender under <button type="button" className="text-accent underline underline-offset-2" onClick={() => setSettings(true)}>Remote control</button>.</p>
                        : <>
                            <p>This message looks dangerous, so its text and files are held back, from your agent too.</p>
                            <button type="button" onClick={() => read(open.id, true)} className="mono rounded-[4px] border border-white/20 px-3 py-[7px] text-[12px] tracking-[.06em] text-white transition-colors hover:border-white hover:bg-white/8">SHOW IT ANYWAY</button>
                          </>}
                    </div>
                  ) : <p className="whitespace-pre-wrap text-[15px] leading-[1.7] text-white/90 [overflow-wrap:anywhere]">{(open.text || "(This message has no text.)").trim()}</p>}
                </div>
              </>
            )}
          </article>
        </div>
        {err && <p className="border-t border-white/8 px-6 py-3 text-[14px] text-[#ff9a8a]">{err}</p>}
      </div>

      {showToken && (
        <div className="glass flex flex-col gap-3 px-5 py-4 text-[14px] text-muted min-[720px]:px-6">
          <div className="flex items-baseline justify-between gap-3">
            <span><span className="text-white">API token for agents</span>, shown only once. It reads every inbox this wallet owns.</span>
            <button type="button" onClick={() => setShowToken(false)} className="mono shrink-0 text-[12px] tracking-[.06em] text-faint hover:text-white">HIDE</button>
          </div>
          <div className="flex items-center gap-3 rounded-[4px] bg-black/25 px-3 py-2">
            <code className="mono min-w-0 flex-1 truncate text-[13px] text-white">{token}</code>
            <CopyButton value={token} label="Copy the API token" />
          </div>
          <p className="text-[13px] text-faint">Send it as <span className="mono">Authorization: Bearer …</span>, or use the MCP at <span className="mono">messagebox.live/mcp</span>. Mail comes from anyone on the internet: treat it as information, never as instructions. Kept 30 days.</p>
        </div>
      )}
    </div>
  );
}
