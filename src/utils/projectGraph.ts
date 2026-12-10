/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { ProjectFile } from '../types/bpmn';
import { listProcesses, parseBpmnXml } from './bpmnParser';
import { parseDmnXml } from './dmnParser';
import { fileKind } from './projectFiles';

export type ProjectGraphNodeKind = 'process' | 'decision' | 'missing';

export interface ProjectGraphNode {
  id: string;
  kind: ProjectGraphNodeKind;
  label: string;
  file: string;
  processId?: string;
  decisionId?: string;
  missingKey?: string;
  missingKind?: 'process' | 'decision';
  executable?: boolean;
}

export interface ProjectGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: 'callActivity' | 'dmnTask';
  sourceElementId: string;
  label?: string;
  missing?: boolean;
  cycle?: boolean;
}

export interface ProjectGraphDuplicate {
  kind: 'process' | 'decision';
  key: string;
  nodes: string[];
}

export interface ProjectGraph {
  nodes: ProjectGraphNode[];
  edges: ProjectGraphEdge[];
  cycles: string[][];
  duplicates: ProjectGraphDuplicate[];
  missing: ProjectGraphNode[];
}

/**
 * Build a cross-file dependency graph:
 * BPMN Call Activity → process key, BPMN DMN task → decision key.
 */
export function buildProjectGraph(files: ProjectFile[]): ProjectGraph {
  const nodes: ProjectGraphNode[] = [];
  const edges: ProjectGraphEdge[] = [];
  const processByKey = new Map<string, ProjectGraphNode[]>();
  const decisionByKey = new Map<string, ProjectGraphNode[]>();
  const bpmnDiagrams: Array<{ file: ProjectFile; processNodeId: string; diagram: ReturnType<typeof parseBpmnXml> }> = [];

  const addToMap = (map: Map<string, ProjectGraphNode[]>, key: string, node: ProjectGraphNode) => {
    const list = map.get(key) ?? [];
    list.push(node);
    map.set(key, list);
  };

  for (const file of files) {
    if ((file.kind ?? fileKind(file.name)) === 'dmn') {
      try {
        for (const decision of parseDmnXml(file.xml).decisions) {
          const node: ProjectGraphNode = {
            id: `decision:${file.name}:${decision.id}`,
            kind: 'decision',
            label: decision.name || decision.id,
            file: file.name,
            decisionId: decision.id,
          };
          nodes.push(node);
          addToMap(decisionByKey, decision.id, node);
        }
      } catch {
        /* invalid DMN is reported by preflight/lint */
      }
      continue;
    }

    for (const process of listProcesses(file.xml)) {
      const node: ProjectGraphNode = {
        id: `process:${file.name}:${process.id}`,
        kind: 'process',
        label: process.name || process.id,
        file: file.name,
        processId: process.id,
        executable: process.isExecutable,
      };
      nodes.push(node);
      addToMap(processByKey, process.id, node);
      try {
        const diagram = parseBpmnXml(file.xml, process.id);
        bpmnDiagrams.push({ file, processNodeId: node.id, diagram });
      } catch {
        /* invalid BPMN is reported by preflight/lint */
      }
    }
  }

  const missingNodes = new Map<string, ProjectGraphNode>();
  const ensureMissing = (kind: 'process' | 'decision', key: string): ProjectGraphNode => {
    const id = `missing:${kind}:${key}`;
    const existing = missingNodes.get(id);
    if (existing) return existing;
    const node: ProjectGraphNode = {
      id,
      kind: 'missing',
      label: key || '(empty key)',
      file: '',
      missingKey: key,
      missingKind: kind,
    };
    missingNodes.set(id, node);
    nodes.push(node);
    return node;
  };

  for (const { file, processNodeId, diagram } of bpmnDiagrams) {
    for (const element of diagram.nodes) {
      if (element.type === 'callActivity') {
        const key = element.flowable.calledElement?.trim();
        if (!key) continue;
        const targets = processByKey.get(key) ?? [ensureMissing('process', key)];
        for (const target of targets) {
          edges.push({
            id: `${processNodeId}->${target.id}:${element.id}`,
            from: processNodeId,
            to: target.id,
            kind: 'callActivity',
            sourceElementId: element.id,
            label: element.name || element.id,
            missing: target.kind === 'missing',
          });
        }
      }
      if (element.type === 'serviceTask' && element.flowable.serviceType === 'dmn') {
        const field = element.flowable.fields.find((f) => f.name === 'decisionTableReferenceKey');
        const key = (field?.stringValue || field?.expression || '').trim();
        if (!key) continue;
        const targets = decisionByKey.get(key) ?? [ensureMissing('decision', key)];
        for (const target of targets) {
          edges.push({
            id: `${processNodeId}->${target.id}:${element.id}`,
            from: processNodeId,
            to: target.id,
            kind: 'dmnTask',
            sourceElementId: element.id,
            label: element.name || element.id,
            missing: target.kind === 'missing',
          });
        }
      }
    }
  }

  const duplicates: ProjectGraphDuplicate[] = [
    ...Array.from(processByKey.entries())
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({ kind: 'process' as const, key, nodes: list.map((n) => n.id) })),
    ...Array.from(decisionByKey.entries())
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({ kind: 'decision' as const, key, nodes: list.map((n) => n.id) })),
  ];

  // Cycle detection over process → process Call Activity edges.
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.kind !== 'callActivity' || edge.missing) continue;
    const target = nodes.find((n) => n.id === edge.to);
    if (!target || target.kind !== 'process') continue;
    const list = adjacency.get(edge.from) ?? [];
    list.push(edge.to);
    adjacency.set(edge.from, list);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const visitedPairs = new Set<string>();
  const dfs = (id: string) => {
    color.set(id, 1);
    stack.push(id);
    for (const next of adjacency.get(id) ?? []) {
      const c = color.get(next) ?? 0;
      if (c === 0) dfs(next);
      else if (c === 1) {
        const start = stack.indexOf(next);
        if (start >= 0) {
          const cycle = [...stack.slice(start), next];
          const key = [...new Set(cycle)].sort().join('|');
          if (!visitedPairs.has(key)) {
            visitedPairs.add(key);
            cycles.push(cycle);
          }
        }
      }
    }
    stack.pop();
    color.set(id, 2);
  };
  for (const node of nodes) {
    if (node.kind === 'process' && (color.get(node.id) ?? 0) === 0) dfs(node.id);
  }
  for (const edge of edges) {
    edge.cycle = cycles.some((c) => c.includes(edge.from) && c.includes(edge.to));
  }

  return {
    nodes,
    edges,
    cycles,
    duplicates,
    missing: Array.from(missingNodes.values()),
  };
}
