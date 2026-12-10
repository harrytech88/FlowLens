/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, UserCheck, X } from 'lucide-react';
import { FlowableTask } from '../api/flowable';
import { BpmnNode, ParsedBpmnDiagram } from '../types/bpmn';

interface Decision {
  label: string;
  vars: Record<string, unknown>;
}

function parseLiteral(raw: string): unknown {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return raw.replace(/^['"]|['"]$/g, '');
}

/**
 * Work out the "decisions" a user can take at a task by reading the conditions of the
 * flows that follow it (directly, or via the next gateway), e.g. `${approved == true}`.
 */
export function inferDecisions(diagram: ParsedBpmnDiagram, node: BpmnNode | undefined): Decision[] {
  if (!node) return [];
  const flowsFrom = (id: string) => diagram.sequenceFlows.filter((f) => f.sourceRef === id);
  let flows = flowsFrom(node.id);
  const gateway = flows
    .map((f) => diagram.nodes.find((n) => n.id === f.targetRef))
    .find((n) => n && (n.type === 'exclusiveGateway' || n.type === 'inclusiveGateway'));
  if (gateway) flows = flowsFrom(gateway.id);

  const out: Decision[] = [];
  const used: Array<{ name: string; value: unknown }> = [];
  for (const f of flows) {
    const m = f.conditionExpression?.match(/\$\{\s*(\w+)\s*(?:==|eq)\s*(true|false|'[^']*'|"[^"]*"|-?\d+(?:\.\d+)?)\s*\}/);
    if (m) {
      const value = parseLiteral(m[2]);
      used.push({ name: m[1], value });
      out.push({ label: f.name || `${m[1]} = ${String(value)}`, vars: { [m[1]]: value } });
    }
  }
  // Default (unconditional) branch of a boolean decision = the opposite value
  const def = flows.find((f) => !f.conditionExpression && f.isDefault);
  if (def && used.length && used.every((u) => u.name === used[0].name && typeof u.value === 'boolean')) {
    out.push({ label: def.name || `${used[0].name} = ${!(used[0].value as boolean)}`, vars: { [used[0].name]: !(used[0].value as boolean) } });
  }
  return out;
}

const coerce = (type: string, v: string): unknown =>
  type === 'long' || type === 'double' ? (v === '' ? undefined : Number(v)) : type === 'boolean' ? v === 'true' : v;

interface Props {
  tasks: FlowableTask[];
  diagram: ParsedBpmnDiagram;
  onComplete: (taskId: string, vars: Record<string, unknown>) => void;
  onFocusNode: (id: string) => void;
}

export const TaskQuickAction: React.FC<Props> = ({ tasks, diagram, onComplete, onFocusNode }) => {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState(false);
  const [form, setForm] = useState<Record<string, Record<string, string>>>({});
  const [json, setJson] = useState<Record<string, string>>({});
  const [jsonError, setJsonError] = useState<string | null>(null);

  const visible = useMemo(() => tasks.filter((t) => !dismissed.has(t.id)), [tasks, dismissed]);
  if (!visible.length) return null;

  const complete = (id: string, vars: Record<string, unknown>) => {
    onComplete(id, vars);
    setDismissed((s) => new Set(s).add(id));
  };

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="absolute top-3 right-3 z-30 w-80 max-h-[85%] overflow-y-auto bg-white border border-blue-200 rounded-xl shadow-xl"
    >
      <div className="px-3 py-2 flex items-center justify-between bg-blue-600 text-white rounded-t-xl sticky top-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <UserCheck className="w-4 h-4" /> Action required ({visible.length})
        </div>
        <button type="button" onClick={() => setCollapsed((c) => !c)} className="p-0.5 hover:bg-blue-500 rounded">
          {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
      </div>

      {!collapsed &&
        visible.map((t) => {
          const node = diagram.nodes.find((n) => n.id === t.taskDefinitionKey);
          const decisions = inferDecisions(diagram, node);
          const props = node?.flowable.formProperties.filter((p) => p.writable !== false) ?? [];
          const values = form[t.id] ?? {};
          const setVal = (k: string, v: string) => setForm((s) => ({ ...s, [t.id]: { ...(s[t.id] ?? {}), [k]: v } }));
          const formVars = () => {
            const vars: Record<string, unknown> = {};
            for (const p of props) {
              const raw = values[p.id] ?? '';
              const v = coerce(p.type, raw);
              if (v !== undefined && !(raw === '' && p.type !== 'boolean')) vars[p.variable || p.id] = v;
            }
            return vars;
          };
          const missing = props.some((p) => p.required && p.type !== 'boolean' && !(values[p.id] ?? '').trim());

          return (
            <div key={t.id} className="p-3 border-b border-slate-100 last:border-b-0 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <button type="button" className="text-left min-w-0" onClick={() => onFocusNode(t.taskDefinitionKey)}>
                  <div className="text-sm font-semibold text-slate-900 truncate">{t.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {t.assignee ? `Assignee: ${t.assignee}` : node?.flowable.candidateGroups ? `Group: ${node.flowable.candidateGroups}` : 'User task'}
                  </div>
                </button>
                <button
                  type="button"
                  title="Dismiss (still available in the Tasks tab)"
                  onClick={() => setDismissed((s) => new Set(s).add(t.id))}
                  className="p-0.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {(t.description || node?.documentation) && (
                <p className="text-slate-600 m-0 leading-snug">{t.description || node?.documentation}</p>
              )}

              {props.length > 0 && (
                <div className="space-y-1.5">
                  {props.map((p) => (
                    <label key={p.id} className="block">
                      <span className="text-[11px] text-slate-500">
                        {p.name || p.id}
                        {p.required ? ' *' : ''}
                      </span>
                      {p.type === 'boolean' ? (
                        <select
                          value={values[p.id] ?? 'false'}
                          onChange={(e) => setVal(p.id, e.target.value)}
                          className="block w-full px-2 py-1 border border-slate-300 rounded"
                        >
                          <option value="true">true</option>
                          <option value="false">false</option>
                        </select>
                      ) : (
                        <input
                          value={values[p.id] ?? ''}
                          type={p.type === 'long' || p.type === 'double' ? 'number' : p.type === 'date' ? 'date' : 'text'}
                          onChange={(e) => setVal(p.id, e.target.value)}
                          className="block w-full px-2 py-1 border border-slate-300 rounded"
                        />
                      )}
                    </label>
                  ))}
                </div>
              )}

              {decisions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {decisions.map((d, i) => {
                    const positive = i === 0 && decisions.length > 1;
                    return (
                      <button
                        key={d.label}
                        type="button"
                        disabled={missing}
                        onClick={() => complete(t.id, { ...formVars(), ...d.vars })}
                        className={`flex-1 min-w-24 px-3 py-2 font-semibold rounded-lg text-white disabled:opacity-40 ${
                          positive ? 'bg-emerald-600 hover:bg-emerald-500' : i === 1 ? 'bg-rose-600 hover:bg-rose-500' : 'bg-blue-600 hover:bg-blue-500'
                        }`}
                        title={JSON.stringify(d.vars)}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {decisions.length === 0 && (
                <button
                  type="button"
                  disabled={missing}
                  onClick={() => complete(t.id, formVars())}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg disabled:opacity-40"
                >
                  <CheckCircle2 className="w-4 h-4" /> Complete task
                </button>
              )}

              <details>
                <summary className="cursor-pointer text-[11px] text-slate-500">Custom variables (JSON)</summary>
                <div className="flex gap-1.5 mt-1.5">
                  <input
                    value={json[t.id] ?? ''}
                    onChange={(e) => {
                      setJson((s) => ({ ...s, [t.id]: e.target.value }));
                      setJsonError(null);
                    }}
                    placeholder='{"approved": true}'
                    className="flex-1 px-2 py-1 border border-slate-300 rounded font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const o = JSON.parse(json[t.id] || '{}');
                        if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('must be an object');
                        complete(t.id, o);
                      } catch (e) {
                        setJsonError((e as Error).message);
                      }
                    }}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded font-medium"
                  >
                    Send
                  </button>
                </div>
                {jsonError && <div className="text-[11px] text-red-600 mt-1">Invalid JSON: {jsonError}</div>}
              </details>
            </div>
          );
        })}
    </div>
  );
};
