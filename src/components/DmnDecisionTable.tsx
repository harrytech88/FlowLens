/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Plus, Trash2, Table2 } from 'lucide-react';
import { DmnDecision, DmnDecisionTable as DmnTable } from '../types/bpmn';

const LazyDmnTestDialog = React.lazy(() =>
  import('./DmnTestDialog').then((m) => ({ default: m.DmnTestDialog }))
);

interface DmnDecisionTableProps {
  decision: DmnDecision | null;
  onChange: (decisionId: string, table: DmnTable) => void;
  onChangeMeta?: (decisionId: string, meta: { id?: string; name?: string }) => void;
}

const HIT_POLICIES = ['UNIQUE', 'FIRST', 'ANY', 'COLLECT', 'RULE ORDER', 'OUTPUT ORDER', 'PRIORITY'];
const TYPE_REFS = ['string', 'number', 'boolean', 'date', 'time', 'date and time', 'integer', 'long', 'double'];

const inputCls =
  'w-full min-w-[110px] px-1.5 py-1 text-[11px] text-slate-800 bg-white border border-slate-200 rounded focus:border-blue-500 focus:outline-none font-mono';

const cloneTable = (t: DmnTable): DmnTable => ({
  ...t,
  inputs: t.inputs.map((x) => ({ ...x })),
  outputs: t.outputs.map((x) => ({ ...x })),
  rules: t.rules.map((x) => ({ ...x, inputEntries: [...x.inputEntries], outputEntries: [...x.outputEntries] })),
});

export const DmnDecisionTable: React.FC<DmnDecisionTableProps> = ({ decision, onChange, onChangeMeta }) => {
  const [table, setTable] = useState<DmnTable | null>(decision ? cloneTable(decision.table) : null);
  const [isTestOpen, setIsTestOpen] = useState(false);
  const signature = useMemo(() => (decision ? JSON.stringify(decision.table) : ''), [decision]);

  useEffect(() => {
    setTable(decision ? cloneTable(decision.table) : null);
    // External XML changes and decision switches reset the local table.
  }, [decision?.id, signature]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!decision || !table) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F8FAFC] text-sm text-slate-500">
        No decision table in this file.
      </div>
    );
  }

  const commit = (next: DmnTable) => {
    setTable(next);
    onChange(decision.id, next);
  };

  const updateInput = (index: number, patch: Partial<DmnTable['inputs'][number]>) =>
    commit({ ...table, inputs: table.inputs.map((x, i) => (i === index ? { ...x, ...patch } : x)) });

  const updateOutput = (index: number, patch: Partial<DmnTable['outputs'][number]>) =>
    commit({ ...table, outputs: table.outputs.map((x, i) => (i === index ? { ...x, ...patch } : x)) });

  const updateRule = (index: number, patch: Partial<DmnTable['rules'][number]>) =>
    commit({ ...table, rules: table.rules.map((x, i) => (i === index ? { ...x, ...patch } : x)) });

  const addInput = () =>
    commit({
      ...table,
      inputs: [...table.inputs, { id: '', label: `Input ${table.inputs.length + 1}`, expression: 'input', typeRef: 'string' }],
      rules: table.rules.map((r) => ({ ...r, inputEntries: [...r.inputEntries, ''] })),
    });

  const removeInput = (index: number) =>
    commit({
      ...table,
      inputs: table.inputs.filter((_, i) => i !== index),
      rules: table.rules.map((r) => ({ ...r, inputEntries: r.inputEntries.filter((_, i) => i !== index) })),
    });

  const addOutput = () =>
    commit({
      ...table,
      outputs: [...table.outputs, { id: '', name: `output${table.outputs.length + 1}`, label: 'Output', typeRef: 'string' }],
      rules: table.rules.map((r) => ({ ...r, outputEntries: [...r.outputEntries, ''] })),
    });

  const removeOutput = (index: number) =>
    commit({
      ...table,
      outputs: table.outputs.filter((_, i) => i !== index),
      rules: table.rules.map((r) => ({ ...r, outputEntries: r.outputEntries.filter((_, i) => i !== index) })),
    });

  const addRule = () =>
    commit({
      ...table,
      rules: [
        ...table.rules,
        {
          id: '',
          inputEntries: table.inputs.map(() => ''),
          outputEntries: table.outputs.map(() => ''),
        },
      ],
    });

  const removeRule = (index: number) => commit({ ...table, rules: table.rules.filter((_, i) => i !== index) });

  return (
    <div className="h-full overflow-auto bg-[#F8FAFC]">
      <div className="max-w-[1500px] mx-auto p-5 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-violet-600">
                <Table2 className="w-3.5 h-3.5" />
                DMN decision table
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  key={`${decision.id}-name`}
                  defaultValue={decision.name}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (name && name !== decision.name) onChangeMeta?.(decision.id, { name });
                  }}
                  className="h-8 w-64 px-2 text-sm font-semibold text-slate-900 bg-white border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none"
                  placeholder="Decision name"
                />
                <input
                  key={`${decision.id}-key`}
                  defaultValue={decision.id}
                  onBlur={(e) => {
                    const id = e.target.value.trim();
                    if (id && id !== decision.id) onChangeMeta?.(decision.id, { id });
                  }}
                  className="h-8 w-52 px-2 text-xs font-mono text-slate-600 bg-white border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none"
                  placeholder="decisionKey"
                  title="Decision key used by BPMN DMN tasks"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                The decision key is what a BPMN DMN task references with <span className="font-mono">decisionTableReferenceKey</span>.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
                Hit policy
                <select
                  value={table.hitPolicy}
                  onChange={(e) => commit({ ...table, hitPolicy: e.target.value })}
                  className="h-8 px-2 text-xs font-mono text-slate-700 bg-white border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none"
                >
                  {HIT_POLICIES.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => setIsTestOpen(true)}
                className="flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 rounded-md"
                title="Evaluate this decision table with test input"
              >
                <FlaskConical className="w-3.5 h-3.5" /> Test
              </button>
              <button
                type="button"
                onClick={addRule}
                className="flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md"
              >
                <Plus className="w-3.5 h-3.5" /> Rule
              </button>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="w-10 px-2 py-2 text-left text-[10px] font-mono text-slate-400">#</th>
                  <th colSpan={table.inputs.length} className="px-2 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-blue-600 border-l border-slate-200">
                    Inputs ({table.inputs.length})
                  </th>
                  <th colSpan={table.outputs.length} className="px-2 py-2 text-left text-[10px] font-semibold uppercase tracking-wider text-emerald-600 border-l border-slate-200">
                    Outputs ({table.outputs.length})
                  </th>
                  <th className="w-10 border-l border-slate-200" />
                </tr>
                <tr className="bg-white border-b border-slate-200 align-top">
                  <th className="px-2 py-2" />
                  {table.inputs.map((input, i) => (
                    <th key={`in-${i}`} className="px-2 py-2 border-l border-slate-200 font-normal">
                      <div className="flex items-center gap-1">
                        <input
                          value={input.label ?? ''}
                          onChange={(e) => updateInput(i, { label: e.target.value })}
                          className={inputCls}
                          placeholder="Label"
                        />
                        <button
                          type="button"
                          onClick={() => removeInput(i)}
                          title="Remove input column"
                          className="p-1 text-slate-300 hover:text-red-600"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <input
                        value={input.expression}
                        onChange={(e) => updateInput(i, { expression: e.target.value })}
                        className={`${inputCls} mt-1`}
                        placeholder="expression / variable"
                        title="Input expression (process variable)"
                      />
                      <select
                        value={input.typeRef ?? 'string'}
                        onChange={(e) => updateInput(i, { typeRef: e.target.value })}
                        className={`${inputCls} mt-1`}
                      >
                        {TYPE_REFS.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </th>
                  ))}
                  {table.outputs.map((output, i) => (
                    <th key={`out-${i}`} className="px-2 py-2 border-l border-slate-200 font-normal">
                      <div className="flex items-center gap-1">
                        <input
                          value={output.name}
                          onChange={(e) => updateOutput(i, { name: e.target.value })}
                          className={inputCls}
                          placeholder="variableName"
                          title="Output variable name"
                        />
                        <button
                          type="button"
                          onClick={() => removeOutput(i)}
                          title="Remove output column"
                          className="p-1 text-slate-300 hover:text-red-600"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <input
                        value={output.label ?? ''}
                        onChange={(e) => updateOutput(i, { label: e.target.value })}
                        className={`${inputCls} mt-1`}
                        placeholder="Label"
                      />
                      <select
                        value={output.typeRef ?? 'string'}
                        onChange={(e) => updateOutput(i, { typeRef: e.target.value })}
                        className={`${inputCls} mt-1`}
                      >
                        {TYPE_REFS.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </th>
                  ))}
                  <th className="border-l border-slate-200" />
                </tr>
              </thead>
              <tbody>
                {table.rules.map((rule, r) => (
                  <tr key={rule.id || `rule-${r}`} className="border-b border-slate-100 hover:bg-slate-50/60">
                    <td className="px-2 py-2 text-[10px] font-mono text-slate-400 align-middle">{r + 1}</td>
                    {table.inputs.map((_, c) => (
                      <td key={`ri-${r}-${c}`} className="px-2 py-1.5 border-l border-slate-100">
                        <input
                          value={rule.inputEntries[c] ?? ''}
                          onChange={(e) => {
                            const next = [...rule.inputEntries];
                            next[c] = e.target.value;
                            updateRule(r, { inputEntries: next });
                          }}
                          className={inputCls}
                          placeholder={c === 0 ? 'e.g. < 600, "GOLD", -' : '-'}
                        />
                      </td>
                    ))}
                    {table.outputs.map((_, c) => (
                      <td key={`ro-${r}-${c}`} className="px-2 py-1.5 border-l border-slate-100">
                        <input
                          value={rule.outputEntries[c] ?? ''}
                          onChange={(e) => {
                            const next = [...rule.outputEntries];
                            next[c] = e.target.value;
                            updateRule(r, { outputEntries: next });
                          }}
                          className={inputCls}
                          placeholder="result"
                        />
                      </td>
                    ))}
                    <td className="px-1 border-l border-slate-100">
                      <button
                        type="button"
                        onClick={() => removeRule(r)}
                        title="Remove rule"
                        className="p-1 text-slate-300 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {!table.rules.length && (
                  <tr>
                    <td colSpan={table.inputs.length + table.outputs.length + 2} className="px-4 py-10 text-center text-xs text-slate-400">
                      No rules yet. Add a rule to start defining the decision.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addInput}
            className="flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md"
          >
            <Plus className="w-3.5 h-3.5" /> Input
          </button>
          <button
            type="button"
            onClick={addOutput}
            className="flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md"
          >
            <Plus className="w-3.5 h-3.5" /> Output
          </button>
          <span className="text-[11px] text-slate-400">
            Input expressions reference process variables. Output names become process variables.
          </span>
        </div>
      </div>

      <React.Suspense fallback={null}>
        <LazyDmnTestDialog isOpen={isTestOpen} decision={decision} onClose={() => setIsTestOpen(false)} />
      </React.Suspense>
    </div>
  );
};
