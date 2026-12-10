/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CloudUpload, FileUp, Loader2, RefreshCw, Settings2, Trash2, X } from 'lucide-react';
import {
  FlowableClient,
  FlowableConfig,
  ProcessDefinition,
} from '../api/flowable';

interface FlowablePanelProps {
  isOpen: boolean;
  client: FlowableClient;
  config: FlowableConfig;
  onConfigChange: (cfg: FlowableConfig) => void;
  activeDefinitionKey: string | null;
  /** Called with the BPMN XML of the chosen registered definition. */
  onLoadDefinition: (def: ProcessDefinition, xml: string) => void;
  onClose: () => void;
  /** Bumps when something outside (e.g. "Deploy current") registered a definition. */
  reloadToken: number;
  /** Notify the app about deployments done from this panel. */
  onDeployed: (message: string) => void;
}

export const FlowablePanel: React.FC<FlowablePanelProps> = ({
  isOpen,
  client,
  config,
  onConfigChange,
  activeDefinitionKey,
  onLoadDefinition,
  onClose,
  reloadToken,
  onDeployed,
}) => {
  const [defs, setDefs] = useState<ProcessDefinition[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pickedFiles, setPickedFiles] = useState<File[]>([]);
  const [deploying, setDeploying] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDefs(await client.listDefinitions());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    if (isOpen) void reload();
  }, [isOpen, reload, reloadToken]);

  const deploy = async () => {
    if (!pickedFiles.length) return;
    setDeploying(true);
    setError(null);
    try {
      // one deployment => call activities can resolve each other
      const d = await client.deploy(pickedFiles.map((f) => ({ name: f.name, content: f })));
      onDeployed(`Registered ${pickedFiles.map((f) => f.name).join(', ')} (deployment ${d.id})`);
      setPickedFiles([]);
      await reload();
    } catch (e) {
      setError('Deploy failed: ' + (e as Error).message);
    } finally {
      setDeploying(false);
    }
  };

  const unregister = async (def: ProcessDefinition) => {
    const siblings = defs.filter((d) => d.deploymentId === def.deploymentId && d.id !== def.id);
    const msg =
      `Unregister "${def.name || def.key}" from Flowable?\n\n` +
      'This deletes its deployment including ALL versions in it and every running or finished instance of them.' +
      (siblings.length ? `\n\nThe same deployment also contains: ${siblings.map((d) => d.name || d.key).join(', ')}.` : '');
    if (!window.confirm(msg)) return;
    setDeletingId(def.id);
    setError(null);
    try {
      await client.deleteDeployment(def.deploymentId, true);
      onDeployed(`Unregistered ${def.name || def.key}`);
      await reload();
    } catch (e) {
      setError('Unregister failed: ' + (e as Error).message);
    } finally {
      setDeletingId(null);
    }
  };

  const load = async (def: ProcessDefinition) => {
    setLoadingId(def.id);
    setError(null);
    try {
      onLoadDefinition(def, await client.getDefinitionXml(def.id));
    } catch (e) {
      setError('Load failed: ' + (e as Error).message);
    } finally {
      setLoadingId(null);
    }
  };

  if (!isOpen) return null;

  const q = filter.trim().toLowerCase();
  const shown = defs.filter((d) => !q || `${d.name ?? ''} ${d.key}`.toLowerCase().includes(q));

  return (
    <aside className="w-full lg:w-80 shrink-0 h-full bg-white border-r border-slate-200 flex flex-col overflow-hidden z-10">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold text-slate-900">Flowable Server</div>
          <div className="text-[11px] text-slate-500 font-mono truncate">{config.baseUrl}</div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Connection settings"
            onClick={() => setShowSettings((s) => !s)}
            className={`p-1.5 rounded-md hover:bg-slate-100 ${showSettings ? 'text-blue-600' : 'text-slate-500'}`}
          >
            <Settings2 className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showSettings && (
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 space-y-2 text-xs">
          <label className="block">
            <span className="text-slate-500">REST base URL (proxied by Vite dev server)</span>
            <input
              value={config.baseUrl}
              onChange={(e) => onConfigChange({ ...config, baseUrl: e.target.value })}
              className="mt-0.5 w-full px-2 py-1 border border-slate-300 rounded font-mono"
            />
          </label>
          <div className="flex gap-2">
            <input
              value={config.username}
              onChange={(e) => onConfigChange({ ...config, username: e.target.value })}
              placeholder="user"
              className="w-1/2 px-2 py-1 border border-slate-300 rounded"
            />
            <input
              type="password"
              value={config.password}
              onChange={(e) => onConfigChange({ ...config, password: e.target.value })}
              placeholder="password"
              className="w-1/2 px-2 py-1 border border-slate-300 rounded"
            />
          </div>
          <p className="text-slate-500 m-0">
            Target of the proxy is set with <code>FLOWABLE_URL</code> when starting <code>npm run dev</code>.
          </p>
        </div>
      )}

      {/* Register */}
      <div className="px-4 py-3 border-b border-slate-200 space-y-2">
        <div className="text-xs font-semibold text-slate-900">Register BPMN files</div>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".xml,.bpmn,.bpmn20.xml,.dmn"
          className="hidden"
          onChange={(e) => {
            setPickedFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-dashed border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
        >
          <FileUp className="w-3.5 h-3.5" />
          {pickedFiles.length ? `${pickedFiles.length} file(s) selected` : 'Browse files…'}
        </button>
        {pickedFiles.length > 0 && (
          <ul className="text-[11px] font-mono text-slate-600 m-0 pl-4 list-disc">
            {pickedFiles.map((f) => (
              <li key={f.name}>{f.name}</li>
            ))}
          </ul>
        )}
        <button
          type="button"
          disabled={!pickedFiles.length || deploying}
          onClick={deploy}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg disabled:opacity-40 hover:bg-slate-800"
        >
          {deploying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
          Deploy to Flowable
        </button>
        <p className="text-[11px] text-slate-500 m-0">
          Select related flows together (e.g. a call activity and the process it calls).
        </p>
      </div>

      {/* Registered flows */}
      <div className="px-4 pt-3 pb-2 flex items-center gap-2">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter registered flows…"
          className="flex-1 px-2.5 py-1.5 text-xs bg-slate-100 rounded-lg focus:outline-none focus:bg-white border border-transparent focus:border-slate-300"
        />
        <button
          type="button"
          onClick={reload}
          title="Reload list"
          className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div className="mx-4 mb-2 px-3 py-2 text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-lg break-words">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 border-t border-slate-100">
        {shown.map((d) => (
          <div
            key={d.id}
            className={`group flex items-center hover:bg-slate-50 ${activeDefinitionKey === d.key ? 'bg-blue-50/70' : ''}`}
          >
            <button
              type="button"
              onClick={() => load(d)}
              className="flex-1 min-w-0 text-left pl-4 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">{d.name || d.key}</div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  {d.key} · v{d.version}
                </div>
              </div>
              {loadingId === d.id && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400 shrink-0" />}
            </button>
            <button
              type="button"
              title="Unregister (delete deployment)"
              aria-label={`Unregister ${d.name || d.key}`}
              disabled={deletingId === d.id}
              onClick={() => unregister(d)}
              className="px-3 py-2.5 text-slate-300 group-hover:text-slate-500 hover:!text-red-600 disabled:opacity-40"
            >
              {deletingId === d.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        ))}
        {!shown.length && !loading && !error && (
          <div className="px-4 py-6 text-xs text-slate-500 text-center">No registered flows. Deploy a BPMN file above.</div>
        )}
      </div>
    </aside>
  );
};
