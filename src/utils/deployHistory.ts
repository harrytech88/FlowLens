/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { ProjectFile } from '../types/bpmn';

export interface DeploySnapshot {
  id: string;
  timestamp: string;
  files: ProjectFile[];
  note?: string;
}

const KEY = 'flowlens.deployHistory.v1';
const MAX = 12;

const cloneFiles = (files: ProjectFile[]): ProjectFile[] =>
  files.map((f) => ({ name: f.name, xml: f.xml, kind: f.kind }));

export function loadDeployHistory(): DeploySnapshot[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (s: any) =>
          s &&
          typeof s.id === 'string' &&
          typeof s.timestamp === 'string' &&
          Array.isArray(s.files) &&
          s.files.length
      )
      .map((s: any) => ({
        id: s.id,
        timestamp: s.timestamp,
        note: s.note,
        files: s.files
          .filter((f: any) => f && typeof f.name === 'string' && typeof f.xml === 'string')
          .map((f: any) => ({ name: f.name, xml: f.xml, kind: f.kind === 'dmn' ? 'dmn' : 'bpmn' })),
      }))
      .filter((s: DeploySnapshot) => s.files.length);
  } catch {
    return [];
  }
}

export function saveDeployHistory(history: DeploySnapshot[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(KEY, JSON.stringify(history.slice(0, MAX)));
  } catch {
    /* storage can be unavailable/private */
  }
}

export function recordDeploySnapshot(
  files: ProjectFile[],
  history: DeploySnapshot[],
  note?: string
): DeploySnapshot[] {
  const signature = JSON.stringify(files.map((f) => [f.name, f.xml]));
  if (history[0] && JSON.stringify(history[0].files.map((f) => [f.name, f.xml])) === signature) {
    return history;
  }
  const snapshot: DeploySnapshot = {
    id:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `deploy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    files: cloneFiles(files),
    note,
  };
  const next = [snapshot, ...history].slice(0, MAX);
  saveDeployHistory(next);
  return next;
}

export function clearDeployHistory(): void {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(KEY);
}
