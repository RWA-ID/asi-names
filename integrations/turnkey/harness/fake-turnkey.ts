// A local stand-in for the Turnkey API, for fork tests only.
//
// It answers the three activities the guide uses (sign_transaction, sign_raw_payload,
// create_policy) in Turnkey's response shape, so the real @turnkey/sdk-server client and
// @turnkey/viem account run unchanged. Each request's X-Stamp (the API-key signature over the
// body) is verified against the expected API public key, like Turnkey does. The signature itself
// comes from a local key instead of the enclave, and policies are recorded, NOT enforced: the
// live run against api.turnkey.com is what checks the policy engine.
import { createServer, type Server } from "node:http";
import { p256 } from "@noble/curves/p256";
import { sha256 } from "@noble/hashes/sha256";
import { hashTypedData, parseTransaction, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sign } from "viem/accounts";

export interface FakeTurnkey {
  url: string;
  policies: unknown[];
  activities: string[];
  /** sign_raw_payload parameters, as the policy engine would see them */
  signed712: Array<Record<string, unknown>>;
  close(): Promise<void>;
}

export async function startFakeTurnkey(opts: {
  port: number;
  organizationId: string;
  apiPublicKeys: string[]; // compressed P-256 hex, as the stamper sends them
  walletKey: Hex; // the "enclave" key for the agent's wallet account
}): Promise<FakeTurnkey> {
  const wallet = privateKeyToAccount(opts.walletKey);
  const policies: unknown[] = [];
  const activities: string[] = [];
  const signed712: Array<Record<string, unknown>> = [];
  let n = 0;

  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    try {
      // 1. The stamp: base64url JSON { publicKey, scheme, signature (DER hex over sha256(body)) }.
      const stampHeader = req.headers["x-stamp"];
      if (typeof stampHeader !== "string") return reply(401, { message: "missing X-Stamp" });
      const stamp = JSON.parse(Buffer.from(stampHeader, "base64url").toString("utf8"));
      if (stamp.scheme !== "SIGNATURE_SCHEME_TK_API_P256") return reply(401, { message: "bad scheme" });
      if (!opts.apiPublicKeys.includes(stamp.publicKey)) return reply(401, { message: "unknown API key" });
      const ok = p256.verify(stamp.signature, sha256(new TextEncoder().encode(raw)), stamp.publicKey, { format: "der" });
      if (!ok) return reply(401, { message: "bad stamp signature" });

      const body = JSON.parse(raw);
      if (body.organizationId !== opts.organizationId) return reply(403, { message: "wrong organization" });
      const p = body.parameters ?? {};
      const activity = (type: string, result: Record<string, unknown>) => ({
        activity: {
          id: `fake-${++n}`,
          organizationId: opts.organizationId,
          status: "ACTIVITY_STATUS_COMPLETED",
          type,
          result,
        },
      });
      activities.push(req.url ?? "");

      switch (req.url) {
        case "/public/v1/submit/sign_transaction": {
          if (p.signWith.toLowerCase() !== wallet.address.toLowerCase()) return reply(403, { message: "unknown signWith" });
          const unsigned = (p.unsignedTransaction.startsWith("0x") ? p.unsignedTransaction : `0x${p.unsignedTransaction}`) as Hex;
          const tx = parseTransaction(unsigned);
          const signed = await wallet.signTransaction(tx as never);
          // Turnkey returns the signed transaction without 0x; @turnkey/viem adds it.
          return reply(200, activity(body.type, { signTransactionResult: { signedTransaction: signed.slice(2) } }));
        }
        case "/public/v1/submit/sign_raw_payload": {
          if (p.signWith.toLowerCase() !== wallet.address.toLowerCase()) return reply(403, { message: "unknown signWith" });
          if (p.hashFunction !== "HASH_FUNCTION_NO_OP") return reply(400, { message: "harness only does HASH_FUNCTION_NO_OP" });
          let hash: Hex;
          if (p.encoding === "PAYLOAD_ENCODING_EIP712") {
            // Turnkey parses the typed data itself (that is what EIP-712 policies read) and signs its hash.
            hash = hashTypedData(JSON.parse(p.payload));
          } else if (p.encoding === "PAYLOAD_ENCODING_HEXADECIMAL") {
            hash = (p.payload.startsWith("0x") ? p.payload : `0x${p.payload}`) as Hex;
          } else return reply(400, { message: `harness does not do ${p.encoding}` });
          signed712.push(p);
          const sig = await sign({ hash, privateKey: opts.walletKey });
          const strip = (h: Hex) => h.slice(2).padStart(64, "0");
          return reply(200, activity(body.type, {
            signRawPayloadResult: { r: strip(sig.r), s: strip(sig.s), v: sig.yParity === 1 ? "01" : "00" },
          }));
        }
        case "/public/v1/submit/create_policy": {
          policies.push(p);
          return reply(200, activity(body.type, { createPolicyResult: { policyId: `fake-policy-${policies.length}` } }));
        }
        default:
          return reply(404, { message: `harness does not implement ${req.url}` });
      }
    } catch (e) {
      return reply(500, { message: (e as Error).message });
    }
  });

  await new Promise<void>((r) => server.listen(opts.port, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${opts.port}`,
    policies,
    activities,
    signed712,
    close: () => new Promise((r) => server.close(() => r())),
  };
}
