/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import {
  insertWaypoint,
  moveWaypoint,
  projectPointOnSegment,
  removeWaypoint,
  shiftSegment,
  simplifyWaypoints,
} from './flowRouting';

const orthogonal = (points: Array<{ x: number; y: number }>) =>
  points.every(
    (p, i) => i === 0 || Math.abs(p.x - points[i - 1].x) < 0.6 || Math.abs(p.y - points[i - 1].y) < 0.6
  );

describe('flowRouting', () => {
  it('removes duplicate and collinear waypoints', () => {
    expect(
      simplifyWaypoints([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
      ])
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
  });

  it('moves a corner while keeping the route orthogonal and endpoints fixed', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ];
    const moved = moveWaypoint(route, 1, { x: 60, y: 10 });
    expect(moved[0]).toEqual(route[0]);
    expect(moved[moved.length - 1]).toEqual(route[route.length - 1]);
    expect(orthogonal(moved)).toBe(true);
    expect(moved).toContainEqual({ x: 60, y: 10 });
  });

  it('does not create a there-and-back spike on a straight line', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
    ];
    const moved = moveWaypoint(route, 1, { x: 50, y: 20 });
    expect(orthogonal(moved)).toBe(true);
    expect(moved).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 20 },
      { x: 100, y: 20 },
      { x: 100, y: 0 },
    ]);
  });

  it('slides only interior segments perpendicular to themselves', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 40 },
      { x: 80, y: 40 },
    ];
    expect(shiftSegment(route, 1, 20, 0)).toEqual([
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 40 },
      { x: 80, y: 40 },
    ]);
    expect(shiftSegment(route, 0, 20, 20)).toEqual(route);
  });

  it('inserts and removes a bend point', () => {
    const inserted = insertWaypoint(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      0,
      { x: 50, y: 0 }
    );
    expect(inserted).toEqual({
      waypoints: [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 100, y: 0 },
      ],
      index: 1,
    });
    expect(removeWaypoint(inserted.waypoints, 1)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
  });

  it('projects a pointer onto a segment', () => {
    expect(projectPointOnSegment({ x: 50, y: 20 }, { x: 0, y: 0 }, { x: 100, y: 0 })).toEqual({
      x: 50,
      y: 0,
    });
  });
});
