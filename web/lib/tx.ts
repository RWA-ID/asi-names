"use client";
import { useCallback, useState } from "react";
import { useAccount, useWalletClient } from "wagmi";
import type { Hash } from "viem";
import type { TxRequest } from "@asi-names/sdk";
import { publicClient } from "./asi";

export type StepState = { description: string; status: "pending" | "signing" | "mining" | "done" | "failed"; hash?: Hash; error?: string };

/** Send prepared steps in order with the connected wallet; every receipt is checked. */
export function useSteps() {
  const { data: wallet } = useWalletClient();
  const { address } = useAccount();
  const [steps, setSteps] = useState<StepState[]>([]);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (txs: TxRequest[]): Promise<boolean> => {
    if (!wallet || !address) throw new Error("Connect a wallet first.");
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
        state[i] = { ...state[i]!, status: "mining", hash }; setSteps([...state]);
        const rc = await publicClient.waitForTransactionReceipt({ hash });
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
  }, [wallet, address]);

  return { run, steps, busy, reset: () => setSteps([]) };
}
