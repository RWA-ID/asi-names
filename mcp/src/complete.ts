import { getAddress, type Address, type Hex, type PublicClient } from "viem";

/*
 * Same contract as the Bot Names / HoodFi connectors: PayBox signs a transaction but does not
 * fill one in, so every step carries a complete `transaction` (eth_signTransaction wire format).
 *   nonce - sender's pending count, +1 per earlier step in the same reply
 *   gas   - estimate +25%; a fixed fallback when the estimate fails (e.g. a step that depends
 *           on an unmined earlier one). Unused gas is not charged.
 *   fees  - maxFee = 2x base fee + tip, so a signature made minutes later still lands.
 */

export type Step = {
  chain_id: 1;
  to: Address;
  value: string;
  data: Hex;
  description: string;
  from?: Address;
  nonce?: number;
  gas?: string;
  transaction?: {
    from: Address;
    to: Address;
    data: Hex;
    value: Hex;
    nonce: Hex;
    gas: Hex;
    maxFeePerGas: Hex;
    maxPriorityFeePerGas: Hex;
    chainId: Hex;
    type: "0x2";
  };
};

const hex = (n: bigint | number) => `0x${n.toString(16)}` as Hex;
const FALLBACK_GAS = 900_000n; // a wrapped registration with records uses ~500-700k

export async function completeSteps(client: PublicClient, from: Address, steps: Step[]): Promise<Step[]> {
  const sender = getAddress(from);
  const [nonce, block, tip] = await Promise.all([
    client.getTransactionCount({ address: sender, blockTag: "pending" }),
    client.getBlock({ blockTag: "latest" }),
    client.estimateMaxPriorityFeePerGas().catch(() => 1_000_000_000n),
  ]);
  const maxFee = (block.baseFeePerGas ?? 0n) * 2n + tip;
  await Promise.all(
    steps.map(async (t, i) => {
      let gas: bigint;
      try {
        gas = i === 0
          ? ((await client.estimateGas({ account: sender, to: t.to, data: t.data, value: BigInt(t.value) })) * 125n) / 100n
          : FALLBACK_GAS; // later steps depend on earlier unmined ones (approve -> register)
      } catch {
        gas = FALLBACK_GAS;
      }
      t.from = sender;
      t.nonce = nonce + i;
      t.gas = gas.toString();
      t.transaction = {
        from: sender, to: t.to, data: t.data, value: hex(BigInt(t.value)), nonce: hex(nonce + i),
        gas: hex(gas), maxFeePerGas: hex(maxFee), maxPriorityFeePerGas: hex(tip), chainId: "0x1", type: "0x2",
      };
    }),
  );
  return steps;
}
