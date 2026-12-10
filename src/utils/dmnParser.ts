/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { DmnDecision, DmnDocument, DmnInput, DmnOutput, DmnRule } from '../types/bpmn';
import { getAttr, getDirectChildrenByLocalName, getLocalName } from './bpmnParser';
import type { LintIssue } from './lint';

function textOf(el: Element | undefined): string {
  if (!el) return '';
  const text = getDirectChildrenByLocalName(el, 'text')[0];
  return (text?.textContent ?? el.textContent ?? '').trim();
}

function parseInput(el: Element, index: number): DmnInput {
  const expr = getDirectChildrenByLocalName(el, 'inputExpression')[0];
  return {
    id: getAttr(el, 'id') || `input_${index + 1}`,
    label: getAttr(el, 'label'),
    expression: textOf(expr),
    typeRef: expr ? getAttr(expr, 'typeRef') : undefined,
  };
}

function parseOutput(el: Element, index: number): DmnOutput {
  return {
    id: getAttr(el, 'id') || `output_${index + 1}`,
    name: getAttr(el, 'name') || getAttr(el, 'label') || `output${index + 1}`,
    label: getAttr(el, 'label'),
    typeRef: getAttr(el, 'typeRef'),
  };
}

function parseRule(el: Element, index: number): DmnRule {
  return {
    id: getAttr(el, 'id') || `rule_${index + 1}`,
    description: getAttr(el, 'description') || getDirectChildrenByLocalName(el, 'description')[0]?.textContent?.trim(),
    inputEntries: getDirectChildrenByLocalName(el, 'inputEntry').map(textOf),
    outputEntries: getDirectChildrenByLocalName(el, 'outputEntry').map(textOf),
  };
}

function parseDecision(el: Element): DmnDecision {
  const id = getAttr(el, 'id') || 'decision_1';
  const name = getAttr(el, 'name') || id;
  const tableEl = getDirectChildrenByLocalName(el, 'decisionTable')[0];
  if (!tableEl) {
    return {
      id,
      name,
      table: { id: `${id}_table`, hitPolicy: 'UNIQUE', inputs: [], outputs: [], rules: [] },
    };
  }
  return {
    id,
    name,
    table: {
      id: getAttr(tableEl, 'id') || `${id}_table`,
      hitPolicy: getAttr(tableEl, 'hitPolicy') || 'UNIQUE',
      inputs: getDirectChildrenByLocalName(tableEl, 'input').map(parseInput),
      outputs: getDirectChildrenByLocalName(tableEl, 'output').map(parseOutput),
      rules: getDirectChildrenByLocalName(tableEl, 'rule').map(parseRule),
    },
  };
}

/** Parse a DMN 1.1/1.3 definitions document into a compact decision-table model. */
export function parseDmnXml(xmlString: string): DmnDocument {
  const doc = new DOMParser().parseFromString(xmlString.trim(), 'application/xml');
  const parserErrors = doc.getElementsByTagName('parsererror');
  if (parserErrors.length > 0) {
    const text = parserErrors[0].textContent || 'Invalid DMN XML syntax';
    throw new Error(`DMN Parse Error: ${text.split('\n')[0]}`);
  }
  const root = doc.documentElement;
  const definitions = getLocalName(root) === 'definitions' ? root : null;
  if (!definitions) throw new Error('No <definitions> root element found in DMN XML.');

  const decisions = getDirectChildrenByLocalName(definitions, 'decision').map(parseDecision);
  if (!decisions.length) throw new Error('No <decision> element found in DMN XML.');
  return { decisions };
}

export interface DmnDecisionSummary {
  id: string;
  name: string;
}

export function listDecisions(xmlString: string): DmnDecisionSummary[] {
  try {
    return parseDmnXml(xmlString).decisions.map((d) => ({ id: d.id, name: d.name }));
  } catch {
    return [];
  }
}

/** Basic structural checks for a DMN document (used by the inspector and MCP). */
export function lintDmnDocument(doc: DmnDocument): LintIssue[] {
  const issues: LintIssue[] = [];
  const add = (severity: LintIssue['severity'], code: string, message: string, elementId?: string, hint?: string) =>
    issues.push({ severity, code, message, elementId, hint });

  if (!doc.decisions.length) add('error', 'DMN_NO_DECISION', 'The DMN file contains no decision.');
  const keys = new Map<string, number>();
  for (const decision of doc.decisions) {
    keys.set(decision.id, (keys.get(decision.id) ?? 0) + 1);
    const t = decision.table;
    if (!t.inputs.length) add('error', 'DMN_NO_INPUT', `Decision ${decision.name} (${decision.id}) has no inputs.`, decision.id);
    if (!t.outputs.length) add('error', 'DMN_NO_OUTPUT', `Decision ${decision.name} (${decision.id}) has no outputs.`, decision.id);
    if (!t.rules.length) add('warning', 'DMN_NO_RULES', `Decision ${decision.name} (${decision.id}) has no rules.`, decision.id);
    for (const [i, input] of t.inputs.entries()) {
      if (!input.expression.trim()) add('error', 'DMN_INPUT_EMPTY', `Decision ${decision.id}: input ${i + 1} has no expression.`, decision.id);
    }
    for (const [i, rule] of t.rules.entries()) {
      if (rule.inputEntries.length !== t.inputs.length)
        add('warning', 'DMN_RULE_INPUT_COUNT', `Decision ${decision.id}: rule ${i + 1} has ${rule.inputEntries.length} input entries, expected ${t.inputs.length}.`, rule.id);
      if (rule.outputEntries.length !== t.outputs.length)
        add('warning', 'DMN_RULE_OUTPUT_COUNT', `Decision ${decision.id}: rule ${i + 1} has ${rule.outputEntries.length} output entries, expected ${t.outputs.length}.`, rule.id);
      if ([...rule.inputEntries, ...rule.outputEntries].some((v) => !v.trim()))
        add('info', 'DMN_EMPTY_ENTRY', `Decision ${decision.id}: rule ${i + 1} has an empty entry.`, rule.id);
    }
  }
  for (const [id, count] of keys) {
    if (count > 1) add('error', 'DMN_DUPLICATE_KEY', `Decision key "${id}" is defined ${count} times.`, id);
  }
  return issues;
}
