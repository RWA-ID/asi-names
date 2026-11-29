"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { useAppKit } from "@reown/appkit/react";
import { formatEther, getAddress, isAddress, parseAbi, type Address, type Hex } from "viem";
import { ASI_TOKENS, labelLength, type PaymentToken, type Records } from "@asi-names/sdk";
import { asi, C, parseInput, publicClient, shortAddr } from "@/lib/asi";
import { useSteps } from "@/lib/tx";
import { Steps } from "@/components/Steps";
import { NameCard } from "@/components/NameCard";
import { useNameStatus } from "@/components/SearchPanel";

type Pay = "ETH" | PaymentToken;
type Pending = { secret: Hex; years: number; pay: Pay; owner: Address; records: Records; committedAt?: number };
const key = (name: string, wallet: string) => `asi:reg:${name}:${wallet.toLowerCase()}`;
const load = (k: string): Pending | null => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const save = (k: string, v: Pending | null) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch {} };
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const commitAbi = parseAbi(["function commitments(bytes32) view returns (uint256)"]);

export function RegisterFlow() {
  const params = useSearchParams();
  const [input, setInput] = useState(params.get("name") ?? "");
  const parsed = useMemo(() => parseInput(input), [input]);
  const name = "error" in parsed ? null : parsed.name;
  const status = useNameStatus(input);
  const { address, status: conn } = useAccount();
  const { open } = useAppKit();

  const [years, setYears] = useState(1);
  const [pay, setPay] = useState<Pay>("ETH");
  const [ownerInput, setOwnerInput] = useState("");
  const [pointAll, setPointAll] = useState(true);
  const [desc, setDesc] = useState("");
  const [url, setUrl] = useState("");
  const [site, setSite] = useState("");
  const [price, setPrice] = useState<{ total: bigint; label: string } | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"form" | "waiting" | "ready" | "done">("form");
  const [pending, setPending] = useState<Pending | null>(null);
  const [left, setLeft] = useState(0);
  const { run, steps, busy, reset } = useSteps();

  const owner: Address | null = ownerInput ? (isAddress(ownerInput) ? getAddress(ownerInput) : null) : address ?? null;

  // availability + price
  useEffect(() => {
    if (!name) { setPrice(null); setAvailable(null); return; }
    let live = true;
    (async () => {
      try {
        const [av, p] = await Promise.all([asi.isAvailable(name), asi.getPrice(name, { years, token: pay === "ETH" ? undefined : pay })]);
        if (!live) return;
        setAvailable(av);
        setPrice({ total: p.total, label: pay === "ETH" ? `${Number(formatEther(p.total)).toFixed(5)} ETH` : `${(Number(p.total) / 1e6).toFixed(2)} ${pay}` });
      } catch { if (live) setPrice(null); }
    })();
    return () => { live = false; };
  }, [name, years, pay]);

  // resume a saved commit
  useEffect(() => {
    if (!name || !address) return;
    const p = load(key(name, address));
    if (!p) return;
    setPending(p); setYears(p.years); setPay(p.pay);
    if (p.committedAt) setPhase("waiting");
  }, [name, address]);

  // countdown on chain time
  useEffect(() => {
    if (phase !== "waiting" || !pending?.committedAt) return;
    let live = true, offset = 0;
    publicClient.getBlock().then((b) => { offset = Number(b.timestamp) - Date.now() / 1000; });
    const tick = () => {
      const chainNow = Date.now() / 1000 + offset;
      const remaining = Math.ceil(pending.committedAt! + 62 - chainNow);
      if (!live) return;
      setLeft(Math.max(0, remaining));
      if (remaining <= 0) setPhase("ready");
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => { live = false; clearInterval(t); };
  }, [phase, pending]);

  const records = (): Records => {
    const r: Records = {};
    if (pointAll && owner) r.address = owner;
    const texts: Record<string, string> = {};
    if (desc.trim()) texts.description = desc.trim();
    if (url.trim()) texts.url = url.trim();
    if (Object.keys(texts).length) r.texts = texts;
    if (site.trim()) r.contenthash = site.trim();
    return r;
  };

  const commit = useCallback(async () => {
    if (!name || !address || !owner) return;
    setError(null); reset();
    try {
      if (!(await asi.isAvailable(name))) return setError(`${name} is not available.`);
      if (!(await asi.canReceiveWrapped(owner))) return setError(`${shortAddr(owner)} can't receive ERC-1155 tokens (a contract or 7702 account without the hook). Choose a different owner.`);
      const token = pay === "ETH" ? undefined : pay;
      const p = await asi.getPrice(name, { years, token });
      const bal = token
        ? await publicClient.readContract({ address: ASI_TOKENS[token], abi: erc20, functionName: "balanceOf", args: [address] })
        : await publicClient.getBalance({ address });
      if (bal < p.total) return setError(`Your wallet doesn't hold enough ${pay} for ${years} year(s) of ${name}${token ? " (you also need a little ETH for gas)" : " plus gas"}.`);
      const recs = records();
      const { tx, secret } = await asi.prepareCommit({ name, owner, years, records: recs, token });
      const pend: Pending = { secret, years, pay, owner, records: recs };
      save(key(name, address), pend);
      setPending(pend);
      const ok = await run([tx]);
      if (!ok) return;
      const b = await publicClient.getBlock();
      const withTime = { ...pend, committedAt: Number(b.timestamp) };
      save(key(name, address), withTime);
      setPending(withTime);
      setPhase("waiting");
    } catch (e) { setError((e as Error).message.split("\n")[0]!); }
  }, [name, address, owner, pay, years, run, reset, desc, url, site, pointAll]);

  const register = useCallback(async () => {
    if (!name || !address || !pending) return;
    setError(null); reset();
    try {
      const token = pending.pay === "ETH" ? undefined : pending.pay;
      const params = { name, owner: pending.owner, years: pending.years, records: pending.records, token, secret: pending.secret };
      const { commitment } = await asi.prepareCommit(params);
      const at = await publicClient.readContract({ address: C.controller, abi: commitAbi, functionName: "commitments", args: [commitment] });
      if (at === 0n) { save(key(name, address), null); setPending(null); setPhase("form"); return setError("The commit wasn't found onchain. Please commit again."); }
      const txs = await asi.prepareRegister({ ...params, payer: address });
      const ok = await run(txs);
      if (ok) { save(key(name, address), null); setPhase("done"); }
    } catch (e) { setError((e as Error).message.split("\n")[0]!); }
  }, [name, address, pending, run, reset]);

  const label = name?.split(".")[0] ?? "";
  const connected = conn === "connected" && address;

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
        <div className="field flex items-center gap-2 p-[6px]">
          <input value={input} onChange={(e) => { setInput(e.target.value); setPhase("form"); setPending(null); }} placeholder="yourname" aria-label="Name"
            autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={phase !== "form"}
            className="min-w-0 flex-1 bg-transparent px-3 text-[22px] outline-none placeholder:text-white/45" />
          <span className="pr-3 text-[22px] text-accent">.asi</span>
        </div>
        <div className="mono text-[14px] text-muted" aria-live="polite">{status.text}</div>

        {name && available === false && phase === "form" && (
          <div className="glass p-5">This name isn&rsquo;t available. <Link className="text-accent underline" href={`/name/?n=${encodeURIComponent(name)}`}>See who holds it</Link>.</div>
        )}

        {name && (available || phase !== "form") && (
          <div className="glass space-y-6 p-6 md:p-8">
            {phase === "form" && (
              <>
                <div className="grid gap-5 sm:grid-cols-2">
                  <label className="block"><span className="mono text-[12px] tracking-[.06em] text-faint">YEARS</span>
                    <select value={years} onChange={(e) => setYears(Number(e.target.value))} className="field mt-2 w-full px-3 py-3 text-[17px]">
                      {[1, 2, 3, 5, 10].map((y) => <option key={y} value={y} className="bg-navy-800">{y} year{y > 1 ? "s" : ""}</option>)}
                    </select></label>
                  <div><span className="mono text-[12px] tracking-[.06em] text-faint">PAY WITH</span>
                    <div className="mt-2 grid grid-cols-3 gap-2">{(["ETH", "USDC", "USDT"] as Pay[]).map((p) => (
                      <button key={p} onClick={() => setPay(p)} className={`rounded-[6px] border px-3 py-3 text-[16px] ${pay === p ? "border-accent bg-accent/15" : "border-white/20"}`}>{p}</button>))}
                    </div></div>
                </div>
                <details className="group">
                  <summary className="mono cursor-pointer text-[13px] tracking-[.06em] text-faint">OWNER & RECORDS (OPTIONAL)</summary>
                  <div className="mt-4 space-y-4">
                    <label className="block"><span className="text-[14px] text-muted">Owner (defaults to your wallet)</span>
                      <input value={ownerInput} onChange={(e) => setOwnerInput(e.target.value)} placeholder={address ?? "0x…"} className="field mono mt-1 w-full px-3 py-2 text-[14px]" /></label>
                    {ownerInput && !owner && <div className="text-[14px] text-[#ff9a8a]">Not a valid address.</div>}
                    <label className="flex items-center gap-3 text-[15px]"><input type="checkbox" checked={pointAll} onChange={(e) => setPointAll(e.target.checked)} className="accent-[#ff6a3d]" /> Point the name at its owner on every EVM chain</label>
                    <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description" className="field w-full px-3 py-2 text-[15px]" />
                    <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Website URL (https://…)" className="field w-full px-3 py-2 text-[15px]" />
                    <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="IPFS website (ipfs://bafy…)" className="field mono w-full px-3 py-2 text-[14px]" />
                  </div>
                </details>
                <div className="flex flex-wrap items-end justify-between gap-4 border-t border-white/10 pt-5">
                  <div><div className="mono text-[12px] tracking-[.06em] text-faint">TOTAL</div><div className="text-[30px] tracking-[-0.03em]">{price?.label ?? "…"}</div>
                    <div className="mono text-[12px] text-faint">+ gas · {labelLength(label) >= 4 ? "standard" : `${labelLength(label)}-character premium`} name</div></div>
                  {!connected ? (
                    <button onClick={() => open()} className="btn-accent px-6 py-4 text-[17px]">{conn === "reconnecting" || conn === "connecting" ? "Reconnecting your wallet…" : "Connect wallet"}</button>
                  ) : (
                    <button onClick={commit} disabled={busy || !owner} className="btn-accent px-6 py-4 text-[17px] disabled:opacity-50">Step 1 of 2: Commit</button>
                  )}
                </div>
                <p className="mono text-[12px] leading-relaxed text-faint">Registration takes two transactions: a commit, then the register about a minute later, so nobody can front-run your name. You can close this page in between; it resumes here.</p>
              </>
            )}
            {(phase === "waiting" || phase === "ready") && pending && (
              <div className="space-y-5">
                <div className="text-[22px]">Committed. {phase === "waiting" ? <>Register in <span className="mono text-accent">{left}s</span></> : "Ready to register."}</div>
                <div className="h-1 overflow-hidden rounded bg-white/10"><div className="h-full bg-accent transition-all" style={{ width: `${phase === "ready" ? 100 : Math.max(2, ((62 - left) / 62) * 100)}%` }} /></div>
                {!connected ? <button onClick={() => open()} className="btn-accent px-6 py-4 text-[17px]">Connect wallet</button> :
                  <button onClick={register} disabled={phase !== "ready" || busy} className="btn-accent px-6 py-4 text-[17px] disabled:opacity-50">Step 2 of 2: Register {pending.pay !== "ETH" ? `(approve + pay ${pending.pay})` : ""}</button>}
              </div>
            )}
            {phase === "done" && (
              <div className="space-y-4">
                <div className="text-[28px] tracking-[-0.03em]"><span className="text-accent">{name}</span> is yours.</div>
                <p className="text-muted">It resolves on every EVM chain and shows its card on OpenSea. Make it your wallet&rsquo;s primary name so apps show it instead of 0x….</p>
                <Link href={`/name/?n=${encodeURIComponent(name)}`} className="btn-accent inline-block px-6 py-4 text-[17px]">Manage {name} →</Link>
              </div>
            )}
            <Steps steps={steps} />
            {error && <div className="rounded-[6px] border border-[#ff9a8a]/40 bg-[#ff9a8a]/10 p-4 text-[15px] text-[#ffd0c8]">{error}</div>}
          </div>
        )}
      </div>
      <aside className="space-y-4">
        <NameCard name={name ?? "yourname.asi"} className="w-full" />
        <p className="mono text-[12px] leading-relaxed text-faint">Wrapped ERC-1155 with onchain card art. Every contract is owned by a 2-of-3 Safe.</p>
      </aside>
    </div>
  );
}
