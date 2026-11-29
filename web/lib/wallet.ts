"use client";
import { useAccount } from "wagmi";
import { useAppKitAccount } from "@reown/appkit/react";

/**
 * Wallet state for pages. wagmi's status can stay "reconnecting" forever when no wallet is
 * around (seen live on 2026-11-29), which left a dead "Reconnecting…" button. AppKit's status
 * settles correctly, so it decides connected/reconnecting; wagmi supplies the address that
 * the wallet client signs with.
 */
export function useWallet() {
  const { address: wagmiAddress, status: wagmiStatus } = useAccount();
  const { status } = useAppKitAccount();
  const connected = status === "connected" && wagmiStatus === "connected" && !!wagmiAddress;
  return {
    address: connected ? wagmiAddress : undefined,
    connected,
    reconnecting: status === "reconnecting" || status === "connecting",
  };
}
