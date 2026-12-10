/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import { computeAlignmentGuides } from './alignment';

describe('alignment guides', () => {
  it('finds matching left/center/right and top/center/bottom lines', () => {
    const guides = computeAlignmentGuides(
      { x: 0, y: 0, width: 100, height: 60 },
      50,
      100,
      [{ x: 150, y: 100, width: 100, height: 60 }]
    );
    expect(guides.vertical).toContain(150);
    expect(guides.horizontal).toContain(100);
    expect(guides.horizontal).toContain(130);
    expect(guides.horizontal).toContain(160);
  });

  it('returns no guides for distant nodes', () => {
    const guides = computeAlignmentGuides(
      { x: 0, y: 0, width: 100, height: 60 },
      0,
      0,
      [{ x: 500, y: 500, width: 100, height: 60 }]
    );
    expect(guides).toEqual({ vertical: [], horizontal: [] });
  });
});
