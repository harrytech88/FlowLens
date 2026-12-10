/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, CloudUpload, List, Loader2, Play, Send, Trash2 } from 'lucide-react';
import { JobKind } from '../api/flowable';
import { RunSnapshot } from '../hooks/useFlowableRun';

interface RunDockProps {
  processKey: string;
  snapshot: RunSnapshot | null;
  error: string | null;
  busy: boolean;
  /** Editor XML differs from what was last registered in Flowable */
  isDirty: boolean;
  onRun: (vars: Record<string, unknown>) => void;
  onDeployAndRun: (vars: Record<string, unknown>) => void;
  onAttach: (pid: string) => void;
  onOpenExplorer?: () => void;
  onClear: () => void;
  onCompleteTask: (taskId: string, vars: Record<string, unknown>) => void;
  onSendMessage: (name: string) => void;
  onJobAction: (kind: JobKind, id: string) => void;
  onFocusNode: (nodeId: string) => void;
  nodeName: (id: string) => string | undefined;
  /** Structural order of node/flow ids; breaks ties between activities with identical timestamps */
  rankOf: (activityId: string) => number | undefined;
}

type Tab = 'trace' | 'tasks' | 'variables' | 'jobs';

const fmtTime = (t?: string | null) => (t ? t.replace('T', ' ').slice(11, 23) : '');
const fmtVal = (v: unknown) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? ''));

function parseVars(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) return {};
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
  } catch {
    return null;
  }
}

export const RunDock: React.FC<RunDockProps> = ({
  processKey,
  snapshot,
  error,
  busy,
  isDirty,
  onRun,
  onDeployAndRun,
  onAttach,
  onOpenExplorer,
  onClear,
  onCompleteTask,
  onSendMessage,
  onJobAction,
  onFocusNode,
  nodeName,
  rankOf,
}) => {
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<Tab>('trace');
  const [varsText, setVarsText] = useState('');
  const [varsError, setVarsError] = useState(false);
  const [attachId, setAttachId] = useState('');
  const [taskVars, setTaskVars] = useState<Record<string, string>>({});
  const [msgName, setMsgName] = useState('');

  const withVars = (fn: (v: Record<string, unknown>) => void) => () => {
    const v = parseVars(varsText);
    setVarsError(v === null);
    if (v) fn(v);
  };

  // Flowable gives all activities of one transaction the same timestamp -> order by time, then structure
  const ordered = useMemo(() => {
    if (!snapshot) return [];
    const time = (s?: string | null) => (s ? Date.parse(s) : Number.POSITIVE_INFINITY);
    return snapshot.activities
      .map((a, i) => ({ a, i }))
      .sort((x, y) => {
        const dt = time(x.a.startTime) - time(y.a.startTime);
        if (dt) return dt;
        const rx = rankOf(x.a.activityId) ?? Number.MAX_SAFE_INTEGER;
        const ry = rankOf(y.a.activityId) ?? Number.MAX_SAFE_INTEGER;
        if (rx !== ry) return rx - ry;
        const de = time(x.a.endTime) - time(y.a.endTime);
        return de || x.i - y.i;
      })
      .map((x) => x.a);
  }, [snapshot, rankOf]);

  const status = !snapshot
    ? null
    : snapshot.finished
    ? { text: 'finished', cls: 'bg-emerald-600' }
    : snapshot.jobs.some((j) => j.kind === 'deadletter-jobs')
    ? { text: 'running · failed jobs', cls: 'bg-red-600' }
    : { text: 'running', cls: 'bg-blue-600' };

  const tabs: Array<{ id: Tab; label: string; count?: number }> = [
    { id: 'trace', label: 'Trace', count: snapshot?.activities.length },
    { id: 'tasks', label: 'Tasks', count: snapshot?.tasks.length },
    { id: 'variables', label: 'Variables', count: snapshot?.variables.length },
    { id: 'jobs', label: 'Jobs', count: snapshot?.jobs.length },
  ];

  return (
    <div className="shrink-0 bg-white border-t border-slate-200 flex flex-col" style={{ height: open ? 300 : 44 }}>
      {/* Control bar */}
      <div className="h-11 shrink-0 px-3 flex items-center gap-2 border-b border-slate-100 text-xs">
        <button type="button" onClick={() => setOpen((o) => !o)} className="p-1 text-slate-500 hover:text-slate-900">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
        <span className="font-semibold text-slate-900 whitespace-nowrap">Run on Flowable</span>
        <span className="font-mono text-slate-500 truncate max-w-40" title={processKey}>
          {processKey}
        </span>
        <input
          value={varsText}
          onChange={(e) => {
            setVarsText(e.target.value);
            setVarsError(false);
          }}
          placeholder='Start variables, e.g. {"amount": 100}'
          className={`w-64 px-2 py-1 border rounded font-mono ${varsError ? 'border-red-400' : 'border-slate-300'}`}
        />
        <button
          type="button"
          disabled={busy}
          onClick={withVars(onRun)}
          title="Start the registered definition (latest version)"
          className="flex items-center gap-1 px-3 py-1.5 font-medium text-white bg-emerald-600 hover:bg-emerald-500 rounded-md disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
          Run
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={withVars(onDeployAndRun)}
          title="Register the XML currently in the editor, then start it"
          className={`flex items-center gap-1 px-3 py-1.5 font-medium rounded-md disabled:opacity-50 ${
            isDirty ? 'bg-amber-500 text-white hover:bg-amber-400' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <CloudUpload className="w-3.5 h-3.5" />
          <span className="whitespace-nowrap">Deploy &amp; Run{isDirty ? ' (changed)' : ''}</span>
        </button>

        <div className="flex-1" />

        {status && (
          <>
            <span className="font-mono text-slate-500 truncate max-w-48" title={snapshot!.instanceId}>
              {snapshot!.instanceId}
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[11px] text-white ${status.cls}`}>{status.text}</span>
            <button type="button" onClick={onClear} title="Clear run" className="p-1 text-slate-400 hover:text-slate-700">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
        {onOpenExplorer && (
          <button
            type="button"
            onClick={onOpenExplorer}
            className="flex items-center gap-1 px-2.5 py-1.5 font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md"
            title="Browse running and historic Flowable instances"
          >
            <List className="w-3.5 h-3.5" /> Instances
          </button>
        )}
        <input
          value={attachId}
          onChange={(e) => setAttachId(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && attachId.trim() && onAttach(attachId.trim())}
          placeholder="attach instance id ↵"
          className="w-40 px-2 py-1 border border-slate-300 rounded font-mono"
        />
      </div>

      {open && (
        <>
          {error && (
            <div className="px-3 py-1.5 text-[11px] text-red-800 bg-red-50 border-b border-red-200 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="break-all">{error}</span>
            </div>
          )}
          <div className="flex items-center gap-1 px-3 pt-1.5 border-b border-slate-100 text-xs">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 -mb-px border-b-2 font-medium ${
                  tab === t.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.label}
                {t.count ? <span className="ml-1 text-slate-400">({t.count})</span> : null}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-auto text-xs">
            {!snapshot ? (
              <div className="p-6 text-center text-slate-500">
                Press <b>Run</b> to start <span className="font-mono">{processKey}</span> on Flowable. Nodes on the canvas
                will light up as the trace arrives.
              </div>
            ) : tab === 'trace' ? (
              <table className="w-full">
                <thead className="sticky top-0 bg-slate-50 text-slate-500 text-left">
                  <tr>
                    <th className="px-3 py-1.5">Activity</th>
                    <th className="px-3 py-1.5">Type</th>
                    <th className="px-3 py-1.5">Start</th>
                    <th className="px-3 py-1.5">End</th>
                    <th className="px-3 py-1.5">ms</th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.map((a) => {
                    const own = a.processInstanceId === snapshot.instanceId;
                    return (
                      <tr
                        key={a.id}
                        onClick={() => own && onFocusNode(a.activityId)}
                        className={`border-t border-slate-100 ${own ? 'cursor-pointer hover:bg-slate-50' : 'text-slate-500'}`}
                      >
                        <td className="px-3 py-1">
                          {a.activityName || nodeName(a.activityId) || a.activityId}
                          {!own && <span className="ml-1 text-[10px] text-teal-700">(child instance)</span>}
                          {a.calledProcessInstanceId && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAttach(a.calledProcessInstanceId!);
                              }}
                              className="ml-2 px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 hover:bg-teal-100 text-[10px] font-medium"
                            >
                              Open child
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-1 font-mono text-slate-500">{a.activityType}</td>
                        <td className="px-3 py-1 font-mono">{fmtTime(a.startTime)}</td>
                        <td className="px-3 py-1 font-mono">
                          {a.endTime ? fmtTime(a.endTime) : <span className="text-blue-600 font-semibold">active</span>}
                        </td>
                        <td className="px-3 py-1 font-mono">{a.durationInMillis ?? ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : tab === 'tasks' ? (
              <div className="p-3 space-y-3">
                {snapshot.tasks.length === 0 && <div className="text-slate-500">No open tasks.</div>}
                {snapshot.tasks.map((t) => (
                  <div key={t.id} className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2">
                    <button
                      type="button"
                      className="text-left min-w-0 flex-1"
                      onClick={() => onFocusNode(t.taskDefinitionKey)}
                    >
                      <div className="font-semibold text-slate-900 truncate">{t.name}</div>
                      <div className="font-mono text-[11px] text-slate-500 truncate">
                        {t.id} {t.assignee ? `· ${t.assignee}` : ''}
                      </div>
                    </button>
                    <input
                      value={taskVars[t.id] ?? ''}
                      onChange={(e) => setTaskVars((s) => ({ ...s, [t.id]: e.target.value }))}
                      placeholder='{"approved": true}'
                      className="w-56 px-2 py-1 border border-slate-300 rounded font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const v = parseVars(taskVars[t.id] ?? '');
                        if (v) onCompleteTask(t.id, v);
                      }}
                      className="px-3 py-1.5 font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md"
                    >
                      Complete
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                  <span className="text-slate-500">Send message to instance</span>
                  <input
                    value={msgName}
                    onChange={(e) => setMsgName(e.target.value)}
                    placeholder="messageName"
                    className="w-48 px-2 py-1 border border-slate-300 rounded font-mono"
                  />
                  <button
                    type="button"
                    disabled={!msgName.trim()}
                    onClick={() => onSendMessage(msgName.trim())}
                    className="flex items-center gap-1 px-3 py-1.5 font-medium bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-40"
                  >
                    <Send className="w-3 h-3" /> Send
                  </button>
                </div>
              </div>
            ) : tab === 'variables' ? (
              <table className="w-full">
                <tbody>
                  {snapshot.variables.map((v) => (
                    <tr key={v.name} className="border-t border-slate-100 first:border-t-0">
                      <td className="px-3 py-1 font-mono font-semibold w-56">{v.name}</td>
                      <td className="px-3 py-1 font-mono text-slate-700 break-all">{fmtVal(v.value)}</td>
                    </tr>
                  ))}
                  {!snapshot.variables.length && (
                    <tr>
                      <td className="p-4 text-slate-500">No variables.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full">
                <thead className="sticky top-0 bg-slate-50 text-slate-500 text-left">
                  <tr>
                    <th className="px-3 py-1.5">Type</th>
                    <th className="px-3 py-1.5">Element</th>
                    <th className="px-3 py-1.5">Retries</th>
                    <th className="px-3 py-1.5">Due</th>
                    <th className="px-3 py-1.5">Error</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {snapshot.jobs.map((j) => (
                    <tr key={j.id} className="border-t border-slate-100">
                      <td className="px-3 py-1 font-mono">{j.kind}</td>
                      <td className="px-3 py-1">
                        <button type="button" className="underline" onClick={() => j.elementId && onFocusNode(j.elementId)}>
                          {j.elementName || j.elementId}
                        </button>
                      </td>
                      <td className="px-3 py-1">{j.retries}</td>
                      <td className="px-3 py-1 font-mono">{fmtTime(j.dueDate)}</td>
                      <td className="px-3 py-1 text-red-700 font-mono break-all max-w-md">{j.exceptionMessage}</td>
                      <td className="px-3 py-1">
                        <button
                          type="button"
                          onClick={() => onJobAction(j.kind, j.id)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded"
                        >
                          {j.kind === 'jobs' ? 'run now' : j.kind === 'timer-jobs' ? 'fire now' : 'retry'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!snapshot.jobs.length && (
                    <tr>
                      <td className="p-4 text-slate-500" colSpan={6}>
                        No jobs.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
};
