import type { OnNameLookupHandler } from '@metamask/snaps-sdk';
import { ASI_CONTRACTS, abis, dnsEncode, evmCoinType, namehash, normalizeAsiName } from '@asi-names/sdk';
import { decodeFunctionResult, encodeFunctionData, getAddress, isAddress, type Hex } from 'viem';

/**
 * .asi names live in their own registry on Ethereum mainnet (an ENS v1 fork). Every lookup is
 * an eth_call to the .asi UniversalResolver through public mainnet RPCs; nothing else is contacted.
 * A name's address on an EVM chain comes from its per-chain record (ENSIP-11) or, failing that,
 * its all-EVM default record (ENSIP-19).
 *
 * No viem client here on purpose: viem's public client pulls in modules that assign `fn.call = …`
 * at load time, which throws under the Snaps SES lockdown. Plain fetch + pure encoders only.
 */
const RPCS = ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://cloudflare-eth.com'];
const PROTOCOL = '.asi Names';
const UR = ASI_CONTRACTS.universalResolver;

/**
 * Parse an EVM CAIP-2 chain id.
 * @param caip2 - A CAIP-2 chain id, e.g. "eip155:8453".
 * @returns The numeric chain id, or null for non-EVM namespaces and malformed ids.
 */
export function evmChainId(caip2: string): number | null {
  const m = /^eip155:(\d{1,10})$/u.exec(caip2);
  if (!m) return null;
  const id = Number(m[1]);
  return Number.isSafeInteger(id) && id > 0 && id < 0x80000000 ? id : null;
}

class Reverted extends Error {}

/**
 * eth_call to the UniversalResolver on mainnet, trying each RPC in turn.
 * A revert is an answer ("no record"), not a failure, and is not retried.
 * @param data - ABI-encoded calldata.
 * @returns The raw return data.
 */
async function ethCall(data: Hex): Promise<Hex> {
  let lastError: unknown;
  for (const url of RPCS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: UR, data }, 'latest'] }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { result?: Hex; error?: { code?: number; message?: string } };
      if (body.error) {
        if (body.error.code === 3 || /revert/iu.test(body.error.message ?? '')) throw new Reverted(body.error.message);
        throw new Error(body.error.message ?? 'RPC error');
      }
      if (!body.result) throw new Error('empty RPC result');
      return body.result;
    } catch (e) {
      if (e instanceof Reverted) throw e;
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('all RPCs failed');
}

/**
 * Forward lookup.
 * @param name - A normalized .asi name.
 * @param chainId - The EVM chain the address is for.
 * @returns The checksummed address, or null when the name has none (or no resolver).
 */
export async function resolveAddress(name: string, chainId: number): Promise<Hex | null> {
  const node = namehash(name);
  const coinType = evmCoinType(chainId);
  const inner = encodeFunctionData({ abi: abis.resolverAbi, functionName: 'addr', args: [node, coinType] });
  let raw: Hex;
  try {
    raw = await ethCall(encodeFunctionData({ abi: abis.universalResolverAbi, functionName: 'resolve', args: [dnsEncode(name), inner] }));
  } catch (e) {
    if (e instanceof Reverted) return null;
    throw e;
  }
  const [result] = decodeFunctionResult({ abi: abis.universalResolverAbi, functionName: 'resolve', data: raw });
  const bytes: Hex = decodeFunctionResult({ abi: abis.resolverAbi, functionName: 'addr', args: [node, coinType], data: result });
  return bytes?.length === 42 ? getAddress(bytes) : null;
}

/**
 * Reverse lookup. The UniversalResolver only returns a primary name whose forward record
 * resolves back to the address.
 * @param address - The address to name.
 * @param chainId - The EVM chain the primary name is for.
 * @returns The verified primary name, or null.
 */
export async function primaryName(address: Hex, chainId: number): Promise<string | null> {
  let raw: Hex;
  try {
    raw = await ethCall(encodeFunctionData({ abi: abis.universalResolverAbi, functionName: 'reverse', args: [address, evmCoinType(chainId)] }));
  } catch (e) {
    if (e instanceof Reverted) return null;
    throw e;
  }
  const [primary] = decodeFunctionResult({ abi: abis.universalResolverAbi, functionName: 'reverse', data: raw });
  return primary ? primary : null;
}

export const onNameLookup: OnNameLookupHandler = async ({ chainId, domain, address }) => {
  const evm = evmChainId(chainId);
  if (evm === null) return null;

  if (domain) {
    let name: string;
    try {
      name = normalizeAsiName(domain); // ENSIP-15; refuses anything that is not .asi
    } catch {
      return null;
    }
    const resolved = await resolveAddress(name, evm);
    if (!resolved) return null;
    return { resolvedAddresses: [{ resolvedAddress: resolved, protocol: PROTOCOL, domainName: name }] };
  }

  if (address && isAddress(address, { strict: false })) {
    const primary = await primaryName(getAddress(address), evm);
    if (!primary) return null;
    return { resolvedDomains: [{ resolvedDomain: primary, protocol: PROTOCOL }] };
  }

  return null;
};
