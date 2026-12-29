"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { GitHubLogo, OpenSeaLogo, Ring, XLogo } from "./Logo";
import { Chevron } from "./Polish";
import { CopyField, CopyPrompt, Faq } from "./HomeClient";
import { FAQ } from "./content";
import { SITE, HOSTING, AGENT_PROMPT } from "@/lib/site";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

/** Everything the mobile homepage leaves out (it shows only the hero and the search). */
const LEARN: { id: string; t: string; body: ReactNode }[] = [
  {
    id: "every-chain", t: "One name, every EVM chain",
    body: <>Set one address and your .asi name resolves to it on Ethereum, Base, Arbitrum, Optimism, Polygon, Robinhood Chain and every other EVM chain. Override any single chain if you want a different wallet there. Apps read it all from Ethereum mainnet in one call. <Link href="/developers/#resolve" className="text-accent">Resolver docs →</Link></>,
  },
  {
    id: "onchain", t: "Fully onchain",
    body: <>No gateways, no CCIP: every lookup is a direct call to the .asi UniversalResolver on Ethereum mainnet. The contracts are a fork of ENS v1.7.0, verified on Etherscan and owned by a 2-of-3 Safe. The deployer keeps no roles. <Link href="/developers/#contracts" className="text-accent">Contracts →</Link></>,
  },
  {
    id: "pricing", t: "Pricing",
    body: (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          {[["1 char", "$300"], ["2 chars", "$100"], ["3 chars", "$25"], ["4+ chars", "$3"]].map(([l, p]) => (
            <div key={l} className={`rounded-[6px] px-4 py-3 ${p === "$3" ? "bg-accent text-[#04062e]" : "bg-white/8"}`}>
              <div className="mono text-[11px] tracking-[.06em] opacity-70">{l.toUpperCase()}</div>
              <div className="text-[28px] leading-none tracking-[-0.04em]">{p}<span className="text-[14px] tracking-normal opacity-70">/yr</span></div>
            </div>
          ))}
        </div>
        <span>Pay in ETH, USDC or USDT on Ethereum mainnet, plus gas. Recently expired names start with a premium that decays to zero over 21 days; owners get a 90-day grace period.</span>
      </div>
    ),
  },
  {
    id: "agents", t: "For AI agents (MCP)",
    body: (
      <div className="flex flex-col gap-3">
        <span>Point any MCP client at the hosted server. Agents check, register, renew and resolve .asi names, and the server never holds keys.</span>
        <CopyField value={SITE.mcp} />
        <span className="mono text-[13px]">Local: <span className="text-white">npx -y @asi-names/mcp</span></span>
        <Link href="/developers/#mcp" className="text-accent">MCP docs →</Link>
      </div>
    ),
  },
  {
    id: "card", t: "Onchain art",
    body: <>Every name is an ERC-1155 with a card generated onchain from the name itself: no server, no IPFS pin. <a href={SITE.opensea} {...ext} className="inline-flex items-center gap-[6px] text-accent"><OpenSeaLogo size={15} /> View on OpenSea</a></>,
  },
  {
    id: "website", t: "Your name is also a website",
    body: (
      <div className="flex flex-col gap-3">
        <span>Put your site on IPFS and link it to your name. It opens in any browser at yourname.asi.limo.</span>
        <span className="mono text-[11px] tracking-[.06em] text-faint">NO SITE YET? WE HOST IT FOR A YEAR</span>
        <div className="grid grid-cols-2 gap-2">
          {HOSTING.map((t) => (
            <div key={t.size} className="rounded-[6px] bg-white/8 px-4 py-3">
              <div className="text-[24px] leading-none tracking-[-0.03em] text-white">{t.price}</div>
              <div className="text-[13px]">{t.size}</div>
            </div>
          ))}
        </div>
        <span>Your agent uploads and pays once: USDC on Base or USDG on Robinhood Chain (x402), or OUSD on Tempo (MPP). Send it this:</span>
        <CopyPrompt value={AGENT_PROMPT} />
        <span className="flex flex-wrap gap-x-5 gap-y-2"><a href="https://names.asi.limo" {...ext} className="text-accent">Open names.asi.limo →</a><a href={`${SITE.limo}/#publish`} {...ext} className="text-accent">How to publish →</a></span>
      </div>
    ),
  },
  {
    id: "sunrise", t: "Trademark sunrise · until Jan 27, 2027",
    body: (
      <div className="flex flex-col gap-3">
        <span>Brand names are reserved for the holder of the matching web domain. Sign it with DNSSEC, publish a TXT record, then claim the name onchain with the proof.</span>
        <div className="field mono overflow-x-auto whitespace-pre px-3 py-[10px] text-[13px] text-white">_asi.yourdomain.com TXT <span className="text-[#ffb59a]">&quot;a=0xYourWallet&quot;</span></div>
        <span>No DNSSEC? Write to <a className="text-accent" href={`mailto:${SITE.email}`}>{SITE.email}</a> from the domain.</span>
      </div>
    ),
  },
];

function Row({ children, href, onClick, big = false }: { children: ReactNode; href?: string; onClick?: () => void; big?: boolean }) {
  const cls = `flex w-full items-center justify-between gap-4 border-b border-white/10 py-4 text-left ${big ? "text-[24px] tracking-[-0.02em]" : "text-[18px]"}`;
  return href ? <Link href={href} onClick={onClick} className={cls}>{children}</Link> : <button type="button" onClick={onClick} className={cls}>{children}</button>;
}

export function MobileMenu({ onClose, wallet }: { onClose: () => void; wallet: { label: string; connected: boolean; open: () => void } }) {
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.body.style.overflow = prev; document.removeEventListener("keydown", key); };
  }, [onClose]);

  return (
    <div data-mobile-menu className="fixed inset-0 z-40 flex flex-col overflow-y-auto overscroll-contain px-4 pb-[calc(28px+env(safe-area-inset-bottom))]" style={{ background: "linear-gradient(180deg,#070b55 0%,#04062e 100%)" }} role="dialog" aria-modal="true" aria-label="Menu">
      <div className="sticky top-0 z-10 -mx-4 flex items-center gap-[10px] px-4 py-4" style={{ background: "#070b55" }}>
        <div className="flex h-[60px] flex-1 items-stretch rounded-[6px]" style={{ background: "var(--color-pill)" }}>
          <Link href="/" onClick={onClose} className="flex flex-1 items-center gap-3 border-r border-white/12 px-6 text-[20px] font-medium tracking-[.02em]"><Ring /> ASI NAMES</Link>
          <button aria-label="Close menu" onClick={onClose} className="flex w-[72px] items-center justify-center">
            <span className="relative block h-5 w-[34px]">
              <span className="absolute left-0 top-1/2 block h-[1.5px] w-[34px] rotate-45 bg-white" />
              <span className="absolute left-0 top-1/2 block h-[1.5px] w-[34px] -rotate-45 bg-white" />
            </span>
          </button>
        </div>
      </div>

      <button type="button" onClick={() => { wallet.open(); }} className="btn-ghost mono mt-2 flex h-[56px] shrink-0 items-center justify-center gap-[10px] px-5 text-[14px] tracking-[.06em]">
        {wallet.connected && <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-[#9dffc8]" />}
        <span className="truncate">{wallet.label}</span>
      </button>

      <nav className="mt-4 flex flex-col">
        <Row big href="/register/" onClick={onClose}><span>Register a name</span><span className="text-accent">→</span></Row>
        <Row big href="/names/" onClick={onClose}><span>My names</span><span className="mono text-[12px] tracking-[.06em] text-faint">RENEW · MANAGE</span></Row>
        <Row big href="/auction/" onClick={onClose}><span>Auction</span><span className="mono text-[12px] tracking-[.06em] text-faint">JAN 22-24</span></Row>
        <Row big href="/developers/" onClick={onClose}><span>Developers</span><span className="mono text-[12px] tracking-[.06em] text-faint">SDK · MCP</span></Row>
        <Row big href="/treasury/" onClick={onClose}><span>Treasury</span><span className="mono text-[12px] tracking-[.06em] text-faint">LIVE</span></Row>
      </nav>

      <div className="mono mt-8 text-[12px] tracking-[.08em] text-faint">LEARN</div>
      <div className="flex flex-col">
        {LEARN.map((l) => {
          const on = open === l.id;
          return (
            <div key={l.id} className="border-b border-white/10">
              <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : l.id)} className="flex w-full items-center justify-between gap-4 py-4 text-left text-[18px]">
                {l.t}
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[4px] ${on ? "bg-accent" : "bg-white/8"}`}><Chevron up={on} color={on ? "#04062e" : "#fff"} /></span>
              </button>
              {on && <div className="pb-5 text-[16px] leading-[1.55] text-muted">{l.body}</div>}
            </div>
          );
        })}
      </div>

      <div className="mono mt-8 mb-3 text-[12px] tracking-[.08em] text-faint">FAQ</div>
      <Faq items={FAQ} initial={-1} />

      <div className="mt-10 flex flex-wrap gap-x-5 gap-y-3 text-[15px] text-muted">
        <Link href="/terms/" onClick={onClose}>Terms</Link>
        <Link href="/privacy/" onClick={onClose}>Privacy</Link>
        <Link href="/disclaimer/" onClick={onClose}>Disclaimer</Link>
        <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <a href={SITE.xUrl} {...ext} className="inline-flex items-center gap-2 rounded-[6px] border border-white/20 px-3 py-2 text-[14px]"><XLogo /> @{SITE.x}</a>
        <a href={SITE.opensea} {...ext} className="inline-flex items-center gap-2 rounded-[6px] border border-white/20 px-3 py-2 text-[14px]"><OpenSeaLogo /> OpenSea</a>
        <a href={SITE.github} {...ext} className="inline-flex items-center gap-2 rounded-[6px] border border-white/20 px-3 py-2 text-[14px]"><GitHubLogo /> GitHub</a>
      </div>
      <p className="mono mt-6 text-[11px] leading-[1.6] tracking-[.04em] text-faint">Not affiliated with ICANN, ENS Labs or the ENS DAO. .asi is a naming system on Ethereum, not an ICANN top-level domain.</p>
    </div>
  );
}
