/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { createBlankProcessXml } from './bpmnEditor';
import { createBlankDmnXml } from './dmnEditor';
import { exportProjectBundle, importProjectBundle } from './projectBundle';

const bpmn = createBlankProcessXml('parent', 'Parent');
const dmn = createBlankDmnXml('decision', 'Decision');

describe('projectBundle', () => {
  it('round-trips BPMN and DMN files', () => {
    const data = exportProjectBundle(
      [
        { name: 'parent.bpmn20.xml', xml: bpmn, kind: 'bpmn' },
        { name: 'decision.dmn', xml: dmn, kind: 'dmn' },
      ],
      'parent.bpmn20.xml'
    );
    const imported = importProjectBundle(data);
    expect('error' in imported).toBe(false);
    if ('error' in imported) return;
    expect(imported.files.map((f) => `${f.name}:${f.kind}`).sort()).toEqual([
      'decision.dmn:dmn',
      'parent.bpmn20.xml:bpmn',
    ]);
    expect(imported.activeFileName).toBe('parent.bpmn20.xml');
    expect(imported.warnings).toEqual([]);
  });

  it('rejects invalid zip data', () => {
    const result = importProjectBundle(strToU8('not a zip'));
    expect('error' in result).toBe(true);
  });

  it('skips invalid and non-BPMN entries with warnings', () => {
    const data = zipSync({
      'bad.bpmn20.xml': strToU8('<definitions><broken></definitions>'),
      'child.bpmn20.xml': strToU8(createBlankProcessXml('child', 'Child')),
      'notes.txt': strToU8('hello'),
    });
    const imported = importProjectBundle(data);
    expect('error' in imported).toBe(false);
    if ('error' in imported) return;
    expect(imported.files.map((f) => f.name)).toEqual(['child.bpmn20.xml']);
    expect(imported.warnings).toHaveLength(2);
  });
});
