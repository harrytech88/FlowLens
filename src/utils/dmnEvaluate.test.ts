/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import { DmnDecisionTable } from '../types/bpmn';
import { evaluateDecisionTable } from './dmnEvaluate';

const creditTable: DmnDecisionTable = {
  id: 'credit',
  hitPolicy: 'FIRST',
  inputs: [{ id: 'i1', label: 'Score', expression: 'creditScore', typeRef: 'number' }],
  outputs: [{ id: 'o1', name: 'approved', label: 'Approved', typeRef: 'boolean' }],
  rules: [
    { id: 'r1', inputEntries: ['< 600'], outputEntries: ['false'] },
    { id: 'r2', inputEntries: ['>= 600'], outputEntries: ['true'] },
  ],
};

describe('dmnEvaluate', () => {
  it('evaluates a FIRST decision table', () => {
    const result = evaluateDecisionTable(creditTable, { creditScore: 720 });
    expect(result.error).toBeUndefined();
    expect(result.matched).toEqual([1]);
    expect(result.result).toBe(true);
    expect(result.outputs.approved).toBe(true);
  });

  it('supports string unary tests and multiple output columns', () => {
    const table: DmnDecisionTable = {
      id: 'tier',
      hitPolicy: 'FIRST',
      inputs: [{ id: 'i1', label: 'Segment', expression: 'segment' }],
      outputs: [
        { id: 'o1', name: 'discount', label: 'Discount' },
        { id: 'o2', name: 'message', label: 'Message' },
      ],
      rules: [
        { id: 'r1', inputEntries: ['"GOLD"'], outputEntries: ['10', '"Priority customer"'] },
        { id: 'r2', inputEntries: ['"SILVER"'], outputEntries: ['5', '"Standard"'] },
        { id: 'r3', inputEntries: ['-'], outputEntries: ['0', '"Basic"'] },
      ],
    };
    const result = evaluateDecisionTable(table, { segment: 'GOLD' });
    expect(result.result).toEqual({ discount: 10, message: 'Priority customer' });
  });

  it('reports ambiguity for UNIQUE', () => {
    const table: DmnDecisionTable = {
      ...creditTable,
      hitPolicy: 'UNIQUE',
      rules: [
        { id: 'r1', inputEntries: ['>= 600'], outputEntries: ['true'] },
        { id: 'r2', inputEntries: ['> 500'], outputEntries: ['true'] },
      ],
    };
    const result = evaluateDecisionTable(table, { creditScore: 720 });
    expect(result.matched).toEqual([0, 1]);
    expect(result.error).toContain('UNIQUE');
  });

  it('collects all matches', () => {
    const table: DmnDecisionTable = {
      ...creditTable,
      hitPolicy: 'COLLECT',
      rules: [
        { id: 'r1', inputEntries: ['>= 600'], outputEntries: ['true'] },
        { id: 'r2', inputEntries: ['> 500'], outputEntries: ['true'] },
      ],
    };
    const result = evaluateDecisionTable(table, { creditScore: 720 });
    expect(result.result).toEqual([true, true]);
  });

  it('warns when an input variable is missing', () => {
    const result = evaluateDecisionTable(creditTable, {});
    expect(result.matched).toEqual([]);
    expect(result.warnings.some((w) => w.includes('creditScore'))).toBe(true);
  });
});
