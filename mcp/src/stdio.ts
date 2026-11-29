#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

// RPC_URL: an Ethereum mainnet RPC (recommended). Falls back to a public RPC.
const server = createServer({ RPC_URL: process.env.RPC_URL });
await server.connect(new StdioServerTransport());
