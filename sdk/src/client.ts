import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  parseAbiItem,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { mainnet } from "viem/chains";
import {
  erc1155ReceiverAbi,
  baseRegistrarAbi,
  controllerAbi,
  erc20Abi,
  nameWrapperAbi,
  registryAbi,
  resolverAbi,
  reverseAbi,
  universalResolverAbi,
  wrappedRegistrarAbi,
} from "./abis.js";
import { agentRegistrationKey, type AgentRegistration } from "./agent.js";
import { checkHumanProof, type HumanProof, type HumanProofOptions } from "./human.js";
import { ASI_CONTRACTS, ASI_START_BLOCK, ASI_TOKENS, COIN_TYPE_DEFAULT, COIN_TYPE_SOLANA, type PaymentToken } from "./constants.js";

const textChangedEvent = parseAbiItem("event TextChanged(bytes32 indexed node, string indexed indexedKey, string key, string value)");
import {
  AsiNameError,
  decodeContenthash,
  decodeSolanaAddress,
  dnsEncode,
  encodeContenthash,
  encodeSolanaAddress,
  evmCoinType,
  labelhash,
  namehash,
  normalizeAsiName,
  randomSecret,
  secondLevelLabel,
  yearsToSeconds,
} from "./utils.js";

/** A transaction for any wallet: viem, ethers, Safe, PayBox, an agent's own signer... */
export interface TxRequest {
  to: Address;
  data: Hex;
  value: bigint;
  chainId: 1;
  description: string;
}

export interface AsiClientOptions {
  /** Your own mainnet viem PublicClient (recommended in production). */
  publicClient?: PublicClient;
  /** Or an RPC URL for Ethereum mainnet. Defaults to a public RPC (rate-limited). */
  rpcUrl?: string;
}

export interface Records {
  /** Text records to write, e.g. { url: "https://...", avatar: "ipfs://...", description: "..." } */
  texts?: Record<string, string>;
  /** Address for every EVM chain (ENSIP-19 default record). */
  address?: Address;
  /** Per-chain overrides: { 8453: "0x...", 42161: "0x..." } */
  chainAddresses?: Record<number, Address>;
  /** Solana address (base58), stored under coin type 501 as the raw 32-byte public key. */
  solana?: string;
  /** IPFS / IPNS website: "ipfs://bafy..." */
  contenthash?: string;
}

export interface RegisterParams {
  name: string;
  owner: Address;
  years?: number;
  records?: Records;
  /** Keep it from the commit step; a random one is generated if omitted. */
  secret?: Hex;
  /** Pay in a stablecoin instead of ETH. */
  token?: PaymentToken;
  /**
   * NameWrapper owner-controlled fuses to burn (default none). Fuses belong to the wrap, not the
   * registration: `registerName` burns them in its wrap step. With the step-by-step builders, pass
   * them to `prepareWrap`; `prepareCommit` and `prepareRegister` refuse them.
   */
  fuses?: number;
  referrer?: Hex;
}

export interface Price {
  /** Yearly base rent + expiry premium, in wei (ETH) or token units (6 decimals). */
  base: bigint;
  premium: bigint;
  total: bigint;
  currency: "ETH" | PaymentToken;
}

/** true only for a contract revert; RPC errors (throttling, timeouts) are rethrown. */
function isRevert(e: unknown): boolean {
  return e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError) !== null;
}

export function createAsiClient(opts: AsiClientOptions = {}) {
  const client =
    opts.publicClient ??
    (createPublicClient({ chain: mainnet, transport: http(opts.rpcUrl ?? "https://ethereum-rpc.publicnode.com") }) as PublicClient);
  const C = ASI_CONTRACTS;

  async function urResolve(name: string, data: Hex): Promise<Hex | null> {
    try {
      const [result] = await client.readContract({
        address: C.universalResolver,
        abi: universalResolverAbi,
        functionName: "resolve",
        args: [dnsEncode(name), data],
      });
      return result;
    } catch (e) {
      if (isRevert(e)) return null; // no resolver / unsupported record
      throw e;
    }
  }

  /**
   * The controller's Registration struct. The owner is the buyer and every field is part of the
   * commitment, so whoever sends the register tx, the name goes to the buyer as committed.
   */
  function registrationFor(p: RegisterParams, secret: Hex) {
    if (p.fuses) throw new AsiNameError("Fuses are burned when the name is wrapped: pass them to prepareWrap (or use registerName)");
    const name = normalizeAsiName(p.name);
    const parts = name.split(".");
    if (parts.length !== 2) throw new AsiNameError(`Register second-level names only (got "${name}")`);
    return {
      label: parts[0]!,
      owner: getAddress(p.owner),
      duration: yearsToSeconds(p.years ?? 1),
      secret,
      resolver: C.publicResolver as Address,
      data: recordCalls(name, p.records ?? {}),
      reverseRecord: 0,
      referrer: p.referrer ?? ("0x" + "00".repeat(32)) as Hex,
    } as const;
  }

  /** Text keys ever set on `name` at the .asi PublicResolver that start with `prefix`, oldest first. */
  const textKeysWithPrefix = async (name: string, prefix: string): Promise<string[]> => {
    const node = namehash(normalizeAsiName(name));
    const latest = await client.getBlockNumber();
    const keys: string[] = [];
    for (let from = ASI_START_BLOCK; from <= latest; from += 50_000n) {
      const to = from + 49_999n < latest ? from + 49_999n : latest;
      const logs = await client.getLogs({ address: C.publicResolver as Address, event: textChangedEvent, args: { node }, fromBlock: from, toBlock: to });
      for (const l of logs) if (l.args.key?.startsWith(prefix)) keys.push(l.args.key);
    }
    return [...new Set(keys)];
  };

  const api = {
    client,
    contracts: C,

    // ------------------------------------------------------------ resolution

    /** The address `name` points to on `chainId` (default 1). Falls back to the all-EVM record. */
    async getAddress(name: string, opts: { chainId?: number } = {}): Promise<Address | null> {
      const n = normalizeAsiName(name);
      const node = namehash(n);
      const coinType = evmCoinType(opts.chainId ?? 1);
      const data = encodeFunctionData({ abi: resolverAbi, functionName: "addr", args: [node, coinType] });
      const res = await urResolve(n, data);
      if (!res) return null;
      const bytes = decodeFunctionResult({ abi: resolverAbi, functionName: "addr", args: [node, coinType], data: res }) as Hex;
      return bytes && bytes.length === 42 ? getAddress(bytes) : null;
    },

    /** The Solana address (base58) `name` holds under coin type 501, or null. */
    async getSolanaAddress(name: string): Promise<string | null> {
      const n = normalizeAsiName(name);
      const node = namehash(n);
      const data = encodeFunctionData({ abi: resolverAbi, functionName: "addr", args: [node, COIN_TYPE_SOLANA] });
      const res = await urResolve(n, data);
      if (!res) return null;
      const bytes = decodeFunctionResult({ abi: resolverAbi, functionName: "addr", args: [node, COIN_TYPE_SOLANA], data: res }) as Hex;
      return bytes && bytes !== "0x" ? decodeSolanaAddress(bytes) : null;
    },

    async getText(name: string, key: string): Promise<string | null> {
      const n = normalizeAsiName(name);
      const data = encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash(n), key] });
      const res = await urResolve(n, data);
      if (!res) return null;
      const v = decodeFunctionResult({ abi: resolverAbi, functionName: "text", data: res }) as string;
      return v === "" ? null : v;
    },

    /**
     * ENSIP-25 (draft): does `name` attest that it is this agent in this registry?
     * Checks the ENS side only: take `agentId` and the claimed name from the registry entry
     * itself. The record survives a transfer, so `owner` is returned: a name that changed hands
     * may carry the previous owner's attestation.
     */
    async verifyAgentRegistration(name: string, r: AgentRegistration) {
      const n = normalizeAsiName(name);
      const key = agentRegistrationKey(r);
      const [value, o] = await Promise.all([api.getText(n, key), api.getOwner(n)]);
      return { name: n, key, verified: value !== null, value, owner: o.owner, wrapped: o.wrapped };
    },

    /**
     * Is `name` backed by a verified human (Self Agent ID on Celo)? `verified` is true only when
     * the name links to a Self agent (ENSIP-25), the agent NFT belongs to the name's owner, and
     * its proof of human is fresh. "inconclusive" means a read failed: never treat it as false.
     */
    async getHumanProof(name: string, opts: HumanProofOptions = {}): Promise<HumanProof> {
      return checkHumanProof({ ...api, textKeysWithPrefix }, name, opts);
    },

    /** The website: `ipfs://...` / `ipns://...` (or the raw hex for other codecs). */
    async getContenthash(name: string): Promise<string | null> {
      const n = normalizeAsiName(name);
      const data = encodeFunctionData({ abi: resolverAbi, functionName: "contenthash", args: [namehash(n)] });
      const res = await urResolve(n, data);
      if (!res) return null;
      const h = decodeFunctionResult({ abi: resolverAbi, functionName: "contenthash", data: res }) as Hex;
      if (h === "0x") return null;
      return decodeContenthash(h) ?? h;
    },

    /** Verified primary name for `address` on `chainId` (default 1), or null. */
    async getName(address: Address, opts: { chainId?: number } = {}): Promise<string | null> {
      try {
        const [primary] = await client.readContract({
          address: C.universalResolver,
          abi: universalResolverAbi,
          functionName: "reverse",
          args: [getAddress(address), evmCoinType(opts.chainId ?? 1)],
        });
        return primary === "" ? null : primary;
      } catch (e) {
        if (isRevert(e)) return null; // none set, or it does not resolve back to the address
        throw e;
      }
    },

    // ------------------------------------------------------------ registry state

    async isAvailable(name: string): Promise<boolean> {
      return client.readContract({ address: C.controller, abi: controllerAbi, functionName: "available", args: [secondLevelLabel(name)] });
    },

    /** Price for `years` (default 1), in ETH wei or a stablecoin's units. */
    async getPrice(name: string, opts: { years?: number; token?: PaymentToken } = {}): Promise<Price> {
      const label = secondLevelLabel(name);
      const duration = yearsToSeconds(opts.years ?? 1);
      if (opts.token) {
        const [base, premium] = await client.readContract({
          address: C.controller, abi: controllerAbi, functionName: "rentPriceInToken", args: [label, duration, ASI_TOKENS[opts.token]],
        });
        return { base, premium, total: base + premium, currency: opts.token };
      }
      const p = await client.readContract({ address: C.controller, abi: controllerAbi, functionName: "rentPrice", args: [label, duration] });
      return { base: p.base, premium: p.premium, total: p.base + p.premium, currency: "ETH" };
    },

    /** Registration expiry (unix seconds), or null if never registered. */
    async getExpiry(name: string): Promise<bigint | null> {
      const id = BigInt(labelhash(secondLevelLabel(name)));
      const e = await client.readContract({ address: C.baseRegistrar, abi: baseRegistrarAbi, functionName: "nameExpires", args: [id] });
      return e === 0n ? null : e;
    },

    /** Who controls `name`: the NameWrapper token owner if wrapped, otherwise the registry owner. */
    async getOwner(name: string): Promise<{ owner: Address | null; wrapped: boolean }> {
      const n = normalizeAsiName(name);
      const node = namehash(n);
      const regOwner = await client.readContract({ address: C.registry, abi: registryAbi, functionName: "owner", args: [node] });
      if (getAddress(regOwner) === getAddress(C.nameWrapper)) {
        const [owner] = await client.readContract({ address: C.nameWrapper, abi: nameWrapperAbi, functionName: "getData", args: [BigInt(node)] });
        return { owner: owner === zeroAddress ? null : owner, wrapped: true };
      }
      return { owner: regOwner === zeroAddress ? null : regOwner, wrapped: false };
    },

    // ------------------------------------------------------------ transactions

    /**
     * Step 1 of 2. Returns the commit tx and the `secret` you must keep for step 2.
     * Wait `minCommitmentAge` (60s) after it is mined, and no longer than 24h.
     */
    async prepareCommit(p: RegisterParams): Promise<{ tx: TxRequest; secret: Hex; commitment: Hex }> {
      const secret = p.secret ?? randomSecret();
      const a = registrationFor(p, secret);
      const commitment = await client.readContract({
        address: C.controller, abi: controllerAbi, functionName: "makeCommitment", args: [a],
      });
      return {
        secret,
        commitment,
        tx: {
          to: C.controller, value: 0n, chainId: 1,
          data: encodeFunctionData({ abi: controllerAbi, functionName: "commit", args: [commitment] }),
          description: `Commit to register ${a.label}.asi`,
        },
      };
    },

    /**
     * Step 2 of 2. Returns the txs to send in order: an ERC-20 approval when paying with a
     * stablecoin and the allowance is short, then the register tx. ETH payments include a 3%
     * buffer for price movement; the excess is refunded in the same tx. The name arrives unwrapped
     * (ERC-721) at `owner`, who can then add the onchain card with `prepareWrap`.
     */
    async prepareRegister(p: RegisterParams & { secret: Hex; payer?: Address }): Promise<TxRequest[]> {
      const a = registrationFor(p, p.secret);
      const price = await api.getPrice(p.name, { years: p.years, token: p.token });
      const label = `${a.label}.asi`;
      if (p.token) {
        const token = ASI_TOKENS[p.token];
        const txs: TxRequest[] = [];
        const allowance = await client.readContract({
          address: token, abi: erc20Abi, functionName: "allowance", args: [getAddress(p.payer ?? p.owner), C.controller],
        });
        if (allowance < price.total) {
          txs.push({
            to: token, value: 0n, chainId: 1,
            data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [C.controller, price.total] }),
            description: `Approve ${Number(price.total) / 1e6} ${p.token} for ${label}`,
          });
        }
        txs.push({
          to: C.controller, value: 0n, chainId: 1,
          data: encodeFunctionData({ abi: controllerAbi, functionName: "registerWithToken", args: [a, token] }),
          description: `Register ${label} (${p.years ?? 1}y, ${Number(price.total) / 1e6} ${p.token})`,
        });
        return txs;
      }
      const value = (price.total * 103n) / 100n;
      return [{
        to: C.controller, value, chainId: 1,
        data: encodeFunctionData({ abi: controllerAbi, functionName: "register", args: [a] }),
        description: `Register ${label} (${p.years ?? 1}y, ~${Number(price.total) / 1e18} ETH)`,
      }];
    },

    /** Renew (anyone can renew any name). Goes through the NameWrapper so wrapped names stay in sync. */
    async prepareRenew(p: { name: string; years?: number; token?: PaymentToken; payer?: Address }): Promise<TxRequest[]> {
      const label = secondLevelLabel(p.name);
      const duration = yearsToSeconds(p.years ?? 1);
      const price = await api.getPrice(p.name, { years: p.years, token: p.token });
      if (p.token) {
        const token = ASI_TOKENS[p.token];
        const txs: TxRequest[] = [];
        if (!p.payer) throw new AsiNameError("payer is required to check the token allowance");
        const allowance = await client.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [getAddress(p.payer), C.wrappedRegistrar] });
        if (allowance < price.base) {
          txs.push({ to: token, value: 0n, chainId: 1, description: `Approve ${Number(price.base) / 1e6} ${p.token}`,
            data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [C.wrappedRegistrar, price.base] }) });
        }
        txs.push({ to: C.wrappedRegistrar, value: 0n, chainId: 1, description: `Renew ${label}.asi`,
          data: encodeFunctionData({ abi: wrappedRegistrarAbi, functionName: "renewWithToken", args: [label, duration, token] }) });
        return txs;
      }
      return [{ to: C.wrappedRegistrar, value: (price.base * 103n) / 100n, chainId: 1, description: `Renew ${label}.asi`,
        data: encodeFunctionData({ abi: wrappedRegistrarAbi, functionName: "renew", args: [label, duration] }) }];
    },

    /** Write records in one tx (the caller must own/manage the name). */
    prepareSetRecords(name: string, records: Records): TxRequest {
      const n = normalizeAsiName(name);
      const calls = recordCalls(n, records);
      if (calls.length === 0) throw new AsiNameError("No records given");
      return {
        to: C.publicResolver, value: 0n, chainId: 1, description: `Set ${calls.length} record(s) on ${n}`,
        data: calls.length === 1 ? calls[0]! : encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] }),
      };
    },

    /**
     * Make `name` the primary name of the sending wallet on every EVM chain (default.reverse).
     * The name must resolve back to the wallet (set `address` first) or lookups ignore it.
     */
    prepareSetPrimaryName(name: string): TxRequest {
      const n = normalizeAsiName(name);
      return { to: C.defaultReverseRegistrar, value: 0n, chainId: 1, description: `Set ${n} as primary name on all EVM chains`,
        data: encodeFunctionData({ abi: reverseAbi, functionName: "setName", args: [n] }) };
    },

    /** Free repair for a wrapped name renewed directly on the controller. */
    prepareSync(name: string): TxRequest {
      const label = secondLevelLabel(name);
      return { to: C.wrappedRegistrar, value: 0n, chainId: 1, description: `Sync ${label}.asi expiry into the NameWrapper`,
        data: encodeFunctionData({ abi: wrappedRegistrarAbi, functionName: "sync", args: [label] }) };
    },

    /**
     * Wrap an unwrapped second-level name so it becomes an ERC-1155 with the onchain card art
     * (OpenSea and wallets show nothing for the bare ERC-721). New registrations, DNSSEC claims
     * and direct transfers arrive unwrapped. `owner` must hold the ERC-721 and signs every step:
     * a per-token approval for the NameWrapper when missing, then the wrap. A name with no
     * resolver is pointed at the .asi PublicResolver; an existing resolver is kept.
     * `fuses`: owner-controlled fuses to burn (irreversible until expiry; default none).
     */
    async prepareWrap(name: string, owner: Address, opts: { fuses?: number } = {}): Promise<TxRequest[]> {
      const label = secondLevelLabel(name);
      const n = `${label}.asi`;
      const node = namehash(n);
      const id = BigInt(labelhash(label));
      const signer = getAddress(owner);
      const regOwner = await client.readContract({ address: C.registry, abi: registryAbi, functionName: "owner", args: [node] });
      if (getAddress(regOwner) === getAddress(C.nameWrapper)) throw new AsiNameError(`${n} is already wrapped.`);
      let registrant: Address;
      try {
        registrant = await client.readContract({ address: C.baseRegistrar, abi: baseRegistrarAbi, functionName: "ownerOf", args: [id] });
      } catch (e) {
        if (isRevert(e)) throw new AsiNameError(`${n} is not registered, or has expired (renew it first).`);
        throw e;
      }
      if (getAddress(registrant) !== signer) throw new AsiNameError(`${n} is held by ${registrant}, not ${signer}. Only the holder can wrap it.`);
      if (!(await api.canReceiveWrapped(signer))) {
        throw new AsiNameError(`${signer} can't receive ERC-1155 tokens (a contract or 7702 account without the hook), so the wrap would revert.`);
      }
      const [approved, approvedAll, resolver] = await Promise.all([
        client.readContract({ address: C.baseRegistrar, abi: baseRegistrarAbi, functionName: "getApproved", args: [id] }),
        client.readContract({ address: C.baseRegistrar, abi: baseRegistrarAbi, functionName: "isApprovedForAll", args: [signer, C.nameWrapper] }),
        client.readContract({ address: C.registry, abi: registryAbi, functionName: "resolver", args: [node] }),
      ]);
      const txs: TxRequest[] = [];
      if (getAddress(approved) !== getAddress(C.nameWrapper) && !approvedAll) {
        txs.push({ to: C.baseRegistrar, value: 0n, chainId: 1, description: `Allow the NameWrapper to wrap ${n} (this name only)`,
          data: encodeFunctionData({ abi: baseRegistrarAbi, functionName: "approve", args: [C.nameWrapper, id] }) });
      }
      const setResolver = resolver === zeroAddress ? (C.publicResolver as Address) : zeroAddress; // zero keeps the current resolver
      txs.push({ to: C.nameWrapper, value: 0n, chainId: 1, description: `Wrap ${n} so it carries its onchain card`,
        data: encodeFunctionData({ abi: nameWrapperAbi, functionName: "wrapETH2LD", args: [label, signer, opts.fuses ?? 0, setResolver] }) });
      return txs;
    },

    /**
     * Wrapped names arrive as ERC-1155 tokens. A contract or EIP-7702 account that does not accept
     * them would make the wrap revert, so check before the commit is paid for.
     */
    async canReceiveWrapped(owner: Address): Promise<boolean> {
      const code = await client.getCode({ address: getAddress(owner) });
      if (!code || code === "0x") return true;
      try {
        const ret = await client.call({
          account: C.nameWrapper,
          to: getAddress(owner),
          data: encodeFunctionData({
            abi: erc1155ReceiverAbi,
            functionName: "onERC1155Received",
            args: [C.wrappedRegistrar, zeroAddress, 1n, 1n, "0x"],
          }),
        });
        return (ret.data ?? "0x").slice(0, 10).toLowerCase() === "0xf23a6e61";
      } catch (e) {
        if (isRevert(e) || (e instanceof BaseError && /revert/i.test(e.message))) return false;
        throw e;
      }
    },

    /** Seconds to wait between commit and register, and the max age. */
    async commitWindow(): Promise<{ min: bigint; max: bigint }> {
      const [min, max] = await Promise.all([
        client.readContract({ address: C.controller, abi: controllerAbi, functionName: "minCommitmentAge" }),
        client.readContract({ address: C.controller, abi: controllerAbi, functionName: "maxCommitmentAge" }),
      ]);
      return { min, max };
    },
  };
  return api;
}

export type AsiClient = ReturnType<typeof createAsiClient>;

/** Resolver calls for records, each bound to the name's node. */
export function recordCalls(name: string, r: Records): Hex[] {
  const node = namehash(normalizeAsiName(name));
  const calls: Hex[] = [];
  if (r.address) {
    calls.push(encodeFunctionData({ abi: resolverAbi, functionName: "setAddr", args: [node, COIN_TYPE_DEFAULT, getAddress(r.address)] }));
  }
  for (const [chainId, a] of Object.entries(r.chainAddresses ?? {})) {
    calls.push(encodeFunctionData({ abi: resolverAbi, functionName: "setAddr", args: [node, evmCoinType(Number(chainId)), getAddress(a)] }));
  }
  if (r.solana) {
    calls.push(encodeFunctionData({ abi: resolverAbi, functionName: "setAddr", args: [node, COIN_TYPE_SOLANA, encodeSolanaAddress(r.solana)] }));
  }
  for (const [k, v] of Object.entries(r.texts ?? {})) {
    calls.push(encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [node, k, v] }));
  }
  if (r.contenthash) {
    calls.push(encodeFunctionData({ abi: resolverAbi, functionName: "setContenthash", args: [node, encodeContenthash(r.contenthash)] }));
  }
  return calls;
}
