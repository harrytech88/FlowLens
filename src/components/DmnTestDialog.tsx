/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Play, X } from 'lucide-react';
import { DmnDecision } from '../types/bpmn';
import { DmnEvaluationResult, evaluateDecisionTable } from '../utils/dmnEvaluate';

interface DmnTestDialogProps {
  isOpen: boolean;
  decision: DmnDecision | null;
  onClose: () => void;
}

function sampleInput(decision: DmnDecision): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const input of decision.table.inputs) {
    const key = input.expression.trim() || input.label || 'input';
    if (!/^[A-Za-z_$][\w$]*$/.test(key)) continue;
    out[key] = input.typeRef === 'number' || input.typeRef === 'integer' || input.typeRef === 'long' || input.typeRef === 'double'
      ? 0
      : input.typeRef === 'boolean'
      ? false
      : '';
  }
  return out;
}

export const DmnTestDialog: React.FC<DmnTestDialogProps> = ({ isOpen, decision, onClose }) => {
  const initial = useMemo(
    () => (decision ? JSON.stringify(sampleInput(decision), null, 2) : '{}'),
    [decision]
  );
  const [inputText, setInputText] = useState(initial);
  const [result, setResult] = useState<DmnEvaluationResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setInputText(initial);
    setResult(null);
    setParseError(null);
  }, [isOpen, initial]);

  if (!isOpen || !decision) return null;

  const run = () => {
    let input: Record<string, unknown>;
    try {
      const parsed = JSON.parse(inputText || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Input must be a JSON object.');
      input = parsed as Record<string, unknown>;
    } catch (e) {
      setParseError((e as Error).message);
      setResult(null);
      return;
    }
    setParseError(null);
    setResult(evaluateDecisionTable(decision.table, input));
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Test decision table</h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              {decision.name} · <span className="font-mono">{decision.id}</span> · locally evaluated with FEEL, not Flowable runtime.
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

        <div className="flex-1 overflow-auto p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">Input variables (JSON)</h3>
              <button
                type="button"
                onClick={() => setInputText(initial)}
                className="text-[11px] text-slate-500 hover:text-slate-800"
              >
                Reset sample
              </button>
            </div>
            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              spellCheck={false}
              className="w-full h-64 p-3 font-mono text-[11.5px] text-slate-800 bg-slate-50 border border-slate-300 rounded-lg focus:border-blue-500 focus:outline-none"
            />
            {parseError && (
              <div className="flex gap-1.5 text-[11.5px] text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {parseError}
              </div>
            )}
            <button
              type="button"
              onClick={run}
              className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md"
            >
              <Play className="w-3.5 h-3.5" /> Evaluate
            </button>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-900">Result</h3>
            {!result ? (
              <div className="h-64 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                Evaluate to see matched rules and outputs.
              </div>
            ) : (
              <div className="space-y-2">
                <div
                  className={`flex items-start gap-1.5 text-[11.5px] rounded-md px-2.5 py-1.5 border ${
                    result.error
                      ? 'text-red-700 bg-red-50 border-red-200'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  }`}
                >
                  {result.error ? <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                  <span>
                    {result.error || `Hit policy ${result.hitPolicy}; ${result.matched.length} rule(s) matched.`}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Matched rules: <span className="font-mono">{result.matched.length ? result.matched.map((i) => i + 1).join(', ') : 'none'}</span>
                </div>
                <pre className="m-0 p-3 bg-slate-950 text-emerald-300 rounded-lg text-[11px] overflow-auto max-h-40">
                  {JSON.stringify(result.outputs, null, 2)}
                </pre>
                {result.warnings.length > 0 && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                    <div className="font-semibold mb-0.5">Warnings</div>
                    <ul className="m-0 pl-4 list-disc space-y-0.5">
                      {result.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end px-5 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
