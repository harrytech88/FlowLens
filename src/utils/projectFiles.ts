/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { ProjectDecisionTarget, ProjectFile, ProjectFileKind } from '../types/bpmn';
import { listProcesses } from './bpmnParser';
import { listDecisions } from './dmnParser';

export interface ProjectProcessTarget {
  fileName: string;
  processId: string;
  processName: string;
  isExecutable: boolean;
}

/** Safe, deployable BPMN/DMN resource name. */
export function sanitizeFileName(raw: string, fallback = 'flow'): string {
  const base =
    raw
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback;
  if (/\.(bpmn|bpmn20\.xml|xml|dmn)$/i.test(base)) return base;
  return `${base}.bpmn20.xml`;
}

export function fileKind(name: string): ProjectFileKind {
  return /\.dmn$/i.test(name) ? 'dmn' : 'bpmn';
}

export function uniqueFileName(files: ProjectFile[], desired: string): string {
  const clean = sanitizeFileName(desired);
  if (!files.some((f) => f.name === clean)) return clean;
  const kind = fileKind(clean);
  const stem = clean.replace(/\.bpmn20\.xml$|\.bpmn$|\.xml$|\.dmn$/i, '');
  const ext = kind === 'dmn' ? '.dmn' : '.bpmn20.xml';
  let n = 2;
  while (files.some((f) => f.name === `${stem}-${n}${ext}`)) n++;
  return `${stem}-${n}${ext}`;
}

/** All process definition keys in the project (used for unique new processes). */
export function projectProcessKeys(files: ProjectFile[]): Set<string> {
  const keys = new Set<string>();
  for (const file of files) {
    for (const p of listProcesses(file.xml)) keys.add(p.id);
  }
  return keys;
}

export function uniqueProcessKey(files: ProjectFile[], base = 'process'): string {
  const keys = projectProcessKeys(files);
  let n = 1;
  while (keys.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

/** Every process in every BPMN file, with the file it lives in. */
export function projectProcesses(files: ProjectFile[]): ProjectProcessTarget[] {
  return files
    .filter((f) => (f.kind ?? fileKind(f.name)) === 'bpmn')
    .flatMap((file) =>
      listProcesses(file.xml).map((p) => ({
        fileName: file.name,
        processId: p.id,
        processName: p.name,
        isExecutable: p.isExecutable,
      }))
    );
}

/** Every decision in every DMN file, with the file it lives in. */
export function projectDecisions(files: ProjectFile[]): ProjectDecisionTarget[] {
  return files
    .filter((f) => (f.kind ?? fileKind(f.name)) === 'dmn')
    .flatMap((file) =>
      listDecisions(file.xml).map((d) => ({
        fileName: file.name,
        decisionId: d.id,
        decisionName: d.name,
      }))
    );
}

export function projectDecisionKeys(files: ProjectFile[]): Set<string> {
  const keys = new Set<string>();
  for (const file of files) {
    if ((file.kind ?? fileKind(file.name)) !== 'dmn') continue;
    for (const d of listDecisions(file.xml)) keys.add(d.id);
  }
  return keys;
}

export function uniqueDecisionKey(files: ProjectFile[], base = 'decision'): string {
  const keys = projectDecisionKeys(files);
  let n = 1;
  while (keys.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}
