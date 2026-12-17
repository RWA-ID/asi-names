// Smoke test: upload a one-line site to https://asi.limo/api/pin and pay it with OUSD on Tempo
// (MPP, pull mode). Usage: PRIVATE_KEY=0x... node scripts/pay-ousd.mjs
import { Mppx, tempo } from "mppx/client";
import { createClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { tempo as tempoChain } from "viem/chains";

const account = privateKeyToAccount(process.env.PRIVATE_KEY);
const client = createClient({ chain: tempoChain, transport: http() });
const files = [{ path: "index.html", content: "<!doctype html><title>asi.limo</title><h1>Paid in OUSD on Tempo</h1>" }];

const up = await fetch("https://asi.limo/api/pin", { method: "POST", body: JSON.stringify({ files }) }).then((r) => r.json());
if (!up.pay_url) throw new Error(`upload failed: ${JSON.stringify(up)}`);
console.log(`uploaded ${up.id}; paying $${up.price_usd} in OUSD from ${account.address}`);

const mppx = Mppx.create({ methods: [tempo({ account, getClient: () => client })], polyfill: false });
const ask = await fetch(up.pay_url, { method: "POST" });
const credential = await mppx.createCredential(ask);
const res = await fetch(up.pay_url, { method: "POST", headers: { Authorization: credential } });
console.log(res.status, await res.text());
