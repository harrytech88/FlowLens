/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import { computeLineDiff } from './xmlDiff';

describe('xmlDiff', () => {
  it('returns added/removed line counts and line numbers', () => {
    const diff = computeLineDiff('a\nb\nc\n', 'a\nB\nc\nd\n');
    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(1);
    const changed = diff.lines.filter((l) => l.kind !== 'same');
    expect(changed.map((l) => `${l.kind}:${l.text}`)).toEqual([
      'remove:b',
      'add:B',
      'add:d',
    ]);
    expect(changed[0].oldLine).toBe(2);
    expect(changed[1].newLine).toBe(2);
  });

  it('returns no changes for identical text', () => {
    const diff = computeLineDiff('<a/>\n', '<a/>\n');
    expect(diff.added).toBe(0);
    expect(diff.removed).toBe(0);
    expect(diff.lines.every((l) => l.kind === 'same')).toBe(true);
  });
});
