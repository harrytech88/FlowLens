/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { ParsedBpmnDiagram } from '../types/bpmn';

/**
 * Structural execution order of every node / flow id of a diagram (lower = earlier).
 * Flowable stamps all activities of one transaction with the same timestamp, so the trace
 * needs this as a tie-breaker: node at depth d -> 2d, flow leaving it -> 2d + 1,
 * boundary events right after their host, sub-process children after the sub-process.
 */
export function buildActivityRank(diagram: ParsedBpmnDiagram): Map<string, number> {
  const depth = new Map<string, number>();
  const edges: Array<[string, string]> = [];

  const hasIncomingInScope = new Set(diagram.sequenceFlows.map((f) => f.targetRef));
  for (const f of diagram.sequenceFlows) edges.push([f.sourceRef, f.targetRef]);
  for (const n of diagram.nodes) {
    if (n.type === 'boundaryEvent' && n.attachedToRef) edges.push([n.attachedToRef, n.id]);
    if (n.parentId && !hasIncomingInScope.has(n.id) && n.type !== 'textAnnotation') edges.push([n.parentId, n.id]);
  }
  for (const n of diagram.nodes) if (!hasIncomingInScope.has(n.id) && !n.parentId && !n.attachedToRef) depth.set(n.id, 0);

  // longest-path relaxation, bounded so cycles (loops) cannot run away
  const limit = diagram.nodes.length + 1;
  for (let i = 0; i < limit; i++) {
    let changed = false;
    for (const [a, b] of edges) {
      const da = depth.get(a);
      if (da === undefined) continue;
      const next = Math.min(da + 1, limit);
      if ((depth.get(b) ?? -1) < next) {
        depth.set(b, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const rank = new Map<string, number>();
  for (const n of diagram.nodes) {
    const d = depth.get(n.id) ?? 0;
    // a boundary event is registered together with (just after) its host starts
    rank.set(n.id, n.type === 'boundaryEvent' && n.attachedToRef ? (depth.get(n.attachedToRef) ?? 0) * 2 + 0.5 : d * 2);
  }
  for (const f of diagram.sequenceFlows) rank.set(f.id, (depth.get(f.sourceRef) ?? 0) * 2 + 1);
  return rank;
}
