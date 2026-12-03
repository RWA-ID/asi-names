// test.asinames.xyz: a live x402 endpoint whose payee is the .asi name test.asi.
//
// test.asi is owned by a Privy agent wallet. Its records are what a payee-name check reads:
//   default EVM address = PAY_TO   (so payTo on Base matches through the address record)
//   org.x402.origins    = https://test.asinames.xyz
// Change PAY_TO, PAYEE_NAME or the hostname here and the records must change with it.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import type { RoutesConfig } from "@x402/core/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";

// The Privy agent wallet that owns test.asi. Payments go to the agent.
const PAY_TO = "0x924F200B13B25Eef95022a8903CB428cF6371124";
const PAYEE_NAME = "test.asi";
const BASE = "eip155:8453" as const;
const PRICE = "$0.001";
const ROUTE = "/hello";
// Keyless public facilitator that settles x402 v2 `exact` on Base mainnet.
const FACILITATOR = "https://facilitator.payai.network";

const routes: RoutesConfig = {
  [`GET ${ROUTE}`]: {
    accepts: { scheme: "exact", price: PRICE, network: BASE, payTo: PAY_TO },
    description: `Demo: a paid hello from ${PAYEE_NAME}, an x402 payee bound to a .asi name`,
    mimeType: "application/json",
    // With its schema, as the payee-name spec shows: x402 v2 clients such as mppx drop an
    // extension that carries only `info`.
    extensions: {
      "payee-name": {
        info: { name: PAYEE_NAME },
        schema: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          type: "object",
          properties: { name: { type: "string", minLength: 3, maxLength: 255, description: "An ENS name, ENSIP-15 normalized" } },
          required: ["name"],
          additionalProperties: false,
        },
      },
    },
  },
};

// One middleware per isolate: the facilitator client syncs /supported once.
let payment: ReturnType<typeof paymentMiddleware> | undefined;
function getPayment() {
  if (!payment) {
    const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR })).register(BASE, new ExactEvmScheme());
    payment = paymentMiddleware(routes, server);
  }
  return payment;
}

const app = new Hono();
app.use("*", cors({ origin: "*", exposeHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE", "EXTENSION-RESPONSES"] }));

app.get("/", (c) =>
  c.json({
    service: `${PAYEE_NAME} demo x402 endpoint`,
    paid: { route: ROUTE, price: `${PRICE} USDC on Base (x402 v2, exact)`, payTo: PAY_TO },
    payee: {
      name: PAYEE_NAME,
      check: "The 402 declares payee-name; test.asi's records list this origin and payTo. Verify with @asi-names/payee.",
      records: "https://asinames.xyz/name/?n=test.asi",
    },
  }),
);

app.use(ROUTE, (c, next) => getPayment()(c, next));
app.get(ROUTE, (c) =>
  c.json({ message: `Hello from ${PAYEE_NAME}. You paid a payee you could verify by name.`, payee: PAYEE_NAME, payTo: PAY_TO }),
);

export default app;
