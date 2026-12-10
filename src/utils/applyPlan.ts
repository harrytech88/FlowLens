/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { NodePlan, SELECTED } from '../ai/nodeAssistant';
import { getCatalogEntry } from '../data/flowableNodeCatalog';
import { addNodeToXml, addSequenceFlow, deleteElementFromXml, findPlaceholderFlow, updateSequenceFlow } from './bpmnEditor';

export interface ApplyPlanResult {
  xml: string;
  ids: string[];
  /** plan ref -> created element id */
  idByRef: Record<string, string>;
  warnings: string[];
}

/** Turn an AI plan into XML: create nodes in order, then wire and configure the flows. */
export function applyPlanToXml(
  xml: string,
  plan: NodePlan,
  opts: { selectedNodeId?: string | null; parentId?: string | null; processId?: string | null }
): ApplyPlanResult | { error: string } {
  const warnings: string[] = [];
  const idOf = new Map<string, string>(); // plan ref -> real element id
  const resolve = (r: string) => (r === SELECTED ? opts.selectedNodeId ?? undefined : idOf.get(r) ?? r);
  let cur = xml;
  // A brand-new project is `start -> end`; remove that placeholder once the plan wires a real
  // activity in, otherwise the process keeps a bypass straight to the end event.
  let placeholder = findPlaceholderFlow(cur);

  for (const n of plan.nodes) {
    const entry = getCatalogEntry(n.catalogId);
    if (!entry) continue;
    // Layout hint: place after the first already-known predecessor
    const pred = plan.connections.find((c) => c.to === n.ref && (c.from === SELECTED || idOf.has(c.from) || !plan.nodes.some((x) => x.ref === c.from)));
    const hostId = entry.needsHost && n.host ? resolve(n.host) : undefined;
    const r = addNodeToXml(cur, entry, {
      name: n.name,
      hostId: hostId ?? null,
      layoutAfterId: pred ? resolve(pred.from) ?? null : null,
      parentId: opts.parentId ?? null,
      processId: opts.processId ?? null,
      changes: n.changes,
    });
    if ('error' in r) {
      warnings.push(`${n.name ?? n.catalogId}: ${r.error}`);
      continue;
    }
    cur = r.xml;
    idOf.set(n.ref, r.id);
  }

  for (const c of plan.connections) {
    const from = resolve(c.from);
    const to = resolve(c.to);
    if (!from || !to || !idOf.size) continue;
    const r = addSequenceFlow(cur, from, to);
    if ('error' in r) {
      warnings.push(`${c.from} → ${c.to}: ${r.error}`);
      continue;
    }
    cur = r.xml;
    if (c.name || c.condition || c.isDefault) {
      cur = updateSequenceFlow(cur, r.id, {
        name: c.name,
        conditionExpression: c.isDefault ? undefined : c.condition,
        isDefault: c.isDefault ? true : undefined,
      });
    }
    if (placeholder && (from === placeholder.startId || to === placeholder.endId)) {
      cur = deleteElementFromXml(cur, placeholder.flowId);
      placeholder = null;
    }
  }

  if (!idOf.size) return { error: warnings[0] ?? 'The plan did not contain any usable node.' };
  return { xml: cur, ids: [...idOf.values()], idByRef: Object.fromEntries(idOf), warnings };
}
