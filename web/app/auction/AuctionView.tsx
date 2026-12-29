"use client";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { formatEther, parseEther, type Address } from "viem";
import { useAppKit } from "@reown/appkit/react";
import { AUCTION, LABELS, SAFE, TERMS, fetchBoard, fmtEth, minNextBid, phaseOf, prepareBid, prepareCollect, renewal, suggestedBid, type Board, type Lot, type Phase } from "@/lib/auction";
import { shortAddr } from "@/lib/asi";
import { usePrimaryName } from "@/lib/primaryName";
import { useSteps } from "@/lib/tx";
import { useWallet } from "@/lib/wallet";
import { NameCard } from "@/components/NameCard";
import { Steps } from "@/components/Steps";
import { Celebration, Tick } from "@/components/Success";
import { Chip, Kicker, StatusDot, type Tone } from "@/components/Polish";

const REFRESH_MS = 12_000;
const ETHERSCAN = "https://etherscan.io/address/";
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;
const H2 = "m-0 text-[clamp(32px,4vw,52px)] font-normal leading-[1] tracking-[-0.04em]";

const utc = (unix: number) => new Date(unix * 1000).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }) + " UTC";
const local = (unix: number) => new Date(unix * 1000).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function left(s: number) {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), p = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d}d ${p(h)}h ${p(m)}m` : `${p(h)}:${p(m)}:${p(Math.floor(s % 60))}`;
}

/** Names this wallet bid on from this browser: lets a card say "outbid" without scanning logs. */
const seenKey = (a: string) => `asi:bids:${a.toLowerCase()}`;
const loadSeen = (a?: string): string[] => { try { return a ? JSON.parse(localStorage.getItem(seenKey(a)) ?? "[]") : []; } catch { return []; } };
const addSeen = (a: string, label: string) => { try { localStorage.setItem(seenKey(a), JSON.stringify([...new Set([...loadSeen(a), label])])); } catch {} };

/** Auction state every 12 seconds, and a clock that follows Ethereum's time, not the visitor's. */
function useBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const offset = useRef(0);
  const load = useCallback(async () => {
    if (!AUCTION) return;
    try {
      const b = await fetchBoard(AUCTION);
      offset.current = b.chainTime - Date.now() / 1000;
      setBoard(b); setNow(b.chainTime); setErr(false);
    } catch { setErr(true); }
  }, []);
  useEffect(() => {
    const visible = () => { if (document.visibilityState === "visible") void load(); };
    visible();
    const poll = setInterval(visible, REFRESH_MS);
    const tick = () => setNow(Math.floor(Date.now() / 1000 + offset.current));
    tick();
    const clock = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", visible);
    return () => { clearInterval(poll); clearInterval(clock); document.removeEventListener("visibilitychange", visible); };
  }, [load]);
  return { board, err, now, load };
}

export function AuctionView() {
  const { board, err, now, load } = useBoard();
  const lots = Object.values(board?.lots ?? {});
  const start = lots.length ? Math.min(...lots.map((l) => l.start)) : TERMS.start;
  const end = lots.length ? Math.max(...lots.map((l) => l.end)) : TERMS.end;
  return (
    <div className="flex flex-col gap-[clamp(64px,8vw,112px)]">
      <header className="flex flex-col gap-7">
        <Kicker>AUCTION</Kicker>
        <h1 className="m-0 text-[clamp(52px,7.2vw,104px)] font-normal leading-[0.94] tracking-[-0.05em]">Ten names. <span className="text-accent">48 hours.</span></h1>
        <p className="max-w-[720px] text-[18px] leading-relaxed text-muted">
          Ten short .asi names, sold to the highest bidder on Ethereum. Anyone can bid. If you&rsquo;re outbid, your ETH comes straight back to your wallet.
        </p>
        <Status now={now} start={start} end={end} err={err} loaded={!!board} lots={lots} />
        <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 min-[1000px]:grid-cols-4">
          <Fact k="Starts" v={utc(TERMS.start)} sub={now ? `${local(TERMS.start)} your time` : " "} />
          <Fact k="Ends" v={utc(TERMS.end)} sub={now ? `${local(TERMS.end)} your time` : " "} />
          <Fact k="Opening bid" v={fmtEth(TERMS.minimum)} sub={`Then at least ${Number(TERMS.raiseBps) / 100}% more each time`} />
          <Fact k="Late bids" v={`+${TERMS.bufferMinutes} minutes`} sub={`For that name, if a bid lands in its last ${TERMS.bufferMinutes}`} />
        </dl>
      </header>

      <section className="flex flex-col gap-8">
        <h2 className={H2}>The names</h2>
        <ul className="grid grid-cols-1 items-start gap-4 min-[620px]:grid-cols-2 min-[1000px]:grid-cols-3 min-[1400px]:grid-cols-5">
          {LABELS.map((l) => <LotCard key={l} label={l} lot={board?.lots[l]} now={now} reload={load} />)}
        </ul>
      </section>

      <How />
      <Funds />
      <Trust frozen={board?.frozen} />
      <Notes />
    </div>
  );
}

function Fact({ k, v, sub }: { k: string; v: string; sub: string }) {
  return (
    <div className="glass flex flex-col gap-2 p-5">
      <dt className="text-[15px] text-muted">{k}</dt>
      <dd className="m-0 text-[24px] leading-tight tracking-[-0.03em]">{v}</dd>
      <dd className="m-0 text-[14px] text-faint">{sub}</dd>
    </div>
  );
}

function Status({ now, start, end, err, loaded, lots }: { now: number | null; start: number; end: number; err: boolean; loaded: boolean; lots: Lot[] }) {
  let tone: Tone = "idle", text = "Loading…";
  if (now !== null) {
    if (err) { tone = "warn"; text = loaded ? "Ethereum can’t be read right now. Bids below may be out of date." : "Ethereum can’t be read right now. Trying again…"; }
    else if (AUCTION && !loaded) text = "Reading Ethereum…";
    else if (now < start) text = `Opens in ${left(start - now)}`;
    else if (!lots.length) { tone = "warn"; text = "The names aren’t listed yet."; }
    else if (now < end) { tone = "ok"; text = `Live. Last name closes in ${left(end - now)}`; }
    else text = "The auction has ended.";
  }
  return <p className="mono flex items-center gap-[10px] text-[15px] tabular-nums text-muted"><StatusDot tone={tone} />{text}</p>;
}

function LotCard({ label, lot, now, reload }: { label: string; lot?: Lot; now: number | null; reload: () => Promise<void> }) {
  const { address } = useWallet();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  const [party, setParty] = useState<{ kind: "bid" | "collect"; n: number } | null>(null);
  const [collected, setCollected] = useState(false);
  const celebrate = (kind: "bid" | "collect") => setParty((p) => ({ kind, n: (p?.n ?? 0) + 1 }));
  useEffect(() => { setSeen(loadSeen(address).includes(label)); }, [address, label, lot?.bid]);
  const phase: Phase = now === null ? "soon" : phaseOf(lot, now);
  const mine = !!address && lot?.bidder === address;
  const closing = phase === "live" && lot!.end - now! <= TERMS.bufferMinutes * 60;
  // Reload as soon as a name closes instead of waiting for the next refresh.
  useEffect(() => { if (phase === "won") { setOpen(false); void reload(); } }, [phase, reload]);

  const heading = { soon: "Opening bid", live: lot?.bidder ? "Highest bid" : "Opening bid", won: "Sold for", delivered: "Sold for", unsold: "Not sold" }[phase];
  const amount = phase === "unsold" ? "No bids" : fmtEth(lot?.bidder ? lot.bid : lot?.minimum ?? TERMS.minimum);
  return (
    <li className="glass relative flex min-w-0 flex-col gap-4 p-4">
      {party && <Celebration key={party.n} kind={party.kind} />}
      <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-4 min-[620px]:grid-cols-1">
      <NameCard name={`${label}.asi`} />
      <div className="flex min-w-0 flex-col gap-3 min-[620px]:gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="m-0 text-[26px] font-normal leading-none tracking-[-0.03em]">{label}<span className="text-faint">.asi</span></h3>
        {phase === "live" && mine && <Chip variant="ok">WINNING</Chip>}
        {phase === "live" && !mine && seen && <Chip variant="warn">OUTBID</Chip>}
        {(phase === "won" || phase === "delivered") && <Chip variant={mine ? "ok" : "muted"}>{mine ? "YOURS" : "SOLD"}</Chip>}
      </div>
      <div className="tabular-nums">
        <div className="text-[14px] text-faint">{heading}</div>
        <div className="mt-1 text-[30px] leading-none tracking-[-0.03em]">{amount}</div>
        <div className="mt-2 min-h-[20px] text-[14px] text-faint">
          {lot?.bidder && phase !== "unsold" && <Bidder address={lot.bidder} mine={mine} />}
        </div>
      </div>
      </div>
      </div>
      {phase === "live" && <p className={`mono text-[14px] tabular-nums ${closing ? "text-[#ffd27a]" : "text-muted"}`}>Closes in {left(lot!.end - now!)}</p>}
      {phase === "soon" && <button type="button" disabled className="rounded-[6px] border border-white/20 px-4 py-3 text-left text-[15px] text-faint">Bidding isn&rsquo;t open yet</button>}
      {phase === "live" && !open && <button type="button" onClick={() => setOpen(true)} aria-label={`Bid on ${label}.asi`} className="btn-accent px-4 py-3 text-left text-[16px]">{mine ? "Raise your bid" : "Place a bid"}</button>}
      {phase === "live" && open && <BidForm lot={lot!} mine={mine} close={() => setOpen(false)} reload={reload} onSuccess={() => celebrate("bid")} />}
      {phase === "won" && mine && !collected && <Collect lot={lot!} reload={reload} onSuccess={() => { setCollected(true); celebrate("collect"); }} />}
      {/* Kept here, not in Collect: that unmounts as soon as the name has moved. */}
      <div aria-live="polite" className="empty:hidden">
        {collected && mine && <p className="flex items-center gap-3 text-[16px] text-[#9dffc8]"><Tick /><span>{label}.asi is in your wallet.</span></p>}
      </div>
    </li>
  );
}

/** .btn-accent is unlayered CSS, so disabled: utilities can't override it; swap the class instead. */
const bigButton = (off: boolean) => `rounded-[6px] px-4 py-3 text-left text-[16px] ${off ? "bg-accent/25 text-white/70" : "btn-accent"}`;

/** The bidder's .asi or ENS name, else the short address. The full address is always one hover or tap away. */
function Bidder({ address, mine }: { address: Address; mine: boolean }) {
  const name = usePrimaryName(address);
  return (
    <span className="flex min-w-0 gap-[5px]">
      <span className="shrink-0">by</span>
      <a href={ETHERSCAN + address} {...ext} title={address} className={`min-w-0 truncate underline underline-offset-4 hover:text-white ${name ? "" : "mono"}`}>{name ?? shortAddr(address)}</a>
      {mine && <span className="shrink-0">(you)</span>}
    </span>
  );
}

function BidForm({ lot, mine, close, reload, onSuccess }: { lot: Lot; mine: boolean; close: () => void; reload: () => Promise<void>; onSuccess: () => void }) {
  const id = useId();
  const { address } = useWallet();
  const { open } = useAppKit();
  const { run, steps, busy, reset } = useSteps();
  const [value, setValue] = useState(() => formatEther(suggestedBid(lot)));
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<bigint | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  // Outbid with the form still open: drop the "your bid is in" message and offer the next bid.
  useEffect(() => {
    if (done === null || lot.bid <= done) return;
    setDone(null); reset(); setValue(formatEther(suggestedBid(lot)));
  }, [done, lot, reset]);

  const typed = value.trim().replace(",", ".");
  const amount = /^\d+(\.\d{1,18})?$/.test(typed) ? parseEther(typed) : null;
  const low = amount !== null && amount < minNextBid(lot);
  const working = checking || busy;

  const submit = async (from: Address) => {
    if (!AUCTION || amount === null) return;
    setError(null); setDone(null); reset(); setChecking(true);
    try {
      const tx = await prepareBid(AUCTION, lot.label, amount, from);
      setChecking(false);
      if (await run([tx])) { addSeen(from, lot.label); setDone(amount); onSuccess(); }
      await reload();
    } catch (e) {
      setError(((e as { shortMessage?: string }).shortMessage ?? (e as Error).message).split("\n")[0]!);
      void reload();
    } finally { setChecking(false); }
  };

  if (done !== null) return (
    <div aria-live="polite" className="flex flex-col gap-3">
      <p className="flex items-center gap-3 text-[16px] text-[#9dffc8]"><Tick /><span>Your bid of {fmtEth(done)} is in.</span></p>
      <Steps steps={steps} />
      <button type="button" onClick={close} className="btn-ghost px-4 py-3 text-left text-[16px]">Done</button>
    </div>
  );
  const off = working || (!!address && (amount === null || low));
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!address) open(); else if (!low && !working) void submit(address); }}>
      <label htmlFor={id} className="text-[14px] text-muted">Your bid in ETH</label>
      <input ref={input} id={id} value={value} onChange={(e) => { setValue(e.target.value); setError(null); }} inputMode="decimal" autoComplete="off" disabled={working}
        aria-invalid={amount === null || low} aria-describedby={`${id}-hint`} className="field w-full px-4 py-3 text-[20px] tabular-nums" />
      <p id={`${id}-hint`} className={`text-[14px] ${amount === null || low ? "text-[#ffd27a]" : "text-faint"}`}>
        {amount === null ? "Enter an amount, like 0.75." : `Lowest bid now: ${fmtEth(suggestedBid(lot))}, plus gas.`}
        {low && <> <button type="button" onClick={() => setValue(formatEther(suggestedBid(lot)))} className="underline underline-offset-4">Use it</button></>}
      </p>
      {mine && <p className="text-[14px] text-faint">You already have the highest bid. Raising it returns your earlier bid.</p>}
      <button type="submit" disabled={off} className={bigButton(off)}>
        {!address ? "Connect wallet to bid" : checking ? "Checking…" : busy ? "Follow your wallet…" : amount && !low ? `Bid ${fmtEth(amount)}` : "Bid"}
      </button>
      <button type="button" onClick={close} disabled={busy} className="self-start text-[14px] text-faint underline underline-offset-4 hover:text-white">Cancel</button>
      <p className="text-[13px] leading-relaxed text-faint">A bid can&rsquo;t be withdrawn. It is returned only if someone outbids you.</p>
      <div aria-live="polite" className="flex flex-col gap-2">
        <Steps steps={steps} />
        {error && <p className="text-[14px] text-[#ff9a8a]">{error}</p>}
      </div>
    </form>
  );
}

function Collect({ lot, reload, onSuccess }: { lot: Lot; reload: () => Promise<void>; onSuccess: () => void }) {
  const { run, steps, busy } = useSteps();
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setError(null);
    try { if (await run([prepareCollect(AUCTION!, lot)])) onSuccess(); await reload(); } catch (e) { setError((e as Error).message.split("\n")[0]!); }
  };
  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={go} disabled={busy} className={bigButton(busy)}>Collect {lot.label}.asi</button>
      <div aria-live="polite"><Steps steps={steps} />{error && <p className="text-[14px] text-[#ff9a8a]">{error}</p>}</div>
    </div>
  );
}

function How() {
  const steps: [string, ReactNode][] = [
    ["Bid", <>Connect a wallet and send your bid in ETH. The contract holds it while you&rsquo;re the highest bidder.</>],
    ["Get outbid, get refunded", <>Your ETH is returned in the same transaction as the higher bid. If your wallet is a contract that refuses ETH, it arrives as WETH.</>],
    ["Win", <>When the clock runs out, press Collect. The name moves to your wallet, and you can set its records right away.</>],
  ];
  return (
    <section className="flex flex-col gap-8">
      <h2 className={H2}>How bidding works</h2>
      <ol className="grid gap-3 min-[900px]:grid-cols-3">
        {steps.map(([t, b], i) => (
          <li key={t} className="glass flex flex-col gap-3 p-6">
            <span className="mono text-[14px] text-accent">{i + 1}</span>
            <h3 className="m-0 text-[24px] font-normal leading-tight tracking-[-0.02em]">{t}</h3>
            <p className="text-[16px] leading-relaxed text-muted">{b}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Funds() {
  const rows = [
    ["Our first hackathon", "Prizes and support for people building with .asi"],
    ["Infrastructure", "Faster page loading and more reliable name lookups"],
    ["Security", "Upgrades and reviews"],
    ["Community", "The auction giveaway and a year of X Premium"],
  ];
  return (
    <section className="glass grid gap-8 p-6 min-[900px]:grid-cols-[1fr_1.4fr] min-[900px]:gap-14 min-[900px]:p-10">
      <div className="flex flex-col gap-5">
        <h2 className={H2}>Where the money goes</h2>
        <p className="text-[17px] leading-relaxed text-muted">
          Proceeds go straight to the project&rsquo;s <a href={ETHERSCAN + SAFE} {...ext} className="underline underline-offset-4 hover:text-white">2-of-3 Safe</a>. They are separate from the 2027 registration-fee plan, and you can follow them on the <Link href="/treasury/" className="underline underline-offset-4 hover:text-white">treasury page</Link>.
        </p>
      </div>
      <ul className="flex flex-col">
        {rows.map(([t, b]) => (
          <li key={t} className="border-b border-white/10 py-4 first:pt-0 last:border-0 last:pb-0">
            <div className="text-[20px] tracking-[-0.01em]">{t}</div>
            <div className="mt-1 text-[16px] text-muted">{b}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Trust({ frozen }: { frozen?: boolean }) {
  return (
    <section className="flex max-w-[760px] flex-col gap-5 text-[17px] leading-relaxed text-muted">
      <h2 className={H2 + " text-white"}>The auction contract</h2>
      <p>The auction runs on thirdweb&rsquo;s marketplace contract, not on code we wrote. 0xMacro audited it in <a href="https://github.com/thirdweb-dev/contracts/blob/main/audit-reports/audit-6.pdf" {...ext} className="text-accent underline">2022</a> and <a href="https://github.com/thirdweb-dev/contracts/blob/main/audit-reports/audit-15.pdf" {...ext} className="text-accent underline">2023</a>. thirdweb has since made small changes, including a 0.5% fee that comes out of our proceeds, not your bid.</p>
      <p>The contract holds each name from the moment it is listed. Once a name has a bid, we can&rsquo;t cancel its auction.</p>
      {AUCTION && <p>{frozen && <>We gave up the right to change the contract&rsquo;s code, and that can&rsquo;t be undone. </>}<a href={ETHERSCAN + AUCTION} {...ext} className="text-accent underline">See the contract on Etherscan</a>.</p>}
    </section>
  );
}

function Notes() {
  return (
    <section className="flex max-w-[760px] flex-col gap-5 text-[17px] leading-relaxed text-muted">
      <h2 className={H2 + " text-white"}>Before you bid</h2>
      <ul className="flex list-disc flex-col gap-3 pl-5">
        <li>Each name is paid until {new Date(TERMS.paidUntil * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}. After that you renew it at the normal price: ${renewal("ai")} a year for ai and id, ${renewal("nft")} for nft, pay, bot and rwa, and ${renewal("agent")} for agent, wallet, crypto and defi.</li>
        <li>.asi is a naming system on Ethereum, not an ICANN domain. ICANN has received applications for &ldquo;.asi&rdquo; from other parties. If it ever delegates one, that would be a separate system we don&rsquo;t control. Read the <Link href="/disclaimer/" className="text-accent underline">disclaimer</Link>.</li>
        <li>You are buying a name, not a share in the project or its revenue. Don&rsquo;t bid expecting a profit.</li>
        <li>Sales are final. You pay gas for each bid and to collect. The <Link href="/terms/" className="text-accent underline">terms</Link> apply.</li>
      </ul>
    </section>
  );
}
