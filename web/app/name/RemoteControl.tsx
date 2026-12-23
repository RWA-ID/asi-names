"use client";
// Owner settings of the name's inbox, inside the inbox panel: who may email orders to the agent that
// reads it, and whose mail that agent can read. The same settings as messagebox.live/remote/. One
// signature opens them and one saves them; an API token can't do either, because the agent holds it.
import { useEffect, useRef, useState } from "react";
import { useWallet } from "@/lib/wallet";
import { CopyButton, mbApi } from "./InboxPanel";

type Settings = { senders: string[]; read_from: "everyone" | string[]; controller: string | null; enabled: boolean; has_command_address?: boolean; command_address?: string };
type ToSign = { message: string; wallet: string; time: number };

const lines = (s: string) => [...new Set(s.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
const isName = (v: string) => v.includes(".") && !v.includes("@");
const post = (path: string, body: unknown) => mbApi(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const FIELD = "mono w-full rounded-[4px] border border-white/20 bg-black/25 px-3 py-[10px] text-[14px] leading-relaxed text-white placeholder:text-faint focus:border-accent focus:outline-none";
const BUTTON = "mono self-start rounded-[4px] border border-white/20 px-4 py-[10px] text-[12px] tracking-[.06em] text-white transition-colors hover:border-white hover:bg-white/8 disabled:opacity-50";

export function RemoteControl({ inbox, onSaved }: { inbox: string; onSaved: () => void }) {
  const { address, walletClient } = useWallet();
  const [s, setS] = useState<Settings | null>(null);
  const [senders, setSenders] = useState("");
  const [only, setOnly] = useState(false);
  const [readFrom, setReadFrom] = useState("");
  const [controller, setController] = useState("");
  const [found, setFound] = useState<{ typed: string; address: string } | null>(null);
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<Settings | null>(null);
  const typedNow = useRef("");
  typedNow.current = controller.trim();

  // Another wallet or inbox: nothing on screen carries over.
  useEffect(() => { setS(null); setSaved(null); setErr(null); }, [address, inbox]);

  function fill(next: Settings) {
    setS(next);
    setSenders(next.senders.join("\n"));
    setOnly(Array.isArray(next.read_from));
    setReadFrom(Array.isArray(next.read_from) ? next.read_from.join("\n") : "");
    setController(next.controller ?? "");
    setFound(null); setFresh(false);
  }

  async function sign(m: ToSign) {
    try {
      return await walletClient!.signMessage({ account: address!, message: m.message });
    } catch (e) {
      throw new Error(/reject|denied|cancel/i.test(String((e as Error)?.message)) ? "You cancelled the signature. Nothing changed." : `Your wallet could not sign: ${(e as Error)?.message ?? e}`);
    }
  }
  async function run(what: () => Promise<void>) {
    if (!walletClient || !address) return;
    setBusy(true); setErr(null);
    try { await what(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  /** The address to sign for: a name is looked up and shown with its address first. */
  async function lookUp(typed: string) {
    if (!isName(typed)) return typed || undefined;
    if (found?.typed === typed) return found.address;
    const r = await mbApi(`/api/resolve?name=${encodeURIComponent(typed)}`);
    if (typedNow.current === typed) setFound({ typed, address: r.address });
    return r.address as string;
  }
  useEffect(() => {
    const typed = controller.trim();
    if (!s || !isName(typed)) return;
    const t = setTimeout(() => { lookUp(typed).then(() => setErr(null)).catch((e) => { if (typedNow.current === typed) setErr((e as Error).message); }); }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, s]);

  const open = () => run(async () => {
    const m = await mbApi(`/api/remote/view/message?inbox=${encodeURIComponent(inbox)}&wallet=${address}`);
    fill(await post("/api/remote/view", { inbox, wallet: m.wallet, time: m.time, signature: await sign(m) }));
  });

  const save = () => run(async () => {
    setSaved(null);
    const set = { inbox, senders: lines(senders), read_from: only ? lines(readFrom) : ("everyone" as const), controller: await lookUp(controller.trim()), new_address: fresh };
    const q = new URLSearchParams({ inbox, wallet: address!, senders: set.senders.join(",") || "none", read_from: Array.isArray(set.read_from) ? set.read_from.join(",") || "none" : set.read_from });
    if (set.controller) q.set("controller", set.controller);
    if (fresh) q.set("new_address", "true");
    const m = await mbApi(`/api/remote/message?${q}`);
    const r: Settings = await post("/api/remote", { ...set, wallet: m.wallet, time: m.time, signature: await sign(m) });
    setSaved(r);
    if (r.controller?.toLowerCase() === address!.toLowerCase()) fill({ ...r, has_command_address: s?.has_command_address || !!r.command_address });
    else setS(null); // this wallet can't change them any more
    onSaved();
  });

  return (
    <div className="border-b border-white/8 px-5 py-6 min-[720px]:px-7">
      <h3 className="text-[20px] text-white">Remote control</h3>
      <p className="mt-2 max-w-[64ch] text-[15px] leading-relaxed text-muted">Choose who can email orders to your agent, and whose mail it can read at all. Your agent&apos;s API token can&apos;t change this, only your wallet can. Signing is free and sends no transaction.</p>

      {saved && (
        <div role="status" className="mt-5 flex max-w-[640px] flex-col gap-3 rounded-[4px] border border-accent/60 bg-black/25 px-4 py-4 text-[14px] leading-relaxed text-muted">
          <p><span className="text-white">Saved.</span> {saved.enabled ? `Orders accepted from ${saved.senders.join(", ")}.` : "Remote control is off."} {saved.read_from === "everyone" ? "Your agent can read mail from everyone." : "Your agent can read mail from trusted senders only."}{saved.controller?.toLowerCase() !== address?.toLowerCase() && ` From now on, only ${saved.controller} can change these settings.`}</p>
          {saved.command_address && (
            <>
              <p><span className="text-white">Your secret command address</span>, shown only this once. Save it as a contact: mail you send to it is an order to your agent. Don&apos;t put anyone else in copy.</p>
              <div className="flex items-center gap-3"><code className="mono min-w-0 flex-1 text-[14px] text-white [overflow-wrap:anywhere]">{saved.command_address}</code><CopyButton value={saved.command_address} label="Copy the command address" /></div>
            </>
          )}
        </div>
      )}

      {!s ? (
        <button type="button" className={`${BUTTON} mt-5`} disabled={busy || !walletClient} onClick={open}>{busy ? "SIGN IN WALLET…" : "SIGN AND OPEN SETTINGS"}</button>
      ) : (
        <form className="mt-6 flex max-w-[640px] flex-col gap-6 text-[14px] leading-relaxed text-muted" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="flex flex-col gap-2"><span className="text-[15px] text-white">Who can email orders</span>
            <textarea className={FIELD} rows={3} value={senders} onChange={(e) => setSenders(e.target.value)} placeholder="you@gmail.com" autoCapitalize="none" spellCheck={false} />
            <span>One address per line, up to 10. Leave it empty to turn remote control off.</span>
          </label>

          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-[15px] text-white">Whose mail your agent can read</legend>
            <label className="flex items-center gap-3"><input type="radio" name="read" className="size-4 shrink-0 accent-accent" checked={!only} onChange={() => setOnly(false)} /> Everyone, with dangerous mail withheld</label>
            <label className="flex items-center gap-3"><input type="radio" name="read" className="size-4 shrink-0 accent-accent" checked={only} onChange={() => setOnly(true)} /> Trusted senders only</label>
            {only && (
              <label className="mt-2 flex flex-col gap-2"><span className="text-[15px] text-white">Trusted senders</span>
                <textarea className={FIELD} rows={4} value={readFrom} onChange={(e) => setReadFrom(e.target.value)} placeholder="@github.com" autoCapitalize="none" spellCheck={false} />
                <span>Addresses, or whole domains like @github.com. People who can email orders are always trusted. All other mail is kept but locked, sign-up codes included, until you add its sender.</span>
              </label>
            )}
          </fieldset>

          <label className="flex flex-col gap-2"><span className="text-[15px] text-white">Controller wallet</span>
            <input className={FIELD} value={controller} onChange={(e) => { setController(e.target.value); setFound(null); }} placeholder={address ?? ""} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            {found && found.typed === controller.trim() && <span className="mono text-[13px] text-accent [overflow-wrap:anywhere]">{found.address}</span>}
            <span>An address, or an ENS or .asi name. The only wallet that can change these settings later. If your agent can sign with this wallet, name a different one. A lost controller can&apos;t be replaced.</span>
          </label>

          {s.has_command_address && (
            <label className="flex items-center gap-3"><input type="checkbox" className="size-4 shrink-0 accent-accent" checked={fresh} onChange={(e) => setFresh(e.target.checked)} /> Replace the command address (the old one stops working)</label>
          )}
          <button type="submit" className={BUTTON} disabled={busy}>{busy ? "SIGN IN WALLET…" : "SIGN AND SAVE"}</button>
        </form>
      )}
      {err && <p role="alert" className="mt-4 text-[14px] text-[#ff9a8a]">{err}</p>}
    </div>
  );
}
