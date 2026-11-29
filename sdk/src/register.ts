import type { Account, Address, Chain, Hash, Hex, Transport, WalletClient } from "viem";
import type { AsiClient, RegisterParams, TxRequest } from "./client.js";
import { AsiNameError } from "./utils.js";

type Wallet = WalletClient<Transport, Chain, Account>;

export interface RegisterProgress {
  step: "commit-sent" | "commit-mined" | "waiting" | "tx-sent" | "tx-mined";
  hash?: Hash;
  description?: string;
  secondsLeft?: number;
}

/**
 * Full registration with a viem WalletClient on mainnet: commit, wait for the commit to age
 * (measured with block time, not the local clock), then register (+ approval when paying in a
 * stablecoin). Every receipt is checked; a reverted tx throws.
 */
export async function registerName(
  asi: AsiClient,
  wallet: Wallet,
  params: Omit<RegisterParams, "owner"> & { owner?: Address },
  onProgress?: (p: RegisterProgress) => void,
): Promise<{ name: string; secret: Hex; hashes: Hash[] }> {
  const owner = params.owner ?? wallet.account.address;
  const p: RegisterParams = { ...params, owner };
  const pub = asi.client;
  const hashes: Hash[] = [];

  const send = async (tx: TxRequest) => {
    const hash = await wallet.sendTransaction({ to: tx.to, data: tx.data, value: tx.value, chain: wallet.chain, account: wallet.account });
    hashes.push(hash);
    onProgress?.({ step: "tx-sent", hash, description: tx.description });
    const rc = await pub.waitForTransactionReceipt({ hash });
    if (rc.status !== "success") throw new AsiNameError(`Transaction reverted: ${tx.description} (${hash})`);
    onProgress?.({ step: "tx-mined", hash, description: tx.description });
    return rc;
  };

  if (!(await asi.isAvailable(p.name))) throw new AsiNameError(`${p.name} is not available`);
  if (!(await asi.canReceiveWrapped(owner))) {
    throw new AsiNameError(`${owner} is a contract/7702 account that does not accept ERC-1155 tokens; register to a different owner`);
  }
  const { tx: commitTx, secret } = await asi.prepareCommit(p);
  const commitRc = await send(commitTx);
  const commitBlock = await pub.getBlock({ blockNumber: commitRc.blockNumber });
  const { min } = await asi.commitWindow();
  const readyAt = commitBlock.timestamp + min + 1n;

  for (;;) {
    const now = (await pub.getBlock()).timestamp;
    if (now >= readyAt) break;
    const left = Number(readyAt - now);
    onProgress?.({ step: "waiting", secondsLeft: left });
    await new Promise((r) => setTimeout(r, Math.min(left, 12) * 1000));
  }

  for (const tx of await asi.prepareRegister({ ...p, secret, payer: wallet.account.address })) await send(tx);
  return { name: p.name, secret, hashes };
}
