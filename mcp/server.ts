/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

/**
 * FlowLens MCP + sync server.
 *
 *   /mcp                       MCP over Streamable HTTP (for Claude Code, Codex, Cursor, ...)
 *   /flowlens/state            GET  current project           (browser + stdio bridge)
 *   /flowlens/events           SSE  agent edits -> browser
 *   /flowlens/browser/*        POST browser pushes its project / selection
 *   /flowlens/agent/*          POST used by the stdio bridge (mcp/stdio.ts)
 *
 * `npm run dev` starts this automatically and proxies /mcp and /flowlens through the Vite port,
 * so the MCP URL is http://localhost:3000/mcp. Standalone: `npm run mcp`.
 *
 * Env: FLOWLENS_MCP_PORT (3737), FLOWLENS_MCP_TOKEN (optional bearer token), FLOWLENS_DATA_DIR,
 *      FLOWABLE_URL / FLOWABLE_USER / FLOWABLE_PASSWORD (used by the flowable_* tools).
 */
import './dom';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { parseBpmnXml } from '../src/utils/bpmnParser';
import { parseDmnXml } from '../src/utils/dmnParser';
import { fileKind } from '../src/utils/projectFiles';
import { MemoryStore } from './store';
import { createMcpServer } from './tools';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const PORT = Number(process.env.FLOWLENS_MCP_PORT || 3737);
const TOKEN = process.env.FLOWLENS_MCP_TOKEN || '';
const store = new MemoryStore(process.env.FLOWLENS_DATA_DIR || path.join(root, '.flowlens'));

const isLocalOrigin = (o: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(o);

async function readJson(req: http.IncomingMessage): Promise<any> {
  let raw = '';
  for await (const c of req) {
    raw += c;
    if (raw.length > 20_000_000) throw new Error('Body too large');
  }
  return raw ? JSON.parse(raw) : undefined;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const send = (code: number, body: unknown) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  try {
    // Block cross-site requests from web pages (DNS rebinding / CSRF against localhost).
    const origin = req.headers.origin;
    if (origin && !isLocalOrigin(origin)) return send(403, { message: `Origin ${origin} is not allowed` });

    const needsAuth = url.pathname.startsWith('/mcp') || url.pathname.startsWith('/flowlens/agent');
    if (TOKEN && needsAuth && req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { message: 'Missing or invalid bearer token' });

    // ---------------- MCP (stateless streamable HTTP) ----------------
    if (url.pathname === '/mcp') {
      const mcp = createMcpServer(store);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => {
        void transport.close();
        void mcp.close();
      });
      await mcp.connect(transport);
      const body = req.method === 'POST' ? await readJson(req) : undefined;
      await transport.handleRequest(req, res, body);
      return;
    }

    // ---------------- state API ----------------
    if (url.pathname === '/flowlens/state' && req.method === 'GET') return send(200, await store.get());

    if (url.pathname === '/flowlens/info' && req.method === 'GET') {
      return send(200, {
        mcpPath: '/mcp',
        stdioScript: path.join(root, 'mcp', 'stdio.ts'),
        appRoot: root,
        tokenRequired: Boolean(TOKEN),
        browsers: store.clientCount,
      });
    }

    if (url.pathname === '/flowlens/events' && req.method === 'GET') {
      store.addClient(res);
      return;
    }

    if (url.pathname === '/flowlens/browser/state' && req.method === 'POST') {
      const body = await readJson(req);
      if (Array.isArray(body.files)) {
        const files = body.files.filter(
          (f: any) => f && typeof f.name === 'string' && typeof f.xml === 'string' && f.xml.trim()
        );
        if (!files.length) return send(400, { message: 'files required' });
        const activeFileName =
          typeof body.activeFileName === 'string' && files.some((f: any) => f.name === body.activeFileName)
            ? body.activeFileName
            : files[0].name;
        return send(200, {
          version: store.browserPush(files, activeFileName, body.activeProcessId).version,
        });
      }
      // Backward compatibility: old single-file client.
      const { xml, fileName } = body;
      if (typeof xml !== 'string' || !xml.trim()) return send(400, { message: 'files or xml required' });
      const name = fileName || 'project.bpmn20.xml';
      return send(200, {
        version: store.browserPush([{ name, xml, kind: /\.dmn$/i.test(name) ? 'dmn' : 'bpmn' }], name).version,
      });
    }

    if (url.pathname === '/flowlens/browser/selection' && req.method === 'POST') {
      const { ids } = await readJson(req);
      store.browserSelection(Array.isArray(ids) ? ids.filter((x: unknown) => typeof x === 'string') : []);
      return send(200, { ok: true });
    }

    // ---------------- agent API (stdio bridge) ----------------
    if (url.pathname === '/flowlens/agent/update' && req.method === 'POST') {
      const { xml, fileName, label } = await readJson(req);
      const target = fileName || (await store.get()).activeFileName;
      if (fileKind(target) === 'dmn') parseDmnXml(xml);
      else parseBpmnXml(xml);
      return send(200, await store.update(xml, { fileName, label: label || 'agent' }));
    }
    if (url.pathname === '/flowlens/agent/files' && req.method === 'POST') {
      const { files, activeFileName, activeProcessId, label } = await readJson(req);
      if (!Array.isArray(files) || !files.length) return send(400, { message: 'files required' });
      for (const f of files) {
        if (!f || typeof f.name !== 'string' || typeof f.xml !== 'string') return send(400, { message: 'invalid file entry' });
        if ((f.kind ?? fileKind(f.name)) === 'dmn') parseDmnXml(f.xml);
        else parseBpmnXml(f.xml);
      }
      return send(200, await store.setFiles(files, activeFileName || files[0].name, {
        label: label || 'agent',
        activeProcessId,
      }));
    }
    if (url.pathname === '/flowlens/agent/delete-file' && req.method === 'POST') {
      const { fileName, label } = await readJson(req);
      try {
        return send(200, await store.deleteFile(fileName, { label: label || 'agent' }));
      } catch (e) {
        return send(409, { message: (e as Error).message });
      }
    }
    if (url.pathname === '/flowlens/agent/rename-file' && req.method === 'POST') {
      const { fileName, newName, label } = await readJson(req);
      try {
        return send(200, await store.renameFile(fileName, newName, { label: label || 'agent' }));
      } catch (e) {
        return send(409, { message: (e as Error).message });
      }
    }
    if (url.pathname === '/flowlens/agent/select-file' && req.method === 'POST') {
      const { fileName, activeProcessId } = await readJson(req);
      try {
        return send(200, await store.setActiveFile(fileName, activeProcessId));
      } catch (e) {
        return send(404, { message: (e as Error).message });
      }
    }
    if (url.pathname === '/flowlens/agent/undo' && req.method === 'POST') {
      try {
        return send(200, { state: await store.undo() });
      } catch (e) {
        return send(409, { message: (e as Error).message });
      }
    }
    if (url.pathname === '/flowlens/agent/select' && req.method === 'POST') {
      await store.select((await readJson(req))?.ids ?? []);
      return send(200, { ok: true });
    }

    send(404, { message: 'Not found' });
  } catch (e) {
    if (!res.headersSent) send(500, { message: (e as Error).message });
    else res.end();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[flowlens-mcp] listening on http://127.0.0.1:${PORT}  (MCP: /mcp)${TOKEN ? '  [token required]' : ''}`);
});
server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') console.log(`[flowlens-mcp] port ${PORT} already in use - assuming another FlowLens MCP server is running.`);
  else console.error('[flowlens-mcp]', e);
});
