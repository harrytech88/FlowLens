/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import type { AssistantEdits } from '../ai/assistant';
import { applyNodeChanges, deleteElementFromXml, updateSequenceFlow } from './bpmnEditor';
import { applyPlanToXml } from './applyPlan';

export interface ApplyEditsResult {
  xml: string;
  newIds: string[];
  warnings: string[];
}

/** Apply assistant edits in a safe order: updates, then deletions, then additions. */
export function applyEditsToXml(
  xml: string,
  edits: AssistantEdits,
  selectedNodeId?: string | null,
  processId?: string | null
): ApplyEditsResult {
  let cur = xml;
  const warnings: string[] = [];
  const newIds: string[] = [];

  for (const u of edits.updateNodes) cur = applyNodeChanges(cur, u.id, { ...(u.changes ?? {}), ...(u.name !== undefined ? { name: u.name } : {}) });
  for (const u of edits.updateFlows) {
    cur = updateSequenceFlow(cur, u.id, {
      name: u.name,
      conditionExpression: u.condition,
      skipExpression: u.skipExpression,
      isDefault: u.isDefault,
    });
  }
  for (const id of edits.deleteIds) cur = deleteElementFromXml(cur, id);
  if (edits.add?.nodes.length) {
    const r = applyPlanToXml(cur, edits.add, {
      selectedNodeId: selectedNodeId && !edits.deleteIds.includes(selectedNodeId) ? selectedNodeId : null,
      processId,
    });
    if ('error' in r) warnings.push(r.error);
    else {
      cur = r.xml;
      newIds.push(...r.ids);
      warnings.push(...r.warnings);
    }
  }
  return { xml: cur, newIds, warnings };
}
