// Smoke test: upload a one-line site to https://asi.limo/api/site and pay it with USDG on
// Robinhood Chain (x402, settled by x402Fi). Usage: PRIVATE_KEY=0x... node scripts/pay-usdg.mjs
import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { ExactEvmScheme, toClientEvmSigner } from "@x402/evm";
import { createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const URL = process.env.SITE_URL ?? "https://asi.limo/api/site";
const account = privateKeyToAccount(process.env.PRIVATE_KEY);
const rpc = createPublicClient({ transport: http("https://rpc.mainnet.chain.robinhood.com") });
const body = JSON.stringify({ files: [{ path: "index.html", content: "<!doctype html><title>asi.limo</title><h1>Paid in USDG on Robinhood Chain</h1>" }] });

const ask = await fetch(URL, { method: "POST", body });
if (ask.status !== 402) throw new Error(`expected 402, got ${ask.status}: ${await ask.text()}`);
const required = decodePaymentRequiredHeader(ask.headers.get("PAYMENT-REQUIRED"));
required.accepts = required.accepts.filter((a) => a.network === "eip155:4663");
if (!required.accepts.length) throw new Error("the 402 offers no USDG on Robinhood Chain");
console.log(`paying ${Number(required.accepts[0].amount) / 1e6} USDG from ${account.address} to ${required.accepts[0].payTo}`);

const client = new x402Client().register("eip155:4663", new ExactEvmScheme(toClientEvmSigner(account, rpc)));
const payment = await client.createPaymentPayload(required);
const res = await fetch(URL, { method: "POST", body, headers: { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payment) } });
console.log(res.status, await res.text());
