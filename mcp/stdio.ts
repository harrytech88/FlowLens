/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

/**
 * MCP over stdio for clients that cannot use HTTP (e.g. Claude Desktop, older Codex).
 * It talks to the running FlowLens dev server:
 *   FLOWLENS_URL=http://localhost:3000 npx tsx mcp/stdio.ts
 * (optional FLOWLENS_MCP_TOKEN, and FLOWABLE_* for the flowable_* tools)
 */
import './dom';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { RemoteStore } from './store';
import { createMcpServer } from './tools';

const base = process.env.FLOWLENS_URL || 'http://localhost:3000';
const server = createMcpServer(new RemoteStore(base, process.env.FLOWLENS_MCP_TOKEN));
await server.connect(new StdioServerTransport());
console.error(`[flowlens-mcp] stdio bridge ready -> ${base}`);
