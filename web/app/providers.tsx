"use client";

import { useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { disconnect } from "wagmi/actions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createAppKit } from "@reown/appkit/react";
import { mainnet } from "@reown/appkit/networks";
import { config, networks, projectId, wagmiAdapter } from "@/lib/wagmi";
import { SITE } from "@/lib/site";

const modal = createAppKit({
  adapters: [wagmiAdapter],
  networks,
  defaultNetwork: mainnet,
  projectId,
  metadata: {
    name: SITE.name,
    description: SITE.description,
    url: SITE.url,
    // Square PNG: wallets draw this small beside "sign this"; SVG often renders blank.
    icons: [`${SITE.url}/icon-512.png`],
  },
  themeMode: "dark",
  themeVariables: { "--w3m-accent": "#ff6a3d", "--w3m-border-radius-master": "2px" },
  features: { analytics: false },
});

/**
 * AppKit's Disconnect fails ("Failed to disconnect") when the wallet side can't be reached: a
 * WalletConnect session the phone already dropped, or wagmi still stuck reconnecting (Rabby, see
 * lib/wallet.ts). The user asked to disconnect, so finish it locally: drop wagmi's connections,
 * clear the stored WalletConnect / AppKit / wagmi session, reload.
 */
const SESSION_KEYS = /^(wagmi|wc@2|@appkit|@w3m|W3M|WALLETCONNECT|WCM)/i;
if (typeof window !== "undefined") {
  modal.subscribeEvents(async (e) => {
    if (e.data.event !== "DISCONNECT_ERROR") return;
    await Promise.allSettled(config.connectors.map((c) => disconnect(config, { connector: c })));
    for (const store of [localStorage, sessionStorage]) {
      for (const k of Object.keys(store)) if (SESSION_KEYS.test(k)) store.removeItem(k);
    }
    // WalletConnect also keeps its session in IndexedDB.
    await new Promise((r) => { const q = indexedDB.deleteDatabase("WALLET_CONNECT_V2_INDEXED_DB"); q.onsuccess = q.onerror = q.onblocked = r; });
    location.reload();
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } }));
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
