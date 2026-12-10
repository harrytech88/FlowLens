/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import { getCatalogEntry } from '../data/flowableNodeCatalog';
import { applyPlanToXml } from './applyPlan';
import {
  addNodeToXml,
  createBlankProcessXml,
  createNodeSnippet,
  findPlaceholderFlow,
  insertNodeSnippet,
  moveNodesInXml,
  reconnectSequenceFlow,
  setFlowWaypointsInXml,
  setNodeBoundsInXml,
  updateProcessMeta,
} from './bpmnEditor';
import { parseBpmnXml } from './bpmnParser';

const multiProcessXml = `<?xml version="1.0"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:omgdc="http://www.omg.org/spec/DD/20100524/DC" xmlns:omgdi="http://www.omg.org/spec/DD/20100524/DI">
  <process id="procA" name="A" isExecutable="true">
    <startEvent id="aStart"/><sequenceFlow id="aFlow" sourceRef="aStart" targetRef="aEnd"/><endEvent id="aEnd"/>
  </process>
  <process id="procB" name="B" isExecutable="true">
    <startEvent id="bStart"/><sequenceFlow id="bFlow" sourceRef="bStart" targetRef="bEnd"/><endEvent id="bEnd"/>
  </process>
  <bpmndi:BPMNDiagram id="d">
    <bpmndi:BPMNPlane id="pA" bpmnElement="procA">
      <bpmndi:BPMNShape id="sA1" bpmnElement="aStart"><omgdc:Bounds x="10" y="10" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="sA2" bpmnElement="aEnd"><omgdc:Bounds x="200" y="10" width="36" height="36"/></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
    <bpmndi:BPMNPlane id="pB" bpmnElement="procB">
      <bpmndi:BPMNShape id="sB1" bpmnElement="bStart"><omgdc:Bounds x="410" y="10" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="sB2" bpmnElement="bEnd"><omgdc:Bounds x="600" y="10" width="36" height="36"/></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</definitions>`;

describe('BPMN parser/editor', () => {
  it('detects the blank start → end placeholder', () => {
    const xml = createBlankProcessXml('demo', 'Demo');
    expect(findPlaceholderFlow(xml)).toEqual({ flowId: 'flow_1', startId: 'start', endId: 'end' });
  });

  it('removes the placeholder when the first node is connected from start', () => {
    const entry = getCatalogEntry('serviceTask-http');
    expect(entry).toBeTruthy();
    const result = addNodeToXml(createBlankProcessXml('demo', 'Demo'), entry!, {
      name: 'Call API',
      connectFromId: 'start',
    });
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(findPlaceholderFlow(result.xml)).toBeNull();
    const diagram = parseBpmnXml(result.xml);
    expect(diagram.nodes.map((n) => n.id)).toContain(result.id);
    expect(diagram.sequenceFlows).toHaveLength(1);
    expect(diagram.sequenceFlows[0]).toMatchObject({ sourceRef: 'start', targetRef: result.id });
  });

  it('applies a plan without leaving a direct start → end bypass', () => {
    const result = applyPlanToXml(
      createBlankProcessXml('demo', 'Demo'),
      {
        nodes: [
          { ref: 'a', catalogId: 'userTask', name: 'Approve' },
          { ref: 'b', catalogId: 'scriptTask', name: 'Finish' },
        ],
        connections: [
          { from: 'start', to: 'a' },
          { from: 'a', to: 'b' },
          { from: 'b', to: 'end' },
        ],
      },
      {}
    );
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(findPlaceholderFlow(result.xml)).toBeNull();
    const diagram = parseBpmnXml(result.xml);
    expect(diagram.sequenceFlows).toHaveLength(3);
    expect(diagram.nodes).toHaveLength(4);
  });

  it('round-trips custom sequence-flow waypoints', () => {
    let xml = createBlankProcessXml('demo', 'Demo');
    xml = setFlowWaypointsInXml(xml, 'flow_1', [
      { x: 136, y: 200 },
      { x: 190, y: 160 },
      { x: 230, y: 160 },
      { x: 260, y: 200 },
    ]);
    const flow = parseBpmnXml(xml).sequenceFlows.find((f) => f.id === 'flow_1');
    expect(flow?.waypoints).toEqual([
      { x: 136, y: 200 },
      { x: 190, y: 160 },
      { x: 230, y: 160 },
      { x: 260, y: 200 },
    ]);
  });

  it('parses multiple processes and their DI planes independently', () => {
    const a = parseBpmnXml(multiProcessXml);
    expect(a.process.id).toBe('procA');
    expect(a.nodes.map((n) => n.id)).toEqual(['aStart', 'aEnd']);
    expect(a.nodes.map((n) => n.bounds.x)).toEqual([10, 200]);

    const b = parseBpmnXml(multiProcessXml, 'procB');
    expect(b.process.id).toBe('procB');
    expect(b.nodes.map((n) => n.id)).toEqual(['bStart', 'bEnd']);
    expect(b.nodes.map((n) => n.bounds.x)).toEqual([410, 600]);
    expect(b.sequenceFlows.map((f) => f.id)).toEqual(['bFlow']);
  });

  it('adds nodes to the selected process in a multi-process file', () => {
    const entry = getCatalogEntry('userTask');
    expect(entry).toBeTruthy();
    const result = addNodeToXml(multiProcessXml, entry!, {
      name: 'B task',
      connectFromId: 'bStart',
      processId: 'procB',
    });
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    const b = parseBpmnXml(result.xml, 'procB');
    expect(b.nodes.some((n) => n.id === result.id)).toBe(true);
    const a = parseBpmnXml(result.xml, 'procA');
    expect(a.nodes.some((n) => n.id === result.id)).toBe(false);
  });

  it('renames the process and its DI plane', () => {
    const xml = updateProcessMeta(multiProcessXml, { id: 'procBRenamed' }, 'procB');
    expect(xml).toContain('id="procBRenamed"');
    expect(xml).toContain('bpmnElement="procBRenamed"');
  });

  it('places a palette node at an explicit diagram position', () => {
    const entry = getCatalogEntry('userTask')!;
    const result = addNodeToXml(createBlankProcessXml('demo', 'Demo'), entry, {
      name: 'Palette task',
      position: { x: 333, y: 222 },
    });
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    const node = parseBpmnXml(result.xml).nodes.find((n) => n.id === result.id);
    expect(node?.bounds).toMatchObject({ x: 333, y: 222 });
  });

  it('resizes a node and reconnects a sequence-flow endpoint', () => {
    let xml = createBlankProcessXml('demo', 'Demo');
    const entry = getCatalogEntry('userTask')!;
    const added = addNodeToXml(xml, entry, { name: 'Task', connectFromId: 'start' });
    expect('error' in added).toBe(false);
    if ('error' in added) return;
    xml = added.xml;
    const node = parseBpmnXml(xml).nodes.find((n) => n.id === added.id)!;
    xml = setNodeBoundsInXml(xml, added.id, { ...node.bounds, width: 160, height: 90 }, node.bounds);
    expect(parseBpmnXml(xml).nodes.find((n) => n.id === added.id)?.bounds).toMatchObject({
      width: 160,
      height: 90,
    });

    const flow = parseBpmnXml(xml).sequenceFlows.find((f) => f.targetRef === added.id)!;
    xml = reconnectSequenceFlow(xml, flow.id, 'target', 'end');
    const reconnected = parseBpmnXml(xml).sequenceFlows.find((f) => f.id === flow.id)!;
    expect(reconnected.targetRef).toBe('end');
    expect(reconnected.waypoints.length).toBeGreaterThanOrEqual(2);
  });

  it('moves multiple selected nodes in one mutation', () => {
    let xml = createBlankProcessXml('demo', 'Demo');
    const entry = getCatalogEntry('userTask')!;
    const first = addNodeToXml(xml, entry, { name: 'One', connectFromId: 'start' });
    if ('error' in first) throw new Error(first.error);
    xml = first.xml;
    const second = addNodeToXml(xml, entry, { name: 'Two', connectFromId: 'start' });
    if ('error' in second) throw new Error(second.error);
    xml = second.xml;
    const before = parseBpmnXml(xml);
    const a = before.nodes.find((n) => n.id === first.id)!;
    const b = before.nodes.find((n) => n.id === second.id)!;
    const moved = moveNodesInXml(xml, [first.id, second.id], 40, 30);
    const after = parseBpmnXml(moved);
    expect(after.nodes.find((n) => n.id === first.id)?.bounds).toMatchObject({
      x: a.bounds.x + 40,
      y: a.bounds.y + 30,
    });
    expect(after.nodes.find((n) => n.id === second.id)?.bounds).toMatchObject({
      x: b.bounds.x + 40,
      y: b.bounds.y + 30,
    });
  });

  it('saves and inserts a node snippet at a position', () => {
    let xml = createBlankProcessXml('demo', 'Demo');
    const entry = getCatalogEntry('userTask')!;
    const added = addNodeToXml(xml, entry, { name: 'Reusable task', connectFromId: 'start' });
    if ('error' in added) throw new Error(added.error);
    xml = added.xml;
    const snippet = createNodeSnippet(xml, added.id, 'My task');
    expect('error' in snippet).toBe(false);
    if ('error' in snippet) return;
    const inserted = insertNodeSnippet(xml, snippet, { x: 300, y: 300 });
    expect('error' in inserted).toBe(false);
    if ('error' in inserted) return;
    const node = parseBpmnXml(inserted.xml).nodes.find((n) => n.id === inserted.id)!;
    expect(node.name).toBe('Reusable task');
    expect(node.bounds).toMatchObject({ x: 300, y: 300 });
    expect(inserted.id).not.toBe(added.id);
  });
});
