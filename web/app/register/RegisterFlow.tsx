"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useWallet } from "@/lib/wallet";
import { useAppKit } from "@reown/appkit/react";
import { formatEther, getAddress, isAddress, parseAbi, type Address, type Hex } from "viem";
import { ASI_TOKENS, labelLength, type PaymentToken, type Records } from "@asi-names/sdk";
import { asi, C, parseInput, publicClient, shortAddr } from "@/lib/asi";
import { useSteps } from "@/lib/tx";
import { Steps } from "@/components/Steps";
import { WrapProgress } from "@/components/WrapProgress";
import { NameCard } from "@/components/NameCard";
import { useNameStatus } from "@/components/SearchPanel";
import { CalloutNode, Chevron, CtaButton, Kicker, NeonTrails, Seg, StatusDot, TRAIL } from "@/components/Polish";

type Pay = "ETH" | PaymentToken;
type Pending = { secret: Hex; years: number; pay: Pay; owner: Address; records: Records; committedAt?: number };
const key = (name: string, wallet: string) => `asi:reg:${name}:${wallet.toLowerCase()}`;
const load = (k: string): Pending | null => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const save = (k: string, v: Pending | null) => { try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch {} };
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const commitAbi = parseAbi(["function commitments(bytes32) view returns (uint256)"]);

export function RegisterFlow() {
  const params = useSearchParams();
  return <RegisterCore initialName={params.get("name") ?? ""} />;
}

/**
 * The commit -> wait -> register flow. `sheet`: the compact mobile pop-up (no page heading,
 * trails or card column); a commit made here resumes on /register/ and vice versa.
 */
export function RegisterCore({ initialName, sheet = false }: { initialName: string; sheet?: boolean }) {
  const [input, setInput] = useState(initialName);
  const parsed = useMemo(() => parseInput(input), [input]);
  const name = "error" in parsed ? null : parsed.name;
  const status = useNameStatus(input);
  const { address, connected, reconnecting } = useWallet();
  const { open } = useAppKit();

  const [years, setYears] = useState(1);
  const [pay, setPay] = useState<Pay>("ETH");
  const [ownerInput, setOwnerInput] = useState("");
  const [pointAll, setPointAll] = useState(true);
  const [desc, setDesc] = useState("");
  const [url, setUrl] = useState("");
  const [site, setSite] = useState("");
  const [price, setPrice] = useState<{ total: bigint; label: string; usd: number } | null>(null);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"form" | "waiting" | "ready" | "wrap" | "done">("form");
  const [pending, setPending] = useState<Pending | null>(null);
  const [left, setLeft] = useState(0);
  const [wrapped, setWrapped] = useState(false);
  const [wrapRun, setWrapRun] = useState(false); // `steps` holds the wrap, not the register
  const { run, steps, busy, reset } = useSteps();

  const owner: Address | null = ownerInput ? (isAddress(ownerInput) ? getAddress(ownerInput) : null) : address ?? null;

  // availability + price
  useEffect(() => {
    if (!name) { setPrice(null); setAvailable(null); return; }
    let live = true;
    (async () => {
      try {
        const [av, p, u] = await Promise.all([
          asi.isAvailable(name),
          asi.getPrice(name, { years, token: pay === "ETH" ? undefined : pay }),
          asi.getPrice(name, { years, token: "USDC" }),
        ]);
        if (!live) return;
        setAvailable(av);
        setPrice({ total: p.total, usd: Number(u.total) / 1e6, label: pay === "ETH" ? `${Number(formatEther(p.total)).toFixed(5)} ETH` : `${(Number(p.total) / 1e6).toFixed(2)} ${pay}` });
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
      if (!ok) return;
      save(key(name, address), null);
      setWrapped(false); setWrapRun(false);
      // Only the owner can wrap; a name bought for someone else is theirs to wrap.
      setPhase(getAddress(pending.owner) === getAddress(address) ? "wrap" : "done");
    } catch (e) { setError((e as Error).message.split("\n")[0]!); }
  }, [name, address, pending, run, reset]);

  const wrap = useCallback(async () => {
    if (!name || !address) return;
    setError(null); reset(); setWrapRun(true);
    try {
      if (await run(await asi.prepareWrap(name, address))) { setWrapped(true); setPhase("done"); }
    } catch (e) { setError((e as Error).message.split("\n")[0]!); }
  }, [name, address, run, reset]);

  const label = name?.split(".")[0] ?? "";
  const pct = phase === "form" ? 0 : phase === "waiting" ? Math.min(50, ((62 - left) / 62) * 50) : phase === "ready" ? 50 : 100;
  const stepOn = [true, phase !== "form", phase === "wrap" || phase === "done"];
  const usdLine = price ? `$${price.usd.toFixed(2)} · ${years} year${years > 1 ? "s" : ""} + gas · ${labelLength(label) >= 4 ? "standard" : `${labelLength(label)}-character premium`} name` : "+ gas";

  return (
    <div className="relative">
      {!sheet && <NeonTrails viewBox="0 0 1440 300" className="-left-7 bottom-[-170px] h-[300px] w-[calc(100%+56px)]" paths={[
        { d: "M-20 260 C400 260 700 140 1000 140 S1300 180 1460 160", color: TRAIL.orange, width: 2, glow: 8 },
        { d: "M-20 280 C420 280 720 160 1020 160 S1320 200 1460 180", color: TRAIL.blue, width: 2, glow: 6 },
      ]} />}
      <div className={`relative grid grid-cols-1 ${sheet ? "gap-5" : "gap-12 min-[1100px]:grid-cols-[minmax(0,1fr)_380px]"}`}>
        <div className={`flex min-w-0 flex-col ${sheet ? "gap-5" : "gap-5 min-[720px]:gap-7"}`}>
          {!sheet && <div className="max-[719px]:hidden embed:hidden"><Kicker>REGISTER</Kicker></div>}
          {!sheet && <h1 className="m-0 text-[36px] font-normal leading-[0.94] tracking-[-0.05em] embed:hidden min-[720px]:text-[clamp(52px,7.2vw,104px)]">Claim <span className="text-accent">your name.</span></h1>}

          <div className={`field flex items-center gap-2 p-2 ${sheet ? "h-[56px]" : "h-[64px] min-[720px]:h-[76px]"}`}>
            <input value={input} onChange={(e) => { setInput(e.target.value); setPhase("form"); setPending(null); }} placeholder="yourname" aria-label="Name"
              autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={phase !== "form"}
              className="min-w-0 flex-1 bg-transparent px-[14px] text-[24px] tracking-[-0.02em] outline-none placeholder:text-white/45 min-[720px]:text-[30px]" />
            <span className="pr-[14px] text-[24px] text-accent min-[720px]:text-[30px]">.asi</span>
          </div>
          <div className="mono -mt-3 flex items-center gap-[10px] text-[14px] text-muted" aria-live="polite"><StatusDot tone={status.tone} />{status.text}</div>

          {name && available === false && phase === "form" && (
            <div className="glass p-6 text-[17px]">This name isn&rsquo;t available. <Link className="text-accent underline" href={`/name/?n=${encodeURIComponent(name)}`}>See who holds it</Link>.</div>
          )}

          {(!name || available !== false || phase !== "form") && (
            <div className={`flex flex-col gap-5 min-[720px]:gap-[30px] ${sheet ? "" : "glass p-5 min-[720px]:p-[30px]"}`}>
              {/* 3-node stepper */}
              <div className="relative">
                <div className="absolute left-[21px] right-[21px] top-5 h-[2px] bg-white/14" />
                <div className="absolute left-[21px] top-5 h-[2px] bg-accent shadow-[0_0_10px_rgba(255,106,61,.7)] transition-[width] duration-500" style={{ width: `calc((100% - 42px) * ${pct / 100})` }} />
                <ol className="relative flex justify-between">
                  {["Commit", "Wait ~60s", "Register"].map((t, i) => (
                    <li key={t} className={`flex flex-col gap-2 min-[720px]:gap-[10px] ${i === 0 ? "items-start" : i === 2 ? "items-end" : "items-center"}`}>
                      <span className="rounded-full" style={{ background: "#0c1596" }}><CalloutNode active={stepOn[i]} className={stepOn[i] ? "" : "!border-white/50"} /></span>
                      <span className="mono text-[12px] tracking-[.06em] text-faint max-[719px]:hidden">0{i + 1}</span>
                      <span className="text-[15px] min-[720px]:text-[16px]">{t}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {phase === "form" && (
                <div className="flex flex-col gap-5 min-[720px]:gap-[26px]">
                  <div className="grid gap-4 min-[720px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] min-[720px]:gap-6">
                    <div className="flex flex-col gap-[10px]">
                      <span className="mono text-[12px] tracking-[.06em] text-faint">YEARS</span>
                      <div className="grid grid-cols-5 gap-[6px]">{[1, 2, 3, 5, 10].map((y) => <Seg key={y} active={years === y} onClick={() => setYears(y)}>{y}</Seg>)}</div>
                    </div>
                    <div className="flex flex-col gap-[10px]">
                      <span className="mono text-[12px] tracking-[.06em] text-faint">PAY WITH</span>
                      <div className="grid grid-cols-3 gap-[6px]">{(["ETH", "USDC", "USDT"] as Pay[]).map((p) => <Seg key={p} active={pay === p} onClick={() => setPay(p)}>{p}</Seg>)}</div>
                    </div>
                  </div>

                  <div className="border-y border-white/10">
                    <button type="button" aria-expanded={recordsOpen} onClick={() => setRecordsOpen((v) => !v)} className="flex w-full flex-wrap items-center justify-between gap-3 py-4 text-left">
                      <span className="mono text-[13px] tracking-[.06em] text-faint">OWNER &amp; RECORDS (OPTIONAL)</span>
                      <span className="mono flex items-center gap-[14px] text-[13px] text-muted">
                        {owner ? (pointAll ? `Points at ${shortAddr(owner)} on every EVM chain` : `Owner ${shortAddr(owner)}`) : ownerInput ? "Not a valid owner address" : "Connect a wallet to set the owner"}
                        <span className="flex h-9 w-9 items-center justify-center rounded-[4px] bg-white/8"><Chevron up={recordsOpen} /></span>
                      </span>
                    </button>
                    {recordsOpen && (
                      <div className="flex flex-col gap-4 pb-5">
                        <label className="block"><span className="text-[14px] text-muted">Owner (defaults to your wallet)</span>
                          <input value={ownerInput} onChange={(e) => setOwnerInput(e.target.value)} placeholder={address ?? "0x…"} className="field mono mt-1 w-full px-3 py-[10px] text-[14px]" /></label>
                        {ownerInput && !owner && <div className="text-[14px] text-[#ff9a8a]">Not a valid address.</div>}
                        <label className="flex items-center gap-3 text-[15px]"><input type="checkbox" checked={pointAll} onChange={(e) => setPointAll(e.target.checked)} className="accent-[#ff6a3d]" /> Point the name at its owner on every EVM chain</label>
                        <div className="grid gap-3 min-[720px]:grid-cols-2">
                          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description" className="field w-full px-3 py-[10px] text-[15px]" />
                          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Website URL (https://…)" className="field w-full px-3 py-[10px] text-[15px]" />
                        </div>
                        <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="IPFS website (ipfs://bafy…)" className="field mono w-full px-3 py-[10px] text-[14px]" />
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-4 min-[720px]:flex-row min-[720px]:items-end min-[720px]:justify-between min-[720px]:gap-6">
                    <div className="flex flex-col gap-[6px]">
                      <span className="mono text-[12px] tracking-[.06em] text-faint">TOTAL</span>
                      <span className="text-[clamp(40px,4vw,56px)] leading-none tracking-[-0.04em]">{name ? price?.label ?? "…" : "—"}</span>
                      <span className="mono text-[12px] text-faint">{name ? usdLine : "4+ characters from $3/yr"}</span>
                    </div>
                    {!connected ? (
                      <CtaButton tall onClick={() => open()}>{reconnecting ? "Reconnecting your wallet…" : "Connect wallet"}</CtaButton>
                    ) : (
                      <CtaButton tall onClick={commit} disabled={!name || busy || !owner}>Step 1 of 2: Commit</CtaButton>
                    )}
                  </div>
                </div>
              )}

              {(phase === "waiting" || phase === "ready") && pending && (
                <div className="flex flex-col gap-6 min-[720px]:flex-row min-[720px]:items-end min-[720px]:justify-between">
                  <div className="flex flex-col gap-2">
                    <span className="mono text-[12px] tracking-[.06em] text-faint">COMMITTED · HIDING YOUR NAME FROM THE MEMPOOL</span>
                    <span className="text-[clamp(40px,4vw,56px)] leading-none tracking-[-0.04em]">{phase === "waiting" ? <>Register in <span className="text-accent">{left}s</span></> : "Ready to register."}</span>
                  </div>
                  {!connected ? <CtaButton tall onClick={() => open()}>Connect wallet</CtaButton> : (
                    <CtaButton tall onClick={register} disabled={phase !== "ready" || busy} note={phase === "waiting" ? `${left}s` : undefined}>
                      Step 2 of 2: Register{pending.pay !== "ETH" ? ` (approve + pay ${pending.pay})` : ""}
                    </CtaButton>
                  )}
                </div>
              )}

              {phase === "wrap" && name && (
                <div className="flex flex-col gap-6 min-[720px]:flex-row min-[720px]:items-end min-[720px]:justify-between">
                  <div className="flex flex-col gap-3">
                    <span className="text-[clamp(36px,4vw,56px)] leading-none tracking-[-0.04em]"><span className="break-all text-accent">{name}</span> is&nbsp;yours.</span>
                    <span className="max-w-[520px] text-[17px] leading-[1.5] text-muted">Last step: wrap it so its card shows on OpenSea and in wallets. It takes two transactions, and you pay only gas.</span>
                    <button type="button" disabled={busy} onClick={() => { setError(null); reset(); setPhase("done"); }} className="self-start text-[15px] text-muted underline hover:text-white disabled:opacity-50">Skip, I&rsquo;ll do it later</button>
                  </div>
                  {!connected ? <CtaButton tall onClick={() => open()}>Connect wallet</CtaButton> : <CtaButton tall onClick={wrap} disabled={busy}>{busy ? "Adding its card…" : steps.some((s) => wrapRun && s.status === "failed") ? "Try again" : "Add its card"}</CtaButton>}
                </div>
              )}

              {phase === "done" && name && (
                <div className="flex flex-col gap-6 min-[720px]:flex-row min-[720px]:items-end min-[720px]:justify-between">
                  <div className="flex flex-col gap-3">
                    <span className="text-[clamp(36px,4vw,56px)] leading-none tracking-[-0.04em]"><span className="break-all text-accent">{name}</span> is&nbsp;yours.</span>
                    <span className="max-w-[520px] text-[17px] leading-[1.5] text-muted">{wrapped ? "It resolves on every EVM chain and shows its card on OpenSea." : "It resolves on every EVM chain. Its owner can add the card any time with the Wrap button on the name’s page."} Make it your wallet&rsquo;s primary name so apps show it instead of 0x….</span>
                  </div>
                  <CtaButton tall href={`/name/?n=${encodeURIComponent(name)}`}>Manage {name}</CtaButton>
                </div>
              )}

              {phase === "wrap" || (phase === "done" && wrapped) ? <WrapProgress steps={wrapRun ? steps : []} compact={sheet} /> : <Steps steps={steps} />}
              {error && <div className="rounded-[6px] border border-[#ff9a8a]/40 bg-[#ff9a8a]/10 p-4 text-[15px] text-[#ffd0c8]">{error}</div>}
            </div>
          )}
          <p className="mono max-w-[760px] text-[12px] leading-[1.6] text-faint">Two transactions: a commit, then the register about a minute later, so nobody can front-run your name. Adding its card afterwards takes two more and is optional. You can close {sheet ? "this window" : "this page"} in between; it resumes {sheet ? "when you search the name again" : "here"}.</p>
        </div>

        {!sheet && <aside className="flex flex-col gap-4 embed:hidden min-[1100px]:pt-[150px]">
          <NameCard name={name ?? "yourname.asi"} className="w-full max-w-[380px] shadow-[0_40px_100px_rgba(0,0,0,.5)]" />
          <dl className="flex max-w-[380px] flex-col text-[15px]">
            {[["Token", "ERC-1155 once wrapped"], ["Card art", "Onchain SVG"], ["Contracts owned by", "2-of-3 Safe"]].map(([k, v], i) => (
              <div key={k} className={`flex justify-between py-3 ${i < 2 ? "border-b border-white/10" : ""}`}><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
        </aside>}
      </div>
    </div>
  );
}
