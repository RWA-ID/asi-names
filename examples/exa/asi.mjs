// Read .asi names straight from Ethereum mainnet. Only dependency: viem.
import { createPublicClient, encodeFunctionData, decodeFunctionResult, getAddress, hexToBytes, http, keccak256, namehash, parseAbi, stringToBytes, toHex } from "viem";
import { mainnet } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";

export const UNIVERSAL_RESOLVER = "0x862F5eca96515B9F53768800f03509987bf0caCA";
export const REGISTRY = "0x0B37f0F4f16d495449a1B276d0e49a7b47778a61";
export const BASE_REGISTRAR = "0x961a030ED67F52Ab0589C6E0F41c9B50D16e3e12";
export const NAME_WRAPPER = "0xDbD333d657a56fA884Df3661B14460C8d9165b5E";
export const CONTROLLER = "0xeFd488CaD139eAb30d63C7e16A286f6Afe2F26EB";

const ZERO = "0x0000000000000000000000000000000000000000";
const GRACE = 90n * 24n * 60n * 60n;
const TEXT_KEYS = ["description", "url", "email", "com.twitter", "com.github", "avatar", "org.x402.origins", "org.x402.payto"];

const urAbi = parseAbi(["function resolve(bytes name, bytes data) view returns (bytes, address)"]);
const resolverAbi = parseAbi(["function contenthash(bytes32 node) view returns (bytes)"]);
const readAbi = parseAbi([
  "function owner(bytes32 node) view returns (address)",
  "function nameExpires(uint256 id) view returns (uint256)",
  "function getData(uint256 id) view returns (address owner, uint32 fuses, uint64 expiry)",
  "function available(string label) view returns (bool)",
  "function rentPriceInToken(string label, uint256 duration, address token) view returns (uint256 base, uint256 premium)",
]);
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";

export const mainnetClient = (rpcUrl) =>
  createPublicClient({ chain: mainnet, transport: http(rpcUrl ?? "https://ethereum-rpc.publicnode.com"), batch: { multicall: true } });

/** Every valid .asi name written in `query`. `foo.asi.limo` is a web address, so it counts as foo.asi. */
export function findNames(query) {
  const found = new Set();
  for (const m of query.matchAll(/(?<![\p{L}\p{N}_.@-])((?:[\p{L}\p{N}_-]+\.)+asi)(?:\.limo)?(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/giu)) {
    try {
      found.add(normalize(m[1])); // ENSIP-15: rejects lookalike characters
    } catch {}
  }
  return [...found];
}

/** `ipfs://<cid>` for an IPFS contenthash, the raw hex for any other kind, null when unset. */
export function decodeContenthash(hex) {
  if (!hex || hex === "0x") return null;
  if (!hex.startsWith("0xe301")) return hex;
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let bits = 0, value = 0, out = "b";
  for (const byte of hexToBytes(`0x${hex.slice(6)}`)) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) out += alphabet[(value >>> (bits -= 5)) & 31];
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return `ipfs://${out}`;
}

async function contenthash(client, name) {
  const data = encodeFunctionData({ abi: resolverAbi, functionName: "contenthash", args: [namehash(name)] });
  const [result] = await client.readContract({
    address: UNIVERSAL_RESOLVER, abi: urAbi, functionName: "resolve", args: [toHex(packetToBytes(name)), data],
  });
  return decodeContenthash(decodeFunctionResult({ abi: resolverAbi, functionName: "contenthash", data: result }));
}

/**
 * Everything a search result needs about one name.
 * status: "available" | "active" | "grace" | "unregistered-subname". A failed read throws: never show it as "no such name".
 * An expired name still resolves, so records are only returned while the name is active.
 */
export async function lookup(client, input) {
  const name = normalize(input);
  const labels = name.split(".");
  if (labels.length < 2 || labels.at(-1) !== "asi") throw new Error(`not a .asi name: ${name}`);
  const label = labels.at(-2);
  const id = BigInt(keccak256(stringToBytes(label)));
  const node = namehash(name);

  const [expires, registryOwner, { timestamp: now }] = await Promise.all([
    client.readContract({ address: BASE_REGISTRAR, abi: readAbi, functionName: "nameExpires", args: [id] }),
    client.readContract({ address: REGISTRY, abi: readAbi, functionName: "owner", args: [node] }),
    client.getBlock(),
  ]);

  if (expires + GRACE < now) {
    const [base, premium] = await client.readContract({
      address: CONTROLLER, abi: readAbi, functionName: "rentPriceInToken", args: [label, 365n * 86400n, USDC],
    });
    return { name, status: "available", register: `${label}.asi`, usdPerYear: Number(base + premium) / 1e6 };
  }
  if (expires < now) return { name, status: "grace", expires: iso(expires) };
  if (registryOwner === ZERO) return { name, status: "unregistered-subname", parent: `${label}.asi` };

  const ur = { universalResolverAddress: UNIVERSAL_RESOLVER };
  const [owner, ethereum, base, website, ...texts] = await Promise.all([
    registryOwner.toLowerCase() === NAME_WRAPPER.toLowerCase()
      ? client.readContract({ address: NAME_WRAPPER, abi: readAbi, functionName: "getData", args: [BigInt(node)] }).then((d) => d[0])
      : registryOwner,
    client.getEnsAddress({ name, ...ur }),
    evmAddress(client, name, 8453),
    contenthash(client, name),
    ...TEXT_KEYS.map((key) => client.getEnsText({ name, key, ...ur })),
  ]);
  const records = Object.fromEntries(TEXT_KEYS.map((k, i) => [k, texts[i]]).filter(([, v]) => v));
  return {
    name, status: "active", owner, expires: iso(expires),
    addresses: { ethereum, base },
    website, websiteUrl: website ? `https://${name}.limo` : null,
    records, // written by the name's owner: claims, not facts
  };
}

const iso = (seconds) => new Date(Number(seconds) * 1000).toISOString().slice(0, 10);

/** The address a name holds on an EVM chain (ENSIP-11), including its all-EVM default. */
export async function evmAddress(client, name, chainId) {
  const coinType = chainId === 1 ? 60n : BigInt((0x80000000 | chainId) >>> 0);
  const address = await client.getEnsAddress({ name, coinType, universalResolverAddress: UNIVERSAL_RESOLVER });
  return address && getAddress(address);
}

/**
 * Does `name` vouch for the x402 endpoint at `url`? Lists each EVM payee the endpoint asks for.
 * `url` must come from the caller, never from a record: fetching URLs a stranger wrote is SSRF.
 * This is the short version; @x402identity/payee implements the full rules.
 */
export async function checkPayee(client, name, url) {
  const card = await lookup(client, name);
  if (card.status !== "active") return { ok: false, reason: `name is ${card.status}`, payees: [] };
  const origins = (card.records["org.x402.origins"] ?? "").split(/\s+/);
  const origin = new URL(url).origin;
  if (!origins.includes(origin)) return { ok: false, reason: `${origin} is not listed by ${card.name}`, payees: [] };
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000) });
  const header = res.headers.get("payment-required");
  if (res.status !== 402 || !header) return { ok: false, reason: `expected an x402 402, got ${res.status}`, payees: [] };
  const { accepts = [] } = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
  return comparePayees(accepts, card.records["org.x402.payto"], (chainId) => evmAddress(client, card.name, chainId));
}

/** Every EVM payee must be the name's address on that chain, or be listed in org.x402.payto. */
export async function comparePayees(accepts, paytoRecord, addressOn) {
  const extra = new Set((paytoRecord ?? "").toLowerCase().split(/\s+/).filter(Boolean));
  const payees = await Promise.all(
    accepts.filter((a) => /^eip155:\d+$/.test(a.network)).map(async (a) => {
      const onName = await addressOn(Number(a.network.slice(7)));
      const matches = onName?.toLowerCase() === a.payTo.toLowerCase() || extra.has(`${a.network}:${a.payTo}`.toLowerCase());
      return { network: a.network, payTo: a.payTo, matches };
    }),
  );
  const ok = payees.length > 0 && payees.every((p) => p.matches);
  return { ok, reason: ok ? "every EVM payee is on the name" : payees.length ? "a payee is not on the name" : "no EVM payee to check", payees };
}
