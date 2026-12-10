/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2, Pause, Play, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { FlowableClient, HistoricInstance, RuntimeInstance } from '../api/flowable';

interface RunExplorerDialogProps {
  isOpen: boolean;
  client: FlowableClient;
  defaultProcessKey: string;
  onAttach: (instanceId: string) => void;
  onClose: () => void;
}

type Mode = 'running' | 'finished' | 'all';

interface Row {
  id: string;
  key: string;
  businessKey?: string;
  startTime: string;
  finished: boolean;
  suspended: boolean;
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

const fromRuntime = (i: RuntimeInstance): Row => ({
  id: i.id,
  key: i.processDefinitionKey || i.processDefinitionId,
  businessKey: i.businessKey,
  startTime: i.startTime,
  finished: false,
  suspended: Boolean(i.suspended),
});

const fromHistoric = (i: HistoricInstance): Row => ({
  id: i.id,
  key: i.processDefinitionKey || i.processDefinitionId,
  businessKey: i.businessKey,
  startTime: i.startTime,
  finished: Boolean(i.endTime),
  suspended: false,
});

export const RunExplorerDialog: React.FC<RunExplorerDialogProps> = ({
  isOpen,
  client,
  defaultProcessKey,
  onAttach,
  onClose,
}) => {
  const [processKey, setProcessKey] = useState(defaultProcessKey);
  const [businessKey, setBusinessKey] = useState('');
  const [mode, setMode] = useState<Mode>('all');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);

  const reload = useCallback(
    async (overrides?: { processKey?: string; businessKey?: string; mode?: Mode }) => {
      const key = overrides?.processKey ?? processKey;
      const business = overrides?.businessKey ?? businessKey;
      const nextMode = overrides?.mode ?? mode;
      setLoading(true);
      setError(null);
      try {
        if (nextMode === 'running') {
          const list = await client.listRuntimeInstances({
            processDefinitionKey: key || undefined,
            businessKey: business || undefined,
          });
          setRows(list.map(fromRuntime));
        } else {
          const list = await client.listHistoricInstances({
            processDefinitionKey: key || undefined,
            businessKey: business || undefined,
            finished: nextMode === 'finished' ? true : undefined,
          });
          setRows(list.map(fromHistoric));
        }
      } catch (e) {
        setError((e as Error).message);
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [client, mode, processKey, businessKey]
  );

  useEffect(() => {
    if (!isOpen) return;
    setProcessKey(defaultProcessKey);
    setBusinessKey('');
    setMode('all');
    setRows([]);
    setError(null);
    void reload({ processKey: defaultProcessKey, businessKey: '', mode: 'all' });
    // Reload current filter when the dialog opens; filter inputs have an explicit Search button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const runAction = async (id: string, fn: () => Promise<unknown>) => {
    setActionId(id);
    setError(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setActionId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-6xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Flowable instances</h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              Running and historic process instances. Attach to inspect the trace and tasks in the RunDock.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-2 text-[11px]">
          <label className="flex items-center gap-1.5">
            <span className="text-slate-500">Process</span>
            <input
              value={processKey}
              onChange={(e) => setProcessKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void reload()}
              placeholder="processDefinitionKey"
              className="h-7 w-48 px-2 font-mono border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-slate-500">Business key</span>
            <input
              value={businessKey}
              onChange={(e) => setBusinessKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void reload()}
              placeholder="businessKey"
              className="h-7 w-44 px-2 font-mono border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none"
            />
          </label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
            className="h-7 px-2 text-[11px] border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All</option>
            <option value="running">Running</option>
            <option value="finished">Finished</option>
          </select>
          <button
            type="button"
            onClick={() => void reload()}
            disabled={loading}
            className="flex items-center gap-1 h-7 px-2.5 text-[11px] font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
            Search
          </button>
          <button
            type="button"
            onClick={() => void reload()}
            disabled={loading}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-md disabled:opacity-40"
            title="Reload"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {error && <span className="text-red-600 truncate max-w-md">{error}</span>}
        </div>

        <div className="flex-1 overflow-auto">
          {!rows.length && !loading ? (
            <div className="p-12 text-center text-sm text-slate-400">No instances found.</div>
          ) : (
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 text-left">
                <tr>
                  <th className="px-3 py-2">Instance</th>
                  <th className="px-3 py-2">Process</th>
                  <th className="px-3 py-2">Business key</th>
                  <th className="px-3 py-2">Started</th>
                  <th className="px-3 py-2">State</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono text-slate-700">{row.id}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{row.key}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{row.businessKey || '—'}</td>
                    <td className="px-3 py-2">{fmt(row.startTime)}</td>
                    <td className="px-3 py-2">
                      {row.finished ? (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">finished</span>
                      ) : row.suspended ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">suspended</span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">running</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onAttach(row.id);
                            onClose();
                          }}
                          className="flex items-center gap-1 px-2 py-1 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md"
                        >
                          <ExternalLink className="w-3 h-3" /> Attach
                        </button>
                        {!row.finished && (
                          <button
                            type="button"
                            disabled={actionId !== null}
                            onClick={() =>
                              void runAction(row.id, () => client.suspendProcessInstance(row.id, !row.suspended))
                            }
                            className="flex items-center gap-1 px-2 py-1 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-40"
                            title={row.suspended ? 'Activate' : 'Suspend'}
                          >
                            {row.suspended ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                            {row.suspended ? 'Activate' : 'Suspend'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={actionId !== null}
                          onClick={() => {
                            if (!window.confirm(`Delete ${row.finished ? 'historic ' : ''}instance ${row.id}?`)) return;
                            void runAction(row.id, () =>
                              row.finished
                                ? client.deleteHistoricProcessInstance(row.id)
                                : client.deleteProcessInstance(row.id)
                            );
                          }}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md disabled:opacity-40"
                          title="Delete instance"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-5 py-2 border-t border-slate-200 bg-slate-50 text-[10.5px] text-slate-500">
          Attach opens the instance in the RunDock. Deleting a runtime instance also removes its history.
        </div>
      </div>
    </div>
  );
};
