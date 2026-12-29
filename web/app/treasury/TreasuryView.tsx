"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ASI_CONTRACTS } from "@asi-names/sdk";
import { shortAddr } from "@/lib/asi";
import { usePrimaryName } from "@/lib/primaryName";
import { SITE } from "@/lib/site";
import { AUCTION, TERMS, fetchBoard, fmtEth, phaseOf, type Board } from "@/lib/auction";
import {
  ASSETS, BUCKETS, LIST_START, PLAN, TEAM, fetchTreasury, fmtAmount, fmtBalances, fmtUsd, inPlan, labelOf, shareOf, sumByAsset, usdBalance, usdOf, usdTotal,
  type BucketId, type Move, type Sale, type Treasury,
} from "@/lib/treasury";
import { Kicker, StatusDot, fmtLong } from "@/components/Polish";

const REFRESH_MS = 60_000;
const ETHERSCAN = "https://etherscan.io";
const ext = { target: "_blank", rel: "noopener noreferrer" } as const;
const H2 = "m-0 text-[clamp(32px,4vw,52px)] font-normal leading-[1] tracking-[-0.04em]";

const TxLink = ({ tx }: { tx: string }) => <a href={`${ETHERSCAN}/tx/${tx}`} {...ext} aria-label={`Transaction ${tx.slice(0, 10)} on Etherscan`} className="mono text-[13px] text-faint underline underline-offset-4 hover:text-white">{tx.slice(0, 8)}…</a>;
const AddrLink = ({ a }: { a: string }) => <a href={`${ETHERSCAN}/address/${a}`} {...ext} className="mono underline underline-offset-4 hover:text-accent">{shortAddr(a)}</a>;

export function TreasuryView() {
  const [t, setT] = useState<Treasury | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    const load = () => {
      if (document.visibilityState === "hidden") return;
      fetchTreasury(ctl.signal).then((d) => { setT(d); setErr(null); }).catch((e) => { if (!ctl.signal.aborted) setErr((e as Error).message); });
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => { ctl.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, []);

  return (
    <div className="flex flex-col gap-[clamp(64px,8vw,112px)]">
      <header className="flex flex-col gap-7">
        <Kicker>TREASURY</Kicker>
        <h1 className="m-0 text-[clamp(52px,7.2vw,104px)] font-normal leading-[0.94] tracking-[-0.05em]">Where <span className="text-accent">.asi fees</span> go.</h1>
        <p className="max-w-[760px] text-[18px] leading-relaxed text-muted">
          Registration and renewal fees collect in the .asi contracts. The contracts can only send them to one place: the .asi Safe
          {t && <>, <AddrLink a={t.safe.address} />, where {t.safe.threshold} of {t.safe.owners.length} signers must approve each payment</>}. This page reads both from Ethereum.
        </p>
        <Status t={t} err={err} />
        {t && <Stats t={t} />}
      </header>
      <Plan t={t} />
      {t && <Auction t={t} />}
      {t && <><SafeActivity t={t} /><Contracts t={t} /></>}
      <Notes />
    </div>
  );
}

function Status({ t, err }: { t: Treasury | null; err: string | null }) {
  const time = t && new Date(t.updatedAt * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const [tone, text] = !t
    ? err ? (["bad", `Couldn’t load the treasury: ${err}`] as const) : (["idle", "Reading Ethereum…"] as const)
    : err || t.stale ? (["warn", `Ethereum can’t be read right now. Showing the numbers from ${time}.`] as const) : (["ok", `Live. Updated ${time}.`] as const);
  return <p role="status" className="mono flex items-center gap-[10px] text-[13px] text-muted"><StatusDot tone={tone} />{text}</p>;
}

function Stats({ t }: { t: Treasury }) {
  const count = (kind: Sale["kind"], word: string) => { const n = t.sales.filter((s) => s.kind === kind).length; return `${n} ${word}${n === 1 ? "" : "s"}`; };
  const items: [string, string, string][] = [
    ["Fees collected", fmtUsd(usdTotal(t.sales, t.ethUsd)), fmtBalances(sumByAsset(t.sales))],
    ["Paid names", String(new Set(t.sales.map((s) => s.name)).size), `${count("register", "registration")}, ${count("renew", "renewal")}`],
    ["Waiting in the contracts", fmtUsd(usdBalance(t.waiting, t.ethUsd)), fmtBalances(t.waiting)],
    ["In the Safe", fmtUsd(usdBalance(t.inSafe, t.ethUsd)), fmtBalances(t.inSafe)],
  ];
  return (
    <div>
      <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 min-[1000px]:grid-cols-4">
        {items.map(([k, v, sub]) => (
          <div key={k} className="glass flex flex-col gap-2 p-5">
            <dt className="text-[15px] text-muted">{k}</dt>
            <dd className="m-0 text-[clamp(32px,3.4vw,46px)] leading-none tracking-[-0.04em]">{v}</dd>
            <dd className="m-0 text-[14px] text-faint">{sub}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[14px] text-faint">Fees and names are counted from December 17, 2026. Dollar values use today&rsquo;s ETH price, {fmtUsd(t.ethUsd)}.</p>
    </div>
  );
}

function Buyer({ a }: { a: string }) {
  const name = usePrimaryName(a);
  return name ? <a href={`${ETHERSCAN}/address/${a}`} {...ext} title={a} className="break-all underline underline-offset-4 hover:text-accent">{name}</a> : <AddrLink a={a} />;
}

const fromAuction = (m: { from: string }) => !!AUCTION && m.from.toLowerCase() === AUCTION.toLowerCase();

/** Money from the name auction. Payouts reach the Safe straight from the auction contract, so the feed lists them as deposits. */
function Auction({ t }: { t: Treasury }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!AUCTION) return;
    let live = true;
    fetchBoard(AUCTION).then((b) => { if (live) { setBoard(b); setErr(false); } }).catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [t.updatedAt]);
  const now = board?.chainTime ?? t.updatedAt;
  const lots = Object.values(board?.lots ?? {}).filter((l) => l.bidder && !l.cancelled);
  const sold = lots.filter((l) => ["won", "delivered"].includes(phaseOf(l, now))).sort((a, b) => (b.bid > a.bid ? 1 : -1));
  const open = lots.length - sold.length;
  const bids = lots.reduce((n, l) => n + l.bid, 0n);
  const received = sumByAsset(t.deposits.filter((d) => fromAuction(d) && d.ts >= TERMS.start));
  const spent = sumByAsset(t.payments.filter((p) => labelOf(p)?.bucket === "auction"));
  const dates = "January 22 to 24, 2027";
  const items: [string, string, string][] = [
    [open ? "Highest bids now" : "Winning bids", fmtEth(bids), open ? `${lots.length} of 10 names have a bid` : `${sold.length} of 10 names sold`],
    ["Reached the Safe", fmtBalances(received), fmtUsd(usdBalance(received, t.ethUsd))],
    ["Spent so far", fmtBalances(spent), fmtUsd(usdBalance(spent, t.ethUsd))],
  ];
  return (
    <section className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <h2 className={H2}>Name auction</h2>
        <p className="max-w-[720px] text-[17px] leading-relaxed text-muted">
          {now < TERMS.start ? <>Ten .asi names go to <Link href="/auction/" className="underline underline-offset-4 hover:text-white">auction</Link> on {dates}. </> : <>Ten .asi names were put up for <Link href="/auction/" className="underline underline-offset-4 hover:text-white">auction</Link> on {dates}. </>}
          The money is kept apart from the {PLAN.year} split. It pays for our first hackathon, infrastructure, security and community rewards.
        </p>
      </div>
      {err && !board && <p className="text-[15px] text-[#ffd27a]">The auction contract can&rsquo;t be read right now, so bids aren&rsquo;t shown.</p>}
      {now >= TERMS.start && (
        <dl className="grid grid-cols-1 gap-3 min-[720px]:grid-cols-3">
          {items.filter((_, i) => i > 0 || board).map(([k, v, sub]) => (
            <div key={k} className="glass flex flex-col gap-2 p-5">
              <dt className="text-[15px] text-muted">{k}</dt>
              <dd className="m-0 text-[clamp(28px,3vw,40px)] leading-none tracking-[-0.04em]">{v}</dd>
              <dd className="m-0 text-[14px] text-faint">{sub}</dd>
            </div>
          ))}
        </dl>
      )}
      {sold.length > 0 && (
        <div className="flex max-w-[720px] flex-col gap-3">
          <ul className="flex flex-col border-t border-white/10">
            {sold.map((l) => (
              <li key={l.label} className="flex justify-between gap-4 border-b border-white/10 py-4 text-[17px]">
                <span className="min-w-0">{l.label}.asi <span className="text-[14px] text-faint">to <Buyer a={l.bidder!} /></span></span>
                <span className="shrink-0 tabular-nums">{fmtEth(l.bid)}</span>
              </li>
            ))}
          </ul>
          <p className="text-[14px] text-faint">Each winning bid reaches the Safe when its payout is collected, less thirdweb&rsquo;s 0.5% fee.</p>
        </div>
      )}
    </section>
  );
}

/** The posted donut: five slices with a 2px gap, each named and valued in the rows beside it. */
function Donut({ active, setActive, center }: { active: BucketId | null; setActive: (b: BucketId | null) => void; center: ReactNode }) {
  const R = 84, len = 2 * Math.PI * R;
  let start = 0;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[340px]">
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" role="img" aria-label={BUCKETS.map((b) => `${b.name} ${b.pct}%`).join(", ")}>
        {BUCKETS.map((b) => {
          const at = start; start += b.pct;
          return (
            <circle key={b.id} cx="100" cy="100" r={R} fill="none" stroke={b.color} strokeWidth="26" opacity={active && active !== b.id ? 0.35 : 1}
              strokeDasharray={`${(b.pct / 100) * len - 2} ${len}`} strokeDashoffset={-((at / 100) * len + 1)}
              className="transition-opacity motion-reduce:transition-none" onPointerEnter={() => setActive(b.id)} onPointerLeave={() => setActive(null)} />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">{center}</div>
    </div>
  );
}

function Plan({ t }: { t: Treasury | null }) {
  const [active, setActive] = useState<BucketId | null>(null);
  const started = (t?.updatedAt ?? 0) >= PLAN.start;
  const eth = t?.ethUsd ?? 0;
  const revenue = sumByAsset(t ? t.sales.filter(inPlan) : []);
  const paid = (id: BucketId) => (t ? usdTotal(t.payments.filter((p) => inPlan(p) && labelOf(p)?.bucket === id), eth) : 0);
  const on = BUCKETS.find((b) => b.id === active);

  return (
    <section className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <h2 className={H2}>The {PLAN.year} split</h2>
        <p className="max-w-[720px] text-[17px] leading-relaxed text-muted">
          {started
            ? <>What each category has built up from fees paid since January 1, {PLAN.year}.</>
            : <>What each category builds up from fees paid from January 1, {PLAN.year}. Earlier fees are not part of the split.</>}
          {" "}The amounts grow with each registration and renewal. They are a running calculation: the money stays together in the contracts, then in the Safe.
        </p>
      </div>
      <div className="grid items-center gap-8 min-[900px]:grid-cols-[minmax(260px,1fr)_2fr] min-[900px]:gap-12">
        <Donut active={active} setActive={setActive} center={
          on ? <><span className="text-[44px] leading-none tracking-[-0.04em]">{on.pct}%{on.atLeast && "+"}</span><span className="mt-2 max-w-[150px] text-[14px] text-muted">{on.name}</span></>
            : started ? <><span className="text-[34px] leading-none tracking-[-0.04em]">{fmtUsd(usdBalance(revenue, eth))}</span><span className="mt-2 text-[14px] text-muted">{PLAN.year} fees</span></>
            : <><span className="text-[34px] leading-none tracking-[-0.04em]">{PLAN.year}</span><span className="mt-2 text-[14px] text-muted">From January 1</span></>
        } />
        <ul className="flex flex-col gap-2">
          {BUCKETS.map((b) => {
            const share = shareOf(revenue, b.pct), usd = usdBalance(share, eth), out = paid(b.id);
            return (
              <li key={b.id} onPointerEnter={() => setActive(b.id)} onPointerLeave={() => setActive(null)} className={`glass flex flex-col gap-2 px-5 py-4 transition-colors ${active === b.id ? "bg-[rgba(50,62,170,.6)]" : ""}`}>
                <div className="flex items-start gap-4">
                  <span aria-hidden className="mt-[6px] h-4 w-4 shrink-0 rounded-[4px]" style={{ background: b.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[18px]">{b.name}</div>
                    <div className="text-[14px] text-faint">{b.what}</div>
                  </div>
                  <div className="flex shrink-0 items-baseline gap-3 tabular-nums">
                    <span className="text-[16px] text-muted">{b.pct}%{b.atLeast && "+"}</span>
                    {t && <span className="text-[26px] leading-none tracking-[-0.03em]">{fmtUsd(usd)}</span>}
                  </div>
                </div>
                {t && <div className="text-right text-[14px] tabular-nums text-faint">{ASSETS.map((a) => fmtAmount(share[a], a)).join(" · ")}</div>}
                {out > 0 && <div className="border-t border-white/10 pt-2 text-right text-[14px] tabular-nums text-muted">{fmtUsd(out)} paid out · {fmtUsd(Math.abs(usd - out))} {out > usd ? "over" : "left"}</div>}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-col gap-3">
        <h3 className="m-0 text-[22px] font-normal tracking-[-0.02em]">Team share</h3>
        <ul className="flex max-w-[720px] flex-col">
          {TEAM.map((m) => (
            <li key={m.role} className="flex justify-between gap-4 border-b border-white/10 py-3 text-[17px]">
              <span>{m.role}</span><span className="tabular-nums">{m.share}% of the team&rsquo;s {BUCKETS.find((b) => b.id === "team")!.pct}%</span>
            </li>
          ))}
        </ul>
        <p className="text-[15px] text-faint">New members and their shares will be added here as the team grows.</p>
      </div>
    </section>
  );
}

function Row({ title, detail, m, sign = "", ethUsd }: { title: ReactNode; detail: ReactNode; m: Move; sign?: string; ethUsd: number }) {
  return (
    <li className="flex items-start justify-between gap-4 border-b border-white/10 py-4">
      <div className="min-w-0">
        <div className="break-words text-[17px]">{title}</div>
        <div className="mt-1 text-[14px] text-faint">{detail}</div>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <div className="text-[17px]">{sign}{fmtAmount(m.amount, m.asset)}</div>
        <div className="mt-1 flex items-center justify-end gap-3 text-[14px] text-faint">{m.asset === "ETH" && <span>{fmtUsd(usdOf(m, ethUsd))}</span>}<TxLink tx={m.tx} /></div>
      </div>
    </li>
  );
}

function List<T>({ items, empty, children }: { items: T[]; empty: string; children: (x: T, i: number) => ReactNode }) {
  const [n, setN] = useState(25);
  if (!items.length) return <p className="glass p-5 text-[16px] text-muted">{empty}</p>;
  return (
    <>
      <ul className="flex flex-col border-t border-white/10">{items.slice(0, n).map(children)}</ul>
      {items.length > n && <button type="button" onClick={() => setN(n + 50)} className="btn-ghost self-start px-5 py-3 text-[15px]">Show more ({items.length - n} left)</button>}
    </>
  );
}

function SafeActivity({ t }: { t: Treasury }) {
  const off = ASSETS.filter((a) => t.unexplained[a] !== "0");
  const rows = [
    ...t.withdrawals.map((m) => ({ k: "w" as const, m })),
    ...t.payments.map((m) => ({ k: "p" as const, m })),
    ...t.deposits.map((m) => ({ k: "d" as const, m })),
  ].sort((a, b) => b.m.ts - a.m.ts);
  return (
    <section className="flex flex-col gap-6">
      <h2 className={H2}>In and out of the Safe</h2>
      <p className="max-w-[720px] text-[17px] leading-relaxed text-muted">Withdrawals bring fees from the contracts to the Safe. Payments leave it. Auction proceeds come from the auction contract. Deposits are money sent by anyone else, and don&rsquo;t count as revenue. Activity before December 17, 2026 was testing and isn&rsquo;t listed here.</p>
      {off.length > 0 && <p className="text-[15px] text-[#ffd27a]">The Safe&rsquo;s balance differs from this list by {off.map((a) => fmtAmount(t.unexplained[a], a)).join(" and ")}. A movement is missing here.</p>}
      <List items={rows} empty="Nothing has moved since December 17, 2026.">
        {(r, i) => {
          const date = fmtLong(r.m.ts);
          if (r.k === "w") return <Row key={i} m={r.m} sign="+" ethUsd={t.ethUsd} title="Withdrawal to the Safe" detail={date} />;
          if (r.k === "d") return <Row key={i} m={r.m} sign="+" ethUsd={t.ethUsd} title={fromAuction(r.m) ? (r.m.ts < TERMS.start ? "Auction test payout" : "Auction proceeds") : <>Deposit from <AddrLink a={r.m.from} /></>} detail={date} />;
          const label = labelOf(r.m);
          const bucket = label?.bucket === "auction" ? "Auction money" : BUCKETS.find((b) => b.id === label?.bucket)?.name;
          return <Row key={i} m={r.m} sign="−" ethUsd={t.ethUsd} title={<>Payment to <AddrLink a={r.m.to} /></>} detail={<>{date} · {label ? <span className="text-muted">{bucket && `${bucket}: `}{label.note}</span> : "Not labelled yet"}</>} />;
        }}
      </List>
      {ASSETS.some((a) => t.opening[a] !== "0") && (
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="text-[17px]">Opening balance</div>
            <div className="mt-1 text-[14px] text-faint">{fmtLong(LIST_START)}</div>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <div className="text-[17px]">{fmtBalances(t.opening)}</div>
            <div className="mt-1 text-[14px] text-faint">{fmtUsd(usdBalance(t.opening, t.ethUsd))}</div>
          </div>
        </div>
      )}
    </section>
  );
}

function Contracts({ t }: { t: Treasury }) {
  const rows = [["Registrations and renewals", ASI_CONTRACTS.controller], ["Renewals of wrapped names", ASI_CONTRACTS.wrappedRegistrar], [".asi Safe", t.safe.address]] as const;
  return (
    <section className="flex flex-col gap-6">
      <h2 className={H2}>See it on Etherscan</h2>
      <p className="max-w-[720px] text-[17px] leading-relaxed text-muted">Each registration, renewal and payment is public. Open a contract to see its transactions.</p>
      <ul className="flex max-w-[720px] flex-col border-t border-white/10">
        {rows.map(([k, a]) => <li key={k} className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-white/10 py-4 text-[17px]"><span>{k}</span><AddrLink a={a} /></li>)}
      </ul>
    </section>
  );
}

function Notes() {
  return (
    <section className="flex max-w-[760px] flex-col gap-4 text-[16px] leading-relaxed text-muted">
      <h2 className={H2 + " text-white"}>Good to know</h2>
      <p>Amounts, dates and addresses come from Ethereum. The purpose of each payment is added by the team, because the chain doesn&rsquo;t record it.</p>
      <p>The split is a plan for how ASI Names spends its revenue and may change. Owning a .asi name does not give you a share of it.</p>
      <p>Building on .asi? Write to <a href={`mailto:${SITE.email}`} className="text-accent underline">{SITE.email}</a>.</p>
    </section>
  );
}
