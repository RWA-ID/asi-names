import { bytesToHex, hexToBytes, keccak256, stringToBytes, toHex, type Hex } from "viem";
import { normalize as ensNormalize, namehash as ensNamehash, labelhash as ensLabelhash } from "viem/ens";
import { COIN_TYPE_DEFAULT, COIN_TYPE_ETH } from "./constants.js";

export class AsiNameError extends Error {
  override name = "AsiNameError";
}

/**
 * ENSIP-15 normalize and require a `.asi` name. Only two shapes are accepted:
 *   - a bare label: "alice"     -> "alice.asi"
 *   - a full .asi name: "alice.asi", "agent.lab.asi"
 * Anything else with a dot ("vitalik.eth", "jesse.base.eth", "bob.com") is REFUSED, never
 * rewritten: "vitalik.eth.asi" or "vitalik.asi" would be different names that a stranger could
 * hold, so a payment meant for vitalik.eth would reach them.
 */
export function normalizeAsiName(input: string): string {
  const trimmed = input.trim();
  if (trimmed === "") throw new AsiNameError("Name is empty");
  const lower = trimmed.toLowerCase();
  if (lower === "asi" || lower === ".asi") throw new AsiNameError(`"asi" is the top-level domain itself, not a name anyone holds`);
  let withTld: string;
  if (lower.endsWith(".asi")) withTld = trimmed;
  else if (!trimmed.includes(".")) withTld = `${trimmed}.asi`;
  else {
    const tld = lower.split(".").pop();
    throw new AsiNameError(
      `"${trimmed}" is not a .asi name (it ends in .${tld}). It is not converted: ${lower.replace(/\.[^.]+$/, "")}.asi or ${lower}.asi would be different names, possibly held by someone else. Give a bare name ("alice") or a full .asi name ("alice.asi").`,
    );
  }
  let name: string;
  try {
    name = ensNormalize(withTld);
  } catch (e) {
    throw new AsiNameError(`Invalid name "${input}": ${(e as Error).message}`);
  }
  const labels = name.split(".");
  if (labels.length < 2 || labels.some((l) => l.length === 0)) throw new AsiNameError(`Invalid name "${input}"`);
  return name;
}

/** The second-level label of a .asi name: "agent.lab.asi" -> "lab". */
export function secondLevelLabel(name: string): string {
  const labels = normalizeAsiName(name).split(".");
  return labels[labels.length - 2]!;
}

export const namehash = (name: string): Hex => ensNamehash(name);
export const labelhash = (label: string): Hex => ensLabelhash(label);

/** DNS wire format, as the UniversalResolver expects: "a.asi" -> 0x0161036173690000 */
export function dnsEncode(name: string): Hex {
  const out: number[] = [];
  for (const label of name.split(".")) {
    const b = stringToBytes(label);
    if (b.length > 255) throw new AsiNameError(`Label too long: ${label}`);
    out.push(b.length, ...b);
  }
  out.push(0);
  return bytesToHex(Uint8Array.from(out));
}

/** ENSIP-11 coin type for an EVM chain id. Chain 1 uses 60 (SLIP-44 ETH). */
export function evmCoinType(chainId: number | bigint): bigint {
  const id = BigInt(chainId);
  if (id === 1n) return COIN_TYPE_ETH;
  if (id <= 0n || id >= 0x80000000n) throw new AsiNameError(`Invalid EVM chain id ${chainId}`);
  return COIN_TYPE_DEFAULT | id;
}

export function yearsToSeconds(years: number): bigint {
  if (!(years > 0)) throw new AsiNameError("years must be > 0");
  return BigInt(Math.round(years * 365 * 24 * 60 * 60));
}

export function randomSecret(): Hex {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return bytesToHex(b);
}

/** Character count the price tiers use (Unicode code points, like the contract's strlen). */
export function labelLength(label: string): number {
  return [...label].length;
}

// ---------------------------------------------------------------- contenthash (EIP-1577)

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const B32 = "abcdefghijklmnopqrstuvwxyz234567";

function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const v = B58.indexOf(c);
    if (v < 0) throw new AsiNameError(`Invalid base58 character "${c}"`);
    n = n * 58n + BigInt(v);
  }
  const hex = n === 0n ? "" : n.toString(16);
  const body = hexToBytes(`0x${hex.length % 2 ? "0" + hex : hex}` as Hex);
  let zeros = 0;
  while (s[zeros] === "1") zeros++;
  return Uint8Array.from([...new Uint8Array(zeros), ...body]);
}

function base58Encode(b: Uint8Array): string {
  let n = BigInt(bytesToHex(b) === "0x" ? 0 : bytesToHex(b));
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const x of b) {
    if (x !== 0) break;
    out = "1" + out;
  }
  return out;
}

/**
 * A Solana address (base58) as the bytes a coin-type-501 record stores: the 32-byte public key.
 * Throws on anything that is not exactly 32 bytes, so a typo can't be written as a payment record.
 */
export function encodeSolanaAddress(address: string): Hex {
  const s = address.trim();
  if (!s) throw new AsiNameError("Empty Solana address");
  const bytes = base58Decode(s);
  if (bytes.length !== 32) throw new AsiNameError(`Not a Solana address: decodes to ${bytes.length} bytes, expected 32`);
  return bytesToHex(bytes);
}

/** A coin-type-501 record's bytes back to a base58 Solana address, or null when not 32 bytes. */
export function decodeSolanaAddress(bytes: Hex): string | null {
  const b = hexToBytes(bytes);
  return b.length === 32 ? base58Encode(b) : null;
}

function base32Encode(b: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const x of b) {
    value = (value << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(s: string): Uint8Array {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of s.toLowerCase()) {
    const v = B32.indexOf(c);
    if (v < 0) throw new AsiNameError(`Invalid base32 character "${c}"`);
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

/** CID string (Qm... v0 or b... base32 v1) -> CID bytes, upgrading v0 to v1 dag-pb. */
function cidToBytes(cid: string): Uint8Array {
  if (cid.startsWith("Qm")) return Uint8Array.from([0x01, 0x70, ...base58Decode(cid)]);
  if (cid.startsWith("b")) return base32Decode(cid.slice(1));
  throw new AsiNameError(`Unsupported CID "${cid}" (use Qm... or bafy...)`);
}

/**
 * Encode `ipfs://<cid>` or `ipns://<cid>` (also bare CIDs, treated as ipfs) to an EIP-1577
 * contenthash, e.g. for setContenthash.
 */
export function encodeContenthash(uri: string): Hex {
  const m = /^(ipfs|ipns):\/\/(.+)$/.exec(uri.trim());
  const [proto, cid] = m ? [m[1], m[2]!] : ["ipfs", uri.trim()];
  const prefix = proto === "ipfs" ? [0xe3, 0x01] : [0xe5, 0x01];
  return bytesToHex(Uint8Array.from([...prefix, ...cidToBytes(cid.replace(/\/$/, ""))]));
}

/** Decode an EIP-1577 contenthash to `ipfs://bafy...` / `ipns://...`; unknown codecs return null. */
export function decodeContenthash(hash: Hex): string | null {
  const b = hexToBytes(hash);
  if (b.length < 4) return null;
  const cid = b.slice(2);
  if (b[0] === 0xe3 && b[1] === 0x01) return `ipfs://${cid[0] === 0x12 ? base58Encode(cid) : "b" + base32Encode(cid)}`;
  if (b[0] === 0xe5 && b[1] === 0x01) return `ipns://${"b" + base32Encode(cid)}`;
  return null;
}

/** keccak of a UTF-8 string, exported for callers building commitments by hand. */
export const keccakString = (s: string): Hex => keccak256(toHex(s));
