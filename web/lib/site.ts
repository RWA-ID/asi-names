export const SITE = {
  name: "ASI Names",
  url: "https://asinames.xyz",
  description: "Identity for the age of superintelligence. Decentralized, programmable .asi names built to last: one name, portable across EVM chains, owned by you and controlled by your keys.",
  x: "asidomains",
  xUrl: "https://x.com/asidomains",
  email: "contact@asinames.xyz",
  mcp: "https://mcp.asinames.xyz/mcp",
  github: "https://github.com/RWA-ID/asi-names",
  sdkNpm: "https://www.npmjs.com/package/@asi-names/sdk",
  mcpNpm: "https://www.npmjs.com/package/@asi-names/mcp",
  opensea: "https://opensea.io/collection/asinames",
  ipfsMirror: "names.asi",
  limo: "https://asi.limo",
  sunriseEnd: "2027-01-27",
} as const;

/**
 * Where a name's website opens in a normal browser: "names.asi" -> "names.asi.limo".
 * Null for subnames: the asi.limo certificate covers one level only.
 */
export const limoHost = (name: string) => (name.split(".").length === 2 ? `${name}.limo` : null);
