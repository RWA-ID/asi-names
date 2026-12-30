import Link from "next/link";
import type { ReactNode } from "react";
import { SITE } from "@/lib/site";

/** Shared by the homepage FAQ section and the mobile menu. */
export const FAQ: { q: string; a: ReactNode }[] = [
  { q: "Is .asi a real top-level domain?", a: <>No. .asi is a naming system on Ethereum, not a DNS domain run by ICANN. Typed on its own, a .asi name does not open in a normal browser. If it has a website, add .limo and it does: <a href="https://names.asi.limo" target="_blank" rel="noopener noreferrer" className="text-accent underline">names.asi.limo</a>. ICANN has received applications for &ldquo;.asi&rdquo; in its 2026 new gTLD round. If a DNS .asi is ever delegated, it would be a separate system that this project does not control. See the <Link href="/disclaimer/" className="text-accent underline">disclaimer</Link>.</> },
  { q: "How does one name work on every EVM chain?", a: <>Each name has a default EVM address record (ENSIP-11/19 coin type 0x80000000). Apps on Base, Arbitrum, Optimism or any EVM chain read it from Ethereum mainnet through the .asi UniversalResolver. You can override the address for any single chain.</> },
  { q: "What do I pay?", a: <>A yearly fee by length: $300 (1 char), $100 (2), $25 (3), $3 (4+), in ETH, USDC or USDT, plus Ethereum gas. Recently expired names start with a premium that decays to zero over 21 days.</> },
  { q: "Why two transactions to register?", a: <>Commit, then register about a minute later. The commit hides which name you want, so nobody watching the mempool can register it first.</> },
  { q: "What happens when a name expires?", a: <>There is a 90-day grace period in which only the owner can renew. After it the name is released, first with the decaying premium, then at the normal price.</> },
  { q: "Who controls the contracts?", a: <>Every contract is owned by a 2-of-3 Safe, and .asi is permanently locked to its registrar in the root. All contracts are verified on Etherscan. The fork of ENS v1 is open source.</> },
  { q: "Why is my name’s art missing on OpenSea?", a: <>Only wrapped names (ERC-1155) carry the onchain card. Registration offers this as its last step. If you skipped it, or received a name unwrapped (for example through the trademark claim), open it under My names and press &ldquo;Wrap&rdquo;.</> },
  { q: "Can AI agents register names themselves?", a: <>Yes. Connect any MCP client to <span className="mono">{SITE.mcp}</span>. The server holds no keys: it returns transactions for the agent&rsquo;s own wallet to sign.</> },
];
