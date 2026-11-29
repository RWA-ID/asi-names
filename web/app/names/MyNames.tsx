"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@/lib/wallet";
import { useAppKit } from "@reown/appkit/react";
import { asi, listNames, shortAddr, type OwnedName } from "@/lib/asi";
import { NameCard } from "@/components/NameCard";
import { Arrow, CtaButton, Kicker, fmtLong } from "@/components/Polish";

const SOON = 30 * 86400;

function Heading({ count, address, children }: { count?: number; address?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-8 min-[1100px]:flex-row min-[1100px]:items-end min-[1100px]:justify-between min-[1100px]:gap-12">
      <div className="flex flex-col gap-7">
        <Kicker>MY NAMES{address ? ` · ${shortAddr(address)}` : ""}</Kicker>
        <h1 className="m-0 text-[clamp(52px,7.2vw,104px)] font-normal leading-[0.94] tracking-[-0.05em]">
          {count === undefined ? <>Your <span className="text-accent">names.</span></> : <>{count} name{count === 1 ? "" : "s"}. <span className="text-accent">One wallet.</span></>}
        </h1>
      </div>
      {children}
    </div>
  );
}

export function MyNames() {
  const { address, reconnecting } = useWallet();
  const { open } = useAppKit();
  const [names, setNames] = useState<OwnedName[] | null>(null);
  const [primary, setPrimary] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!address) return;
    let live = true;
    setNames(null); setErr(null);
    Promise.all([listNames(address), asi.getName(address)])
      .then(([n, p]) => { if (live) { setNames(n); setPrimary(p); } })
      .catch((e) => live && setErr((e as Error).message.split("\n")[0]!));
    return () => { live = false; };
  }, [address]);

  const box = (body: React.ReactNode) => <div className="flex flex-col gap-12"><Heading address={address} />{body}</div>;
  if (reconnecting && !address) return box(<div className="glass p-6 text-[17px]">Reconnecting your wallet…</div>);
  if (!address) return box(
    <div className="glass flex flex-col gap-5 p-6 min-[720px]:flex-row min-[720px]:items-center min-[720px]:justify-between min-[720px]:p-[30px]">
      <span className="text-[20px]">Connect a wallet to see its .asi names.</span>
      <CtaButton onClick={() => open()}>Connect wallet</CtaButton>
    </div>,
  );
  if (err) return box(<div className="glass p-6 text-[#ffd0c8]">Couldn&rsquo;t read your names: {err}</div>);
  if (!names) return box(<div className="mono text-faint">Reading Ethereum…</div>);

  const now = Date.now() / 1000;
  const expiring = names.filter((n) => n.expires < now + SOON).length;
  const unwrapped = names.filter((n) => !n.wrapped).length;

  return (
    <div className="flex flex-col gap-12">
      <Heading count={names.length} address={address}>
        <div className="mono flex flex-wrap gap-x-7 gap-y-2 text-[13px] tracking-[.06em] text-muted min-[1100px]:pb-[10px]">
          <span>PRIMARY · <span className="text-white">{primary ?? "not set"}</span></span>
          {expiring > 0 && <span className="text-[#ffd27a]">{expiring} EXPIRING SOON</span>}
          {unwrapped > 0 && <span className="text-[#ffd27a]">{unwrapped} UNWRAPPED</span>}
        </div>
      </Heading>

      {names.length > 0 && (
        <ul className="grid grid-cols-1 gap-5 min-[560px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1100px]:grid-cols-4">
          {names.map((n) => {
            const soon = n.expires < now + SOON;
            const isPrimary = primary === n.name;
            const tag = isPrimary ? ["PRIMARY", "text-accent"] : !n.wrapped ? ["UNWRAPPED", "text-[#ffd27a]"] : soon ? ["EXPIRING SOON", "text-[#ffd27a]"] : ["WRAPPED", "text-faint"];
            const action = !n.wrapped ? "Wrap" : soon ? "Renew" : "Manage";
            return (
              <li key={n.name}>
                <Link href={`/name/?n=${encodeURIComponent(n.name)}`} className="glass group flex flex-col gap-4 p-3 transition-colors hover:bg-[rgba(50,62,170,.5)]">
                  <div className="relative">
                    <NameCard name={n.name} className="w-full !rounded-[4px]" />
                    {!n.wrapped && (
                      <div className="mono absolute inset-0 flex items-center justify-center rounded-[4px] text-[12px] tracking-[.06em] text-[#ffd27a]" style={{ background: "rgba(4,6,46,.72)" }}>UNWRAPPED · NO CARD YET</div>
                    )}
                  </div>
                  <div className="flex items-end justify-between gap-[10px] px-[6px] pb-[6px]">
                    <div className="flex min-w-0 flex-col gap-[6px]">
                      <span className="truncate text-[17px]">{n.name}</span>
                      <span className={`mono text-[12px] tracking-[.06em] ${tag[1]}`}>{tag[0]}</span>
                      <span className={`mono text-[12px] ${soon ? "text-[#ffd27a]" : "text-faint"}`}>EXPIRES {fmtLong(n.expires)}</span>
                    </div>
                    <span className="flex h-10 shrink-0 items-center gap-2 rounded-[4px] bg-white/8 px-3 text-[14px] transition-colors group-hover:bg-white/15">{action}<Arrow /></span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <Link href="/register/" className="flex min-h-[120px] flex-wrap items-center justify-between gap-4 rounded-[6px] border-[1.5px] border-dashed border-white/25 px-6 py-6 transition-colors hover:border-white/50 min-[720px]:px-[30px]">
        <span className="flex items-center gap-4">
          <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full border-[1.5px] border-dashed border-white/50 text-[22px] text-accent">+</span>
          <span className="text-[22px] min-[720px]:text-[24px]">{names.length ? "Register another name" : "Register your first name"}</span>
        </span>
        <span className="mono text-[13px] text-faint">4+ characters from $3/yr</span>
      </Link>
    </div>
  );
}
