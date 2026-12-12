"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getAddress } from "viem";
import { labelLength } from "@asi-names/sdk";
import { asi, C, parseInput, tierPrice } from "@/lib/asi";
import { RegisterSheet } from "./RegisterSheet";

type Status = { text: string; tone: "idle" | "ok" | "warn" | "bad" };
const IDLE: Status = { text: "4+ characters from $3/yr · pay in ETH, USDC or USDT", tone: "idle" };

export function useNameStatus(input: string) {
  const [status, setStatus] = useState<Status>(IDLE);
  useEffect(() => {
    const raw = input.trim().toLowerCase().replace(/\.asi$/, "");
    if (!raw) { setStatus(IDLE); return; }
    const parsed = parseInput(input);
    if ("error" in parsed) { setStatus({ text: parsed.error, tone: "bad" }); return; }
    const { name, label } = parsed;
    const tier = tierPrice(labelLength(label));
    setStatus({ text: `${name} — $${tier}/yr · checking…`, tone: "idle" });
    let live = true;
    const t = setTimeout(async () => {
      try {
        const [available, price] = await Promise.all([asi.isAvailable(name), asi.getPrice(name, { token: "USDC" })]);
        if (!live) return;
        const usd = Number(price.total) / 1e6;
        if (available) {
          setStatus({ text: `${name} — $${usd.toFixed(2)}/yr${price.premium > 0n ? " (incl. expiry premium)" : ""} · available · resolves on every EVM chain`, tone: "ok" });
        } else {
          const o = await asi.getOwner(name);
          if (!live) return;
          const reserved = o.owner && getAddress(o.owner) === getAddress(C.dnsClaim);
          setStatus({ text: reserved ? `${name} — reserved for its trademark holder` : `${name} — taken`, tone: reserved ? "warn" : "bad" });
        }
      } catch {
        if (live) setStatus({ text: `${name} — $${tier}/yr · couldn't reach Ethereum, try again`, tone: "warn" });
      }
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [input]);
  return status;
}

const DOT = { idle: "#aab3ff", ok: "#9dffc8", warn: "#ffd27a", bad: "#ff9a8a" } as const;

/** `sheetOnMobile`: below 720px, Search opens the registration pop-up instead of /register/. */
export function SearchPanel({ className = "", compact = false, dot = false, sheetOnMobile = false }: { className?: string; compact?: boolean; dot?: boolean; sheetOnMobile?: boolean }) {
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState<string | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const status = useNameStatus(q);
  const router = useRouter();
  const go = () => {
    const p = parseInput(q);
    if ("error" in p) return;
    if (sheetOnMobile && window.matchMedia("(max-width: 719px)").matches) { (document.activeElement as HTMLElement | null)?.blur(); setSheet(p.label); return; }
    router.push(`/register/?name=${encodeURIComponent(p.label)}`);
  };
  const tone = { idle: "text-muted", ok: "text-[#9dffc8]", warn: "text-[#ffd27a]", bad: "text-[#ff9a8a]" }[status.tone];
  return (
    <div className={`glass flex flex-col gap-[22px] p-6 md:p-[30px] ${sheetOnMobile ? "max-[719px]:gap-4 max-[719px]:p-4" : ""} ${className}`}>
      {sheet && createPortal(<RegisterSheet label={sheet} onClose={closeSheet} />, document.body)}
      {!compact && (
        <p className={`${sheetOnMobile ? "max-[719px]:hidden " : ""}text-[19px] leading-[1.38] md:text-[23px]`}>
          Decentralized, programmable identities built to last. One name, portable across EVM chains, owned by you and controlled by your keys.
        </p>
      )}
      <form className="field flex items-center gap-2 p-[6px]" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="yourname"
          aria-label="Search a .asi name"
          autoCapitalize="none" autoCorrect="off" spellCheck={false}
          className="min-w-0 flex-1 bg-transparent px-3 text-[20px] text-white outline-none placeholder:text-white/45"
        />
        <span className="text-[20px] text-accent">.asi</span>
        <button type="submit" className="btn-white px-[18px] py-[12px] text-[16px]">Search</button>
      </form>
      <div aria-live="polite" className={`mono flex items-center gap-[10px] text-[14px] ${dot ? "text-muted" : tone}`}>
        {dot && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: DOT[status.tone] }} />}
        {status.text}
      </div>
    </div>
  );
}
