import type { Address, Hex } from "viem";

/** Live .asi contracts on Ethereum mainnet (chain 1). Everything is owned by the ASI Safe. */
export const ASI_CONTRACTS = {
  registry: "0x0B37f0F4f16d495449a1B276d0e49a7b47778a61",
  baseRegistrar: "0x961a030ED67F52Ab0589C6E0F41c9B50D16e3e12",
  nameWrapper: "0xDbD333d657a56fA884Df3661B14460C8d9165b5E",
  controller: "0xeFd488CaD139eAb30d63C7e16A286f6Afe2F26EB",
  wrappedRegistrar: "0xc8280A388469E1f619cef154bDba6E67465f30d8",
  priceOracle: "0x7cA636391B8cC4da9c5a93308Bc60fe09af8cfe7",
  publicResolver: "0xf8583956Da77F2f69162056DE9c029D264dC761E",
  universalResolver: "0x862F5eca96515B9F53768800f03509987bf0caCA",
  reverseRegistrar: "0xD5776A1E861723a43f6C85048E159D7C14Ee9F5E",
  defaultReverseRegistrar: "0xBEa7cD170314A6a22FEda3547cE8FE9C57E15bf9",
  dnsClaim: "0xe78eC9D71AB25A62821Ae2f6473f4F628ED3afC0",
  metadataService: "0x5591A2B89769aEE3B2bA481830A54a393E02A2c8",
} as const satisfies Record<string, Address>;

/** Stablecoins the registrar accepts (6 decimals). */
export const ASI_TOKENS = {
  USDC: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  USDT: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
} as const satisfies Record<string, Address>;

export type PaymentToken = keyof typeof ASI_TOKENS;

/** namehash("asi") */
export const ASI_NODE: Hex = "0xbc2f332e8aea2d6fa479b875008d7cae2a833e44b2bd61f1335c3f923ce88a1e";

/** ENSIP-11/19: the default EVM coin type. One record here answers for every EVM chain. */
export const COIN_TYPE_DEFAULT = 0x80000000n;
/** SLIP-44 coin type for Ethereum mainnet addresses. */
export const COIN_TYPE_ETH = 60n;
/** SLIP-44 coin type for Solana. The record holds the raw 32-byte public key (ENSIP-9). */
export const COIN_TYPE_SOLANA = 501n;

export const SECONDS_PER_YEAR = 365n * 24n * 60n * 60n;
export const MIN_REGISTRATION_SECONDS = 28n * 24n * 60n * 60n;

/** First block of the .asi deployment on Ethereum mainnet; log scans start here. */
export const ASI_START_BLOCK = 26_517_023n;
