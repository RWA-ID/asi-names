import { getAddress, labelhash, namehash, zeroAddress, type Address, type PublicClient } from "viem";
import {
  verifyPayee,
  nullIfUnset,
  isRevert,
  type EnsReader,
  type Namespace,
  type PayeeVerdict,
  type PaymentRequiredLike,
} from "@x402identity/payee";
import { payeeCheck, type PayeeCheckOptions } from "@x402identity/payee/priors";

/** Live .asi contracts on Ethereum mainnet (chain 1). All owned by the ASI Safe. */
export const ASI_REGISTRY = getAddress("0x0B37f0F4f16d495449a1B276d0e49a7b47778a61");
export const ASI_BASE_REGISTRAR = getAddress("0x961a030ED67F52Ab0589C6E0F41c9B50D16e3e12");
export const ASI_NAME_WRAPPER = getAddress("0xDbD333d657a56fA884Df3661B14460C8d9165b5E");
/** Fully onchain: its gateway list is empty, so no CCIP-Read is involved. */
export const ASI_UNIVERSAL_RESOLVER = getAddress("0x862F5eca96515B9F53768800f03509987bf0caCA");
/** BaseRegistrarImplementation.GRACE_PERIOD: an expired .asi name keeps resolving this long. */
export const ASI_GRACE_PERIOD = 90n * 24n * 60n * 60n;

/** The .asi root, for `verifyPayee`'s `namespace` option. */
export const ASI_NAMESPACE: Namespace = { tld: "asi", nameWrapper: ASI_NAME_WRAPPER, gracePeriod: ASI_GRACE_PERIOD };

const registryAbi = [
  { type: "function", name: "owner", stateMutability: "view", inputs: [{ name: "node", type: "bytes32" }], outputs: [{ type: "address" }] },
  { type: "function", name: "resolver", stateMutability: "view", inputs: [{ name: "node", type: "bytes32" }], outputs: [{ type: "address" }] },
] as const;

const nameWrapperAbi = [
  {
    type: "function",
    name: "getData",
    stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [
      { name: "owner", type: "address" },
      { name: "fuses", type: "uint32" },
      { name: "expiry", type: "uint64" },
    ],
  },
] as const;

const baseRegistrarAbi = [
  { type: "function", name: "nameExpires", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }], outputs: [{ type: "uint256" }] },
] as const;

const erc165Abi = [
  { type: "function", name: "supportsInterface", stateMutability: "view", inputs: [{ name: "interfaceID", type: "bytes4" }], outputs: [{ type: "bool" }] },
] as const;

/** ENSIP-10 IExtendedResolver interface id. */
const EXTENDED_RESOLVER_ID = "0x9061b923";

/**
 * An EnsReader over the .asi contracts, for a viem PublicClient connected to
 * Ethereum mainnet. Records are read through the .asi UniversalResolver, never
 * ENS's: a .asi name does not exist in the ENS registry.
 */
export function asiReader(client: PublicClient): EnsReader {
  const universalResolverAddress = ASI_UNIVERSAL_RESOLVER;
  return {
    async now() {
      return (await client.getBlock({ blockTag: "latest" })).timestamp;
    },
    text: (name, key) => client.getEnsText({ name, key, strict: true, universalResolverAddress }).catch(nullIfUnset),
    addr: (name, coinType) =>
      client.getEnsAddress({ name, coinType, strict: true, universalResolverAddress }).catch(nullIfUnset),
    registryOwner: (name) =>
      client.readContract({ address: ASI_REGISTRY, abi: registryAbi, functionName: "owner", args: [namehash(name)] }),
    async wrapperData(name) {
      const [owner, fuses, expiry] = await client.readContract({
        address: ASI_NAME_WRAPPER,
        abi: nameWrapperAbi,
        functionName: "getData",
        args: [BigInt(namehash(name))],
      });
      return { owner, fuses, expiry };
    },
    nameExpires: (label) =>
      client.readContract({ address: ASI_BASE_REGISTRAR, abi: baseRegistrarAbi, functionName: "nameExpires", args: [BigInt(labelhash(label))] }),
    async extendedResolver(name) {
      // The resolver ENSIP-10 would use: the nearest one set on the name or an
      // ancestor, up to the second-level name.
      const labels = name.split(".");
      let resolver: Address = zeroAddress;
      for (let i = 0; i < labels.length - 1 && resolver === zeroAddress; i++) {
        resolver = await client.readContract({
          address: ASI_REGISTRY,
          abi: registryAbi,
          functionName: "resolver",
          args: [namehash(labels.slice(i).join("."))],
        });
      }
      if (resolver === zeroAddress) return false;
      return client
        .readContract({ address: resolver, abi: erc165Abi, functionName: "supportsInterface", args: [EXTENDED_RESOLVER_ID] })
        .catch((err: unknown) => {
          if (isRevert(err)) return false;
          throw err;
        });
    },
  };
}

/**
 * Verify a 402 challenge's `payee-name` declaration of a .asi name.
 *
 * @param pr     the decoded PaymentRequired
 * @param origin the origin the client actually contacted, from its own connection.
 *               Never `resource.url`: the server writes that.
 * @param source a viem PublicClient on Ethereum mainnet, or an EnsReader over the .asi contracts
 * @returns one verdict per entry in `accepts`, or null when the challenge does
 *          not declare `payee-name`. A name outside .asi gets `unsupported-name`:
 *          verify .eth names with `@x402identity/payee`.
 */
export function verifyAsiPayee(
  pr: PaymentRequiredLike,
  origin: string,
  source: PublicClient | EnsReader,
): Promise<PayeeVerdict[] | null> {
  const reader = "readContract" in source ? asiReader(source) : source;
  return verifyPayee(pr, origin, reader, { namespace: ASI_NAMESPACE });
}

/**
 * A `beforePay` hook for `@priors/x402`'s createPayer that verifies .asi payees.
 * Same options as `@x402identity/payee/priors`' payeeCheck, with a mainnet
 * client (or a .asi reader) in place of the reader.
 */
export function asiPayeeCheck(
  opts: Omit<PayeeCheckOptions, "reader" | "namespace"> & { client: PublicClient } | Omit<PayeeCheckOptions, "namespace">,
) {
  const reader = "client" in opts ? asiReader(opts.client) : opts.reader;
  return payeeCheck({ ...opts, reader, namespace: ASI_NAMESPACE });
}

export { PayeeRefused } from "@x402identity/payee/priors";

export {
  declaredName,
  toOrigin,
  coinTypeFor,
  EXTENSION_KEY,
  ORIGINS_KEY,
  PAYTO_KEY,
  PARENT_CANNOT_CONTROL,
  type EnsReader,
  type PayeeVerdict,
  type PaymentRequiredLike,
  type Reason,
} from "@x402identity/payee";
