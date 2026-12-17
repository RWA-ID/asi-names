import { createAsiClient, normalizeAsiName } from "@asi-names/sdk";

/** Checks the name and builds the Ethereum transaction that makes `cid` its website. Throws on a bad name. */
export function asiTransaction(input: string, cid: string) {
  const name = normalizeAsiName(input);
  const tx = createAsiClient().prepareSetRecords(name, { contenthash: `ipfs://${cid}` });
  return { name, chain_id: 1, to: tx.to, value: "0", data: tx.data, description: `Set the website of ${name} to ipfs://${cid}` };
}
