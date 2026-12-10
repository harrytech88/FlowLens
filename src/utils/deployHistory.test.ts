/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { clearDeployHistory, loadDeployHistory, recordDeploySnapshot } from './deployHistory';
import { createBlankProcessXml } from './bpmnEditor';

const files = [{ name: 'a.bpmn20.xml', xml: createBlankProcessXml('a', 'A'), kind: 'bpmn' as const }];

describe('deployHistory', () => {
  beforeEach(() => {
    clearDeployHistory();
  });

  it('records and reloads snapshots', () => {
    const history = recordDeploySnapshot(files, [], 'first');
    expect(history).toHaveLength(1);
    const loaded = loadDeployHistory();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].note).toBe('first');
    expect(loaded[0].files[0].name).toBe('a.bpmn20.xml');
  });

  it('does not duplicate consecutive identical deployments', () => {
    const first = recordDeploySnapshot(files, [], 'first');
    const second = recordDeploySnapshot(files, first, 'second');
    expect(second).toBe(first);
    expect(loadDeployHistory()).toHaveLength(1);
  });
});
