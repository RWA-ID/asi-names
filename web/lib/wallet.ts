"use client";
import { useMemo } from "react";
import { createWalletClient, custom, getAddress, isAddress, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { mainnet } from "viem/chains";
import { useAppKitAccount, useAppKitProvider } from "@reown/appkit/react";
import { useConnection } from "wagmi";

/**
 * Wallet state for pages, taken from AppKit, never from wagmi's session.
 *
 * wagmi's reconnect checks every connector in turn, and an injected wallet whose eth_accounts
 * never answers (Rabby did this on 2026-11-29: isAuthorized() hung >4 s) leaves wagmi stuck in
 * "connecting"/"reconnecting" forever: no address, no wallet client, "Connect wallet" shown to a
 * wallet that is connected. AppKit restores its own session independently, so its status,
 * address and EIP-1193 provider decide everything here.
 *
 * `safe`: the site is open as a Safe App inside a Safe wallet (Safe{Wallet}, Instant Wallet).
 * There a transaction returns a Safe transaction id, not a mined hash, until the Safe executes it.
 */
export function useWallet(): { address: Address | undefined; connected: boolean; reconnecting: boolean; walletClient: WalletClient | null; provider: EIP1193Provider | undefined; safe: boolean } {
  const { address: raw, status } = useAppKitAccount({ namespace: "eip155" });
  const { walletProvider } = useAppKitProvider<EIP1193Provider>("eip155");
  const { connector } = useConnection();
  const address = status === "connected" && raw && isAddress(raw) ? getAddress(raw) : undefined;
  const walletClient = useMemo(
    () => (address && walletProvider ? createWalletClient({ account: address, chain: mainnet, transport: custom(walletProvider) }) : null),
    [address, walletProvider],
  );
  return {
    address,
    connected: !!address,
    reconnecting: status === "reconnecting" || status === "connecting",
    walletClient,
    provider: walletProvider,
    safe: connector?.type === "safe",
  };
}
