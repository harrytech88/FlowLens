/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import { getCatalogEntry } from '../data/flowableNodeCatalog';
import { ProjectFile } from '../types/bpmn';
import { addNodeToXml, createBlankProcessXml } from './bpmnEditor';
import { createBlankDmnXml } from './dmnEditor';
import { computeDeployPreflight } from './deployPreflight';

const parent = (): ProjectFile => {
  let xml = createBlankProcessXml('parent', 'Parent');
  const call = getCatalogEntry('callActivity')!;
  const r = addNodeToXml(xml, call, {
    name: 'Call child',
    connectFromId: 'start',
    changes: { attrs: { calledElement: 'child' } },
  });
  if (!('error' in r)) xml = r.xml;
  const missing = addNodeToXml(xml, call, {
    name: 'Call external',
    connectFromId: 'start',
    changes: { attrs: { calledElement: 'externalProcess' } },
  });
  if (!('error' in missing)) xml = missing.xml;
  return { name: 'parent.bpmn20.xml', xml, kind: 'bpmn' };
};

describe('deployPreflight', () => {
  it('passes valid cross-file references and treats external targets as warnings', () => {
    const files = [
      parent(),
      { name: 'child.bpmn20.xml', xml: createBlankProcessXml('child', 'Child'), kind: 'bpmn' as const },
      { name: 'decision.dmn', xml: createBlankDmnXml('decision', 'Decision'), kind: 'dmn' as const },
    ];
    const result = computeDeployPreflight(files, null);
    expect(result.errors).toEqual([]);
    expect(result.warnings.some((w) => w.code === 'CALL_TARGET_EXTERNAL')).toBe(true);
    expect(result.added).toHaveLength(3);
    expect(result.ok).toBe(true);
  });

  it('reports invalid XML as an error', () => {
    const result = computeDeployPreflight(
      [{ name: 'bad.bpmn20.xml', xml: '<definitions><process></definitions>', kind: 'bpmn' }],
      null
    );
    expect(result.ok).toBe(false);
    expect(result.errors[0].code).toBe('INVALID_FILE');
  });

  it('reports duplicate keys as an error', () => {
    const result = computeDeployPreflight(
      [
        { name: 'a.bpmn20.xml', xml: createBlankProcessXml('same', 'A'), kind: 'bpmn' },
        { name: 'b.bpmn20.xml', xml: createBlankProcessXml('same', 'B'), kind: 'bpmn' },
      ],
      null
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'DUPLICATE_KEY')).toBe(true);
  });

  it('tracks added, changed and removed files against the last deployment', () => {
    const current = [
      { name: 'a.bpmn20.xml', xml: createBlankProcessXml('a', 'A'), kind: 'bpmn' as const },
      { name: 'b.bpmn20.xml', xml: createBlankProcessXml('b', 'B'), kind: 'bpmn' as const },
    ];
    const result = computeDeployPreflight(current, {
      'a.bpmn20.xml': '<old/>',
      'removed.bpmn20.xml': '<old/>',
    });
    expect(result.changed).toEqual(['a.bpmn20.xml']);
    expect(result.added).toEqual(['b.bpmn20.xml']);
    expect(result.removed).toEqual(['removed.bpmn20.xml']);
  });
});
