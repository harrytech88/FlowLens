/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { NodeSnippet } from './bpmnEditor';

export interface StoredNodeSnippet extends NodeSnippet {
  id: string;
  createdAt: string;
}

const KEY = 'flowlens.nodeSnippets.v1';

export function loadNodeSnippets(): StoredNodeSnippet[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (s: any) =>
        s &&
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        typeof s.xml === 'string' &&
        typeof s.element === 'string'
    );
  } catch {
    return [];
  }
}

export function saveNodeSnippets(snippets: StoredNodeSnippet[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(KEY, JSON.stringify(snippets));
  } catch {
    /* ignore unavailable storage */
  }
}

export function addNodeSnippet(snippets: StoredNodeSnippet[], snippet: NodeSnippet): StoredNodeSnippet[] {
  const entry: StoredNodeSnippet = {
    ...snippet,
    id:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `snippet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...snippets].slice(0, 30);
  saveNodeSnippets(next);
  return next;
}

export function removeNodeSnippet(snippets: StoredNodeSnippet[], id: string): StoredNodeSnippet[] {
  const next = snippets.filter((s) => s.id !== id);
  saveNodeSnippets(next);
  return next;
}
