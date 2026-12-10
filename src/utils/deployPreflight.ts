/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { ProjectFile } from '../types/bpmn';
import { parseBpmnXml } from './bpmnParser';
import { parseDmnXml } from './dmnParser';
import { fileKind } from './projectFiles';
import { buildProjectGraph, ProjectGraph } from './projectGraph';

export type PreflightSeverity = 'error' | 'warning';

export interface PreflightIssue {
  severity: PreflightSeverity;
  code: string;
  message: string;
  file?: string;
}

export interface DeployPreflight {
  ok: boolean;
  errors: PreflightIssue[];
  warnings: PreflightIssue[];
  changed: string[];
  added: string[];
  removed: string[];
  graph: ProjectGraph;
}

/** Validate all project files and cross-file references before a deployment. */
export function computeDeployPreflight(
  files: ProjectFile[],
  deployedFiles: Record<string, string> | null
): DeployPreflight {
  const errors: PreflightIssue[] = [];
  const warnings: PreflightIssue[] = [];
  const changed: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];

  if (!files.length) {
    errors.push({ severity: 'error', code: 'PROJECT_EMPTY', message: 'The project has no BPMN or DMN files.' });
  }

  for (const file of files) {
    try {
      if ((file.kind ?? fileKind(file.name)) === 'dmn') parseDmnXml(file.xml);
      else parseBpmnXml(file.xml);
    } catch (e) {
      errors.push({
        severity: 'error',
        code: 'INVALID_FILE',
        file: file.name,
        message: `${file.name}: ${(e as Error).message}`,
      });
    }
    if (!deployedFiles || deployedFiles[file.name] === undefined) added.push(file.name);
    else if (deployedFiles[file.name] !== file.xml) changed.push(file.name);
  }

  if (deployedFiles) {
    for (const name of Object.keys(deployedFiles)) {
      if (!files.some((f) => f.name === name)) removed.push(name);
    }
  }

  const graph = buildProjectGraph(files);
  for (const duplicate of graph.duplicates) {
    errors.push({
      severity: 'error',
      code: 'DUPLICATE_KEY',
      message: `Duplicate ${duplicate.kind} key "${duplicate.key}" in ${duplicate.nodes.length} files/processes. Flowable needs unique keys inside one deployment.`,
    });
  }
  for (const node of graph.missing) {
    warnings.push({
      severity: 'warning',
      code: node.missingKind === 'decision' ? 'DMN_TARGET_EXTERNAL' : 'CALL_TARGET_EXTERNAL',
      message:
        node.missingKind === 'decision'
          ? `Decision "${node.missingKey}" is not defined in this project; it must already be deployed.`
          : `Process "${node.missingKey}" is not defined in this project; it must already be deployed.`,
    });
  }
  for (const cycle of graph.cycles) {
    const labels = cycle.map((id) => graph.nodes.find((n) => n.id === id)?.label || id);
    warnings.push({
      severity: 'warning',
      code: 'PROCESS_CYCLE',
      message: `Call Activity cycle: ${labels.join(' → ')}.`,
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    changed,
    added,
    removed,
    graph,
  };
}
