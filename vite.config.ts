/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';
import {spawn, type ChildProcess} from 'node:child_process';
import fs from 'node:fs';

const flowableTarget = process.env.FLOWABLE_URL || 'http://localhost:8080/flowable-ui/process-api';
const flowableProxy = {
  '/api': {
    target: flowableTarget,
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/api/, ''),
    // Per-request target (set from the UI's base URL setting) so absolute URLs also avoid CORS
    router: (req: any) => req.headers['x-flowable-target'] || flowableTarget,
    configure: (proxy: any) => {
      proxy.on('proxyReq', (proxyReq: any) => {
        proxyReq.removeHeader('origin'); // Flowable (Spring) rejects foreign Origins
        proxyReq.removeHeader('referer');
        proxyReq.removeHeader('x-flowable-target');
      });
    },
  },
};

/**
 * MCP server (mcp/server.ts): lets agents such as Claude Code or Codex read/edit the open project.
 * It runs as a child process next to the dev server and is reachable through the Vite port:
 *   MCP URL  http://localhost:<vite-port>/mcp      (disable with FLOWLENS_MCP=false)
 */
const mcpPort = Number(process.env.FLOWLENS_MCP_PORT || 3737);
const mcpTarget = `http://127.0.0.1:${mcpPort}`;
const mcpProxy = {
  '/mcp': { target: mcpTarget, changeOrigin: false },
  '/flowlens': { target: mcpTarget, changeOrigin: false },
};

function mcpLauncher(): Plugin {
  let child: ChildProcess | null = null;
  return {
    name: 'flowlens-mcp-launcher',
    apply: 'serve',
    configureServer(server) {
      if (process.env.FLOWLENS_MCP === 'false') return;
      const tsx = path.resolve(import.meta.dirname, 'node_modules/tsx/dist/cli.mjs');
      if (!fs.existsSync(tsx)) {
        console.warn('[flowlens-mcp] tsx not installed, MCP server not started');
        return;
      }
      child = spawn(process.execPath, [tsx, 'mcp/server.ts'], {
        cwd: import.meta.dirname,
        env: { ...process.env, FLOWLENS_MCP_PORT: String(mcpPort) },
        stdio: 'inherit',
      });
      const stop = () => {
        child?.kill();
        child = null;
      };
      server.httpServer?.once('close', stop);
      process.once('exit', stop);
    },
  };
}

/**
 * LLM proxy (OpenAI-compatible Chat Completions API: OpenAI, Gemini, Azure, OpenRouter, Ollama, vLLM...).
 *   POST /llm/plan   { system, prompt } -> { text }
 *   GET  /llm/status                    -> { configured, model, baseUrl }
 * Configuration (environment or .env.local; the key never reaches the browser):
 *   LLM_BASE_URL   default https://generativelanguage.googleapis.com/v1beta/openai
 *   LLM_MODEL      default gemini-2.5-flash
 *   LLM_API_KEY    (falls back to GEMINI_API_KEY). Optional when LLM_BASE_URL points to a local server.
 *   LLM_JSON_MODE  "false" to omit response_format for providers that reject it (default true)
 * Responds 503 when not configured so the UI can fall back to the keyword matcher.
 */
function llmSettings(env: Record<string, string>) {
  const explicitBase = env.LLM_BASE_URL?.trim();
  const apiKey = (env.LLM_API_KEY || env.GEMINI_API_KEY || '').trim();
  const usable = apiKey && apiKey !== 'MY_GEMINI_API_KEY' ? apiKey : '';
  return {
    baseUrl: (explicitBase || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/+$/, ''),
    model: env.LLM_MODEL?.trim() || 'gemini-2.5-flash',
    apiKey: usable,
    jsonMode: env.LLM_JSON_MODE !== 'false',
    // a self-hosted endpoint may not need a key; the default (Gemini) always does
    configured: Boolean(usable || explicitBase),
  };
}

function llmPlugin(env: Record<string, string>): Plugin {
  const cfg = llmSettings(env);
  const handler = async (req: any, res: any, next: () => void) => {
    const url: string = req.url || '';
    const send = (code: number, body: unknown) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(body));
    };
    if (url.startsWith('/llm/status') && req.method === 'GET') {
      return send(200, { configured: cfg.configured, model: cfg.model, baseUrl: cfg.baseUrl });
    }
    if (!url.startsWith('/llm/plan') || req.method !== 'POST') return next();
    if (!cfg.configured) return send(503, { message: 'LLM is not configured (set LLM_API_KEY)' });

    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      const { system, prompt, history } = JSON.parse(raw);
      // optional earlier turns of a conversation (oldest first)
      const past = (Array.isArray(history) ? history : [])
        .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
        .slice(-12)
        .map((m: any) => ({ role: m.role, content: m.content.slice(0, 4000) }));
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.2,
          ...(cfg.jsonMode ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: system },
            ...past,
            { role: 'user', content: prompt },
          ],
        }),
      });
      const text = await r.text();
      let j: any = {};
      try {
        j = JSON.parse(text);
      } catch {
        /* non-JSON error body */
      }
      if (!r.ok) return send(502, { message: j?.error?.message || j?.message || `LLM error ${r.status}: ${text.slice(0, 200)}` });
      const content = j?.choices?.[0]?.message?.content;
      const out = Array.isArray(content) ? content.map((p: any) => p?.text ?? '').join('') : content;
      if (!out) return send(502, { message: 'Empty response from the model' });
      send(200, { text: out });
    } catch (e) {
      send(502, { message: (e as Error).message });
    }
  };
  return {
    name: 'llm-proxy',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...(process.env as Record<string, string>) };
  return {
    preview: { proxy: { ...flowableProxy, ...mcpProxy } },
    plugins: [react(), tailwindcss(), llmPlugin(env), mcpLauncher()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      proxy: { ...flowableProxy, ...mcpProxy },
    },
  };
});
