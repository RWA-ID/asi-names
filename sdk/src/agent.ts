import { bytesToHex, getAddress, hexToBytes, isAddress, isHex, type Address, type Hex } from "viem";
import { AsiNameError } from "./utils.js";

/**
 * ENSIP-25 (draft): a name attests that it belongs to an agent in an onchain agent registry
 * such as ERC-8004 by holding a non-empty text record under
 *   agent-registration[<registry as ERC-7930 interoperable address>][<agentId>]
 * https://docs.ens.domains/ensip/25/
 */

/** The ERC-8004 identity registry (same address on Ethereum mainnet and Base). */
export const ERC8004_IDENTITY_REGISTRY: Address = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";

/** The value ENSIP-25 recommends writing. Any non-empty value counts; clients must not read meaning into it. */
export const AGENT_REGISTRATION_VALUE = "1";

/**
 * ERC-7930 interoperable address of an EVM contract, as lowercase hex:
 *   version 0x0001 | chain type 0x0000 (eip155) | chain ref length | chain id (big-endian, minimal) | 0x14 | address
 * e.g. (1, 0x8004A169…) -> 0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432
 */
export function erc7930Address(chainId: number | bigint, address: Address): Hex {
  const id = BigInt(chainId);
  if (id <= 0n) throw new AsiNameError(`Invalid chain id ${chainId}`);
  if (!isAddress(address, { strict: false })) throw new AsiNameError(`Invalid registry address ${address}`);
  let ref = id.toString(16);
  if (ref.length % 2) ref = "0" + ref;
  const refLen = ref.length / 2;
  if (refLen > 32) throw new AsiNameError(`Chain id ${chainId} is too large`);
  const addr = getAddress(address).slice(2).toLowerCase();
  return `0x00010000${refLen.toString(16).padStart(2, "0")}${ref}14${addr}` as Hex;
}

/** Decode an EVM (eip155, 20-byte) ERC-7930 interoperable address. Throws on anything else. */
export function decodeErc7930Address(hex: Hex): { chainId: bigint; address: Address } {
  if (!isHex(hex)) throw new AsiNameError(`Not hex: ${hex}`);
  const b = hexToBytes(hex);
  if (b.length < 6 || b[0] !== 0x00 || b[1] !== 0x01) throw new AsiNameError("Not an ERC-7930 v1 interoperable address");
  if (b[2] !== 0x00 || b[3] !== 0x00) throw new AsiNameError("Only EVM (eip155) registries are supported");
  const refLen = b[4]!;
  if (refLen === 0) throw new AsiNameError("ERC-7930 address has no chain id");
  const ref = b.slice(5, 5 + refLen);
  const addrLen = b[5 + refLen];
  const addr = b.slice(6 + refLen);
  if (addrLen !== 20 || addr.length !== 20) throw new AsiNameError("ENSIP-25 requires a 20-byte registry address");
  return { chainId: BigInt(bytesToHex(ref)), address: getAddress(bytesToHex(addr)) };
}

export interface AgentRegistration {
  /** The agent's id in the registry (ERC-8004: the token id). */
  agentId: string | number | bigint;
  /**
   * The registry: a 20-byte contract address (combined with `chainId`) or an already-encoded
   * ERC-7930 interoperable address. Default: the ERC-8004 identity registry.
   */
  registry?: Address | Hex;
  /** Chain of the registry when `registry` is a plain address. Default 1 (Ethereum). */
  chainId?: number | bigint;
}

function registryHex(r: AgentRegistration): Hex {
  const reg = r.registry ?? ERC8004_IDENTITY_REGISTRY;
  if (isAddress(reg, { strict: false })) return erc7930Address(r.chainId ?? 1, reg);
  const { chainId, address } = decodeErc7930Address(reg as Hex); // validates
  if (r.chainId !== undefined && BigInt(r.chainId) !== chainId) {
    throw new AsiNameError(`chainId ${r.chainId} does not match the ERC-7930 registry's chain ${chainId}`);
  }
  return erc7930Address(chainId, address); // canonical lowercase form
}

/**
 * The ENSIP-25 text record key. Text keys are case-sensitive; the registry is written in
 * lowercase hex, as in the spec's example.
 *   agentRegistrationKey({ agentId: 167 })
 *   -> "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]"
 */
export function agentRegistrationKey(r: AgentRegistration): string {
  const id = String(r.agentId).trim();
  if (id === "") throw new AsiNameError("agentId is empty");
  if (/[[\]]/.test(id)) throw new AsiNameError("agentId must not contain [ or ]");
  return `agent-registration[${registryHex(r)}][${id}]`;
}

/** Text records (for `Records.texts`) that attest, or with `remove`, withdraw, the registrations. */
export function agentRegistrationTexts(regs: (AgentRegistration & { remove?: boolean })[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of regs) out[agentRegistrationKey(r)] = r.remove ? "" : AGENT_REGISTRATION_VALUE;
  return out;
}
