/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { BpmnBounds } from '../types/bpmn';

export interface AlignmentGuides {
  vertical: number[];
  horizontal: number[];
}

const unique = (values: number[]) => Array.from(new Set(values.map((v) => Math.round(v))));

/** Find near-equal edges/centers between the dragged node and stationary nodes. */
export function computeAlignmentGuides(
  active: BpmnBounds,
  dx: number,
  dy: number,
  others: BpmnBounds[],
  threshold = 6
): AlignmentGuides {
  const vertical: number[] = [];
  const horizontal: number[] = [];
  const x = active.x + dx;
  const y = active.y + dy;
  const activeXs = [x, x + active.width / 2, x + active.width];
  const activeYs = [y, y + active.height / 2, y + active.height];

  for (const other of others) {
    const otherXs = [other.x, other.x + other.width / 2, other.x + other.width];
    const otherYs = [other.y, other.y + other.height / 2, other.y + other.height];
    for (const ax of activeXs) {
      for (const ox of otherXs) {
        if (Math.abs(ax - ox) <= threshold) vertical.push(ox);
      }
    }
    for (const ay of activeYs) {
      for (const oy of otherYs) {
        if (Math.abs(ay - oy) <= threshold) horizontal.push(oy);
      }
    }
  }
  return { vertical: unique(vertical).slice(0, 6), horizontal: unique(horizontal).slice(0, 6) };
}
