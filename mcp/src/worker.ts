import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createPublicClient, http, type PublicClient } from "viem";
import { mainnet } from "viem/chains";

import { readLogs } from "./logIndex.js";
import { logSources } from "./logSources.js";
import { createServer, TOOLS, VERSION, type Env } from "./server.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
};

function withCors(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === "/mcp") {
      // Stateless: a fresh server + transport per request.
      const server = createServer(env);
      const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      await server.connect(transport);
      return withCors(await transport.handleRequest(req));
    }

    if (url.pathname === "/" || url.pathname === "") {
      const info = {
        name: ".asi Names MCP",
        version: VERSION,
        mcp: `https://${url.host}/mcp`,
        transport: "streamable-http",
        about: "Check, register, renew and resolve .asi names on Ethereum mainnet. One name resolves on every EVM chain. Holds no keys: every write is returned as a transaction for your wallet to sign.",
        tools: TOOLS,
        npm: "@asi-names/mcp (stdio) and @asi-names/sdk",
      };
      if ((req.headers.get("accept") ?? "").includes("text/html")) {
        return new Response(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>.asi Names MCP</title></head>
<body style="margin:0;background:#0b0908;color:#f5f1ec;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;padding:40px 16px;line-height:1.6">
<div style="max-width:640px;margin:0 auto"><div style="width:48px;height:4px;background:#ff6a1f;box-shadow:0 0 14px rgba(255,106,31,.75);margin-bottom:18px"></div>
<h1 style="margin:0 0 12px;font-weight:600;letter-spacing:-0.025em">.asi Names MCP</h1>
<p>Endpoint: <code style="color:#ff6a1f">https://${url.host}/mcp</code> (Streamable HTTP, no auth)</p>
<p>Tools: ${TOOLS.join(", ")}</p></div></body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      }
      return withCors(new Response(JSON.stringify(info, null, 2), { headers: { "Content-Type": "application/json" } }));
    }
    return withCors(new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: { "Content-Type": "application/json" } }));
  },

  /** Every 5 minutes: top up the KV log indexes, so tools only ever read a short tail. */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    if (!env.LOG_INDEX) return;
    const client = createPublicClient({ chain: mainnet, transport: http(env.RPC_URL || "https://ethereum-rpc.publicnode.com") }) as PublicClient;
    const results = await Promise.allSettled(Object.values(logSources(client)).map((s) => readLogs(s, env.LOG_INDEX, { persist: true })));
    const failed = results.filter((r) => r.status === "rejected").length;
    console.log(`log indexes: ${results.length - failed} ok, ${failed} failed`);
  },
} satisfies ExportedHandler<Env>;
