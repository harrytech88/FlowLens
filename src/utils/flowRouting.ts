/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { BpmnWaypoint } from '../types/bpmn';

/**
 * Geometry helpers for interactively re-routing sequence flows.
 *
 * The canvas lets the user drag a connection line or one of its bend points in edit mode.
 * These helpers keep the polyline orthogonal, snap-friendly and free of duplicate /
 * collinear points while leaving the two endpoints (attached to the nodes) untouched.
 */

const EPS = 0.6;

export const FLOW_GRID = 10;

export function snapToGrid(value: number, grid = FLOW_GRID): number {
  return Math.round(value / grid) * grid;
}

function samePoint(a: BpmnWaypoint, b: BpmnWaypoint): boolean {
  return Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;
}

function clone(points: BpmnWaypoint[]): BpmnWaypoint[] {
  return points.map((p) => ({ x: p.x, y: p.y }));
}

/** Remove duplicate and redundant collinear points (endpoints are always kept). */
export function simplifyWaypoints(points: BpmnWaypoint[]): BpmnWaypoint[] {
  const out: BpmnWaypoint[] = [];
  for (const p of points) {
    if (!out.length || !samePoint(out[out.length - 1], p)) out.push({ x: p.x, y: p.y });
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1];
    const b = out[i];
    const c = out[i + 1];
    // Zero cross product => a, b and c are collinear: b adds nothing to the route.
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (Math.abs(cross) < EPS && dot >= 0) out.splice(i, 1);
  }
  return out;
}

export function segmentOrientation(
  a: BpmnWaypoint,
  b: BpmnWaypoint
): 'horizontal' | 'vertical' | 'diagonal' {
  const horizontal = Math.abs(a.y - b.y) < 1;
  const vertical = Math.abs(a.x - b.x) < 1;
  if (horizontal && !vertical) return 'horizontal';
  if (vertical && !horizontal) return 'vertical';
  return 'diagonal';
}

/** Closest point to `p` on the segment a–b. */
export function projectPointOnSegment(
  p: BpmnWaypoint,
  a: BpmnWaypoint,
  b: BpmnWaypoint
): BpmnWaypoint {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < EPS) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/**
 * Move one interior bend point to `target` while keeping the polyline orthogonal.
 * When the new position breaks the orientation of an adjacent segment, a small connector
 * bend is inserted at the neighbouring corner — the same behaviour as desktop BPMN editors.
 */
export function moveWaypoint(
  points: BpmnWaypoint[],
  index: number,
  target: BpmnWaypoint
): BpmnWaypoint[] {
  if (index <= 0 || index >= points.length - 1) return clone(points);

  const prev = points[index - 1];
  const old = points[index];
  const next = points[index + 1];
  const moved = { x: Math.round(target.x), y: Math.round(target.y) };
  const before = segmentOrientation(prev, old);
  const after = segmentOrientation(old, next);

  const out: BpmnWaypoint[] = points.slice(0, index).map((p) => ({ x: p.x, y: p.y }));

  // Incoming connector: keep prev -> connector -> moved orthogonal.
  const prevConnector =
    before === 'horizontal'
      ? { x: moved.x, y: prev.y }
      : before === 'vertical'
      ? { x: prev.x, y: moved.y }
      : null;
  if (prevConnector && !samePoint(prevConnector, prev) && !samePoint(prevConnector, moved)) {
    out.push(prevConnector);
  }

  out.push(moved);

  // Outgoing connector: choose the variant whose orientation at the moved point differs from
  // the incoming segment. That keeps the dragged point as a real corner (it stays under the
  // cursor) and avoids a zero-width "there and back" spike on an otherwise straight line.
  let nextConnector: BpmnWaypoint | null = null;
  if (after === 'horizontal') {
    nextConnector =
      before === 'vertical' ? { x: moved.x, y: next.y } : { x: next.x, y: moved.y };
  } else if (after === 'vertical') {
    nextConnector =
      before === 'horizontal' ? { x: next.x, y: moved.y } : { x: moved.x, y: next.y };
  }
  if (nextConnector && !samePoint(nextConnector, moved) && !samePoint(nextConnector, next)) {
    out.push(nextConnector);
  }

  out.push(...points.slice(index + 1).map((p) => ({ x: p.x, y: p.y })));
  return simplifyWaypoints(out);
}

/**
 * Slide an interior segment perpendicular to itself. Both endpoints move together, so the
 * neighbouring segments stay orthogonal and the connection endpoints remain attached.
 * Segments touching the first / last point are not movable this way (the UI inserts a bend
 * point instead).
 */
export function shiftSegment(
  points: BpmnWaypoint[],
  index: number,
  dx: number,
  dy: number
): BpmnWaypoint[] {
  const last = points.length - 1;
  if (index <= 0 || index >= last - 1) return clone(points);

  const a = points[index];
  const b = points[index + 1];
  const orientation = segmentOrientation(a, b);
  const out = clone(points);

  if (orientation === 'horizontal') {
    const delta = Math.round(dy);
    if (!delta) return clone(points);
    out[index] = { x: a.x, y: a.y + delta };
    out[index + 1] = { x: b.x, y: b.y + delta };
  } else if (orientation === 'vertical') {
    const delta = Math.round(dx);
    if (!delta) return clone(points);
    out[index] = { x: a.x + delta, y: a.y };
    out[index + 1] = { x: b.x + delta, y: b.y };
  } else {
    const moveX = Math.round(dx);
    const moveY = Math.round(dy);
    if (!moveX && !moveY) return clone(points);
    out[index] = { x: a.x + moveX, y: a.y + moveY };
    out[index + 1] = { x: b.x + moveX, y: b.y + moveY };
  }
  return simplifyWaypoints(out);
}

/** Insert a bend point on segment `index`; returns its index in the new array. */
export function insertWaypoint(
  points: BpmnWaypoint[],
  index: number,
  at: BpmnWaypoint
): { waypoints: BpmnWaypoint[]; index: number } {
  const out = clone(points);
  const insertAt = Math.max(1, Math.min(out.length - 1, index + 1));
  out.splice(insertAt, 0, { x: Math.round(at.x), y: Math.round(at.y) });
  return { waypoints: out, index: insertAt };
}

/** Remove an interior bend point (endpoints cannot be removed). */
export function removeWaypoint(points: BpmnWaypoint[], index: number): BpmnWaypoint[] {
  if (index <= 0 || index >= points.length - 1) return clone(points);
  return simplifyWaypoints(points.filter((_, i) => i !== index));
}
