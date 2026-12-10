/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import { getCatalogEntry } from '../data/flowableNodeCatalog';
import { ProjectFile } from '../types/bpmn';
import { addNodeToXml, createBlankProcessXml } from './bpmnEditor';
import { createBlankDmnXml } from './dmnEditor';
import { buildProjectGraph } from './projectGraph';

function bpmnFile(name: string, key: string, calls: string[] = [], decisions: string[] = []): ProjectFile {
  let xml = createBlankProcessXml(key, key);
  const call = getCatalogEntry('callActivity')!;
  const dmn = getCatalogEntry('serviceTask-dmn')!;
  for (const target of calls) {
    const r = addNodeToXml(xml, call, {
      name: `Call ${target}`,
      connectFromId: 'start',
      changes: { attrs: { calledElement: target } },
    });
    if (!('error' in r)) xml = r.xml;
  }
  for (const key of decisions) {
    const r = addNodeToXml(xml, dmn, {
      name: `DMN ${key}`,
      connectFromId: 'start',
      changes: { fields: [{ name: 'decisionTableReferenceKey', kind: 'string', value: key }] },
    });
    if (!('error' in r)) xml = r.xml;
  }
  return { name, xml, kind: 'bpmn' };
}

const dmnFile = (name: string, key: string): ProjectFile => ({
  name,
  xml: createBlankDmnXml(key, key),
  kind: 'dmn',
});

describe('projectGraph', () => {
  it('links Call Activities and DMN tasks across files', () => {
    const files = [
      bpmnFile('parent.bpmn20.xml', 'parent', ['child'], ['creditDecision']),
      bpmnFile('child.bpmn20.xml', 'child'),
      dmnFile('credit.dmn', 'creditDecision'),
    ];
    const graph = buildProjectGraph(files);
    expect(graph.nodes.filter((n) => n.kind === 'process')).toHaveLength(2);
    expect(graph.nodes.filter((n) => n.kind === 'decision')).toHaveLength(1);
    expect(graph.edges).toHaveLength(2);
    expect(graph.edges.map((e) => e.kind).sort()).toEqual(['callActivity', 'dmnTask']);
    expect(graph.missing).toHaveLength(0);
    expect(graph.cycles).toHaveLength(0);
  });

  it('creates missing-reference nodes', () => {
    const graph = buildProjectGraph([bpmnFile('parent.bpmn20.xml', 'parent', ['missingProcess'], ['missingDecision'])]);
    expect(graph.missing.map((n) => n.missingKey).sort()).toEqual(['missingDecision', 'missingProcess']);
    expect(graph.edges.every((e) => e.missing)).toBe(true);
  });

  it('detects duplicate keys across files', () => {
    const graph = buildProjectGraph([
      bpmnFile('a.bpmn20.xml', 'duplicate'),
      bpmnFile('b.bpmn20.xml', 'duplicate'),
    ]);
    expect(graph.duplicates).toEqual([
      expect.objectContaining({ kind: 'process', key: 'duplicate' }),
    ]);
  });

  it('detects Call Activity cycles', () => {
    const graph = buildProjectGraph([
      bpmnFile('a.bpmn20.xml', 'a', ['b']),
      bpmnFile('b.bpmn20.xml', 'b', ['a']),
    ]);
    expect(graph.cycles).toHaveLength(1);
    expect(graph.cycles[0]).toContain('process:a.bpmn20.xml:a');
    expect(graph.cycles[0]).toContain('process:b.bpmn20.xml:b');
    expect(graph.edges.some((e) => e.cycle)).toBe(true);
  });
});
