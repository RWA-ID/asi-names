"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAppKit, useAppKitAccount } from "@reown/appkit/react";
import { Ring } from "./Logo";
import { MobileMenu } from "./MobileMenu";
import { asi, publicClient, shortAddr } from "@/lib/asi";

/** The wallet's .asi primary name if set, else its ENS primary name (both verified forward + reverse). */
function usePrimaryName(address?: string) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    setName(null);
    if (!address?.startsWith("0x")) return;
    const addr = address as `0x${string}`;
    let live = true;
    (async () => {
      const asiName = await asi.getName(addr).catch(() => null);
      const n = asiName ?? (await publicClient.getEnsName({ address: addr }).catch(() => null));
      if (live) setName(n);
    })();
    return () => { live = false; };
  }, [address]);
  return name;
}

const MENU = [
  { href: "/register/", label: "Register a name" },
  { href: "/names/", label: "My names" },
  { href: "/humans/", label: "Verified humans" },
  { href: "/#pricing", label: "Pricing" },
  { href: "/treasury/", label: "Treasury" },
  { href: "/developers/", label: "Developers: SDK & MCP" },
  { href: "/#faq", label: "FAQ" },
];
const CTA = [
  { href: "/register/", label: "Register", sub: "Find and claim a .asi name" },
  { href: "/names/", label: "Renew", sub: "Extend a name you hold" },
  { href: "/names/", label: "Manage names", sub: "Records, primary name, card" },
];

function useClickAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const on = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element).closest?.("[data-mobile-menu]")) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", on); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", on); document.removeEventListener("keydown", key); };
  }, [open, close]);
  return ref;
}

export function Nav({ overlay = false }: { overlay?: boolean }) {
  const [menu, setMenu] = useState(false);
  const [cta, setCta] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  const menuRef = useClickAway(menu, closeMenu);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 719px)");
    const on = () => setMobile(mq.matches);
    on(); mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const ctaRef = useClickAway(cta, () => setCta(false));
  const { open } = useAppKit();
  const { address, status } = useAppKitAccount();
  const primary = usePrimaryName(status === "connected" ? address : undefined);
  const walletLabel = status === "connected" && address ? (primary ?? shortAddr(address)) : status === "reconnecting" || status === "connecting" ? "Reconnecting…" : "Connect wallet";

  return (
    <header className={`z-30 flex flex-wrap items-start gap-[10px] p-4 max-[719px]:flex-nowrap md:p-5 ${overlay ? "relative min-[720px]:absolute min-[720px]:left-0 min-[720px]:top-0 min-[720px]:max-w-[calc(100%-560px)] min-[1100px]:max-w-[60%]" : "relative"}`}>
      <div ref={menuRef} className="relative max-[719px]:min-w-0 max-[719px]:flex-1">
        <div className="flex h-[60px] items-stretch rounded-[6px]" style={{ background: "var(--color-pill)" }}>
          <Link href="/" className="flex min-w-0 items-center gap-3 whitespace-nowrap border-r border-white/12 px-6 text-[20px] font-medium tracking-[.02em] max-[719px]:flex-1 max-[719px]:gap-[10px] max-[719px]:px-4 max-[719px]:text-[18px] md:text-[22px]">
            <Ring /> <span className="truncate">ASI NAMES</span>
          </Link>
          <button aria-label="Menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)} className="flex w-[72px] shrink-0 flex-col items-center justify-center gap-[6px] max-[719px]:w-[60px] md:w-[96px]">
            <span className="block h-[1.5px] w-[34px] bg-white transition-transform" style={{ transform: menu ? "translateY(3.75px) rotate(45deg)" : "" }} />
            <span className="block h-[1.5px] w-[34px] bg-white transition-transform" style={{ transform: menu ? "translateY(-3.75px) rotate(-45deg)" : "" }} />
          </button>
        </div>
        {menu && mobile && createPortal(
          <MobileMenu onClose={closeMenu} wallet={{ connected: status === "connected" && !!address, open: () => open(), label: walletLabel }} />,
          document.body,
        )}
        {menu && !mobile && (
          <nav className="glass absolute left-0 top-[70px] w-[300px] p-2 shadow-2xl" onClick={() => setMenu(false)}>
            {MENU.map((m) => (
              <Link key={m.label} href={m.href} className="block rounded-[4px] px-4 py-3 text-[17px] hover:bg-white/10">{m.label}</Link>
            ))}
          </nav>
        )}
      </div>

      <div ref={ctaRef} className="relative max-[719px]:hidden">
        <button onClick={() => setCta((v) => !v)} aria-expanded={cta} className="btn-accent relative flex h-[60px] w-[220px] flex-col justify-between px-[14px] py-[12px] text-left text-[16px] md:w-[300px]">
          <span>Register a name</span>
          <svg className={`absolute bottom-3 right-3 transition-transform ${cta ? "rotate-180" : ""}`} width="12" height="8" viewBox="0 0 12 8" aria-hidden><path d="M1 1l5 5 5-5" stroke="currentColor" strokeWidth="1.6" fill="none" /></svg>
        </button>
        {cta && (
          <div className="glass absolute left-0 top-[70px] z-40 w-[300px] p-2 shadow-2xl" onClick={() => setCta(false)}>
            {CTA.map((c) => (
              <Link key={c.label} href={c.href} className="block rounded-[4px] px-4 py-3 hover:bg-white/10">
                <div className="text-[17px]">{c.label}</div>
                <div className="mono text-[12px] text-faint">{c.sub}</div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Mobile: the wallet stays in the bar as an icon; a green dot marks a connected wallet. */}
      <button onClick={() => open()} title={status === "connected" && address ? walletLabel : "Connect wallet"} aria-label={status === "connected" && address ? `Wallet: ${walletLabel}` : "Connect wallet"}
        className={`btn-ghost relative flex h-[60px] w-[60px] shrink-0 items-center justify-center text-white min-[720px]:hidden ${status === "reconnecting" || status === "connecting" ? "animate-pulse" : ""}`}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M19 7V5.5A1.5 1.5 0 0 0 17.5 4H5a2 2 0 0 0 0 4h14a1 1 0 0 1 1 1v3" />
          <path d="M3 6v12a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-3" />
          <path d="M21 12v4h-4a2 2 0 0 1 0-4z" />
        </svg>
        {status === "connected" && address && <span aria-hidden className="absolute right-[12px] top-[12px] h-[8px] w-[8px] rounded-full bg-[#9dffc8]" />}
      </button>

      <button onClick={() => open()} title={address} className="btn-ghost mono flex h-[60px] max-w-[260px] max-[719px]:hidden items-center gap-[10px] px-5 text-[13px] tracking-[.06em] text-muted hover:text-white">
        {status === "connected" && address && <span aria-hidden className="h-[7px] w-[7px] shrink-0 rounded-full bg-[#9dffc8]" />}
        <span className="truncate">{walletLabel}</span>
      </button>
    </header>
  );
}
