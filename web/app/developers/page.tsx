import type { Metadata } from "next";
import { PageShell } from "@/components/PageShell";
import { Code } from "@/components/Section";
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

export default function Page() {
  return (
    <PageShell kicker="DEVELOPERS" title={<>Build with <span className="text-accent">.asi</span></>}>
      <div className="space-y-16">
        <section id="sdk" className="scroll-mt-24 space-y-5">
          <h2 className="text-[34px] tracking-[-0.03em]">SDK</h2>
          <p className="max-w-[760px] text-[18px] leading-relaxed text-muted">Every lookup is a direct onchain call to the UniversalResolver. Unset records return <span className="mono">null</span>; RPC failures throw, so throttling never reads as &ldquo;no record&rdquo;. Names with another suffix (<span className="mono">vitalik.eth</span>) are refused, never rewritten.</p>
          <Code>{`npm i @asi-names/sdk viem

import { createAsiClient, registerName } from "@asi-names/sdk";
const asi = createAsiClient({ rpcUrl: process.env.MAINNET_RPC });

await asi.getAddress("myagent.asi", { chainId: 8453 });  // any EVM chain
await asi.getText("myagent.asi", "url");
await asi.getContenthash("myagent.asi");                 // ipfs://bafy…
await asi.getName("0x…", { chainId: 42161 });            // verified primary name

// register with a viem WalletClient (commit -> ~60s -> register, receipts checked)
await registerName(asi, walletClient, { name: "myagent", years: 1, token: "USDC",
  records: { address: "0x…", texts: { url: "https://…" } } });`}</Code>
        </section>

        <section id="mcp" className="scroll-mt-24 space-y-5">
          <h2 className="text-[34px] tracking-[-0.03em]">MCP server for AI agents</h2>
          <p className="max-w-[760px] text-[18px] leading-relaxed text-muted">Hosted at <span className="mono text-white">{SITE.mcp}</span> (Streamable HTTP, no auth) or local over stdio. It holds no keys: every write comes back as steps, each with a complete <span className="mono">transaction</span> (nonce, gas, fees, chainId 1) for the agent&rsquo;s wallet to sign. With PayBox: pass it to <span className="mono">request_wallet_sign</span> unchanged, then broadcast with <span className="mono">send_transaction</span>.</p>
          <Code>{`// hosted
{ "mcpServers": { "asi-names": { "url": "${SITE.mcp}" } } }

// local
{ "mcpServers": { "asi-names": { "command": "npx", "args": ["-y", "@asi-names/mcp"],
  "env": { "RPC_URL": "https://eth-mainnet.g.alchemy.com/v2/<key>" } } } }`}</Code>
          <div className="grid gap-3 md:grid-cols-2">
            {[
              ["check_name", "Available, reserved or taken; price in ETH/USDC/USDT."],
              ["prepare_registration", "Step 1: balance + ERC-1155 checks, commit tx, secret."],
              ["prepare_register_complete", "Step 2: verifies commit age; approve (stablecoins) + register."],
              ["prepare_renew", "Renew any name via the NameWrapper (keeps expiry in sync)."],
              ["prepare_set_records", "Addresses, texts, IPFS site; controller only."],
              ["prepare_set_primary_name", "Primary on every EVM chain; adds the address step if needed."],
              ["resolve / reverse_lookup", "Addresses per chain, records (untrusted), owner, expiry; primary names."],
              ["list_names / send_transaction", "Names a wallet holds; allowlisted broadcast of signed steps."],
            ].map(([t, d]) => <div key={t} className="glass p-4"><div className="mono text-[14px] text-accent">{t}</div><div className="mt-1 text-[15px] text-muted">{d}</div></div>)}
          </div>
        </section>

        <section id="resolve" className="scroll-mt-24 space-y-5">
          <h2 className="text-[34px] tracking-[-0.03em]">Resolving without the SDK</h2>
          <p className="max-w-[760px] text-[18px] leading-relaxed text-muted">Call the UniversalResolver on Ethereum mainnet with the DNS-encoded name and the resolver calldata. For an EVM chain, ask for coin type <span className="mono">0x80000000 | chainId</span> (ENSIP-11); the PublicResolver falls back to the default EVM record (ENSIP-19). Primary names: <span className="mono">reverse(addressBytes, coinType)</span>, which verifies the forward record.</p>
          <Code>{`UniversalResolver ${ASI_CONTRACTS.universalResolver}

resolve(dnsEncode("myagent.asi"), addr(namehash("myagent.asi"), 0x80002105))  // Base
reverse(0xYourAddress, 0x8000a4b1)                                              // Arbitrum`}</Code>
        </section>

        <section id="contracts" className="scroll-mt-24 space-y-5">
          <h2 className="text-[34px] tracking-[-0.03em]">Contracts · Ethereum mainnet</h2>
          <p className="max-w-[760px] text-[18px] leading-relaxed text-muted">All verified on Etherscan and owned by a 2-of-3 Safe; .asi is locked to its registrar in the root. Source: <a className="text-accent underline" href={SITE.github}>RWA-ID/asi-names</a> (ENS v1.7.0 fork, MIT).</p>
          <ul className="divide-y divide-white/10 border-y border-white/10">
            {CONTRACTS.map(([n, a, d]) => (
              <li key={n} className="grid gap-1 py-4 md:grid-cols-[260px_1fr]">
                <div className="text-[17px]">{n}</div>
                <div><a className="mono break-all text-[13px] text-accent underline" href={`https://etherscan.io/address/${a}`} target="_blank" rel="noopener noreferrer">{a}</a><div className="mt-1 text-[14px] text-muted">{d}</div></div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </PageShell>
  );
}
