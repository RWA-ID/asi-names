import { http, fallback } from "wagmi";
import { mainnet } from "@reown/appkit/networks";
import type { AppKitNetwork } from "@reown/appkit/networks";
import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { safe } from "wagmi/connectors";

/** Browser RPC: an optional public Alchemy key (domain-allowlisted), always backed by publicnode. */
const ALCHEMY_KEY = process.env.NEXT_PUBLIC_ALCHEMY_KEY;
export const PUBLIC_RPC = "https://ethereum-rpc.publicnode.com";
/** NEXT_PUBLIC_RPC_URL: a local mainnet fork, for testing only. */
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ? process.env.NEXT_PUBLIC_RPC_URL : ALCHEMY_KEY ? `https://eth-mainnet.g.alchemy.com/v2/${ALCHEMY_KEY}` : PUBLIC_RPC;

/** Canonical Reown project (one project across every dapp). */
export const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID ?? "43bdd1b8c477ac4d4a4264a14a8472f8";

export const networks: [AppKitNetwork, ...AppKitNetwork[]] = [mainnet];

/**
 * Opened as a Safe App (Safe Apps SDK over postMessage) inside a Safe wallet's frame: Safe{Wallet},
 * Instant Wallet, or any other host. No parent-origin allowlist: hosts run on their own domains and
 * on localhost in their tests, and a parent can only claim to be a wallet. Every transaction still
 * goes back to it to sign and pay for.
 */
export const wagmiAdapter = new WagmiAdapter({
  projectId,
  networks,
  connectors: [safe()],
  transports: { [mainnet.id]: ALCHEMY_KEY ? fallback([http(RPC_URL), http(PUBLIC_RPC)]) : http(PUBLIC_RPC) },
  // true on a static export: defers stored connection state past hydration (avoids React #418).
  ssr: true,
});

export const config = wagmiAdapter.wagmiConfig;

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
