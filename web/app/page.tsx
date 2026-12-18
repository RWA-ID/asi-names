import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Hero } from "@/components/Hero";
import { Footer } from "@/components/Footer";
import { NameCard } from "@/components/NameCard";
import { SearchPanel } from "@/components/SearchPanel";
import { OpenSeaLogo, Ring } from "@/components/Logo";
import { Arrow, ChevronSquare, CalloutNode, CodePanel, Kicker, NeonTrails, Sec, TITLE, TRAIL } from "@/components/Polish";
import { CopyField, CopyPrompt, Faq } from "@/components/HomeClient";
import { SITE, HOSTING, AGENT_PROMPT } from "@/lib/site";
import { FAQ } from "@/components/content";

const CHAINS = [
  { name: "Base", id: "8453", logo: "/chains/base.webp" },
  { name: "Arbitrum", id: "42161", logo: "/chains/arbitrum.webp" },
  { name: "Optimism", id: "10", logo: "/chains/optimism.webp" },
  { name: "Polygon", id: "137", logo: "/chains/polygon.webp" },
  { name: "Robinhood Chain", id: "4663", logo: "/chains/robinhood.webp" },
  { name: "Tempo", id: "4217", logo: "/chains/tempo.png" },
];

const PILLARS = [
  { n: "01", tag: "RESOLUTION", t: "Onchain resolution", href: "/developers/#resolve", d: "Every lookup is a direct call to the .asi UniversalResolver on Ethereum mainnet. No offchain server sits between you and your records." },
  { n: "02", tag: "ENS v1.7.0", t: "ENS v1, forked", href: "/developers/#contracts", d: "Registry, NameWrapper, PublicResolver and reverse records: battle-tested code, a new root, .asi locked forever." },
  { n: "03", tag: "2-OF-3 SAFE", t: "Owned by a Safe", href: "https://app.safe.global/home?safe=eth:0x589198Af132Aa196866478677535EE2F343a945C", d: "Every contract is owned by a 2-of-3 Safe and verified on Etherscan. The deployer keeps no roles." },
];

const TIERS = [
  { len: "1 CHARACTER", price: "$300", eg: "x.asi" },
  { len: "2 CHARACTERS", price: "$100", eg: "ai.asi" },
  { len: "3 CHARACTERS", price: "$25", eg: "gpt.asi" },
];

const FLOW = [
  { n: "01", t: "check_name", d: "Available, reserved or taken, with price" },
  { n: "02", t: "prepare_registration", d: "Commit tx and secret" },
  { n: "03", t: "agent wallet signs", d: "Keys never leave the agent" },
  { n: "04", t: "prepare_register_complete", d: "~60s later: approve + register" },
  { n: "05", t: "send_transaction", d: "Relayed to .asi contracts only" },
];

const TOOLS = ["check_name", "prepare_registration", "prepare_register_complete", "prepare_renew", "prepare_set_records", "prepare_set_primary_name", "resolve", "reverse_lookup", "list_names", "send_transaction"];




const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

export default function Home() {
  return (
    <>
      <div className="relative">
        <Nav overlay />
        <Hero />
      </div>

      <div className="home-depth relative overflow-hidden max-[719px]:hidden">
        {/* 01 Every EVM chain */}
        <Sec id="every-chain" className="!pt-[clamp(72px,9.7vw,140px)]">
          <div className="flex flex-col gap-8 min-[1100px]:flex-row min-[1100px]:items-end min-[1100px]:justify-between min-[1100px]:gap-12">
            <div className="flex flex-col gap-7">
              <Kicker>01 / EVERY EVM CHAIN</Kicker>
              <h2 className={TITLE}>One name.<br /><span className="text-accent">Every chain.</span></h2>
            </div>
            <p className="max-w-[460px] text-[19px] leading-[1.45] text-muted min-[720px]:mb-[10px] min-[720px]:text-[21px]">
              Set one address and your .asi name resolves to it everywhere. Want a different wallet on one chain? Override just that chain. Apps read it all from Ethereum mainnet in a single call.
            </p>
          </div>

          <div className="relative mt-16 min-[720px]:h-[240px]">
            <NeonTrails viewBox="0 0 1384 240" className="inset-0 h-full w-full" paths={[
              { d: "M-40 92 C200 92 260 82 460 82 S760 90 940 84 S1240 78 1430 82", color: TRAIL.blue, width: 2, glow: 6 },
              { d: "M-40 100 C220 100 280 90 470 90 S770 98 950 92 S1250 86 1430 90", color: TRAIL.orange, width: 2, glow: 7 },
              { d: "M-40 107 C240 107 300 97 480 97 S780 105 960 99 S1260 93 1430 97", color: TRAIL.cyan, width: 1, glow: 4, opacity: 0.7 },
            ]} />
            <div className="relative grid grid-cols-2 gap-x-4 gap-y-8 min-[480px]:grid-cols-3 min-[720px]:absolute min-[720px]:inset-x-0 min-[720px]:top-[60px] min-[720px]:flex min-[720px]:justify-between min-[720px]:px-6 min-[1100px]:px-10">
              <div className="flex flex-col items-start gap-[14px]">
                <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-accent shadow-[0_0_24px_rgba(255,106,61,.45)]" style={{ background: "rgba(4,6,46,.7)" }}>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white"><img src="/chains/ethereum.png" alt="" className="h-6 w-6 object-contain" /></span>
                </span>
                <div className="flex flex-col gap-1"><div className="text-[20px]">Ethereum</div><div className="mono text-[12px] tracking-[.06em] text-accent">SOURCE · CHAIN 1</div></div>
              </div>
              {CHAINS.map((c) => (
                <div key={c.id} className="flex flex-col items-start gap-[14px] pt-[7px]">
                  <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full border-[1.5px] border-white/70" style={{ background: "rgba(4,6,46,.7)" }}>
                    <img src={c.logo} alt="" className="h-[30px] w-[30px] rounded-full object-cover" />
                  </span>
                  <div className="flex flex-col gap-1"><div className="text-[18px]">{c.name}</div><div className="mono text-[12px] tracking-[.06em] text-faint">{c.id}</div></div>
                </div>
              ))}
              <div className="flex flex-col items-start gap-[14px] pt-[7px]">
                <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full border-[1.5px] border-dashed border-white/45" style={{ background: "rgba(4,6,46,.7)" }}>
                  <span className="rounded-full shadow-[0_0_10px_rgba(255,106,61,.6)]"><Ring size={20} /></span>
                </span>
                <div className="flex flex-col gap-1"><div className="text-[18px] text-muted">+ every EVM chain</div><div className="mono text-[12px] tracking-[.06em] text-faint">ENSIP-11 · ENSIP-19</div></div>
              </div>
            </div>
          </div>

          <div className="mt-16 grid gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
            <div className="glass flex flex-col justify-between gap-8 p-6 min-[720px]:p-[30px]">
              <div className="mono text-[12px] tracking-[.08em] text-faint">DEFAULT EVM RECORD · COIN TYPE 0x80000000</div>
              <p className="text-[21px] leading-[1.35] min-[720px]:text-[24px]">Base, Arbitrum, Optimism and every other EVM chain fall back to one default address. Set it once at registration.</p>
              <Link href="/developers/#resolve" className="group flex items-end justify-between">
                <span className="btn-ghost px-[18px] py-3 text-[16px]">Resolver docs</span>
                <ChevronSquare className="transition-colors group-hover:bg-white/15" />
              </Link>
            </div>
            <CodePanel file="resolve.ts" context="@asi-names/sdk">
              <span className="k">import</span> {"{ createAsiClient }"} <span className="k">from</span> <span className="s">&quot;@asi-names/sdk&quot;</span>;{"\n\n"}
              <span className="k">const</span> asi = <span className="f">createAsiClient</span>();{"\n"}
              <span className="k">await</span> asi.<span className="f">getAddress</span>(<span className="s">&quot;myagent.asi&quot;</span>, {"{ chainId: "}<span className="n">8453</span>{" });   "}<span className="c">{"// Base"}</span>{"\n"}
              <span className="k">await</span> asi.<span className="f">getAddress</span>(<span className="s">&quot;myagent.asi&quot;</span>, {"{ chainId: "}<span className="n">42161</span>{" });  "}<span className="c">{"// Arbitrum"}</span>{"\n"}
              <span className="k">await</span> asi.<span className="f">getName</span>(<span className="s">&quot;0xYourWallet…&quot;</span>, {"{ chainId: "}<span className="n">10</span>{" });      "}<span className="c">{"// primary on Optimism"}</span>
            </CodePanel>
          </div>
        </Sec>

        {/* 02 Fully onchain */}
        <Sec id="onchain">
          <div className="flex flex-col items-end gap-7 text-right">
            <Kicker right>02 / FULLY ONCHAIN</Kicker>
            <h2 className={TITLE}><span className="text-accent">No gateways.</span><br />No CCIP.</h2>
          </div>
          <div className="relative mt-14">
            <NeonTrails viewBox="0 0 1500 420" className="left-[-58px] top-[-10px] h-[420px] w-[calc(100%+116px)]" paths={[
              { d: "M0 380 C380 380 520 250 760 250 S1180 330 1500 300", color: TRAIL.orange, width: 2, glow: 8 },
              { d: "M0 400 C400 400 540 270 780 270 S1200 350 1500 320", color: TRAIL.blue, width: 2, glow: 6 },
            ]} />
            <div className="relative grid gap-5 min-[1100px]:grid-cols-3">
              {PILLARS.map((p) => {
                const external = p.href.startsWith("http");
                return (
                  <Link key={p.n} href={p.href} {...(external ? ext : {})} className="glass group flex flex-col justify-between gap-12 p-6 min-[720px]:p-[30px] min-[1100px]:h-[400px]">
                    <div className="flex items-center justify-between">
                      <span className="mono text-[13px] tracking-[.08em] text-accent">{p.n}</span>
                      <span className="mono text-[12px] tracking-[.06em] text-faint">{p.tag}</span>
                    </div>
                    <div className="flex flex-col gap-4">
                      <div className="text-[30px] leading-[1.02] tracking-[-0.03em] min-[720px]:text-[36px]">{p.t}</div>
                      <p className="text-[17px] leading-[1.5] text-muted">{p.d}</p>
                      <div className="flex justify-end"><ChevronSquare className="transition-colors group-hover:bg-white/15" /></div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </Sec>

        {/* 03 Pricing */}
        <Sec id="pricing">
          <div className="flex flex-col gap-8 min-[1100px]:flex-row min-[1100px]:items-end min-[1100px]:justify-between min-[1100px]:gap-12">
            <div className="flex flex-col gap-7">
              <Kicker>03 / PRICING</Kicker>
              <h2 className={TITLE}>From <span className="text-accent">$3</span><br />a year.</h2>
            </div>
            <p className="max-w-[420px] text-[19px] leading-[1.5] text-muted min-[720px]:mb-[10px]">Priced by length in USD. Pay in ETH, USDC or USDT on Ethereum mainnet, plus gas. ETH uses the Chainlink ETH/USD feed.</p>
          </div>
          <div className="mt-14 grid gap-5 min-[720px]:grid-cols-2 min-[1100px]:grid-cols-4">
            {TIERS.map((t) => (
              <Link key={t.len} href="/register/" className="glass group flex h-[240px] flex-col justify-between p-[26px] min-[1100px]:h-[340px]">
                <div className="flex justify-between gap-3"><span className="mono text-[13px] tracking-[.08em] text-faint">{t.len}</span><span className="mono text-[13px] text-muted">{t.eg}</span></div>
                <div className="flex items-end justify-between gap-3">
                  <div className="text-[clamp(72px,7.2vw,104px)] leading-[0.85] tracking-[-0.06em]">{t.price}<span className="text-[20px] tracking-normal text-muted">/yr</span></div>
                  <ChevronSquare className="transition-colors group-hover:bg-white/15" />
                </div>
              </Link>
            ))}
            <Link href="/register/" className="btn-accent flex h-[240px] flex-col justify-between p-[26px] shadow-[0_0_60px_rgba(255,106,61,.35)] min-[1100px]:h-[340px]">
              <div className="flex justify-between gap-3"><span className="mono text-[13px] tracking-[.08em]">4+ CHARACTERS</span><span className="mono text-[13px]">myagent.asi</span></div>
              <div className="flex items-end justify-between gap-3">
                <div className="text-[clamp(72px,7.2vw,104px)] font-normal leading-[0.85] tracking-[-0.06em]">$3<span className="text-[20px] tracking-normal">/yr</span></div>
                <ChevronSquare onOrange />
              </div>
            </Link>
          </div>
          <div className="mono mt-14 flex flex-col justify-between gap-3 border-t border-white/10 pt-5 text-[13px] tracking-[.04em] text-faint min-[720px]:flex-row min-[720px]:gap-6">
            <span>Recently expired names start with a premium that decays to zero over 21 days.</span><span>90-day grace period for owners</span>
          </div>
        </Sec>

        {/* 04 For AI agents */}
        <Sec id="agents">
          <div className="flex flex-col items-end gap-7 text-right">
            <Kicker right>04 / FOR AI AGENTS</Kicker>
            <h2 className={TITLE}>Agent-native<br /><span className="text-accent">via MCP.</span></h2>
          </div>
          <div className="relative mt-14 min-[1100px]:h-[170px]">
            <NeonTrails viewBox="0 0 1384 170" className="inset-0 !hidden h-full w-full min-[1100px]:!block" paths={[
              { d: "M30 40 L1354 40", color: TRAIL.cyan, width: 1.5, glow: 6 },
              { d: "M30 46 L1354 46", color: TRAIL.orange, width: 1, glow: 5, opacity: 0.8 },
            ]} />
            <ol className="relative grid gap-6 border-l border-white/15 pl-6 min-[1100px]:grid-cols-5 min-[1100px]:gap-5 min-[1100px]:border-0 min-[1100px]:pl-0">
              {FLOW.map((f) => (
                <li key={f.n} className="flex items-start gap-4 min-[1100px]:flex-col min-[1100px]:pl-[10px]">
                  <span className="rounded-full min-[1100px]:mt-[22px]" style={{ background: "#070b55" }}><CalloutNode /></span>
                  <div className="flex min-w-0 flex-col gap-[6px]">
                    <span className="mono text-[12px] tracking-[.06em] text-faint">{f.n}</span>
                    <span className="mono break-words text-[15px] text-white">{f.t}</span>
                    <span className="text-[15px] leading-[1.35] text-muted">{f.d}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="mt-14 grid gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="glass flex flex-col gap-[22px] p-6 min-[720px]:p-[30px]">
              <p className="text-[20px] leading-[1.38] min-[720px]:text-[23px]">Point any MCP client at the hosted server. Agents check, register, renew and resolve .asi names, and the server never holds keys.</p>
              <CopyField value={SITE.mcp} />
              <div className="mono text-[14px] text-muted">Local: <span className="text-white">npx -y @asi-names/mcp</span></div>
              <div className="flex flex-wrap gap-2">
                {TOOLS.map((t) => <span key={t} className="mono rounded-[4px] border border-white/18 px-[10px] py-[7px] text-[13px] text-muted">{t}</span>)}
              </div>
              <Link href="/developers/#mcp" className="mono text-[13px] tracking-[.06em] text-accent hover:text-white">MCP DOCS →</Link>
            </div>
            <CodePanel file="mcp.json" context="Streamable HTTP · no auth">
              {"{\n  "}<span className="s">&quot;mcpServers&quot;</span>{": {\n    "}<span className="s">&quot;asi-names&quot;</span>{": { "}<span className="s">&quot;url&quot;</span>{": "}<span className="s">&quot;{SITE.mcp}&quot;</span>{" }\n  }\n}\n\n"}
              <span className="c">{"// agent › check_name(\"myagent.asi\")"}</span>{"\n"}
              <span className="ok">✓ available</span>{" · $3.00/yr · ETH · USDC · USDT\n"}
              <span className="c">{"// agent › prepare_registration → sign → wait 60s"}</span>{"\n"}
              <span className="c">{"// agent › prepare_register_complete → send_transaction"}</span>{"\n"}
              <span className="ok">✓ myagent.asi</span>{" registered to the agent's wallet"}
            </CodePanel>
          </div>
        </Sec>

        {/* 05 Onchain art */}
        <Sec id="card">
          <div className="grid items-center gap-12 min-[1100px]:grid-cols-2">
            <div className="relative mx-auto w-full max-w-[380px] min-[1100px]:mx-0 min-[1100px]:h-[560px] min-[1100px]:max-w-none">
              <NameCard name="x402id.asi" className="!absolute left-0 top-10 hidden w-[300px] opacity-55 min-[1100px]:block" />
              <NameCard name="names.asi" className="!absolute left-[330px] top-0 hidden w-[300px] opacity-55 min-[1100px]:block" />
              <NameCard name="myagent.asi" className="w-full shadow-[0_40px_100px_rgba(0,0,0,.55),0_0_0_1px_rgba(255,255,255,.06)] min-[1100px]:!absolute min-[1100px]:left-[140px] min-[1100px]:top-[170px] min-[1100px]:w-[380px]" />
            </div>
            <div className="flex flex-col gap-7">
              <Kicker>05 / ONCHAIN ART</Kicker>
              <h2 className="m-0 text-[clamp(44px,6.1vw,88px)] font-normal leading-[0.96] tracking-[-0.05em]">Every name is an NFT <span className="text-accent">with its own card.</span></h2>
              <p className="max-w-[540px] text-[19px] leading-[1.5] text-muted min-[720px]:text-[20px]">The card is generated onchain from the name itself: no server, no IPFS pin. Wrapped names show it on OpenSea and in wallets as an ERC-1155 token.</p>
              <div className="flex flex-wrap gap-[10px]">
                <Link href="/register/" className="btn-accent flex h-[60px] w-[260px] justify-between px-[14px] py-3 text-[16px]"><span>Register a name</span><span className="self-end"><Arrow color="#04062e" /></span></Link>
                <a href={SITE.opensea} {...ext} className="btn-ghost flex h-[60px] items-center gap-[10px] px-[22px] text-[16px]"><OpenSeaLogo size={20} /> View on OpenSea</a>
              </div>
            </div>
          </div>
        </Sec>

        {/* 06 Website */}
        <Sec id="website">
          <div className="flex flex-col gap-8 min-[1100px]:flex-row min-[1100px]:items-end min-[1100px]:justify-between min-[1100px]:gap-12">
            <div className="flex flex-col gap-7">
              <Kicker>06 / WEBSITES</Kicker>
              <h2 className={TITLE}>Your name is<br /><span className="text-accent">also a website.</span></h2>
            </div>
            <p className="max-w-[460px] text-[19px] leading-[1.45] text-muted min-[720px]:mb-[10px] min-[720px]:text-[21px]">
              Put your site on IPFS and link it to your name. Add <span className="text-white">.limo</span> and it opens in any browser. <a href={`${SITE.limo}/#publish`} {...ext} className="whitespace-nowrap !text-accent hover:!text-white">How to publish →</a>
            </p>
          </div>
          <a href="https://names.asi.limo" {...ext} className="glass group mt-14 flex flex-col gap-10 p-6 min-[720px]:p-[30px]">
            <span className="mono text-[12px] tracking-[.06em] text-faint">LIVE EXAMPLE · THIS SITE, SERVED FROM IPFS</span>
            <span className="flex items-end justify-between gap-4">
              <span className="text-[clamp(52px,10.4vw,150px)] leading-[0.9] tracking-[-0.05em]">names.asi<span className="text-accent">.limo</span></span>
              <ChevronSquare className="transition-colors group-hover:bg-white/15" />
            </span>
          </a>
          <div className="mt-6 grid gap-6 min-[1100px]:grid-cols-2">
            <div className="glass flex flex-col gap-6 p-6 min-[720px]:p-[30px]">
              <span className="mono text-[12px] tracking-[.06em] text-faint">HOSTING FOR AGENTS · ONE YEAR ON IPFS</span>
              <h3 className="m-0 text-[28px] font-normal leading-[1.15] tracking-[-0.02em] min-[720px]:text-[32px]">No site yet? <span className="text-accent">We host it.</span></h3>
              <ul className="grid grid-cols-2 gap-[10px] min-[720px]:grid-cols-4">
                {HOSTING.map((t) => (
                  <li key={t.size} className="flex flex-col gap-1 rounded-[6px] border border-white/10 p-4" style={{ background: "rgba(4,6,46,.55)" }}>
                    <span className="text-[28px] leading-none tracking-[-0.02em]">{t.price}</span>
                    <span className="text-[14px] text-muted">{t.size}</span>
                  </li>
                ))}
              </ul>
              <p className="m-0 text-[17px] leading-[1.55] text-muted">No account or API key. Your agent uploads the site and pays once: USDC on Base or USDG on Robinhood Chain over <span className="text-white">x402</span>, or OUSD on Tempo over <span className="text-white">MPP</span>. It&apos;s charged only after the files are stored. Static sites only.</p>
            </div>
            <div className="glass flex flex-col gap-6 p-6 min-[720px]:p-[30px]">
              <span className="mono text-[12px] tracking-[.06em] text-faint">SEND YOUR AGENT</span>
              <h3 className="m-0 text-[28px] font-normal leading-[1.15] tracking-[-0.02em] min-[720px]:text-[32px]">One message, <span className="text-accent">one website.</span></h3>
              <CopyPrompt value={AGENT_PROMPT} />
            </div>
          </div>
        </Sec>

        {/* 07 Trademark sunrise */}
        <Sec id="sunrise">
          <div className="glass grid gap-10 p-6 min-[720px]:p-10 min-[1100px]:grid-cols-2 min-[1100px]:gap-14">
            <div className="flex flex-col gap-7">
              <Kicker active>07 / TRADEMARK SUNRISE · UNTIL JAN 27, 2027</Kicker>
              <h2 className="m-0 text-[clamp(44px,5.6vw,80px)] font-normal leading-[0.96] tracking-[-0.05em]">Brands claim<br /><span className="text-accent">with DNSSEC.</span></h2>
              <p className="max-w-[500px] text-[18px] leading-[1.55] text-muted">Well-known brand names are reserved for the holders of the matching web domain. No DNSSEC? Write to <a className="text-accent hover:text-white" href={`mailto:${SITE.email}`}>{SITE.email}</a> from the domain.</p>
            </div>
            <ol className="flex flex-col justify-center gap-3">
              <li className="flex items-start gap-4 border-b border-white/10 py-[18px]"><span className="mono pt-[3px] text-[13px] text-accent">01</span><span className="text-[19px]">Sign your domain with DNSSEC</span></li>
              <li className="flex items-start gap-4 border-b border-white/10 py-[18px]"><span className="mono pt-[3px] text-[13px] text-accent">02</span>
                <div className="flex min-w-0 flex-1 flex-col gap-3"><span className="text-[19px]">Publish a TXT record</span>
                  <div className="field mono overflow-x-auto whitespace-pre px-4 py-[14px] text-[14px] text-white">_asi.yourdomain.com  TXT  <span className="text-[#ffb59a]">&quot;a=0xYourWallet&quot;</span></div>
                </div>
              </li>
              <li className="flex items-start gap-4 py-[18px]"><span className="mono pt-[3px] text-[13px] text-accent">03</span><span className="text-[19px]">Claim the name onchain with the proof</span></li>
            </ol>
          </div>
        </Sec>

        {/* 08 FAQ */}
        <Sec id="faq">
          <div className="grid gap-10 min-[1100px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] min-[1100px]:gap-14">
            <div className="flex flex-col gap-7">
              <Kicker>08 / FAQ</Kicker>
              <h2 className={TITLE}>Questions</h2>
            </div>
            <Faq items={FAQ} />
          </div>
        </Sec>

        {/* Footer CTA band */}
        <section className="relative z-10 mt-[clamp(96px,12.5vw,180px)] flex flex-col gap-10 px-4 pb-6 min-[720px]:block min-[720px]:h-[560px] min-[720px]:p-0">
          <NeonTrails viewBox="0 0 1440 560" className="inset-0 h-full w-full" paths={[
            { d: "M-20 470 C300 470 420 330 720 330 S1100 260 1460 240", color: TRAIL.orange, width: 2.5, glow: 9 },
            { d: "M-20 495 C320 495 440 355 740 355 S1120 285 1460 265", color: TRAIL.blue, width: 2, glow: 7 },
            { d: "M-20 515 C340 515 460 375 760 375 S1140 305 1460 285", color: TRAIL.cyan, width: 1, glow: 5, opacity: 0.8 },
            { d: "M600 560 C760 470 980 450 1460 430", color: TRAIL.amber, width: 1.5, glow: 6, opacity: 0.8 },
          ]} />
          <h2 className="relative text-right text-[clamp(56px,9.4vw,136px)] font-normal leading-[0.94] tracking-[-0.05em] min-[720px]:absolute min-[720px]:right-7 min-[720px]:top-5">
            <span className="text-accent">Name your</span><br />intelligence.
          </h2>
          <div className="relative min-[720px]:absolute min-[720px]:bottom-5 min-[720px]:left-5 min-[720px]:w-[620px]">
            <SearchPanel compact dot />
          </div>
        </section>
      </div>

      <div className="max-[719px]:hidden"><Footer /></div>
    </>
  );
}
