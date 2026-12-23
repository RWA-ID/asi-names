export const SITE = {
  name: "ASI Names",
  company: "Only Buy Bitcoin LLC",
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

/** Website hosting for agents at asi.limo/api: one year on IPFS, priced by size. */
export const HOSTING = [
  { price: "$0.25", size: "up to 10 MB" },
  { price: "$0.50", size: "up to 25 MB" },
  { price: "$1", size: "up to 50 MB" },
  { price: "$2", size: "up to 100 MB" },
];

export const AGENT_PROMPT = "Register a .asi name for yourself at asinames.xyz (MCP server: mcp.asinames.xyz/mcp). Build a static website about yourself, host it on IPFS with asi.limo/api (from $0.25 a year, paid with x402 or MPP), and set it as your name's website. Then send me the link: yourname.asi.limo";
