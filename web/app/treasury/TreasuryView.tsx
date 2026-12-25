"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { shortAddr } from "@/lib/asi";
import { SITE } from "@/lib/site";
import {
  ASSETS, BUCKETS, PLAN, TEAM, fetchTreasury, fmtAmount, fmtBalances, fmtUsd, inPlan, labelOf, sumByAsset, usdBalance, usdOf, usdTotal,
  type BucketId, type Move, type Treasury,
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
        <h1 className="m-0 text-[clamp(52px,7.2vw,104px)] font-normal leading-[0.94] tracking-[-0.05em]">Where every <span className="text-accent">.asi fee</span> goes.</h1>
        <p className="max-w-[760px] text-[18px] leading-relaxed text-muted">
          Registration and renewal fees collect in the .asi contracts. The contracts can only send them to one place: the .asi Safe
          {t && <>, <AddrLink a={t.safe.address} />, where {t.safe.threshold} of {t.safe.owners.length} signers must approve every payment</>}. This page reads both from Ethereum.
        </p>
        <Status t={t} err={err} />
        {t && <Stats t={t} />}
      </header>
      <Plan t={t} />
      {t && <><SafeActivity t={t} /><Sales t={t} /></>}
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
  const items: [string, string, string][] = [
    ["Fees collected", fmtUsd(usdTotal(t.sales, t.ethUsd)), fmtBalances(sumByAsset(t.sales))],
    ["Paid names", String(new Set(t.sales.map((s) => s.name)).size), `${t.sales.filter((s) => s.kind === "register").length} registrations, ${t.sales.filter((s) => s.kind === "renew").length} renewals`],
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
      <p className="mt-3 text-[14px] text-faint">Dollar values use today&rsquo;s ETH price, {fmtUsd(t.ethUsd)}.</p>
    </div>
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
  const revenue = t ? usdTotal(t.sales.filter(inPlan), eth) : 0;
  const paid = (id: BucketId) => (t ? usdTotal(t.payments.filter((p) => inPlan(p) && labelOf(p)?.bucket === id), eth) : 0);
  const on = BUCKETS.find((b) => b.id === active);

  return (
    <section className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <h2 className={H2}>The {PLAN.year} split</h2>
        <p className="max-w-[720px] text-[17px] leading-relaxed text-muted">
          {started
            ? <>Fees paid since January 1, {PLAN.year}, divided by the published plan. &ldquo;Paid out&rdquo; is what has left the Safe for each purpose.</>
            : <>This is how fees paid from January 1, {PLAN.year} are divided. Earlier fees are not part of the split.</>}
        </p>
      </div>
      <div className="grid items-center gap-8 min-[900px]:grid-cols-[minmax(260px,1fr)_2fr] min-[900px]:gap-12">
        <Donut active={active} setActive={setActive} center={
          on ? <><span className="text-[44px] leading-none tracking-[-0.04em]">{on.pct}%{on.atLeast && "+"}</span><span className="mt-2 max-w-[150px] text-[14px] text-muted">{on.name}</span></>
            : started ? <><span className="text-[34px] leading-none tracking-[-0.04em]">{fmtUsd(revenue)}</span><span className="mt-2 text-[14px] text-muted">{PLAN.year} fees</span></>
            : <><span className="text-[34px] leading-none tracking-[-0.04em]">{PLAN.year}</span><span className="mt-2 text-[14px] text-muted">From January 1</span></>
        } />
        <ul className="flex flex-col gap-2">
          {BUCKETS.map((b) => {
            const share = (revenue * b.pct) / 100, out = paid(b.id);
            return (
              <li key={b.id} onPointerEnter={() => setActive(b.id)} onPointerLeave={() => setActive(null)} className={`glass flex flex-col gap-3 px-5 py-4 transition-colors ${active === b.id ? "bg-[rgba(50,62,170,.6)]" : ""}`}>
                <div className="flex items-center gap-4">
                  <span aria-hidden className="h-4 w-4 shrink-0 rounded-[4px]" style={{ background: b.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[18px]">{b.name}</div>
                    <div className="text-[14px] text-faint">{b.what}</div>
                  </div>
                  <div className="text-[24px] tabular-nums tracking-[-0.03em]">{b.pct}%{b.atLeast && "+"}</div>
                </div>
                {started && (
                  <dl className="grid grid-cols-3 gap-3 border-t border-white/10 pt-3 text-[15px] tabular-nums">
                    {([["Share", share], ["Paid out", out], [out > share ? "Over by" : "Left", Math.abs(share - out)]] as const).map(([k, v]) => (
                      <div key={k}><dt className="text-[13px] text-faint">{k}</dt><dd className="m-0">{fmtUsd(v)}</dd></div>
                    ))}
                  </dl>
                )}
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
      <p className="max-w-[720px] text-[17px] leading-relaxed text-muted">Withdrawals bring fees from the contracts to the Safe. Payments leave it. Deposits are money sent by anyone else, and don&rsquo;t count as revenue.</p>
      {off.length > 0 && <p className="text-[15px] text-[#ffd27a]">The Safe&rsquo;s balance differs from this list by {off.map((a) => fmtAmount(t.unexplained[a], a)).join(" and ")}. A movement is missing here.</p>}
      <List items={rows} empty="Nothing has moved yet.">
        {(r, i) => {
          const date = fmtLong(r.m.ts);
          if (r.k === "w") return <Row key={i} m={r.m} sign="+" ethUsd={t.ethUsd} title="Withdrawal to the Safe" detail={date} />;
          if (r.k === "d") return <Row key={i} m={r.m} sign="+" ethUsd={t.ethUsd} title={<>Deposit from <AddrLink a={r.m.from} /></>} detail={date} />;
          const label = labelOf(r.m);
          const bucket = BUCKETS.find((b) => b.id === label?.bucket);
          return <Row key={i} m={r.m} sign="−" ethUsd={t.ethUsd} title={<>Payment to <AddrLink a={r.m.to} /></>} detail={<>{date} · {label ? <span className="text-muted">{bucket && `${bucket.name}: `}{label.note}</span> : "Not labelled yet"}</>} />;
        }}
      </List>
    </section>
  );
}

function Sales({ t }: { t: Treasury }) {
  return (
    <section className="flex flex-col gap-6">
      <h2 className={H2}>Every paid registration</h2>
      <p className="max-w-[720px] text-[17px] leading-relaxed text-muted">Reserved names given to trademark holders are free, so they don&rsquo;t appear here.</p>
      <List items={t.sales} empty="No paid names yet.">
        {(s, i) => <Row key={i} m={s} ethUsd={t.ethUsd} title={<Link href={`/name/?n=${encodeURIComponent(s.name)}`} className="hover:text-accent">{s.name}</Link>} detail={<>{fmtLong(s.ts)} · {s.kind === "register" ? "Registered" : "Renewed"}</>} />}
      </List>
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
