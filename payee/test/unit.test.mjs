// Offline: a fake .asi chain, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { asiPayeeCheck, PayeeRefused, verifyAsiPayee, ASI_NAMESPACE, ASI_NAME_WRAPPER, PARENT_CANNOT_CONTROL } from "../dist/index.js";

const NOW = 1_800_000_000n;
const YEAR = 365n * 24n * 3600n;
const PAY = "0x209693Bc6afc0C5328bA36FaF03C514EF312287C";
const OTHER = "0x1111111111111111111111111111111111111111";
const ORIGIN = "https://weather.example.com";
const challenge = (name) => ({ accepts: [{ network: "eip155:8453", payTo: PAY }], extensions: { "payee-name": { info: { name } } } });

function reader({ slExpiry = NOW + YEAR, fuses = PARENT_CANNOT_CONTROL, wrapper = ASI_NAME_WRAPPER } = {}) {
  return {
    now: async () => NOW,
    text: async (_n, key) => (key === "org.x402.origins" ? ORIGIN : null),
    addr: async (_n, coinType) => (coinType === 0x80000000n ? PAY : null),
    registryOwner: async () => wrapper,
    wrapperData: async () => ({ owner: OTHER, fuses, expiry: NOW + YEAR }),
    nameExpires: async () => slExpiry,
    extendedResolver: async () => false,
  };
}

test("namespace is .asi with a 90-day grace", () => {
  assert.equal(ASI_NAMESPACE.tld, "asi");
  assert.equal(ASI_NAMESPACE.gracePeriod, 90n * 24n * 3600n);
});

test("bound .asi subname, default EVM record answers for Base", async () => {
  const [v] = await verifyAsiPayee(challenge("weather.agent.asi"), ORIGIN, reader());
  assert.equal(v.verdict, true);
  assert.equal(v.parent_can_control, false);
});

test("subname without PARENT_CANNOT_CONTROL: parent can control", async () => {
  const [v] = await verifyAsiPayee(challenge("weather.agent.asi"), ORIGIN, reader({ fuses: 0 }));
  assert.equal(v.parent_can_control, true);
});

test("wrapped by ENS's NameWrapper is not wrapped under .asi", async () => {
  const [v] = await verifyAsiPayee(challenge("weather.agent.asi"), ORIGIN, reader({ wrapper: "0xD4416b13d2b3a9aBae7AcD5D6C2BbDBE25686401" }));
  assert.equal(v.parent_can_control, true);
});

test("90-day grace, then expired", async () => {
  const [g] = await verifyAsiPayee(challenge("agent.asi"), ORIGIN, reader({ slExpiry: NOW - 89n * 24n * 3600n }));
  assert.equal(g.reason, "name-in-grace");
  const [e] = await verifyAsiPayee(challenge("agent.asi"), ORIGIN, reader({ slExpiry: NOW - 91n * 24n * 3600n }));
  assert.equal(e.reason, "name-expired");
});

test("unnormalized .asi name is refused", async () => {
  const [v] = await verifyAsiPayee(challenge("Agent.asi"), ORIGIN, reader());
  assert.equal(v.reason, "name-not-normalized");
});

test(".eth name → unsupported-name", async () => {
  const [v] = await verifyAsiPayee(challenge("agent.eth"), ORIGIN, reader());
  assert.equal(v.reason, "unsupported-name");
});

test("asiPayeeCheck: Priors beforePay pays a bound .asi payee and refuses a foreign origin", async () => {
  const ctx = (resource) => Object.freeze({
    requirement: { scheme: "exact", network: "eip155:8453", payTo: PAY },
    extensions: { "payee-name": { info: { name: "weather.agent.asi" } } },
    x402Version: 2, resource, price: 1n, payTo: PAY, network: "eip155:8453", asset: OTHER, payer: OTHER,
  });
  const hook = asiPayeeCheck({ reader: reader() });
  await hook(ctx(`${ORIGIN}/v1/x`));
  await assert.rejects(hook(ctx("https://lookalike.example.net/v1/x")), (e) => e instanceof PayeeRefused && e.verdict.reason === "origin-not-listed");
});

test("human: needs a PublicClient, never a bare reader", async () => {
  await assert.rejects(verifyAsiPayee(challenge("pay.agent.asi"), ORIGIN, reader(), { human: true }), /PublicClient/);
  assert.throws(() => asiPayeeCheck({ reader: reader(), requireHuman: true }), /requireHuman/);
});

test("human: not asked for, no field and no Celo reads", async () => {
  const [v] = await verifyAsiPayee(challenge("pay.agent.asi"), ORIGIN, reader());
  assert.equal(v.verdict, true);
  assert.equal("human" in v, false);
});
