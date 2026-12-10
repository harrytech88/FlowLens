/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { evaluate, unaryTest } from 'feelin';
import { DmnDecisionTable } from '../types/bpmn';

export interface DmnRuleResult {
  index: number;
  outputs: Record<string, unknown>;
}

export interface DmnEvaluationResult {
  hitPolicy: string;
  matched: number[];
  matchedOutputs: DmnRuleResult[];
  outputs: Record<string, unknown>;
  result: unknown;
  warnings: string[];
  error?: string;
}

const warningText = (warnings: Array<{ message: string }>) => warnings.map((w) => w.message);

function evaluateInputExpression(expression: string, context: Record<string, unknown>): { value: unknown; warnings: string[] } {
  if (!expression.trim()) return { value: undefined, warnings: ['Input expression is empty.'] };
  try {
    const result = evaluate(expression, context);
    return { value: result.value, warnings: warningText(result.warnings) };
  } catch (e) {
    return { value: undefined, warnings: [(e as Error).message] };
  }
}

function evaluateOutputEntry(expression: string, context: Record<string, unknown>): { value: unknown; warnings: string[] } {
  if (!expression.trim() || expression.trim() === '-') return { value: undefined, warnings: [] };
  try {
    const result = evaluate(expression, context);
    return { value: result.value, warnings: warningText(result.warnings) };
  } catch (e) {
    // A bare unquoted string is not valid FEEL; treat it as a string literal.
    return { value: expression.trim(), warnings: [(e as Error).message] };
  }
}

/**
 * Evaluate a decision table locally with the FEEL engine.
 *
 * This is a test/preview runner, not the Flowable execution path. It supports the
 * core DMN hit policies used by FlowLens (UNIQUE, FIRST, ANY, COLLECT, RULE ORDER,
 * OUTPUT ORDER; PRIORITY falls back to rule order).
 */
export function evaluateDecisionTable(
  table: DmnDecisionTable,
  input: Record<string, unknown>
): DmnEvaluationResult {
  const warnings: string[] = [];
  const context = { ...input };
  const inputValues: unknown[] = [];

  for (const column of table.inputs) {
    const r = evaluateInputExpression(column.expression, input);
    inputValues.push(r.value);
    if (r.value === undefined && column.expression.trim()) {
      warnings.push(`Input "${column.label || column.expression}" is not present in the test data (${column.expression}).`);
    }
    for (const w of r.warnings) warnings.push(`${column.label || column.expression}: ${w}`);
  }

  const matchedOutputs: DmnRuleResult[] = [];
  for (const [index, rule] of table.rules.entries()) {
    let matched = true;
    for (let i = 0; i < table.inputs.length; i++) {
      const entry = (rule.inputEntries[i] ?? '').trim();
      if (!entry || entry === '-') continue;
      try {
        const result = unaryTest(entry, { ...input, '?': inputValues[i] });
        for (const w of warningText(result.warnings)) warnings.push(`Rule ${index + 1}: ${w}`);
        if (result.value !== true) {
          matched = false;
          break;
        }
      } catch (e) {
        warnings.push(`Rule ${index + 1}: ${(e as Error).message}`);
        matched = false;
        break;
      }
    }
    if (!matched) continue;

    const outputs: Record<string, unknown> = {};
    for (let i = 0; i < table.outputs.length; i++) {
      const output = table.outputs[i];
      const r = evaluateOutputEntry(rule.outputEntries[i] ?? '', { ...input, ...outputs });
      outputs[output.name || `output${i + 1}`] = r.value;
      for (const w of r.warnings) warnings.push(`Rule ${index + 1} output ${output.name}: ${w}`);
    }
    matchedOutputs.push({ index, outputs });
  }

  const matched = matchedOutputs.map((m) => m.index);
  const hitPolicy = (table.hitPolicy || 'UNIQUE').toUpperCase();
  let selected = matchedOutputs;
  let error: string | undefined;

  if (!matched.length) warnings.push('No rule matched the test data.');

  if (hitPolicy === 'FIRST') {
    selected = matchedOutputs.slice(0, 1);
  } else if (hitPolicy === 'UNIQUE') {
    if (matchedOutputs.length > 1) error = `Hit policy UNIQUE matched ${matchedOutputs.length} rules (${matched.join(', ')}); the table is ambiguous for this input.`;
    selected = matchedOutputs.slice(0, 1);
  } else if (hitPolicy === 'ANY') {
    if (matchedOutputs.length > 1) {
      const first = JSON.stringify(matchedOutputs[0].outputs);
      if (matchedOutputs.some((m) => JSON.stringify(m.outputs) !== first)) {
        error = 'Hit policy ANY matched multiple rules with different outputs.';
      }
    }
    selected = matchedOutputs.slice(0, 1);
  } else if (hitPolicy === 'COLLECT') {
    selected = matchedOutputs;
  } else if (hitPolicy === 'OUTPUT ORDER') {
    selected = [...matchedOutputs].sort((a, b) =>
      JSON.stringify(a.outputs).localeCompare(JSON.stringify(b.outputs))
    );
  } else if (hitPolicy === 'PRIORITY') {
    warnings.push('PRIORITY hit policy is previewed in rule order; priority values are not part of the current editor.');
    selected = matchedOutputs;
  } else {
    // RULE ORDER and unknown policies: return all matches in rule order.
    selected = matchedOutputs;
  }

  const outputs: Record<string, unknown> = {};
  if (table.outputs.length === 1) {
    const name = table.outputs[0].name || 'output1';
    outputs[name] =
      hitPolicy === 'COLLECT' || selected.length > 1
        ? selected.map((m) => m.outputs[name])
        : selected[0]?.outputs[name];
  } else {
    for (const output of table.outputs) {
      const name = output.name;
      outputs[name] =
        hitPolicy === 'COLLECT' || selected.length > 1
          ? selected.map((m) => m.outputs[name])
          : selected[0]?.outputs[name];
    }
  }

  const result =
    selected.length <= 1
      ? table.outputs.length === 1
        ? selected[0]?.outputs[table.outputs[0].name]
        : selected[0]?.outputs
      : table.outputs.length === 1
      ? selected.map((m) => m.outputs[table.outputs[0].name])
      : selected.map((m) => m.outputs);

  return {
    hitPolicy,
    matched,
    matchedOutputs: selected,
    outputs,
    result,
    warnings,
    error,
  };
}
