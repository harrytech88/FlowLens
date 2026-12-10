/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { SyncStatus } from '../sync/useProjectSync';

interface Info {
  stdioScript: string;
  appRoot: string;
  tokenRequired: boolean;
  browsers: number;
}

const Snippet: React.FC<{ title: string; note?: string; code: string }> = ({ title, note, code }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold text-slate-900">{title}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {note && <p className="text-[11px] text-slate-500 m-0 mb-1">{note}</p>}
      <pre className="m-0 p-2.5 bg-slate-900 text-slate-100 rounded-lg text-[11px] overflow-x-auto leading-relaxed">{code}</pre>
    </div>
  );
};

export const McpConnectDialog: React.FC<{ status: SyncStatus; onClose: () => void }> = ({ status, onClose }) => {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    fetch('/flowlens/info')
      .then((r) => (r.ok ? r.json() : null))
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);

  const url = `${window.location.origin}/mcp`;
  const base = window.location.origin;
  const script = (info?.stdioScript ?? 'mcp/stdio.ts').replace(/\\/g, '/');
  const token = info?.tokenRequired;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label="Connect AI agent">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-slate-900">Connect an AI agent (MCP)</div>
            <div className="text-[11px] text-slate-500">
              Agents such as Claude Code or Codex can read, analyze and edit the project open in this window.
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto text-xs text-slate-700">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${status === 'connected' ? 'bg-emerald-500' : status === 'connecting' ? 'bg-amber-400' : 'bg-red-500'}`} />
            <span>
              {status === 'connected'
                ? 'Bridge connected: agents see the live project and their edits appear here immediately.'
                : status === 'connecting'
                ? 'Connecting to the MCP bridge…'
                : 'MCP bridge not reachable. Start the app with `npm run dev` (set FLOWLENS_MCP=false only if you want it off).'}
            </span>
          </div>

          <Snippet title="Claude Code" code={`claude mcp add --transport http flowlens ${url}${token ? ' --header "Authorization: Bearer $FLOWLENS_MCP_TOKEN"' : ''}`} />
          <Snippet
            title="Codex (~/.codex/config.toml)"
            note="HTTP:"
            code={`[mcp_servers.flowlens]\nurl = "${url}"${token ? '\nbearer_token_env_var = "FLOWLENS_MCP_TOKEN"' : ''}`}
          />
          <Snippet
            title="stdio (Claude Desktop, Cursor, older Codex)"
            note="Runs a small bridge that talks to this app:"
            code={JSON.stringify(
              { mcpServers: { flowlens: { command: 'npx', args: ['tsx', script], env: { FLOWLENS_URL: base, ...(token ? { FLOWLENS_MCP_TOKEN: '<token>' } : {}) } } } },
              null,
              2
            )}
          />
          <p className="m-0 text-[11px] text-slate-500">
            Try: “Call get_project, analyze it and fix the errors”, or “Add an approval step with a 2 hour SLA after the HTTP call”. Every agent change can be undone with the <code>undo</code> tool; the project is also persisted in <code>.flowlens/</code>. Optional: set <code>FLOWLENS_MCP_TOKEN</code> to require a bearer token.
          </p>
        </div>
      </div>
    </div>
  );
};
