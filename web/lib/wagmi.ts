import { http, fallback } from "wagmi";
import { mainnet } from "@reown/appkit/networks";
import type { AppKitNetwork } from "@reown/appkit/networks";
import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";

/** Browser RPC: an optional public Alchemy key (domain-allowlisted), always backed by publicnode. */
const ALCHEMY_KEY = process.env.NEXT_PUBLIC_ALCHEMY_KEY;
export const PUBLIC_RPC = "https://ethereum-rpc.publicnode.com";
export const RPC_URL = ALCHEMY_KEY ? `https://eth-mainnet.g.alchemy.com/v2/${ALCHEMY_KEY}` : PUBLIC_RPC;

/** Canonical Reown project (one project across every dapp). */
export const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID ?? "43bdd1b8c477ac4d4a4264a14a8472f8";

export const networks: [AppKitNetwork, ...AppKitNetwork[]] = [mainnet];

export const wagmiAdapter = new WagmiAdapter({
  projectId,
  networks,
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
