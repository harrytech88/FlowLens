/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Search, Sparkles, X } from 'lucide-react';
import {
  CATALOG_GROUPS,
  CatalogEntry,
  FLOWABLE_NODE_CATALOG,
  getCatalogEntry,
} from '../data/flowableNodeCatalog';
import {
  clampMaxNodes,
  fetchLlmStatus,
  getNodeAssistant,
  HARD_MAX_NODES,
  LlmStatus,
  loadMaxNodes,
  NodePlan,
  saveMaxNodes,
} from '../ai/nodeAssistant';
import { BpmnNode, ParsedBpmnDiagram } from '../types/bpmn';
import { AddNodeOptions } from '../utils/bpmnEditor';

interface AddNodeDialogProps {
  diagram: ParsedBpmnDiagram;
  xmlText: string;
  selectedNode: BpmnNode | null;
  onAdd: (entry: CatalogEntry, opts: AddNodeOptions) => string | null; // returns error text
  onApplyPlan: (plan: NodePlan, parentId: string | null) => string | null; // returns error text
  onClose: () => void;
}

const CONTAINERS = new Set(['subProcess', 'adHocSubProcess', 'transaction']);
const HOSTS = new Set([
  'userTask', 'serviceTask', 'scriptTask', 'businessRuleTask', 'sendTask', 'receiveTask',
  'manualTask', 'task', 'callActivity', 'subProcess', 'adHocSubProcess', 'transaction',
]);

export const AddNodeDialog: React.FC<AddNodeDialogProps> = ({ diagram, selectedNode, onAdd, onApplyPlan, onClose }) => {
  const [query, setQuery] = useState('');
  const [entry, setEntry] = useState<CatalogEntry | null>(null);
  const [name, setName] = useState('');
  const [connect, setConnect] = useState<boolean>(Boolean(selectedNode && selectedNode.type !== 'textAnnotation'));
  const [parentId, setParentId] = useState<string>(selectedNode && CONTAINERS.has(selectedNode.type) ? selectedNode.id : '');
  const [hostId, setHostId] = useState<string>(selectedNode && HOSTS.has(selectedNode.type) ? selectedNode.id : '');
  const [prompt, setPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [maxNodes, setMaxNodes] = useState<number>(loadMaxNodes);
  const [llm, setLlm] = useState<LlmStatus | null>(null);
  useEffect(() => {
    void fetchLlmStatus().then(setLlm);
  }, []);
  // inline script (script tasks) and optional listener script (any node)
  const [scriptFormat, setScriptFormat] = useState('javascript');
  const [scriptBody, setScriptBody] = useState('');
  const [listenerScript, setListenerScript] = useState('');
  const [listenerEvent, setListenerEvent] = useState<'start' | 'end'>('start');
  const [plan, setPlan] = useState<NodePlan | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      CATALOG_GROUPS.map((g) => ({
        group: g,
        items: FLOWABLE_NODE_CATALOG.filter(
          (e) =>
            e.group === g &&
            (!q || `${e.label} ${e.description} ${e.element} ${(e.keywords ?? []).join(' ')}`.toLowerCase().includes(q))
        ),
      })).filter((g) => g.items.length),
    [q]
  );

  const pick = (e: CatalogEntry) => {
    setEntry(e);
    setName(e.defaultName);
    setScriptFormat(e.attrs?.scriptFormat ?? 'javascript');
    setScriptBody(e.script ?? '');
    setListenerScript('');
    setError(null);
  };

  const runAssistant = async () => {
    if (!prompt.trim()) return;
    setAiBusy(true);
    setAiNote(null);
    try {
      const p = await getNodeAssistant().plan(prompt, { diagram, selectedNodeId: selectedNode?.id, maxNodes });
      setPlan(p);
      setSkipped(new Set());
      setEntry(null);
      setError(null);
      setAiNote(p.rationale ?? null);
    } catch (err) {
      setAiNote('Assistant failed: ' + (err as Error).message);
    } finally {
      setAiBusy(false);
    }
  };

  const submit = () => {
    if (!entry) return;
    const err = onAdd(entry, {
      name,
      connectFromId: connect && !entry.needsHost ? selectedNode?.id ?? null : null,
      parentId: parentId || null,
      hostId: entry.needsHost ? hostId || null : null,
      changes: {
        ...(entry.supportsScript ? { script: scriptBody, attrs: { scriptFormat } } : {}),
        ...(listenerScript.trim()
          ? {
              listeners: [
                {
                  kind: 'executionListener' as const,
                  event: listenerEvent,
                  implementationType: 'script' as const,
                  implementation: 'script',
                  scriptFormat,
                  scriptCode: listenerScript,
                  fields: [],
                },
              ],
            }
          : {}),
      },
    });
    if (err) setError(err);
  };

  const submitPlan = () => {
    if (!plan) return;
    const kept = plan.nodes.filter((n) => !skipped.has(n.ref));
    const keptRefs = new Set(kept.map((n) => n.ref));
    const filtered: NodePlan = {
      ...plan,
      nodes: kept,
      connections: plan.connections.filter(
        (c) => (keptRefs.has(c.from) || !plan.nodes.some((n) => n.ref === c.from)) && (keptRefs.has(c.to) || !plan.nodes.some((n) => n.ref === c.to))
      ),
    };
    const err = onApplyPlan(filtered, parentId || null);
    if (err) setError(err);
  };

  const containers = diagram.nodes.filter((n) => CONTAINERS.has(n.type));
  const hosts = diagram.nodes.filter((n) => HOSTS.has(n.type));

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label="Add node">
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-4xl h-[80vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-slate-900">Add node</div>
            <div className="text-[11px] text-slate-500">All Flowable-executable BPMN elements</div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* AI prompt */}
        <div className="px-5 py-3 border-b border-slate-200 bg-violet-50/50">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-600 shrink-0" />
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runAssistant()}
              placeholder="Describe the flow, e.g. “call the orders API, if it fails notify support by mail, otherwise ask a manager to approve”"
              className="flex-1 px-3 py-1.5 text-xs border border-violet-200 rounded-md bg-white focus:outline-none focus:border-violet-500"
            />
            <label className="flex items-center gap-1 text-[11px] text-slate-600 whitespace-nowrap" title="Maximum number of nodes the AI may create at once">
              Max nodes
              <input
                type="number"
                min={1}
                max={HARD_MAX_NODES}
                value={maxNodes}
                onChange={(e) => {
                  const v = clampMaxNodes(parseInt(e.target.value, 10));
                  setMaxNodes(v);
                  saveMaxNodes(v);
                }}
                className="w-14 px-1.5 py-1 text-xs border border-violet-200 rounded-md bg-white"
              />
            </label>
            <button
              type="button"
              disabled={aiBusy || !prompt.trim()}
              onClick={runAssistant}
              className="px-3 py-1.5 text-xs font-medium text-white bg-violet-600 rounded-md disabled:opacity-40 hover:bg-violet-500"
            >
              {aiBusy ? 'Generating…' : 'Generate'}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 mb-0 ml-6">
            {aiNote ?? (llm?.configured
              ? `Model: ${llm.model} — creates up to ${maxNodes} connected nodes at once from any Flowable node type.`
              : 'No LLM configured on the dev server (set LLM_API_KEY, optionally LLM_BASE_URL and LLM_MODEL): only a single node is suggested.')}
          </p>
        </div>

        <div className="flex-1 min-h-0 flex">
          {/* Catalog */}
          <div className="w-3/5 border-r border-slate-200 flex flex-col min-h-0">
            <div className="px-4 py-2 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-6 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search node types…"
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-100 rounded-lg focus:outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-4">
              {groups.map(({ group, items }) => (
                <div key={group}>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">{group}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {items.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => pick(e)}
                        className={`text-left p-2.5 rounded-lg border transition-colors ${
                          entry?.id === e.id ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900">{e.label}</div>
                        <div className="text-[11px] text-slate-500 leading-snug mt-0.5 line-clamp-2">{e.description}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Configure */}
          <div className="w-2/5 p-5 overflow-y-auto">
            {plan && !entry ? (
              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    AI plan · {plan.nodes.length - skipped.size} of {plan.nodes.length} nodes
                  </div>
                  <p className="text-slate-500 m-0">Untick steps you don't want. Everything stays editable afterwards.</p>
                </div>
                <ol className="space-y-1.5 list-none p-0 m-0">
                  {plan.nodes.map((n) => {
                    const e = getCatalogEntry(n.catalogId);
                    const outs = plan.connections.filter((c) => c.from === n.ref);
                    return (
                      <li key={n.ref} className={`border rounded-lg p-2 ${skipped.has(n.ref) ? 'opacity-40' : ''}`}>
                        <label className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={!skipped.has(n.ref)}
                            onChange={(ev) =>
                              setSkipped((s) => {
                                const next = new Set(s);
                                if (ev.target.checked) next.delete(n.ref);
                                else next.add(n.ref);
                                return next;
                              })
                            }
                          />
                          <span className="min-w-0">
                            <span className="font-semibold text-slate-900">{n.name || e?.defaultName}</span>
                            <span className="block text-[11px] text-slate-500">{e?.label}</span>
                            {outs.map((c, i) => (
                              <span key={i} className="block text-[11px] font-mono text-blue-700 truncate">
                                → {plan.nodes.find((x) => x.ref === c.to)?.name ?? c.to}
                                {c.name ? ` [${c.name}]` : ''}
                                {c.condition ? ` if ${c.condition}` : ''}
                                {c.isDefault ? ' (default)' : ''}
                              </span>
                            ))}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ol>
                {plan.warnings && plan.warnings.length > 0 && (
                  <ul className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 m-0 pl-5 list-disc">
                    {plan.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
                <label className="block">
                  <span className="block text-[11px] text-slate-500 mb-0.5">Create inside</span>
                  <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md">
                    <option value="">Process (top level)</option>
                    {containers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (#{c.id})
                      </option>
                    ))}
                  </select>
                </label>
                {error && <div className="text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">{error}</div>}
                <button
                  type="button"
                  disabled={plan.nodes.length === skipped.size}
                  onClick={submitPlan}
                  className="w-full px-3 py-2 font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-lg disabled:opacity-40"
                >
                  Add {plan.nodes.length - skipped.size} node(s) to diagram
                </button>
              </div>
            ) : !entry ? (
              <div className="text-xs text-slate-500">Pick a node type on the left, or describe the flow above.</div>
            ) : (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{entry.label}</div>
                  <div className="font-mono text-[11px] text-slate-500">&lt;{entry.element}&gt;</div>
                  <p className="text-slate-600 mt-1">{entry.description}</p>
                </div>

                <label className="block">
                  <span className="block text-[11px] text-slate-500 mb-0.5">Name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </label>

                {entry.supportsScript && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-500">Script</span>
                      <select
                        value={scriptFormat}
                        onChange={(e) => setScriptFormat(e.target.value)}
                        className="px-1.5 py-0.5 border border-slate-300 rounded text-[11px]"
                      >
                        <option>javascript</option>
                        <option>groovy</option>
                        <option>juel</option>
                      </select>
                    </div>
                    <textarea
                      value={scriptBody}
                      onChange={(e) => setScriptBody(e.target.value)}
                      rows={6}
                      spellCheck={false}
                      placeholder="execution.setVariable('result', 'ok');"
                      className="w-full p-2 font-mono text-[11.5px] text-emerald-300 bg-[#0B1120] rounded-md leading-relaxed focus:outline-none"
                    />
                  </div>
                )}

                {entry.element !== 'textAnnotation' && (
                  <details className="border border-slate-200 rounded-md px-2.5 py-1.5" open={!!listenerScript}>
                    <summary className="cursor-pointer text-[11px] text-slate-600">
                      Listener script (runs when the node starts or ends)
                    </summary>
                    <div className="space-y-1.5 mt-2">
                      <select
                        value={listenerEvent}
                        onChange={(e) => setListenerEvent(e.target.value as 'start' | 'end')}
                        className="px-1.5 py-1 border border-slate-300 rounded text-[11px]"
                      >
                        <option value="start">on start</option>
                        <option value="end">on end</option>
                      </select>
                      <textarea
                        value={listenerScript}
                        onChange={(e) => setListenerScript(e.target.value)}
                        rows={4}
                        spellCheck={false}
                        placeholder="execution.setVariable('startedAt', new Date().toString());"
                        className="w-full p-2 font-mono text-[11.5px] text-emerald-300 bg-[#0B1120] rounded-md focus:outline-none"
                      />
                      <p className="text-[11px] text-slate-400 m-0">Runs as JavaScript. Use the node's Listeners section afterwards for other languages.</p>
                    </div>
                  </details>
                )}

                {entry.needsHost ? (
                  <label className="block">
                    <span className="block text-[11px] text-slate-500 mb-0.5">Attach to</span>
                    <select
                      value={hostId}
                      onChange={(e) => setHostId(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
                    >
                      <option value="">— select a task / sub-process —</option>
                      {hosts.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} (#{h.id})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <>
                    <label className="block">
                      <span className="block text-[11px] text-slate-500 mb-0.5">Create inside</span>
                      <select
                        value={parentId}
                        onChange={(e) => setParentId(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md"
                      >
                        <option value="">Process (top level)</option>
                        {containers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} (#{c.id})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={connect && !!selectedNode}
                        disabled={!selectedNode}
                        onChange={(e) => setConnect(e.target.checked)}
                      />
                      <span className="text-slate-700">
                        {selectedNode
                          ? `Connect from “${selectedNode.name}” (#${selectedNode.id})`
                          : 'Select a node on the canvas to connect from it'}
                      </span>
                    </label>
                  </>
                )}

                {error && (
                  <div className="text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">{error}</div>
                )}

                <button
                  type="button"
                  onClick={submit}
                  className="w-full px-3 py-2 font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg"
                >
                  Add to diagram
                </button>
                <p className="text-[11px] text-slate-400 m-0">Afterwards edit every property in the inspector (Edit Mode).</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
