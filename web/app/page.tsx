import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Hero } from "@/components/Hero";
import { Footer } from "@/components/Footer";
import { Section, Code } from "@/components/Section";
import { NameCard } from "@/components/NameCard";
import { SITE } from "@/lib/site";

const TIERS = [
  { len: "1 character", price: "$300", eg: "x.asi" },
  { len: "2 characters", price: "$100", eg: "ai.asi" },
  { len: "3 characters", price: "$25", eg: "gpt.asi" },
  { len: "4+ characters", price: "$3", eg: "myagent.asi" },
];

const FAQ: { q: string; a: React.ReactNode }[] = [
  { q: "Is .asi a real top-level domain?", a: <>No. .asi is a naming system on Ethereum, not a DNS domain run by ICANN. .asi names don&rsquo;t open in a normal browser unless a gateway or extension supports them, and ICANN has received applications for &ldquo;.asi&rdquo; in its 2026 new gTLD round. If a DNS .asi is ever delegated, it would be a separate system that this project does not control. See the <Link href="/disclaimer/" className="text-accent underline">disclaimer</Link>.</> },
  { q: "How does one name work on every EVM chain?", a: <>Each name has a default EVM address record (ENSIP-11/19 coin type 0x80000000). Apps on Base, Arbitrum, Optimism or any EVM chain read it from Ethereum mainnet through the .asi UniversalResolver. You can override the address for any single chain.</> },
  { q: "What do I pay?", a: <>A yearly fee by length: $300 (1 char), $100 (2), $25 (3), $3 (4+), in ETH, USDC or USDT, plus Ethereum gas. Recently expired names start with a premium that decays to zero over 21 days.</> },
  { q: "Why two transactions to register?", a: <>Commit, then register about a minute later. The commit hides which name you want, so nobody watching the mempool can register it first.</> },
  { q: "What happens when a name expires?", a: <>There is a 90-day grace period in which only the owner can renew. After it the name is released, first with the decaying premium, then at the normal price.</> },
  { q: "Who controls the contracts?", a: <>Every contract is owned by a 2-of-3 Safe, and .asi is permanently locked to its registrar in the root. All contracts are verified on Etherscan. The fork of ENS v1 is open source.</> },
  { q: "Why is my name’s art missing on OpenSea?", a: <>Only wrapped names (ERC-1155) carry the onchain card. Names registered here are wrapped automatically. If you received a name unwrapped (for example through the trademark claim), open it under My names and press &ldquo;Wrap&rdquo;.</> },
  { q: "Can AI agents register names themselves?", a: <>Yes. Connect any MCP client to <span className="mono">{SITE.mcp}</span>. The server holds no keys: it returns transactions for the agent&rsquo;s own wallet to sign.</> },
];

export default function Home() {
  return (
    <>
      <div className="relative">
        <Nav overlay />
        <Hero />
      </div>

      <Section id="every-chain" kicker="01 · EVERY EVM CHAIN" title={<>One name. <span className="text-accent">Every chain.</span></>}>
        <div className="grid gap-8 md:grid-cols-2">
          <p className="text-[20px] leading-[1.5] text-muted">
            Set one address and your .asi name resolves to it on Ethereum, Base, Arbitrum, Optimism, Polygon and every other EVM chain. Want a different wallet on one chain? Override just that chain. Apps read it all from Ethereum mainnet in a single call.
          </p>
          <Code>{`import { createAsiClient } from "@asi-names/sdk";

const asi = createAsiClient();
await asi.getAddress("myagent.asi", { chainId: 8453 });   // Base
await asi.getAddress("myagent.asi", { chainId: 42161 });  // Arbitrum
await asi.getName("0xYourWallet…", { chainId: 10 });      // primary on Optimism`}</Code>
        </div>
      </Section>

      <Section id="onchain" kicker="02 · FULLY ONCHAIN" title={<>No gateways. <span className="text-accent">No CCIP.</span></>}>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            ["Onchain resolution", "Every lookup is a direct call to the .asi UniversalResolver on Ethereum mainnet. No offchain server sits between you and your records."],
            ["ENS v1, forked", "Registry, NameWrapper, PublicResolver and reverse records from ENS v1.7.0: battle-tested code, a new root, .asi locked forever."],
            ["Owned by a Safe", "Every contract is owned by a 2-of-3 Safe and verified on Etherscan. The deployer keeps no roles."],
          ].map(([t, d]) => (
            <div key={t} className="glass p-6"><div className="text-[22px]">{t}</div><p className="mt-3 leading-relaxed text-muted">{d}</p></div>
          ))}
        </div>
      </Section>

      <Section id="pricing" kicker="03 · PRICING" title={<>From <span className="text-accent">$3</span> a year.</>}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TIERS.map((t) => (
            <div key={t.len} className="glass p-6">
              <div className="mono text-[13px] tracking-[.06em] text-faint">{t.len.toUpperCase()}</div>
              <div className="mt-3 text-[48px] leading-none tracking-[-0.04em]">{t.price}<span className="text-[18px] text-muted">/yr</span></div>
              <div className="mono mt-4 text-[13px] text-muted">{t.eg}</div>
            </div>
          ))}
        </div>
        <p className="mono mt-5 text-[13px] text-faint">Pay in ETH, USDC or USDT on Ethereum mainnet, plus gas. Prices in USD; ETH via the Chainlink ETH/USD feed.</p>
      </Section>

      <Section id="agents" kicker="04 · FOR AI AGENTS" title={<>Agent-native <span className="text-accent">via MCP.</span></>}>
        <div className="grid gap-8 md:grid-cols-2">
          <div className="space-y-4 text-[19px] leading-[1.5] text-muted">
            <p>Point any MCP client at the hosted server and an agent can check, register, renew and resolve .asi names. It never holds keys: every write is returned as a transaction for the agent&rsquo;s own wallet to sign.</p>
            <p>Prefer local? Run <span className="mono text-white">npx -y @asi-names/mcp</span>.</p>
            <Link href="/developers/#mcp" className="btn-ghost inline-block px-5 py-3 text-[16px] text-white">MCP docs →</Link>
          </div>
          <Code>{`{
  "mcpServers": {
    "asi-names": { "url": "${SITE.mcp}" }
  }
}

Tools: check_name · prepare_registration · prepare_register_complete
       prepare_renew · prepare_set_records · prepare_set_primary_name
       resolve · reverse_lookup · list_names · send_transaction`}</Code>
        </div>
      </Section>

      <Section id="card" kicker="05 · ONCHAIN ART" title={<>Every name is an NFT <span className="text-accent">with its own card.</span></>}>
        <div className="grid items-center gap-10 md:grid-cols-[360px_1fr]">
          <NameCard name="myagent.asi" className="w-full max-w-[360px]" />
          <p className="text-[19px] leading-[1.5] text-muted">The card is generated onchain from the name itself: no server, no IPFS pin. Wrapped names show it on OpenSea and in wallets as an ERC-1155 token.</p>
        </div>
      </Section>

      <Section id="sunrise" kicker="06 · TRADEMARK SUNRISE" title={<>Brands claim <span className="text-accent">with DNSSEC.</span></>}>
        <div className="glass max-w-[900px] p-6 text-[18px] leading-[1.6] text-muted md:p-8">
          <p>Until {SITE.sunriseEnd}, well-known brand names are reserved for the holders of the matching web domain. If your domain is DNSSEC-signed, publish <span className="mono text-white">_asi.yourdomain.com TXT &quot;a=0xYourWallet&quot;</span> and claim the name onchain with a DNSSEC proof. Otherwise, write to <a className="text-accent underline" href={`mailto:${SITE.email}`}>{SITE.email}</a> from the domain.</p>
        </div>
      </Section>

      <Section id="faq" kicker="07 · FAQ" title="Questions">
        <div className="max-w-[900px] divide-y divide-white/10 border-y border-white/10">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-[20px]">
                {f.q}<span className="text-accent transition-transform group-open:rotate-45">+</span>
              </summary>
              <div className="mt-3 text-[17px] leading-[1.6] text-muted">{f.a}</div>
            </details>
          ))}
        </div>
      </Section>

      <Footer />
    </>
  );
}
