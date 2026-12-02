import type { Metadata } from "next";
import { PageShell } from "@/components/PageShell";
import { Arrow, Chip, CodePanel, Kicker } from "@/components/Polish";
import { CopyButton, NodeRail } from "./DevClient";
import { GitHubLogo } from "@/components/Logo";

const SDK_VERSION = "0.1.3";
const MCP_VERSION = "0.1.2";
import { ASI_CONTRACTS } from "@asi-names/sdk";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Developers: SDK & MCP", description: "Resolve and register .asi names from apps and AI agents: @asi-names/sdk, the MCP server, and the contracts." };

const CONTRACTS: [string, string, string][] = [
  ["UniversalResolver", ASI_CONTRACTS.universalResolver, "resolve(name, data) / reverse(addr, coinType). Use this to resolve."],
  ["ASIRegistrarController", ASI_CONTRACTS.controller, "Commit/reveal registrar. ETH, USDC, USDT. ENS-compatible ETH ABI."],
  ["ASIWrappedRegistrar", ASI_CONTRACTS.wrappedRegistrar, "Register + wrap in one step; renew through the NameWrapper."],
  ["PublicResolver", ASI_CONTRACTS.publicResolver, "addr (ENSIP-11, default-EVM fallback), text, contenthash."],
  ["NameWrapper", ASI_CONTRACTS.nameWrapper, "ERC-1155 names with onchain card art."],
  ["BaseRegistrar", ASI_CONTRACTS.baseRegistrar, "ERC-721 registration record for second-level names."],
  ["ENSRegistry", ASI_CONTRACTS.registry, "The .asi root registry."],
  ["DefaultReverseRegistrar", ASI_CONTRACTS.defaultReverseRegistrar, "Primary name on every EVM chain (default.reverse)."],
  ["ReverseRegistrar", ASI_CONTRACTS.reverseRegistrar, "addr.reverse (Ethereum)."],
  ["ASIPriceOracle", ASI_CONTRACTS.priceOracle, "USD tiers, Chainlink ETH/USD, expiry premium."],
  ["ASIDNSClaim", ASI_CONTRACTS.dnsClaim, "Trademark sunrise: DNSSEC TXT claims."],
  ["ASIMetadataService", ASI_CONTRACTS.metadataService, "Onchain JSON + SVG card for wrapped names."],
];

const TOOLS: [string, string, "READ" | "WRITE" | "RELAY"][] = [
  ["check_name", "Available, reserved or taken; price in ETH, USDC and USDT.", "READ"],
  ["prepare_registration", "Step 1: balance + ERC-1155 checks, commit tx and secret.", "WRITE"],
  ["prepare_register_complete", "Step 2, ~60s later: verifies commit age; approve (stablecoins) + register.", "WRITE"],
  ["prepare_renew", "Renew any name through the NameWrapper (keeps expiry in sync).", "WRITE"],
  ["prepare_set_records", "Addresses, texts, IPFS site. Controller only.", "WRITE"],
  ["prepare_set_primary_name", "Primary on every EVM chain; adds the address step if needed.", "WRITE"],
  ["resolve", "Addresses per chain, untrusted text records, owner, expiry.", "READ"],
  ["reverse_lookup", "Verified primary name of an address on a chain.", "READ"],
  ["list_names", "Names a wallet holds, owners checked onchain.", "READ"],
  ["prepare_wrap", "Wraps an unwrapped name so its card shows on OpenSea.", "WRITE"],
  ["verify_agent", "ENSIP-25: does the name attest this ERC-8004 agent?", "READ"],
  ["send_transaction", "Broadcasts a signed step to .asi contracts only.", "RELAY"],
];

const H2 = "m-0 text-[clamp(36px,3.9vw,56px)] font-normal leading-[1.02] tracking-[-0.04em]";
const P = "max-w-[760px] text-[18px] leading-[1.55] text-muted";
const SAFE = "0x589198Af132Aa196866478677535EE2F343a945C";

function H({ children, meta }: { children: React.ReactNode; meta: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2"><h2 className={H2}>{children}</h2><span className="mono text-[13px] text-faint">{meta}</span></div>;
}

export default function Page() {
  return (
    <PageShell wide>
      <div className="flex justify-end">
        <div className="flex flex-col items-end gap-7 text-right">
          <Kicker right>DEVELOPERS · SDK &amp; MCP</Kicker>
          <h1 className="m-0 text-[clamp(60px,9.4vw,136px)] font-normal leading-[0.94] tracking-[-0.05em]">Build with<br /><span className="text-accent">.asi</span></h1>
        </div>
      </div>

      <div className="mt-16 grid grid-cols-1 gap-14 min-[1100px]:grid-cols-[240px_minmax(0,1fr)]">
        <div className="relative"><NodeRail /></div>
        <div className="flex min-w-0 flex-col gap-[72px]">
          <section id="sdk" className="flex scroll-mt-24 flex-col gap-[22px]">
            <H meta={`@asi-names/sdk@${SDK_VERSION}`}>SDK</H>
            <p className={P}>Every lookup is a direct onchain call to the UniversalResolver. Unset records return <span className="mono text-white">null</span>; RPC failures throw, so throttling never reads as &ldquo;no record&rdquo;. Other suffixes like <span className="mono text-white">vitalik.eth</span> are refused, never rewritten.</p>
            <CodePanel file="npm i @asi-names/sdk viem" context={<CopyButton text="npm i @asi-names/sdk viem" />}>
              <span className="k">import</span> {"{ createAsiClient, registerName }"} <span className="k">from</span> <span className="s">&quot;@asi-names/sdk&quot;</span>;{"\n"}
              <span className="k">const</span> asi = <span className="f">createAsiClient</span>({"{ rpcUrl: process.env.MAINNET_RPC }"});{"\n\n"}
              <span className="k">await</span> asi.<span className="f">getAddress</span>(<span className="s">&quot;myagent.asi&quot;</span>, {"{ chainId: "}<span className="n">8453</span>{" });  "}<span className="c">{"// any EVM chain"}</span>{"\n"}
              <span className="k">await</span> asi.<span className="f">getText</span>(<span className="s">&quot;myagent.asi&quot;</span>, <span className="s">&quot;url&quot;</span>);{"\n"}
              <span className="k">await</span> asi.<span className="f">getContenthash</span>(<span className="s">&quot;myagent.asi&quot;</span>);                 <span className="c">{"// ipfs://bafy…"}</span>{"\n"}
              <span className="k">await</span> asi.<span className="f">getName</span>(<span className="s">&quot;0x…&quot;</span>, {"{ chainId: "}<span className="n">42161</span>{" });            "}<span className="c">{"// verified primary name"}</span>{"\n\n"}
              <span className="c">{"// commit → ~60s → register, receipts checked"}</span>{"\n"}
              <span className="k">await</span> <span className="f">registerName</span>(asi, walletClient, {"{ name: "}<span className="s">&quot;myagent&quot;</span>, years: <span className="n">1</span>, token: <span className="s">&quot;USDC&quot;</span>,{"\n"}
              {"  records: { address: "}<span className="s">&quot;0x…&quot;</span>{", texts: { url: "}<span className="s">&quot;https://…&quot;</span>{" } } });"}
            </CodePanel>
          </section>

          <section id="mcp" className="flex scroll-mt-24 flex-col gap-[22px]">
            <H meta={`@asi-names/mcp@${MCP_VERSION}`}>MCP server <span className="text-accent">for AI agents</span></H>
            <p className={P}>Hosted at <span className="mono text-white">{SITE.mcp}</span> (Streamable HTTP, no auth) or local over stdio. It holds no keys: every write comes back as steps, each with a complete <span className="mono text-white">transaction</span> (nonce, gas, fees, chainId 1) for the agent&rsquo;s wallet to sign. With PayBox: pass it to <span className="mono text-white">request_wallet_sign</span> unchanged, then broadcast with <span className="mono text-white">send_transaction</span>.</p>
            <CodePanel file="mcp.json" context="hosted · or local over stdio">
              <span className="c">{"// hosted"}</span>{"\n{ "}<span className="s">&quot;mcpServers&quot;</span>{": { "}<span className="s">&quot;asi-names&quot;</span>{": { "}<span className="s">&quot;url&quot;</span>{": "}<span className="s">&quot;{SITE.mcp}&quot;</span>{" } } }\n\n"}
              <span className="c">{"// local"}</span>{"\n{ "}<span className="s">&quot;mcpServers&quot;</span>{": { "}<span className="s">&quot;asi-names&quot;</span>{": { "}<span className="s">&quot;command&quot;</span>{": "}<span className="s">&quot;npx&quot;</span>{", "}<span className="s">&quot;args&quot;</span>{": ["}<span className="s">&quot;-y&quot;</span>{", "}<span className="s">&quot;@asi-names/mcp&quot;</span>{"],\n  "}<span className="s">&quot;env&quot;</span>{": { "}<span className="s">&quot;RPC_URL&quot;</span>{": "}<span className="s">&quot;https://eth-mainnet.g.alchemy.com/v2/&lt;key&gt;&quot;</span>{" } } } }"}
            </CodePanel>
            <div className="grid grid-cols-1 gap-[10px] min-[720px]:grid-cols-2">
              {TOOLS.map(([t, d, k]) => (
                <div key={t} className="glass flex items-start justify-between gap-4 px-[22px] py-5">
                  <div className="flex min-w-0 flex-col gap-2"><span className="mono break-words text-[14px] text-accent">{t}</span><span className="text-[15px] leading-[1.45] text-muted">{d}</span></div>
                  <span className="mono shrink-0 rounded-[4px] border border-white/18 px-[7px] py-1 text-[11px] tracking-[.06em] text-faint">{k}</span>
                </div>
              ))}
            </div>
          </section>

          <section id="agents" className="flex scroll-mt-24 flex-col gap-[22px]">
            <H meta="ENSIP-25 (draft) · ERC-8004">AI agents · <span className="text-accent">registry link</span></H>
            <p className={P}>A .asi name can attest that it is a given agent in an onchain agent registry such as ERC-8004. The attestation is one text record, <span className="mono text-white">agent-registration[&lt;registry&gt;][&lt;agentId&gt;]</span>, with the registry written as an ERC-7930 interoperable address. Any non-empty value counts (<span className="mono text-white">&quot;1&quot;</span> is recommended). It needs no contract changes: the PublicResolver stores it like any other text. Over MCP, set it with <span className="mono text-white">prepare_set_records</span> (<span className="mono text-white">agent_registrations</span>) and check it with <span className="mono text-white">verify_agent</span>.</p>
            <CodePanel file="@asi-names/sdk ≥ 0.1.3" context="ENSIP-25">
              <span className="k">import</span> {"{ agentRegistrationKey, agentRegistrationTexts }"} <span className="k">from</span> <span className="s">&quot;@asi-names/sdk&quot;</span>;{"\n\n"}
              <span className="f">agentRegistrationKey</span>({"{ agentId: "}<span className="n">167</span>{" });  "}<span className="c">{"// ERC-8004 identity registry on Ethereum by default"}</span>{"\n"}
              <span className="c">{"// \"agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]\""}</span>{"\n\n"}
              <span className="c">{"// attest (value \"1\"), or withdraw with remove: true"}</span>{"\n"}
              asi.<span className="f">prepareSetRecords</span>(<span className="s">&quot;myagent.asi&quot;</span>, {"{ texts: "}<span className="f">agentRegistrationTexts</span>({"[{ agentId: "}<span className="n">167</span>{" }]) });"}{"\n\n"}
              <span className="k">await</span> asi.<span className="f">verifyAgentRegistration</span>(<span className="s">&quot;myagent.asi&quot;</span>, {"{ agentId: "}<span className="n">167</span>{" });"}{"\n"}
              <span className="c">{"// { verified: true, value: \"1\", owner: \"0x…\", … }"}</span>
            </CodePanel>
            <p className={P}>This checks the name&rsquo;s side only: take the agent id and the claimed name from the registry entry itself. The record is not cleared when a name changes hands, so the current <span className="mono text-white">owner</span> is returned for you to check. ENS-only tools such as 8004scan don&rsquo;t resolve .asi yet, so they won&rsquo;t see the record. The spec is a draft and may change.</p>
          </section>

          <section id="resolve" className="flex scroll-mt-24 flex-col gap-[22px]">
            <H meta="ENSIP-11 · ENSIP-19">Resolving <span className="text-accent">without the SDK</span></H>
            <p className={P}>Call the UniversalResolver on Ethereum mainnet with the DNS-encoded name and the resolver calldata. For an EVM chain, ask for coin type <span className="mono text-white">0x80000000 | chainId</span> (ENSIP-11); the PublicResolver falls back to the default EVM record (ENSIP-19). Primary names: <span className="mono text-white">reverse(addressBytes, coinType)</span>, which verifies the forward record.</p>
            <CodePanel file="UniversalResolver" context={ASI_CONTRACTS.universalResolver}>
              <span className="f">resolve</span>(<span className="f">dnsEncode</span>(<span className="s">&quot;myagent.asi&quot;</span>), <span className="f">addr</span>(<span className="f">namehash</span>(<span className="s">&quot;myagent.asi&quot;</span>), <span className="n">0x80002105</span>))  <span className="c">{"// Base"}</span>{"\n"}
              <span className="f">reverse</span>(0xYourAddress, <span className="n">0x8000a4b1</span>)                                              <span className="c">{"// Arbitrum"}</span>
            </CodePanel>
          </section>

          <section id="contracts" className="flex scroll-mt-24 flex-col gap-[22px]">
            <H meta="ENS v1.7.0 fork · MIT">Contracts · <span className="text-accent">Ethereum mainnet</span></H>
            <div className="flex flex-wrap gap-[10px]">
              <Chip variant="ok">ALL VERIFIED ON ETHERSCAN</Chip>
              <a href={`https://app.safe.global/home?safe=eth:${SAFE}`} target="_blank" rel="noopener noreferrer"><Chip>OWNER · 2-OF-3 SAFE {SAFE.slice(0, 6)}…{SAFE.slice(-4)}</Chip></a>
              <Chip>.ASI LOCKED IN ROOT</Chip>
              <a href={SITE.github} target="_blank" rel="noopener noreferrer"><Chip><span className="flex items-center gap-2"><GitHubLogo size={14} /> SOURCE ON GITHUB</span></Chip></a>
              <a href={`${SITE.github}/security/policy`} target="_blank" rel="noopener noreferrer"><Chip><span className="flex items-center gap-2"><GitHubLogo size={14} /> SECURITY POLICY</span></Chip></a>
            </div>
            <ul className="rounded-[6px] border border-white/10 px-[22px]" style={{ background: "rgba(4,6,46,.55)" }}>
              {CONTRACTS.map(([n, a, d], i) => (
                <li key={n} className={`grid items-center gap-x-5 gap-y-1 py-4 min-[1300px]:grid-cols-[220px_400px_minmax(0,1fr)_36px] ${i < CONTRACTS.length - 1 ? "border-b border-white/8" : ""}`}>
                  <span className="text-[17px]">{n}</span>
                  <a className="mono break-all text-[13px] text-accent hover:text-white" href={`https://etherscan.io/address/${a}`} target="_blank" rel="noopener noreferrer">{a}</a>
                  <span className="text-[14px] leading-[1.4] text-muted">{d}</span>
                  <a href={`https://etherscan.io/address/${a}#code`} target="_blank" rel="noopener noreferrer" aria-label={`${n} on Etherscan`} className="hidden h-8 w-8 items-center justify-center rounded-[4px] bg-white/8 hover:bg-white/15 min-[1300px]:flex"><Arrow /></a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
