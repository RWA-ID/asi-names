"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useAppKit } from "@reown/appkit/react";
import { getAddress, isAddress, type Address } from "viem";
import { namehash, type PaymentToken, type Records } from "@asi-names/sdk";
import { asi, C, fmtDate, prepareWrap, resolverStep, shortAddr } from "@/lib/asi";
import { useSteps } from "@/lib/tx";
import { Steps } from "@/components/Steps";
import { NameCard } from "@/components/NameCard";
import { normalizeAsiName } from "@asi-names/sdk";

const CHAINS: [number, string][] = [[1, "Ethereum"], [8453, "Base"], [42161, "Arbitrum"], [10, "Optimism"], [137, "Polygon"], [56, "BNB Chain"]];
const TEXTS: [string, string][] = [["description", "Description"], ["url", "Website"], ["avatar", "Avatar"], ["com.twitter", "X / Twitter"], ["com.github", "GitHub"], ["email", "Email"]];

type Info = {
  owner: Address | null; wrapped: boolean; expires: number | null; reserved: boolean;
  addrs: Record<number, Address | null>; texts: Record<string, string | null>; site: string | null;
};

export function NameView() {
  const params = useSearchParams();
  const raw = params.get("n") ?? "";
  let name: string | null = null, err: string | null = null;
  try { name = raw ? normalizeAsiName(raw) : null; } catch (e) { err = (e as Error).message; }

  const { address, status: conn } = useAccount();
  const { open } = useAppKit();
  const [info, setInfo] = useState<Info | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"records" | "renew" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { run, steps, busy, reset } = useSteps();

  const load = useCallback(async () => {
    if (!name) return;
    setLoadErr(null);
    try {
      const sld = name.split(".").length === 2;
      const [o, exp, addrList, textList, site] = await Promise.all([
        asi.getOwner(name),
        sld ? asi.getExpiry(name) : Promise.resolve(null),
        Promise.all(CHAINS.map(([id]) => asi.getAddress(name!, { chainId: id }))),
        Promise.all(TEXTS.map(([k]) => asi.getText(name!, k))),
        asi.getContenthash(name),
      ]);
      const addrs: Record<number, Address | null> = {}; CHAINS.forEach(([id], i) => (addrs[id] = addrList[i] ?? null));
      const texts: Record<string, string | null> = {}; TEXTS.forEach(([k], i) => (texts[k] = textList[i] ?? null));
      setInfo({ owner: o.owner, wrapped: o.wrapped, expires: exp ? Number(exp) : null, reserved: !!o.owner && getAddress(o.owner) === getAddress(C.dnsClaim), addrs, texts, site });
    } catch (e) { setLoadErr((e as Error).message.split("\n")[0]!); }
  }, [name]);
  useEffect(() => { load(); }, [load]);

  if (err) return <div className="glass p-6 text-[#ffd0c8]">{err}</div>;
  if (!name) return <div className="glass p-6">No name given. <Link href="/register/" className="text-accent underline">Search for one</Link>.</div>;

  const mine = !!(info?.owner && address && getAddress(info.owner) === getAddress(address));
  const tokenId = BigInt(namehash(name)).toString();

  const doRun = async (build: () => Promise<Parameters<typeof run>[0]>, done: string) => {
    setMsg(null); reset();
    try { if (await run(await build())) { setMsg(done); await load(); } } catch (e) { setMsg((e as Error).message.split("\n")[0]!); }
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[360px_1fr]">
      <aside className="space-y-4">
        <NameCard name={name} className="w-full" />
        {info?.wrapped && (
          <a className="btn-ghost block px-4 py-3 text-center text-[15px]" target="_blank" rel="noopener noreferrer" href={`https://opensea.io/assets/ethereum/${C.nameWrapper}/${tokenId}`}>View on OpenSea ↗</a>
        )}
        {info && !info.wrapped && info.owner && !info.reserved && name.split(".").length === 2 && (
          <div className="glass p-4 text-[14px] leading-relaxed text-muted">
            This name is <b className="text-white">unwrapped</b>, so wallets and OpenSea can&rsquo;t show its card.
            {mine ? <button disabled={busy} onClick={() => doRun(() => prepareWrap(name!, address!), `${name} is wrapped. Its card now shows on OpenSea.`)} className="btn-accent mt-3 block w-full px-4 py-3 text-[15px] disabled:opacity-50">Wrap to show your card</button>
              : <span> Its owner can wrap it here.</span>}
          </div>
        )}
      </aside>

      <div className="space-y-6">
        <div>
          <h1 className="break-all text-[clamp(40px,6vw,72px)] font-normal leading-[1] tracking-[-0.045em]">{name}</h1>
          {!info && !loadErr && <div className="mono mt-3 text-faint">Reading Ethereum…</div>}
          {loadErr && <div className="mt-3 text-[#ffd0c8]">Couldn&rsquo;t reach Ethereum: {loadErr} <button onClick={load} className="text-accent underline">Retry</button></div>}
        </div>

        {info && !info.owner && (
          <div className="glass p-6">Not registered. <Link className="text-accent underline" href={`/register/?name=${encodeURIComponent(name.split(".")[0]!)}`}>Register {name} →</Link></div>
        )}
        {info?.reserved && (
          <div className="glass p-6 leading-relaxed text-muted">Reserved for its trademark holder during the sunrise. The holder of the matching DNSSEC-signed domain can claim it with a DNSSEC proof; anyone else: write to <a className="text-accent underline" href="mailto:contact@asinames.xyz">contact@asinames.xyz</a>.</div>
        )}

        {info?.owner && !info.reserved && (
          <>
            <dl className="glass grid gap-x-8 gap-y-4 p-6 sm:grid-cols-2">
              <div><dt className="mono text-[12px] tracking-[.06em] text-faint">OWNER</dt><dd className="mono mt-1 break-all text-[14px]">{info.owner}{mine && <span className="ml-2 text-accent">(you)</span>}</dd></div>
              <div><dt className="mono text-[12px] tracking-[.06em] text-faint">EXPIRES</dt><dd className="mt-1">{info.expires ? fmtDate(info.expires) : "managed by parent"}</dd></div>
              <div><dt className="mono text-[12px] tracking-[.06em] text-faint">TOKEN</dt><dd className="mt-1">{info.wrapped ? "Wrapped (ERC-1155)" : "Unwrapped (ERC-721)"}</dd></div>
              <div><dt className="mono text-[12px] tracking-[.06em] text-faint">WEBSITE</dt><dd className="mono mt-1 break-all text-[14px]">{info.site ?? "—"}</dd></div>
            </dl>

            <div className="glass p-6">
              <div className="mono mb-3 text-[12px] tracking-[.06em] text-faint">ADDRESSES</div>
              <ul className="divide-y divide-white/10">{CHAINS.map(([id, label]) => (
                <li key={id} className="flex flex-wrap justify-between gap-2 py-2"><span>{label}</span><span className="mono break-all text-[14px] text-muted">{info.addrs[id] ?? "—"}</span></li>))}
              </ul>
              <p className="mono mt-3 text-[12px] text-faint">Every other EVM chain uses the same default address.</p>
            </div>

            <div className="glass p-6">
              <div className="mono mb-3 text-[12px] tracking-[.06em] text-faint">RECORDS · written by the owner</div>
              <ul className="divide-y divide-white/10">{TEXTS.map(([k, label]) => (
                <li key={k} className="flex flex-wrap justify-between gap-2 py-2"><span>{label}</span><span className="break-all text-[15px] text-muted">{info.texts[k] ?? "—"}</span></li>))}
              </ul>
            </div>

            <div className="flex flex-wrap gap-3">
              {conn !== "connected" ? <button onClick={() => open()} className="btn-accent px-5 py-3">{conn === "reconnecting" || conn === "connecting" ? "Reconnecting your wallet…" : "Connect wallet to manage"}</button> : (
                <>
                  <button onClick={() => setTab(tab === "renew" ? null : "renew")} className="btn-ghost px-5 py-3">Renew</button>
                  {mine && <button onClick={() => setTab(tab === "records" ? null : "records")} className="btn-ghost px-5 py-3">Edit records</button>}
                  {mine && <button disabled={busy} onClick={() => doRun(async () => {
                    const txs = [];
                    const fwd = await asi.getAddress(name);
                    if (!fwd || getAddress(fwd) !== getAddress(address!)) {
                      const rs = await resolverStep(name, info.wrapped); if (rs) txs.push(rs);
                      txs.push(asi.prepareSetRecords(name, { address: address! }));
                    }
                    txs.push(asi.prepareSetPrimaryName(name));
                    return txs;
                  }, `${name} is now your primary name on every EVM chain.`)} className="btn-ghost px-5 py-3 disabled:opacity-50">Make primary name</button>}
                </>
              )}
            </div>

            {tab === "renew" && <RenewForm name={name} payer={address!} busy={busy} onSubmit={(years, token) => doRun(() => asi.prepareRenew({ name, years, token, payer: address! }), `${name} renewed.`)} />}
            {tab === "records" && mine && <RecordsForm info={info} busy={busy} onSubmit={(r) => doRun(async () => {
              const rs = await resolverStep(name, info.wrapped);
              return [...(rs ? [rs] : []), asi.prepareSetRecords(name, r)];
            }, "Records updated.")} />}
          </>
        )}

        <Steps steps={steps} />
        {msg && <div className="glass p-4">{msg}</div>}
      </div>
    </div>
  );
}

function RenewForm({ name, busy, onSubmit }: { name: string; payer: Address; busy: boolean; onSubmit: (y: number, t?: PaymentToken) => void }) {
  const [years, setYears] = useState(1);
  const [pay, setPay] = useState<"ETH" | PaymentToken>("ETH");
  const [price, setPrice] = useState<string>("…");
  useEffect(() => {
    asi.getPrice(name, { years, token: pay === "ETH" ? undefined : pay })
      .then((p) => setPrice(pay === "ETH" ? `${(Number(p.base) / 1e18).toFixed(5)} ETH` : `${(Number(p.base) / 1e6).toFixed(2)} ${pay}`)).catch(() => setPrice("—"));
  }, [name, years, pay]);
  return (
    <div className="glass flex flex-wrap items-end gap-4 p-6">
      <label><span className="mono block text-[12px] text-faint">YEARS</span>
        <select value={years} onChange={(e) => setYears(Number(e.target.value))} className="field mt-1 px-3 py-2">{[1, 2, 3, 5].map((y) => <option key={y} value={y} className="bg-navy-800">{y}</option>)}</select></label>
      <div className="flex gap-2">{(["ETH", "USDC", "USDT"] as const).map((p) => <button key={p} onClick={() => setPay(p)} className={`rounded-[6px] border px-3 py-2 ${pay === p ? "border-accent bg-accent/15" : "border-white/20"}`}>{p}</button>)}</div>
      <div className="text-[20px]">{price}</div>
      <button disabled={busy} onClick={() => onSubmit(years, pay === "ETH" ? undefined : pay)} className="btn-accent px-5 py-3 disabled:opacity-50">Renew</button>
    </div>
  );
}

function RecordsForm({ info, busy, onSubmit }: { info: Info; busy: boolean; onSubmit: (r: Records) => void }) {
  const [all, setAll] = useState(info.addrs[1] ?? "");
  const [chains, setChains] = useState<Record<number, string>>({});
  const [texts, setTexts] = useState<Record<string, string>>(Object.fromEntries(TEXTS.map(([k]) => [k, info.texts[k] ?? ""])));
  const [site, setSite] = useState(info.site ?? "");
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    setErr(null);
    const r: Records = {};
    if (all && all !== info.addrs[1]) { if (!isAddress(all)) return setErr("Default address is not valid."); r.address = getAddress(all); }
    const ca: Record<number, Address> = {};
    for (const [id, v] of Object.entries(chains)) if (v) { if (!isAddress(v)) return setErr(`Address for chain ${id} is not valid.`); ca[Number(id)] = getAddress(v); }
    if (Object.keys(ca).length) r.chainAddresses = ca;
    const changed = Object.fromEntries(Object.entries(texts).filter(([k, v]) => v !== (info.texts[k] ?? "")));
    if (Object.keys(changed).length) r.texts = changed;
    if (site && site !== info.site) r.contenthash = site;
    if (!Object.keys(r).length) return setErr("Nothing changed.");
    onSubmit(r);
  };
  return (
    <div className="glass space-y-4 p-6">
      <label className="block"><span className="text-[14px] text-muted">Address on every EVM chain</span>
        <input value={all} onChange={(e) => setAll(e.target.value)} className="field mono mt-1 w-full px-3 py-2 text-[14px]" placeholder="0x…" /></label>
      <details><summary className="mono cursor-pointer text-[12px] text-faint">PER-CHAIN OVERRIDES</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{CHAINS.slice(1).map(([id, label]) => (
          <label key={id} className="block"><span className="text-[13px] text-muted">{label}</span>
            <input value={chains[id] ?? ""} onChange={(e) => setChains({ ...chains, [id]: e.target.value })} className="field mono mt-1 w-full px-3 py-2 text-[13px]" placeholder={shortAddr(info.addrs[id] ?? "") || "0x…"} /></label>))}
        </div></details>
      <div className="grid gap-3 sm:grid-cols-2">{TEXTS.map(([k, label]) => (
        <label key={k} className="block"><span className="text-[13px] text-muted">{label}</span>
          <input value={texts[k] ?? ""} onChange={(e) => setTexts({ ...texts, [k]: e.target.value })} className="field mt-1 w-full px-3 py-2 text-[15px]" /></label>))}
      </div>
      <label className="block"><span className="text-[13px] text-muted">IPFS website (ipfs://…)</span>
        <input value={site} onChange={(e) => setSite(e.target.value)} className="field mono mt-1 w-full px-3 py-2 text-[14px]" /></label>
      {err && <div className="text-[#ff9a8a]">{err}</div>}
      <button disabled={busy} onClick={submit} className="btn-accent px-5 py-3 disabled:opacity-50">Save records</button>
    </div>
  );
}
