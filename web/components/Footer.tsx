import Link from "next/link";
import { Ring, XLogo } from "./Logo";
import { SITE, limoHost } from "@/lib/site";

export function Footer() {
  return (
    <footer className="relative z-10 border-t border-white/10 px-4 pb-7 pt-14 md:px-7" style={{ background: "rgba(4,6,46,.55)" }}>
      <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-3 text-[20px] font-medium tracking-[.02em]"><Ring /> ASI NAMES</div>
          <p className="mt-4 max-w-[360px] text-[15px] leading-relaxed text-muted">Onchain .asi names on Ethereum mainnet. One name, every EVM chain. No gateways, no CCIP.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <a href={SITE.xUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-[6px] border border-white/20 px-3 py-2 text-[14px] hover:border-white" aria-label={`ASI Names on X (@${SITE.x})`}>
              <XLogo /> @{SITE.x}
            </a>
            <a href={`https://${limoHost(SITE.ipfsMirror)}`} target="_blank" rel="noopener noreferrer" title="This site, served from IPFS through its own .asi name" className="mono inline-flex items-center rounded-[6px] border border-white/20 px-3 py-2 text-[14px] hover:border-white">{limoHost(SITE.ipfsMirror)}</a>
          </div>
        </div>
        <div>
          <div className="mono mb-3 text-[12px] tracking-[.08em] text-faint">NAMES</div>
          <ul className="space-y-2 text-[15px]">
            <li><Link href="/register/" className="hover:text-accent">Register</Link></li>
            <li><Link href="/names/" className="hover:text-accent">My names</Link></li>
            <li><Link href="/auction/" className="hover:text-accent">Auction</Link></li>
            <li><Link href="/#pricing" className="hover:text-accent">Pricing</Link></li>
            <li><Link href="/#faq" className="hover:text-accent">FAQ</Link></li>
            <li><Link href="/treasury/" className="hover:text-accent">Treasury</Link></li>
            <li><a href={SITE.opensea} target="_blank" rel="noopener noreferrer" className="hover:text-accent">OpenSea collection</a></li>
          </ul>
        </div>
        <div>
          <div className="mono mb-3 text-[12px] tracking-[.08em] text-faint">BUILD</div>
          <ul className="space-y-2 text-[15px]">
            <li><Link href="/developers/" className="hover:text-accent">Developers</Link></li>
            <li><a href={SITE.sdkNpm} target="_blank" rel="noopener noreferrer" className="hover:text-accent">SDK (npm)</a></li>
            <li><a href={SITE.mcpNpm} target="_blank" rel="noopener noreferrer" className="hover:text-accent">MCP server</a></li>
            <li><Link href="/developers/#contracts" className="hover:text-accent">Contracts</Link></li>
          </ul>
        </div>
        <div>
          <div className="mono mb-3 text-[12px] tracking-[.08em] text-faint">LEGAL</div>
          <ul className="space-y-2 text-[15px]">
            <li><Link href="/terms/" className="hover:text-accent">Terms &amp; Conditions</Link></li>
            <li><Link href="/privacy/" className="hover:text-accent">Privacy Policy</Link></li>
            <li><Link href="/disclaimer/" className="hover:text-accent">Disclaimer</Link></li>
            <li><a href={`mailto:${SITE.email}`} className="hover:text-accent">{SITE.email}</a></li>
          </ul>
        </div>
      </div>
      <div aria-hidden className="mt-12 select-none overflow-hidden whitespace-nowrap text-[clamp(64px,16.4vw,236px)] leading-[0.8] tracking-[-0.06em] text-white/6">ASI NAMES</div>
      <div className="mono mt-10 flex flex-wrap justify-between gap-3 text-[12px] tracking-[.06em] text-faint">
        <span>© {new Date().getFullYear()} ASI Names, operated by {SITE.company} · Not affiliated with ICANN, ENS Labs or the ENS DAO.</span>
        <span>ENSIP-11 · ENSIP-19 · ERC-1155</span>
      </div>
    </footer>
  );
}
