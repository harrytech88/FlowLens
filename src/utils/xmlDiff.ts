/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { diffLines } from 'diff';

export interface DiffLine {
  kind: 'same' | 'add' | 'remove';
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface LineDiff {
  lines: DiffLine[];
  added: number;
  removed: number;
}

/** Line-based XML/text diff used by the review-before-apply/deploy dialogs. */
export function computeLineDiff(oldText: string, newText: string): LineDiff {
  const chunks = diffLines(oldText || '', newText || '');
  const lines: DiffLine[] = [];
  let oldLine = 1;
  let newLine = 1;
  let added = 0;
  let removed = 0;

  for (const chunk of chunks) {
    const parts = chunk.value.split('\n');
    if (parts.length && parts[parts.length - 1] === '') parts.pop();
    for (const text of parts) {
      if (chunk.added) {
        lines.push({ kind: 'add', text, oldLine: null, newLine: newLine++ });
        added++;
      } else if (chunk.removed) {
        lines.push({ kind: 'remove', text, oldLine: oldLine++, newLine: null });
        removed++;
      } else {
        lines.push({ kind: 'same', text, oldLine: oldLine++, newLine: newLine++ });
      }
    }
  }
  return { lines, added, removed };
}
