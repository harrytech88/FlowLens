/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import {
  addDmnDecision,
  createBlankDmnXml,
  updateDmnDecisionMeta,
  updateDmnDecisionTable,
} from './dmnEditor';
import { lintDmnDocument, listDecisions, parseDmnXml } from './dmnParser';
import type { DmnDecisionTable } from '../types/bpmn';

const table: DmnDecisionTable = {
  id: 'credit_table',
  hitPolicy: 'FIRST',
  inputs: [{ id: 'in1', label: 'Score', expression: 'creditScore', typeRef: 'number' }],
  outputs: [{ id: 'out1', name: 'approved', label: 'Approved', typeRef: 'boolean' }],
  rules: [
    { id: 'r1', inputEntries: ['< 600'], outputEntries: ['false'] },
    { id: 'r2', inputEntries: ['>= 600'], outputEntries: ['true'] },
  ],
};

describe('DMN parser/editor', () => {
  it('creates and parses a blank decision table', () => {
    const xml = createBlankDmnXml('creditDecision', 'Credit decision');
    const doc = parseDmnXml(xml);
    expect(doc.decisions).toHaveLength(1);
    expect(doc.decisions[0].id).toBe('creditDecision');
    expect(doc.decisions[0].table.inputs).toHaveLength(1);
    expect(doc.decisions[0].table.outputs).toHaveLength(1);
    expect(listDecisions(xml)).toEqual([{ id: 'creditDecision', name: 'Credit decision' }]);
  });

  it('round-trips inputs, outputs, hit policy and rules', () => {
    let xml = createBlankDmnXml('creditDecision', 'Credit decision');
    xml = updateDmnDecisionTable(xml, 'creditDecision', table);
    const decision = parseDmnXml(xml).decisions[0];
    expect(decision.table.hitPolicy).toBe('FIRST');
    expect(decision.table.inputs[0].expression).toBe('creditScore');
    expect(decision.table.outputs[0].name).toBe('approved');
    expect(decision.table.rules[0].inputEntries).toEqual(['< 600']);
    expect(decision.table.rules[1].outputEntries).toEqual(['true']);
    expect(lintDmnDocument(parseDmnXml(xml))).toEqual([]);
  });

  it('renames a decision key and name', () => {
    let xml = createBlankDmnXml('creditDecision', 'Credit decision');
    xml = updateDmnDecisionMeta(xml, 'creditDecision', { id: 'creditDecisionV2', name: 'Credit v2' });
    expect(listDecisions(xml)).toEqual([{ id: 'creditDecisionV2', name: 'Credit v2' }]);
  });

  it('adds a second decision without breaking existing ids', () => {
    let xml = createBlankDmnXml('creditDecision', 'Credit decision');
    xml = addDmnDecision(xml, 'limitDecision', 'Limit decision');
    const doc = parseDmnXml(xml);
    expect(doc.decisions.map((d) => d.id)).toEqual(['creditDecision', 'limitDecision']);
  });

  it('reports structural lint issues', () => {
    const xml = createBlankDmnXml('emptyDecision', 'Empty');
    const issues = lintDmnDocument(parseDmnXml(xml));
    expect(issues.some((i) => i.code === 'DMN_NO_RULES')).toBe(true);
  });
});
