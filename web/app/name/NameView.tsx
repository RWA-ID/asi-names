"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@/lib/wallet";
import { useAppKit } from "@reown/appkit/react";
import { getAddress, isAddress, type Address } from "viem";
import { namehash, type HumanProof, type PaymentToken, type Records } from "@asi-names/sdk";
import { asi, C, resolverStep, shortAddr } from "@/lib/asi";
import { useSteps } from "@/lib/tx";
import { Steps } from "@/components/Steps";
import { WrapProgress } from "@/components/WrapProgress";
import { Tick } from "@/components/Success";
import { NameCard } from "@/components/NameCard";
import { OpenSeaLogo } from "@/components/Logo";
import { normalizeAsiName } from "@asi-names/sdk";
import { Arrow, Chevron, Chip, CtaButton, Seg, fmtLong } from "@/components/Polish";
import { humanProof, isTestnet, selfNetworkFromSearch } from "@/lib/self";
import { SITE, limoHost } from "@/lib/site";
import { HumanPanel } from "./HumanPanel";
import { SubnamePanel } from "./SubnamePanel";
import { InboxPanel, inboxEligible, useInboxReady } from "./InboxPanel";

const CHAINS: [number, string, string][] = [[1, "Ethereum", "/chains/ethereum.png"], [8453, "Base", "/chains/base.webp"], [42161, "Arbitrum", "/chains/arbitrum.webp"], [10, "Optimism", "/chains/optimism.webp"], [137, "Polygon", "/chains/polygon.webp"], [4663, "Robinhood Chain", "/chains/robinhood.webp"], [4217, "Tempo", "/chains/tempo.png"]];
const TEXTS: [string, string][] = [["description", "Description"], ["url", "Website"], ["avatar", "Avatar"], ["com.twitter", "X / Twitter"], ["com.github", "GitHub"], ["email", "Email"]];

type Info = {
  owner: Address | null; wrapped: boolean; expires: number | null; reserved: boolean;
  addrs: Record<number, Address | null>; texts: Record<string, string | null>; site: string | null;
};

export function NameView() {
  const params = useSearchParams();
  const raw = params.get("n") ?? "";
  const selfNet = selfNetworkFromSearch(params.get("self"));
  let name: string | null = null, err: string | null = null;
  try { name = raw ? normalizeAsiName(raw) : null; } catch (e) { err = (e as Error).message; }

  const { address, connected } = useWallet();
  const { open } = useAppKit();
  const [info, setInfo] = useState<Info | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"records" | "renew" | "inbox" | null>(null);
  const [allChains, setAllChains] = useState(false);
  const [primary, setPrimary] = useState<string | null>(null);
  const [renewPrice, setRenewPrice] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [human, setHuman] = useState<HumanProof | null>(null);
  const [humanTick, setHumanTick] = useState(0);
  const [wrapRun, setWrapRun] = useState(false); // `steps` holds a wrap: shown as circles, not a list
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
  useEffect(() => {
    setPrimary(null);
    if (!address) return;
    let live = true;
    asi.getName(address).then((n) => { if (live) setPrimary(n); }).catch(() => {});
    return () => { live = false; };
  }, [address, msg]);
  // Proof of human (Self Agent ID on Celo mainnet; `?self=testnet` for Self's testnet). Loaded on
  // its own so a slow Celo read never holds up the page; the badge needs verified === true.
  useEffect(() => {
    setHuman(null);
    if (!name) return;
    let live = true;
    humanProof(name, selfNet).then((h) => { if (live) setHuman(h); }).catch(() => {});
    return () => { live = false; };
  }, [name, msg, selfNet, humanTick]);
  useEffect(() => {
    if (!name) return;
    asi.getPrice(name, { token: "USDC" }).then((p) => setRenewPrice(`$${(Number(p.base) / 1e6).toFixed(2)}`)).catch(() => {});
  }, [name]);

  // The free inbox at messagebox.live: names directly under .asi only, shown to their owner.
  // (A hook, so it sits above the early returns.)
  const hasInbox = !!name && inboxEligible(name) && !!info?.owner && !!address && getAddress(info.owner) === getAddress(address);
  const [inboxReady, setInboxReady] = useInboxReady(name ?? "", address, hasInbox);
  if (err) return <div className="glass p-6 text-[#ffd0c8]">{err}</div>;
  if (!name) return <div className="glass p-6">No name given. <Link href="/register/" className="text-accent underline">Search for one</Link>.</div>;

  const mine = !!(info?.owner && address && getAddress(info.owner) === getAddress(address));
  const tokenId = BigInt(namehash(name)).toString();
  const tokenHex = `0x${BigInt(namehash(name)).toString(16)}`;
  const isPrimary = !!primary && primary === name;
  const sameEverywhere = !!info && !!info.addrs[1] && CHAINS.every(([id]) => info.addrs[id] && getAddress(info.addrs[id]!) === getAddress(info.addrs[1]!));
  const siteHost = /^ip[fn]s:/.test(info?.site ?? "") ? limoHost(name) : null;
  const dot = name.lastIndexOf(".asi");
  const sld = name.split(".").length === 2;

  /** Resolves true once every transaction is mined. */
  const doRun = async (build: () => Promise<Parameters<typeof run>[0]>, done: string, wrap = false): Promise<boolean> => {
    setMsg(null); reset(); setWrapRun(wrap);
    try {
      if (!(await run(await build()))) return false;
      setMsg(done); await load();
      return true;
    } catch (e) { setMsg((e as Error).message.split("\n")[0]!); return false; }
  };
  const makePrimary = () => doRun(async () => {
    const txs = [];
    const fwd = await asi.getAddress(name);
    if (!fwd || getAddress(fwd) !== getAddress(address!)) {
      const rs = await resolverStep(name, info!.wrapped); if (rs) txs.push(rs);
      txs.push(asi.prepareSetRecords(name, { address: address! }));
    }
    txs.push(asi.prepareSetPrimaryName(name));
    return txs;
  }, `${name} is now your primary name on every EVM chain.`);

  type ActionKey = "renew" | "records" | "primary" | "inbox";
  const ACTIONS: { key: ActionKey; t: string; d: string; ownerOnly: boolean }[] = [
    { key: "renew", t: "Renew", d: renewPrice ? `${renewPrice}/yr · ETH, USDC, USDT` : "ETH, USDC, USDT", ownerOnly: false },
    { key: "records", t: "Edit records", d: "Addresses, texts, IPFS site", ownerOnly: true },
    { key: "primary", t: "Primary name", d: isPrimary ? "Set on every EVM chain" : "Show this name instead of 0x…", ownerOnly: true },
    ...(hasInbox ? [{ key: "inbox" as const, t: "Inbox", d: inboxReady ? "Ready · read your mail" : "Free email for this name", ownerOnly: true }] : []),
  ];
  const act = (k: ActionKey) => {
    if (!connected) return open();
    if (k === "primary") { if (!isPrimary) makePrimary(); return; }
    setTab(tab === k ? null : k);
  };

  return (
    <div className="grid grid-cols-1 gap-8 min-[720px]:gap-12 min-[1100px]:grid-cols-[400px_minmax(0,1fr)]">
      <aside className="order-2 flex flex-col gap-3 min-[1100px]:order-1">
        <NameCard name={name} className="w-full max-w-[400px] shadow-[0_40px_100px_rgba(0,0,0,.5)] embed:hidden" />
        {info?.wrapped && (
          <a className="btn-ghost flex h-[60px] max-w-[400px] items-center gap-[10px] px-4 text-[16px]" target="_blank" rel="noopener noreferrer" href={`https://opensea.io/assets/ethereum/${C.nameWrapper}/${tokenId}`}><OpenSeaLogo size={20} /> View on OpenSea</a>
        )}
        {info && !info.wrapped && info.owner && !info.reserved && sld && (
          <div className="glass max-w-[400px] p-5 text-[15px] leading-relaxed text-muted">
            This name is <b className="text-white">unwrapped</b>, so wallets and OpenSea can&rsquo;t show its card.
            {mine ? <CtaButton className="mt-4 !w-full" onClick={() => doRun(() => asi.prepareWrap(name, address!), `${name} is wrapped. Its card now shows on OpenSea.`, true)} disabled={busy}>{busy && wrapRun ? "Adding its card…" : "Wrap to show your card"}</CtaButton>
              : <span> Its owner can wrap it here.</span>}
          </div>
        )}
        <div className="mono max-w-[400px] break-all text-[12px] leading-[1.6] text-faint">
          Token ID {shortAddr(tokenHex)} · {info?.wrapped === false ? `BaseRegistrar ${shortAddr(C.baseRegistrar)}` : `NameWrapper ${shortAddr(C.nameWrapper)}`}
          {info?.owner && <><br />Owner <a className="hover:text-white" href={`https://etherscan.io/address/${info.owner}`} target="_blank" rel="noopener noreferrer">{info.owner}</a></>}
        </div>
      </aside>

      <div className="order-1 flex min-w-0 flex-col gap-5 min-[1100px]:order-2">
        <div className="flex flex-col gap-4 pb-1 min-[720px]:gap-[22px] min-[720px]:pb-2">
          <h1 className="m-0 break-all text-[40px] font-normal leading-[0.9] tracking-[-0.05em] min-[720px]:text-[clamp(52px,8.3vw,120px)]">
            {dot > 0 ? <>{name.slice(0, dot)}<span className="text-accent">.asi</span></> : name}
          </h1>
          {!info && !loadErr && <div className="mono text-faint">Reading Ethereum…</div>}
          {loadErr && <div className="text-[#ffd0c8]">Couldn&rsquo;t reach Ethereum: {loadErr} <button onClick={load} className="text-accent underline">Retry</button></div>}
          {info?.owner && !info.reserved && (
            <div className="flex flex-wrap gap-2">
              {isPrimary && <Chip variant="primary">PRIMARY NAME</Chip>}
              <Chip>{info.wrapped ? "WRAPPED · ERC-1155" : "UNWRAPPED · ERC-721"}</Chip>
              <Chip variant={info.expires && info.expires < Date.now() / 1000 + 30 * 86400 ? "warn" : "muted"}>{info.expires ? `EXPIRES ${fmtLong(info.expires)}` : "EXPIRY SET BY PARENT"}</Chip>
              {mine && <Chip variant="ok">YOU OWN THIS</Chip>}
              {human?.verified === true && (
                <a href="https://docs.self.xyz/docs/agent-id/overview/" target="_blank" rel="noopener noreferrer"
                  title={`Proof of human by Self Agent ID (agent ${human.agentId} on ${isTestnet(selfNet) ? "Celo Sepolia, a TEST with a mock passport" : "Celo"})${human.proofExpiresAt ? `, valid until ${fmtLong(Number(human.proofExpiresAt))}` : ""}. Its owner holds the proof.`}>
                  <Chip variant={isTestnet(selfNet) ? "warn" : "ok"}>{isTestnet(selfNet) ? "VERIFIED HUMAN · SELF TESTNET" : "VERIFIED HUMAN · SELF"}</Chip>
                </a>
              )}
            </div>
          )}
        </div>

        {info && !info.owner && (
          <div className="glass flex flex-col gap-5 p-6 min-[720px]:flex-row min-[720px]:items-center min-[720px]:justify-between min-[720px]:p-[30px]">
            <span className="text-[22px]">Not registered yet.</span>
            <CtaButton href={`/register/?name=${encodeURIComponent(name.split(".")[0]!)}`}>Register {name}</CtaButton>
          </div>
        )}
        {info?.reserved && (
          <div className="glass p-6 text-[17px] leading-relaxed text-muted min-[720px]:p-[30px]">Reserved for its trademark holder during the sunrise. The holder of the matching DNSSEC-signed domain can claim it with a DNSSEC proof; anyone else: write to <a className="text-accent underline" href="mailto:contact@asinames.xyz">contact@asinames.xyz</a>.</div>
        )}

        {info?.owner && !info.reserved && (
          <>
            <div className={`grid gap-2 min-[720px]:gap-[10px] ${ACTIONS.length === 4 ? "grid-cols-2 min-[720px]:grid-cols-4" : "grid-cols-3"}`}>
              {ACTIONS.map((a) => {
                const locked = a.ownerOnly && connected && !mine;
                const on = (a.key === "primary" && isPrimary) || tab === a.key;
                return (
                  <button key={a.key} type="button" disabled={locked || busy} onClick={() => act(a.key)} aria-pressed={on}
                    className={`glass group flex h-[60px] flex-col items-center justify-center p-2 text-center min-[720px]:h-[132px] min-[720px]:items-stretch min-[720px]:justify-between min-[720px]:p-[22px] min-[720px]:text-left transition-[background-color,translate,outline-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${on ? "outline outline-1 outline-[rgba(255,106,61,.5)]" : "enabled:hover:-translate-y-[2px] enabled:hover:bg-[rgba(50,62,170,.5)] enabled:hover:outline enabled:hover:outline-1 enabled:hover:outline-white/30"}`}>
                    <span className="flex items-start justify-between gap-3">
                      <span className={`text-[15px] leading-tight ${ACTIONS.length === 4 ? "min-[720px]:text-[19px] min-[1300px]:text-[22px]" : "min-[720px]:text-[22px]"}`}>{a.t}</span>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[4px] transition-colors max-[719px]:hidden ${on ? "bg-accent" : "bg-white/8 group-enabled:group-hover:bg-white/20"}`}>
                        {a.key === "inbox" && inboxReady && tab !== "inbox" ? <span className="h-2 w-2 rounded-full bg-[#9dffc8]" aria-hidden />
                          : a.key === "primary" && isPrimary ? <svg width="12" height="9" viewBox="0 0 12 9" aria-hidden><path d="M1 4.5l3.5 3.5L11 1" stroke="#04062e" strokeWidth="1.6" fill="none" /></svg>
                          : tab === a.key ? <Chevron up color="#04062e" /> : <Arrow />}
                      </span>
                    </span>
                    <span className="mono text-[12px] text-faint max-[719px]:text-[10px] max-[719px]:leading-tight">{locked ? "Owner only" : !connected ? "Connect wallet" : <><span className="max-[719px]:hidden">{a.d}</span>{a.key === "primary" && isPrimary && <span className="text-[#9dffc8] min-[720px]:hidden">SET</span>}</>}</span>
                  </button>
                );
              })}
            </div>

            {tab === "renew" && connected && <RenewForm name={name} payer={address!} busy={busy} onSubmit={(years, token) => doRun(() => asi.prepareRenew({ name, years, token, payer: address! }), `${name} renewed.`)} />}
            {tab === "records" && mine && <RecordsForm name={name} info={info} busy={busy} onSubmit={(r) => doRun(async () => {
              const rs = await resolverStep(name, info.wrapped);
              return [...(rs ? [rs] : []), asi.prepareSetRecords(name, r)];
            }, "Records updated.")} />}
            {tab === "inbox" && hasInbox && <InboxPanel name={name} owner={info.owner} ready={inboxReady} onReady={() => setInboxReady(true)} />}
            {wrapRun ? <WrapProgress steps={steps} /> : <Steps steps={steps} />}
            {msg && <div className="glass p-4">{msg}</div>}
            {mine && info.owner && (
              <HumanPanel name={name} owner={info.owner} wrapped={info.wrapped} network={selfNet} human={human} busy={busy}
                run={(build, done) => doRun(build, done)} recheck={() => { setHuman(null); setHumanTick((t) => t + 1); }} />
            )}
            {mine && address && info.wrapped && (
              <SubnamePanel name={name} me={address} busy={busy} run={async (build, done) => { await doRun(build, done); }} />
            )}
            {mine && !info.wrapped && (
              <div className="glass p-6 text-[16px] leading-relaxed text-muted min-[720px]:p-[30px]">
                <span className="text-[22px] text-white">Subnames</span>
                <p className="mt-3">Wrap {name} first to create subnames under it.</p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-[10px] min-[1100px]:grid-cols-2">
              <div className="glass p-6">
                <div className="mb-2 flex justify-between gap-3"><span className="mono text-[12px] tracking-[.06em] text-faint">ADDRESSES</span><span className="mono text-[12px] text-faint">resolves everywhere</span></div>
                {sameEverywhere && !allChains ? (
                  <div className="flex flex-col gap-3 border-b border-white/8 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex -space-x-[6px]" aria-hidden>{CHAINS.map(([id, , logo]) => <img key={id} src={logo} alt="" className={`h-[22px] w-[22px] rounded-full bg-white ring-2 ring-[#0c1596] ${id === 1 ? "object-contain p-[3px]" : "object-cover"}`} />)}</span>
                      <span className="mono text-[13px] text-muted" title={info.addrs[1]!}>{shortAddr(info.addrs[1]!)}</span>
                    </div>
                    <span className="text-[15px]">Same address on all {CHAINS.length} chains <button type="button" onClick={() => setAllChains(true)} className="text-accent underline underline-offset-2">Show chains</button></span>
                  </div>
                ) : (
                <ul>{CHAINS.map(([id, label, logo]) => (
                  <li key={id} className="flex items-center justify-between gap-3 border-b border-white/8 py-3">
                    <span className="flex items-center gap-[10px] text-[16px]"><img src={logo} alt="" className={`h-[22px] w-[22px] rounded-full bg-white ${id === 1 ? "object-contain p-[3px]" : "object-cover"}`} />{label}</span>
                    <span className="mono text-[13px] text-muted" title={info.addrs[id] ?? undefined}>{info.addrs[id] ? shortAddr(info.addrs[id]) : "—"}</span>
                  </li>))}
                </ul>
                )}
                <p className="mono pt-3 text-[12px] text-faint">Every other EVM chain uses the same default address.</p>
              </div>
              <div className="glass p-6">
                <div className="mb-2 flex justify-between gap-3"><span className="mono text-[12px] tracking-[.06em] text-faint">RECORDS</span><span className="mono text-[12px] text-faint">written by the owner</span></div>
                {!TEXTS.some(([k]) => info.texts[k]) && (
                  <div className="flex items-center justify-between gap-3 border-b border-white/8 py-3 text-[15px] text-muted">
                    No records yet.
                    {mine && <button type="button" disabled={busy} onClick={() => act("records")} className="text-accent underline underline-offset-2">Add records</button>}
                  </div>
                )}
                <ul>{TEXTS.filter(([k]) => info.texts[k]).map(([k, label]) => (
                  <li key={k} className="flex items-center justify-between gap-3 border-b border-white/8 py-3">
                    <span className="shrink-0 text-[16px]">{label}</span>
                    <span className="min-w-0 truncate text-right text-[15px] text-muted" title={info.texts[k]!}>{info.texts[k]}</span>
                  </li>))}
                </ul>
                {siteHost && (
                  <div className="flex items-center justify-between gap-3 border-b border-white/8 py-3">
                    <span className="shrink-0 text-[16px]">IPFS site</span>
                    <a href={`https://${siteHost}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-2 text-[15px] !text-accent hover:!text-white"><span className="truncate">{siteHost}</span><span className="sr-only"> (opens in a new tab)</span><Arrow color="currentColor" /></a>
                  </div>
                )}
                <p className="mono truncate pt-3 text-[12px] text-faint" title={info.site ?? undefined}>{siteHost ? info.site : `IPFS site · ${info.site ?? "none"}`}</p>
              </div>
            </div>
          </>
        )}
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
    <div className="glass flex flex-col gap-6 p-6 min-[720px]:p-[30px]">
      <div className="grid gap-6 min-[720px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-[10px]"><span className="mono text-[12px] tracking-[.06em] text-faint">YEARS</span>
          <div className="grid grid-cols-4 gap-[6px]">{[1, 2, 3, 5].map((y) => <Seg key={y} active={years === y} onClick={() => setYears(y)}>{y}</Seg>)}</div></div>
        <div className="flex flex-col gap-[10px]"><span className="mono text-[12px] tracking-[.06em] text-faint">PAY WITH</span>
          <div className="grid grid-cols-3 gap-[6px]">{(["ETH", "USDC", "USDT"] as const).map((p) => <Seg key={p} active={pay === p} onClick={() => setPay(p)}>{p}</Seg>)}</div></div>
      </div>
      <div className="flex flex-col gap-5 border-t border-white/10 pt-5 min-[720px]:flex-row min-[720px]:items-end min-[720px]:justify-between">
        <div className="flex flex-col gap-[6px]"><span className="mono text-[12px] tracking-[.06em] text-faint">TOTAL</span><span className="text-[40px] leading-none tracking-[-0.04em]">{price}</span><span className="mono text-[12px] text-faint">+ gas</span></div>
        <CtaButton disabled={busy} onClick={() => onSubmit(years, pay === "ETH" ? undefined : pay)}>Renew {years} year{years > 1 ? "s" : ""}</CtaButton>
      </div>
    </div>
  );
}

function RecordsForm({ name, info, busy, onSubmit }: { name: string; info: Info; busy: boolean; onSubmit: (r: Records) => Promise<boolean> }) {
  const [all, setAll] = useState(info.addrs[1] ?? "");
  const [chains, setChains] = useState<Record<number, string>>({});
  const [texts, setTexts] = useState<Record<string, string>>(Object.fromEntries(TEXTS.map(([k]) => [k, info.texts[k] ?? ""])));
  const [site, setSite] = useState(info.site ?? "");
  const [err, setErr] = useState<string | null>(null);
  // What is onchain: read once, then kept here, because a read right after a save can still return the old values.
  const [base, setBase] = useState({ all, texts, site });
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const edited = <T,>(set: (v: T) => void) => (v: T) => { set(v); setErr(null); setState("idle"); };
  const editAll = edited(setAll), editChains = edited(setChains), editTexts = edited(setTexts), editSite = edited(setSite);
  const submit = async () => {
    setErr(null);
    const r: Records = {};
    if (all && all !== base.all) { if (!isAddress(all)) return setErr("Default address is not valid."); r.address = getAddress(all); }
    const ca: Record<number, Address> = {};
    for (const [id, v] of Object.entries(chains)) if (v) { if (!isAddress(v)) return setErr(`Address for chain ${id} is not valid.`); ca[Number(id)] = getAddress(v); }
    if (Object.keys(ca).length) r.chainAddresses = ca;
    const changed = Object.fromEntries(Object.entries(texts).filter(([k, v]) => v !== base.texts[k]));
    if (Object.keys(changed).length) r.texts = changed;
    if (site && site !== base.site) r.contenthash = site;
    if (!Object.keys(r).length) return setErr("Nothing changed.");
    setState("saving");
    const ok = await onSubmit(r);
    if (ok) { setBase({ all, texts, site }); setChains({}); }
    setState(ok ? "saved" : "idle");
  };
  return (
    <div className="glass p-6 min-[720px]:p-[30px]"><fieldset disabled={busy || state === "saving"} className="m-0 min-w-0 space-y-4 border-0 p-0">
      <label className="block"><span className="text-[14px] text-muted">Address on every EVM chain</span>
        <input value={all} onChange={(e) => editAll(e.target.value)} className="field mono mt-1 w-full px-3 py-2 text-[14px]" placeholder="0x…" /></label>
      <details><summary className="mono cursor-pointer text-[12px] text-faint">PER-CHAIN OVERRIDES</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{CHAINS.slice(1).map(([id, label]) => (
          <label key={id} className="block"><span className="text-[13px] text-muted">{label}</span>
            <input value={chains[id] ?? ""} onChange={(e) => editChains({ ...chains, [id]: e.target.value })} className="field mono mt-1 w-full px-3 py-2 text-[13px]" placeholder={shortAddr(info.addrs[id] ?? "") || "0x…"} /></label>))}
        </div></details>
      <div className="grid gap-3 sm:grid-cols-2">{TEXTS.map(([k, label]) => (
        <label key={k} className="block"><span className="text-[13px] text-muted">{label}</span>
          <input value={texts[k] ?? ""} onChange={(e) => editTexts({ ...texts, [k]: e.target.value })} className="field mt-1 w-full px-3 py-2 text-[15px]" /></label>))}
      </div>
      <label className="block"><span className="text-[13px] text-muted">IPFS website (ipfs://…)</span>
        <input value={site} onChange={(e) => editSite(e.target.value)} aria-describedby="site-hint" placeholder="ipfs://bafy…" className="field mono mt-1 w-full px-3 py-2 text-[14px]" /></label>
      {limoHost(name) && <p id="site-hint" className="!mt-2 text-[14px] text-muted">Your site opens at <span className="text-white">{limoHost(name)}</span> about a minute after you save. <a href={`${SITE.limo}/#publish`} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">How to publish</a></p>}
      {err && <div className="text-[#ff9a8a]">{err}</div>}
      <div role="status">
        {state === "saved" ? (
          <div className="flex min-h-[60px] items-center gap-3 rounded-[6px] border border-[rgba(157,255,200,.4)] px-[14px] py-3 text-[#9dffc8]"><Tick /><span><b className="font-medium">Saved onchain.</b> <span className="text-muted">Change any field to save again.</span></span></div>
        ) : <CtaButton disabled={busy || state === "saving"} onClick={submit}>{state === "saving" ? "Saving…" : "Save records"}</CtaButton>}
      </div>
    </fieldset></div>
  );
}
