/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { ParsedBpmnDiagram } from '../types/bpmn';
import { computeOrthogonalWaypoints } from './bpmnParser';

/** Live drag preview: shift one or more nodes (plus nested elements / boundary events) and re-route flows. */
export function previewMoveMany(
  d: ParsedBpmnDiagram,
  ids: string[],
  dx: number,
  dy: number
): ParsedBpmnDiagram {
  const moved = new Set<string>(ids);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of d.nodes) {
      if (moved.has(n.id)) continue;
      if ((n.parentId && moved.has(n.parentId)) || (n.attachedToRef && moved.has(n.attachedToRef))) {
        moved.add(n.id);
        changed = true;
      }
    }
  }
  const nodes = d.nodes.map((n) =>
    moved.has(n.id) ? { ...n, bounds: { ...n.bounds, x: n.bounds.x + dx, y: n.bounds.y + dy } } : n
  );
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const reroute = <T extends { sourceRef: string; targetRef: string; waypoints: { x: number; y: number }[] }>(f: T): T => {
    const sm = moved.has(f.sourceRef);
    const tm = moved.has(f.targetRef);
    if (!sm && !tm) return f;
    if (sm && tm) return { ...f, waypoints: f.waypoints.map((w) => ({ x: w.x + dx, y: w.y + dy })) };
    const s = byId.get(f.sourceRef);
    const t = byId.get(f.targetRef);
    return s && t ? { ...f, waypoints: computeOrthogonalWaypoints(s.bounds, t.bounds) } : f;
  };
  return { ...d, nodes, sequenceFlows: d.sequenceFlows.map(reroute), associations: d.associations.map(reroute) };
}

/** Live drag preview for one node. */
export function previewMove(d: ParsedBpmnDiagram, id: string, dx: number, dy: number): ParsedBpmnDiagram {
  return previewMoveMany(d, [id], dx, dy);
}
