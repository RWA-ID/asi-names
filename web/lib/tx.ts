"use client";
import { useCallback, useState } from "react";
import { createPublicClient, custom, type Hash } from "viem";
import { mainnet } from "viem/chains";
import type { TxRequest } from "@asi-names/sdk";
import { publicClient } from "./asi";
import { useWallet } from "./wallet";

export type StepState = { description: string; status: "pending" | "signing" | "mining" | "done" | "failed"; hash?: Hash; error?: string; safe?: boolean };

/** A Safe may need other owners to sign before it executes: wait up to a day (the commit's limit). */
const SAFE_WAIT_MS = 24 * 60 * 60 * 1000;

/** Send prepared steps in order with the connected wallet; every receipt is checked. */
export function useSteps() {
  const { walletClient: wallet, address, provider, safe } = useWallet();
  const [steps, setSteps] = useState<StepState[]>([]);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (txs: TxRequest[]): Promise<boolean> => {
    if (!wallet || !address) throw new Error("Connect a wallet first.");
    // chain: null below skips viem's check (it breaks AppKit email/social wallets), so check here.
    if ((await wallet.getChainId().catch(() => 1)) !== 1) {
      try { await wallet.switchChain({ id: 1 }); } catch { throw new Error("Switch your wallet to Ethereum mainnet, then try again."); }
      if ((await wallet.getChainId()) !== 1) throw new Error("Switch your wallet to Ethereum mainnet, then try again.");
    }
    const state: StepState[] = txs.map((t) => ({ description: t.description, status: "pending" }));
    setSteps([...state]);
    setBusy(true);
    try {
      for (let i = 0; i < txs.length; i++) {
        const t = txs[i]!;
        state[i] = { ...state[i]!, status: "signing" }; setSteps([...state]);
        let hash: Hash;
        try {
          // chain: null skips viem's chain assertion, which breaks AppKit email/social wallets on mainnet.
          hash = await wallet.sendTransaction({ account: address, to: t.to, data: t.data, value: t.value, chain: null });
        } catch (e) {
          const msg = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message;
          state[i] = { ...state[i]!, status: "failed", error: /reject|denied/i.test(msg) ? "You rejected the transaction in your wallet." : msg };
          setSteps([...state]); return false;
        }
        // In a Safe the hash is the Safe transaction's id: only the Safe's own provider maps it to the
        // executed transaction, so wait through it. No hash link until the real one is known.
        state[i] = { ...state[i]!, status: "mining", hash: safe ? undefined : hash, safe }; setSteps([...state]);
        let rc;
        try {
          rc = safe && provider
            ? await createPublicClient({ chain: mainnet, transport: custom(provider) }).waitForTransactionReceipt({ hash, timeout: SAFE_WAIT_MS, pollingInterval: 5_000 })
            : await publicClient.waitForTransactionReceipt({ hash });
        } catch (e) {
          state[i] = { ...state[i]!, status: "failed", error: safe ? "The Safe hasn't executed this transaction yet. Check its queue, then try again." : (e as Error).message };
          setSteps([...state]); return false;
        }
        if (rc.status !== "success") {
          state[i] = { ...state[i]!, status: "failed", error: "The transaction was mined but reverted." };
          setSteps([...state]); return false;
        }
        state[i] = { ...state[i]!, status: "done" }; setSteps([...state]);
      }
      return true;
    } finally {
      setBusy(false);
    }
  }, [wallet, address, provider, safe]);

  return { run, steps, busy, reset: () => setSteps([]) };
}
