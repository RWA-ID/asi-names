import type { Metadata } from "next";
import { Legal } from "@/components/Legal";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "Privacy Policy", description: "What ASI Names collects (very little), who else sees your requests, and your choices." };

export default function Page() {
  return (
    <Legal title="Privacy Policy">
      <p>This policy explains what information is handled when you use asinames.xyz, its IPFS mirror, the ASI Names MCP server at mcp.asinames.xyz and the <code>@asi-names</code> software packages (together, the &ldquo;Service&rdquo;), operated by {SITE.company} (&ldquo;we&rdquo;). Questions: <a href={`mailto:${SITE.email}`}>{SITE.email}</a>.</p>

      <h2>The short version</h2>
      <ul>
        <li>There are no accounts, no passwords and no sign-up.</li>
        <li>We do not use analytics, advertising or tracking cookies.</li>
        <li>We never hold your private keys or your funds.</li>
        <li>Anything you do onchain is public and permanent. That is how Ethereum works, and nobody can delete it.</li>
      </ul>

      <h2>Information on the blockchain</h2>
      <p>When you register, renew or manage a .asi name, your wallet address, the name, its records (addresses, text records, website hash), payment amounts and timestamps are written to Ethereum mainnet. This data is public, can be read by anyone and cannot be changed or erased by us or anyone else. Do not put personal information into records you do not want to be public forever.</p>

      <h2>Information stored on your device</h2>
      <ul>
        <li><b>Pending registration.</b> Between the two registration transactions, the site saves the commitment secret and your choices in your browser&rsquo;s local storage so that you can resume. It is removed after a successful registration. It never leaves your device.</li>
        <li><b>Wallet connection.</b> The wallet connector (Reown AppKit / WalletConnect) stores session data in your browser so that you stay connected.</li>
      </ul>

      <h2>Third parties that process your requests</h2>
      <p>To read the blockchain and connect your wallet, your browser (or the MCP server, for agent requests) talks to these services, which receive your IP address and the requests you make, under their own privacy policies:</p>
      <ul>
        <li><b>Cloudflare</b> hosts the website, the MCP server and our email routing, and may keep standard access logs.</li>
        <li><b>Ethereum RPC providers</b> (such as Alchemy, Tenderly, dRPC, PublicNode and MEV Blocker) answer blockchain reads and broadcast transactions.</li>
        <li><b>Reown / WalletConnect</b> relays messages between this site and your wallet when you connect.</li>
        <li><b>Your wallet</b> (for example MetaMask, Trust Wallet or a Safe) and any marketplace you visit (such as OpenSea).</li>
        <li><b>IPFS gateways</b>, if you open the IPFS mirror or an IPFS website linked from a name.</li>
      </ul>
      <p>Fonts are served from our own domain, not from Google.</p>

      <h2>Email</h2>
      <p>If you write to {SITE.email}, we receive your email address and message and use them only to answer you, handle trademark claims and keep the Service safe. We keep them as long as needed for that purpose.</p>

      <h2>What we do not do</h2>
      <p>We do not sell personal information, build profiles, or link your wallet address to your identity. We cannot see the contents of your wallet beyond what is public onchain.</p>

      <h2>Your rights</h2>
      <p>Depending on where you live, you may have rights to access, correct or delete personal information we hold, or to object to its use. We hold almost none offchain (essentially only email correspondence). Write to {SITE.email} to exercise these rights. We cannot alter or delete blockchain data.</p>

      <h2>Children</h2>
      <p>The Service is not directed at anyone under 18, and we do not knowingly collect information from children.</p>

      <h2>Changes</h2>
      <p>We may update this policy. The date at the top shows the latest version. Material changes will be announced on the site or on X (@{SITE.x}).</p>
    </Legal>
  );
}
