/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { getCatalogEntry } from '../data/flowableNodeCatalog';
import { NodeChanges } from '../utils/bpmnEditor';
import {
  DEFAULT_MAX_NODES,
  NodeAssistantContext,
  NodePlan,
  PlannedConnection,
  PlannedNode,
  SELECTED,
} from './nodeAssistant';

const EVENT_TYPES = ['timer', 'error', 'message', 'signal', 'escalation', 'conditional', 'terminate', 'compensate', 'cancel'];
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : undefined);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

export function sanitizeChanges(raw: any, warnings: string[], label: string): NodeChanges | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: NodeChanges = {};

  if (raw.attrs && typeof raw.attrs === 'object') {
    const attrs: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(raw.attrs)) {
      const val = v === null ? null : str(v);
      if (/^(flowable:)?[A-Za-z][A-Za-z0-9]*$/.test(k) && val !== undefined) attrs[k] = val;
      else warnings.push(`${label}: ignored attribute "${k}"`);
    }
    if (Object.keys(attrs).length) out.attrs = attrs;
  }
  if (str(raw.script) !== undefined) out.script = str(raw.script);
  if (str(raw.documentation)) out.documentation = str(raw.documentation);

  const fields = arr(raw.fields)
    .map((f) => ({ name: str(f?.name) ?? '', kind: f?.kind === 'expression' ? ('expression' as const) : ('string' as const), value: str(f?.value) ?? '' }))
    .filter((f) => f.name);
  if (fields.length) out.fields = fields;

  if (raw.eventDefinition && EVENT_TYPES.includes(raw.eventDefinition.type)) {
    const props: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.eventDefinition.props ?? {})) if (str(v) !== undefined) props[k] = str(v)!;
    out.eventDefinition = { type: raw.eventDefinition.type, props };
  }
  if (raw.multiInstance && typeof raw.multiInstance === 'object') {
    const m = raw.multiInstance;
    out.multiInstance = {
      sequential: m.sequential === true || m.sequential === 'true',
      collection: str(m.collection) || undefined,
      elementVariable: str(m.elementVariable) || undefined,
      loopCardinality: str(m.loopCardinality) || undefined,
      completionCondition: str(m.completionCondition) || undefined,
    };
  }
  const params = (v: unknown) =>
    arr(v)
      .map((p) => ({ source: str(p?.source), sourceExpression: str(p?.sourceExpression), target: str(p?.target) ?? '' }))
      .filter((p) => p.target);
  if (arr(raw.inParameters).length) out.inParameters = params(raw.inParameters);
  if (arr(raw.outParameters).length) out.outParameters = params(raw.outParameters);

  const listeners = arr(raw.listeners)
    .map((l) => {
      const script = str(l?.script);
      const impl = ['class', 'expression', 'delegateExpression'].find((k) => str(l?.[k]));
      const kind: 'executionListener' | 'taskListener' = l?.kind === 'taskListener' ? 'taskListener' : 'executionListener';
      const event = str(l?.event) || (kind === 'taskListener' ? 'create' : 'start');
      if (script) return { kind, event, implementationType: 'script' as const, implementation: 'script', scriptFormat: str(l?.scriptFormat) || 'javascript', scriptCode: script, fields: [] };
      if (impl) return { kind, event, implementationType: impl as 'class' | 'expression' | 'delegateExpression', implementation: str(l[impl])!, fields: [] };
      return null;
    })
    .filter((l): l is NonNullable<typeof l> => !!l);
  if (listeners.length) out.listeners = listeners;

  const fps = arr(raw.formProperties)
    .map((p) => ({
      id: str(p?.id) ?? '',
      name: str(p?.name) ?? str(p?.id) ?? '',
      type: str(p?.type) ?? 'string',
      required: p?.required === true || p?.required === 'true',
      readable: true,
      writable: true,
    }))
    .filter((p) => p.id);
  if (fps.length) out.formProperties = fps;

  return Object.keys(out).length ? out : undefined;
}

/** Validate untrusted LLM output against the catalog and the current diagram; never throws. */
export function sanitizePlan(raw: any, ctx: NodeAssistantContext): NodePlan {
  const warnings: string[] = [];
  const existing = new Set(ctx.diagram.nodes.map((n) => n.id));
  const nodes: PlannedNode[] = [];
  const refs = new Set<string>();

  const max = ctx.maxNodes ?? DEFAULT_MAX_NODES;
  const rawNodes = arr(raw?.nodes);
  if (rawNodes.length > max) warnings.push(`Model proposed ${rawNodes.length} nodes; kept the first ${max}.`);

  for (const [i, n] of rawNodes.slice(0, max).entries()) {
    let catalogId = str(n?.catalogId) ?? '';
    if (!getCatalogEntry(catalogId)) {
      warnings.push(`Unknown node type "${catalogId}" replaced by a generic task.`);
      catalogId = 'task';
    }
    let ref = str(n?.ref) || `n${i + 1}`;
    if (refs.has(ref) || ref === SELECTED || existing.has(ref)) ref = `n${i + 1}_${nodes.length}`;
    refs.add(ref);
    const entry = getCatalogEntry(catalogId)!;
    nodes.push({
      ref,
      catalogId,
      name: str(n?.name)?.trim() || undefined,
      host: entry.needsHost ? str(n?.host) : undefined,
      changes: sanitizeChanges(n?.changes, warnings, str(n?.name) || catalogId),
    });
  }

  const boundaryRefs = new Set(nodes.filter((n) => getCatalogEntry(n.catalogId)?.needsHost).map((n) => n.ref));
  const known = (id: string) => refs.has(id) || existing.has(id) || (id === SELECTED && !!ctx.selectedNodeId);
  const seen = new Set<string>();
  const connections: PlannedConnection[] = [];
  for (const c of arr(raw?.connections)) {
    const from = str(c?.from) ?? '';
    const to = str(c?.to) ?? '';
    if (!known(from) || !known(to) || to === SELECTED || from === to || boundaryRefs.has(to)) {
      warnings.push(`Dropped invalid connection ${from} → ${to}.`);
      continue;
    }
    const key = `${from}>${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    connections.push({
      from,
      to,
      name: str(c?.name)?.trim() || undefined,
      condition: str(c?.condition)?.trim() || undefined,
      isDefault: c?.isDefault === true,
    });
  }

  // Boundary hosts must resolve to something real
  for (const n of nodes) {
    if (getCatalogEntry(n.catalogId)?.needsHost && !(n.host && (refs.has(n.host) || existing.has(n.host)))) {
      n.host = ctx.selectedNodeId ?? undefined;
      if (!n.host) warnings.push(`Boundary event "${n.name ?? n.ref}" has no host and will be skipped.`);
    }
  }

  return { nodes, connections, rationale: str(raw?.rationale), warnings };
}
