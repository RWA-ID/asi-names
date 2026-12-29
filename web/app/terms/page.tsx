import type { Metadata } from "next";
import Link from "next/link";
import { Legal } from "@/components/Legal";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Terms & Conditions", description: "The terms for using ASI Names, the .asi interface, MCP server and SDK." };

export default function Page() {
  return (
    <Legal title="Terms & Conditions" updated="28 December 2026">
      <p>These terms govern your use of asinames.xyz, its IPFS mirror, the MCP server at mcp.asinames.xyz and the <code>@asi-names</code> software packages (the &ldquo;Service&rdquo;), provided by {SITE.company}, which operates ASI Names (&ldquo;we&rdquo;). By using the Service you agree to these terms and to the <Link href="/privacy/">Privacy Policy</Link> and <Link href="/disclaimer/">Disclaimer</Link>. If you do not agree, do not use the Service.</p>

      <h2>1. What the Service is</h2>
      <p>The .asi naming system is a set of smart contracts on Ethereum mainnet. The Service is software that helps you read those contracts and prepare transactions for them. Every transaction is signed by you, with your own wallet. We never hold your private keys or funds and cannot sign, reverse or cancel transactions on your behalf. You can use the contracts directly without the Service.</p>

      <h2>2. Eligibility</h2>
      <p>You must be at least 18 years old and legally able to enter into these terms. You may not use the Service if you are subject to sanctions or located in a jurisdiction where its use is prohibited.</p>

      <h2>3. What a .asi name is</h2>
      <ul>
        <li>A .asi name is a record in the .asi smart contracts that you control with your wallet for the period you pay for. It is <b>not</b> a DNS domain, a trademark or any other legal right, and it does not give you rights against anyone else who uses the same word.</li>
        <li>Names are registered for a period of time. If you do not renew, the name expires, enters a 90-day grace period in which only you can renew it, and is then released to anyone, first at a premium that decays over 21 days.</li>
        <li>Names registered through the Service are minted &ldquo;wrapped&rdquo; as ERC-1155 tokens; names delivered through the trademark claim arrive unwrapped and can be wrapped at any time. The operators cannot transfer, cancel or take back a name you hold.</li>
      </ul>

      <h2>4. Fees</h2>
      <ul>
        <li>Prices are set in US dollars per year and depend on the length of the name. You can pay in ETH (converted with the Chainlink ETH/USD price feed), USDC or USDT. You also pay Ethereum network fees (gas), which go to the network, not to us.</li>
        <li><b>All payments are final and non-refundable</b>, including if you register the wrong name, lose access to your wallet, or a name is challenged by a trademark holder.</li>
        <li>The operators may change prices for future registrations and renewals. Changes never affect time you have already paid for.</li>
      </ul>

      <h2>5. Reserved names, the trademark sunrise and auctions</h2>
      <p>Until {SITE.sunriseEnd}, certain names matching well-known brands are reserved for the holders of the matching internet domains, who may claim them with a DNSSEC proof or through a manual review by the operators. Reservation does not imply any affiliation with or endorsement by the brand.</p>
      <p>The operators also hold other names. Some could be confused with other naming systems or internet infrastructure (for example &ldquo;eth&rdquo;, &ldquo;com&rdquo; or &ldquo;www&rdquo;) and are held to protect users from impersonation. Others are common words (for example &ldquo;agent&rdquo;, &ldquo;wallet&rdquo; or &ldquo;pay&rdquo;). The operators may keep, use, assign or sell the names they hold, including at a public auction.</p>
      <p>If you bid in an auction we run:</p>
      <ul>
        <li>your bid is binding and cannot be withdrawn. The auction contract returns it only if someone outbids you;</li>
        <li>the highest bid when the auction closes wins, and the sale is final. A late bid can extend the closing time, as described on the <Link href="/auction/">auction page</Link>;</li>
        <li>you must use a wallet that can receive the name, and you pay gas for each transaction;</li>
        <li>you receive the name for the period shown on the auction page, and renew it afterwards at the normal price. You do not receive a trademark, a share in the project or a right to its revenue; and</li>
        <li>owning a name made of a common word does not make you an official or endorsed provider of anything. Section 6 applies to how you use it.</li>
      </ul>

      <h2>6. Acceptable use</h2>
      <p>You agree not to use a .asi name or the Service to:</p>
      <ul>
        <li>impersonate any person, brand or organization, or mislead people about who controls a wallet or website;</li>
        <li>infringe trademarks, copyright or other rights, or cybersquat in bad faith;</li>
        <li>phish, scam, distribute malware, or facilitate fraud, money laundering, sanctions evasion or any other illegal activity;</li>
        <li>publish illegal content in records or linked websites; or</li>
        <li>attack, overload or abuse the Service, the MCP server or the RPC infrastructure.</li>
      </ul>
      <p>Because names are onchain, we cannot remove them. We may, however, stop displaying a name, its records or its website in our interfaces, and decline to serve requests related to it, if we believe it violates these terms.</p>

      <h2>7. Your responsibilities</h2>
      <p>You are solely responsible for your wallet, keys and seed phrase; for checking every transaction before you sign it; for the records you publish; for renewing your names; and for any taxes. AI agents acting for you act on your responsibility.</p>

      <h2>8. Third-party services</h2>
      <p>The Service relies on third parties we do not control, including Ethereum itself, wallets, RPC providers, Reown/WalletConnect, Chainlink, Cloudflare, IPFS and marketplaces such as OpenSea. Their availability and behavior are not our responsibility.</p>

      <h2>9. No warranties</h2>
      <p>The Service and the smart contracts are provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any kind, express or implied, including fitness for a particular purpose, non-infringement, or that the Service will be uninterrupted, secure or error-free. Smart contracts may contain bugs. See the <Link href="/disclaimer/">Disclaimer</Link>.</p>

      <h2>10. Limitation of liability</h2>
      <p>To the fullest extent permitted by law, the operators and contributors are not liable for any indirect, incidental, special, consequential or punitive damages, or for any loss of funds, names, data, profits or goodwill, arising from your use of the Service or the smart contracts. Our total liability for any claim is limited to the fees you paid for the name concerned in the twelve months before the claim.</p>

      <h2>11. Indemnity</h2>
      <p>You agree to indemnify the operators against claims arising from your names, your records, your websites or your breach of these terms.</p>

      <h2>12. Changes and termination</h2>
      <p>We may change these terms or stop operating the Service at any time. Changes apply from the date shown at the top. Your names remain onchain and usable through the contracts directly even if the Service stops.</p>

      <h2>13. Governing law</h2>
      <p>These terms are governed by the laws of the jurisdiction in which the operators are established, without regard to conflict-of-law rules. Nothing in these terms limits rights you have under mandatory consumer protection law.</p>

      <h2>14. Contact</h2>
      <p>{SITE.email} · @{SITE.x} on X.</p>
    </Legal>
  );
}
