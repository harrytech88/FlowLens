/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { ProjectFile } from '../types/bpmn';
import { parseBpmnXml } from './bpmnParser';
import { parseDmnXml } from './dmnParser';
import { fileKind, sanitizeFileName, uniqueFileName } from './projectFiles';

const MANIFEST = 'flowlens-project.json';

export interface ImportedBundle {
  files: ProjectFile[];
  activeFileName: string;
  warnings: string[];
}

/** Export all BPMN/DMN files plus a small manifest as a .zip bundle. */
export function exportProjectBundle(files: ProjectFile[], activeFileName: string): Uint8Array {
  const entries: Record<string, Uint8Array> = {
    [MANIFEST]: strToU8(
      JSON.stringify(
        {
          format: 'flowlens-project',
          version: 1,
          activeFileName,
          files: files.map((f) => ({
            name: f.name,
            kind: f.kind ?? fileKind(f.name),
          })),
        },
        null,
        2
      )
    ),
  };
  for (const file of files) {
    entries[sanitizeFileName(file.name)] = strToU8(file.xml);
  }
  return zipSync(entries, { level: 6 });
}

const isIgnoredEntry = (name: string) =>
  name.endsWith('/') ||
  name.startsWith('__MACOSX/') ||
  name === '.DS_Store' ||
  name.endsWith('/.DS_Store');

/** Read a .zip bundle, validate each BPMN/DMN resource and return project files. */
export function importProjectBundle(data: Uint8Array): ImportedBundle | { error: string } {
  let zipped: Record<string, Uint8Array>;
  try {
    zipped = unzipSync(data);
  } catch (e) {
    return { error: `Invalid .zip bundle: ${(e as Error).message}` };
  }

  let manifest: any = null;
  if (zipped[MANIFEST]) {
    try {
      manifest = JSON.parse(strFromU8(zipped[MANIFEST]));
    } catch {
      return { error: 'Invalid flowlens-project.json in the bundle.' };
    }
  }

  const warnings: string[] = [];
  const files: ProjectFile[] = [];
  for (const [rawName, bytes] of Object.entries(zipped)) {
    if (rawName === MANIFEST || isIgnoredEntry(rawName)) continue;
    const base = rawName.split('/').pop() || rawName;
    if (!/\.(bpmn|bpmn20\.xml|xml|dmn)$/i.test(base)) {
      warnings.push(`Skipped ${rawName}: not a BPMN/DMN file.`);
      continue;
    }
    const xml = strFromU8(bytes);
    const kind = fileKind(base);
    try {
      if (kind === 'dmn') parseDmnXml(xml);
      else parseBpmnXml(xml);
    } catch (e) {
      warnings.push(`Skipped ${rawName}: ${(e as Error).message}`);
      continue;
    }
    const safeName = sanitizeFileName(base, 'flow');
    const name = files.some((f) => f.name === safeName) ? uniqueFileName(files, safeName) : safeName;
    files.push({ name, xml, kind });
  }

  if (!files.length) return { error: 'The bundle contains no valid BPMN or DMN files.' };
  const active =
    manifest?.activeFileName && files.some((f) => f.name === manifest.activeFileName)
      ? manifest.activeFileName
      : files[0].name;
  return { files, activeFileName: active, warnings };
}
