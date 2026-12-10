/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import './dom';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createFlowableClient } from '../src/api/flowable';
import { CATALOG_GROUPS, FLOWABLE_NODE_CATALOG, getCatalogEntry } from '../src/data/flowableNodeCatalog';
import { describeAttributes } from '../src/ai/planPrompt';
import { sanitizeChanges, sanitizePlan } from '../src/ai/planSanitizer';
import { BpmnNode, ParsedBpmnDiagram } from '../src/types/bpmn';
import {
  addNodeToXml,
  addSequenceFlow,
  applyNodeChanges,
  createBlankProcessXml,
  deleteElementFromXml,
  setNodeBoundsInXml,
  updateProcessMeta,
  updateSequenceFlow,
} from '../src/utils/bpmnEditor';
import { applyPlanToXml } from '../src/utils/applyPlan';
import { lintDiagram } from '../src/utils/lint';
import { listProcesses, parseBpmnXml } from '../src/utils/bpmnParser';
import { createBlankDmnXml, updateDmnDecisionMeta, updateDmnDecisionTable } from '../src/utils/dmnEditor';
import { lintDmnDocument, listDecisions, parseDmnXml } from '../src/utils/dmnParser';
import { fileKind, sanitizeFileName, uniqueDecisionKey, uniqueFileName, uniqueProcessKey } from '../src/utils/projectFiles';
import type { DmnDecisionTable, ProjectFile } from '../src/types/bpmn';
import type { ProjectState, ProjectStore } from './store';

type Result = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
const ok = (data: unknown): Result => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });
const fail = (msg: string): Result => ({ isError: true, content: [{ type: 'text', text: msg }] });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const EVENT_TYPES = ['timer', 'error', 'message', 'signal', 'escalation', 'conditional', 'terminate', 'compensate', 'cancel'] as const;

// ---- shared input schemas (descriptions are what the agent reads) ----
const fieldSchema = z.object({
  name: z.string(),
  kind: z.enum(['string', 'expression']).default('string'),
  value: z.string(),
});
const listenerSchema = z.object({
  kind: z.enum(['executionListener', 'taskListener']).default('executionListener'),
  event: z.string().describe('start|end|take (execution) or create|assignment|complete|delete (task)'),
  script: z.string().optional().describe('Inline script to run'),
  scriptFormat: z.string().optional().describe('Default javascript'),
  class: z.string().optional(),
  expression: z.string().optional(),
  delegateExpression: z.string().optional(),
});
const changesSchema = z
  .object({
    attrs: z
      .record(z.string(), z.string().nullable())
      .optional()
      .describe('Attribute map. Flowable extension attributes use the "flowable:" prefix (e.g. "flowable:assignee"), plain BPMN attributes none (e.g. "calledElement"). null removes the attribute. See get_node_catalog for valid keys.'),
    script: z.string().optional().describe('Script body of a scriptTask'),
    documentation: z.string().optional(),
    fields: z.array(fieldSchema).optional().describe('Field injections (http/mail/shell/dmn tasks). REPLACES all existing fields of the node.'),
    eventDefinition: z
      .object({ type: z.enum(EVENT_TYPES), props: z.record(z.string(), z.string()).default({}) })
      .optional()
      .describe('props keys: timeDuration|timeCycle|timeDate, errorRef|errorVariableName, messageRef, signalRef, escalationRef, condition, activityRef'),
    multiInstance: z
      .object({
        sequential: z.boolean().default(false),
        collection: z.string().optional(),
        elementVariable: z.string().optional(),
        loopCardinality: z.string().optional(),
        completionCondition: z.string().optional(),
      })
      .optional(),
    listeners: z.array(listenerSchema).optional().describe('REPLACES all listeners of the node'),
    formProperties: z
      .array(z.object({ id: z.string(), name: z.string().optional(), type: z.string().default('string'), required: z.boolean().optional() }))
      .optional(),
    inParameters: z.array(z.object({ source: z.string().optional(), sourceExpression: z.string().optional(), target: z.string() })).optional(),
    outParameters: z.array(z.object({ source: z.string().optional(), sourceExpression: z.string().optional(), target: z.string() })).optional(),
  })
  .describe('Property changes of a node');

const planSchema = {
  nodes: z
    .array(
      z.object({
        ref: z.string().describe('Local alias used by connections, e.g. n1'),
        catalogId: z.string().describe('Id from get_node_catalog'),
        name: z.string().optional(),
        host: z.string().optional().describe('Boundary events only: ref or existing id of the host activity'),
        changes: changesSchema.optional(),
      })
    )
    .max(30),
  connections: z.array(
    z.object({
      from: z.string().describe('ref, existing node id, or "SELECTED" (the node selected in the UI)'),
      to: z.string(),
      name: z.string().optional(),
      condition: z.string().optional().describe('JUEL, e.g. ${amount > 100}'),
      isDefault: z.boolean().optional(),
    })
  ),
  file: z.string().optional().describe('Target file name; omit for the active file'),
};

const dmnInputSchema = z.object({
  id: z.string().optional(),
  label: z.string().optional(),
  expression: z.string().describe('Input expression, usually a process variable name'),
  typeRef: z.string().optional(),
});
const dmnOutputSchema = z.object({
  id: z.string().optional(),
  name: z.string().describe('Output variable name'),
  label: z.string().optional(),
  typeRef: z.string().optional(),
});
const dmnRuleSchema = z.object({
  id: z.string().optional(),
  description: z.string().optional(),
  inputEntries: z.array(z.string()),
  outputEntries: z.array(z.string()),
});

// ---- helpers ----
function nodeBrief(n: BpmnNode) {
  const f = n.flowable;
  return {
    id: n.id,
    type: n.type,
    name: n.name,
    ...(n.parentId ? { parent: n.parentId } : {}),
    ...(n.attachedToRef ? { attachedTo: n.attachedToRef } : {}),
    ...(f.serviceType ? { serviceType: f.serviceType } : {}),
    ...(n.eventDefinitionType ? { event: n.eventDefinitionType, ...(n.eventDefinitionDetail ? { detail: n.eventDefinitionDetail } : {}) } : {}),
    ...(n.multiInstance ? { multiInstance: true } : {}),
  };
}

function nodeDetail(d: ParsedBpmnDiagram, n: BpmnNode) {
  const f = n.flowable;
  return {
    ...nodeBrief(n),
    documentation: n.documentation,
    attributes: n.attributes,
    script: f.scriptText,
    fields: f.fields,
    listeners: f.listeners.map((l) => ({ kind: l.kind, event: l.event, type: l.implementationType, implementation: l.implementation, script: l.scriptCode })),
    formProperties: f.formProperties,
    inParameters: f.inParameters,
    outParameters: f.outParameters,
    eventDefinition: n.eventDefinitionType ? { type: n.eventDefinitionType, props: n.eventDefinitionProps } : undefined,
    multiInstance: n.multiInstance,
    bounds: n.bounds,
    incoming: d.sequenceFlows.filter((x) => x.targetRef === n.id).map((x) => ({ flow: x.id, from: x.sourceRef, name: x.name, condition: x.conditionExpression })),
    outgoing: d.sequenceFlows.filter((x) => x.sourceRef === n.id).map((x) => ({ flow: x.id, to: x.targetRef, name: x.name, condition: x.conditionExpression, default: x.isDefault })),
    xml: n.rawXml,
  };
}

const flowBrief = (f: ParsedBpmnDiagram['sequenceFlows'][number]) => ({
  id: f.id,
  from: f.sourceRef,
  to: f.targetRef,
  ...(f.name ? { name: f.name } : {}),
  ...(f.conditionExpression ? { condition: f.conditionExpression } : {}),
  ...(f.isDefault ? { default: true } : {}),
});

const fileBrief = (st: ProjectState, f: ProjectFile) => {
  const kind = f.kind ?? fileKind(f.name);
  return {
    name: f.name,
    active: f.name === st.activeFileName,
    kind,
    ...(kind === 'dmn' ? { decisions: listDecisions(f.xml) } : { processes: listProcesses(f.xml) }),
  };
};

function flowable() {
  return createFlowableClient({
    baseUrl: process.env.FLOWABLE_URL || 'http://localhost:8080/flowable-ui/process-api',
    username: process.env.FLOWABLE_USER || 'admin',
    password: process.env.FLOWABLE_PASSWORD || 'test',
  });
}

/** Registers every FlowLens tool on an MCP server; `store` is the shared open project. */
export function registerTools(server: McpServer, store: ProjectStore) {
  const resolveFile = (st: ProjectState, fileName?: string): ProjectFile => {
    const file = fileName
      ? st.files.find((f) => f.name === fileName)
      : st.files.find((f) => f.name === st.activeFileName) ?? st.files[0];
    if (!file) throw new Error(fileName ? `No file "${fileName}".` : 'The project has no BPMN files.');
    return file;
  };

  const loadFile = async (fileName?: string) => {
    const st = await store.get();
    const file = resolveFile(st, fileName);
    const kind = file.kind ?? fileKind(file.name);
    return { st, file, kind };
  };

  const load = async (fileName?: string, processId?: string) => {
    const { st, file, kind } = await loadFile(fileName);
    if (kind !== 'bpmn') throw new Error(`"${file.name}" is a DMN file. Use list_decisions/get_decision/update_decision_table instead of BPMN tools.`);
    const effectiveProcess =
      processId ?? (file.name === st.activeFileName ? st.activeProcessId : undefined);
    const d = parseBpmnXml(file.xml, effectiveProcess);
    return { st, file, processId: d.process.id, d };
  };

  const loadDmn = async (fileName?: string, decisionId?: string) => {
    const { st, file, kind } = await loadFile(fileName);
    if (kind !== 'dmn') throw new Error(`"${file.name}" is a BPMN file.`);
    const dmn = parseDmnXml(file.xml);
    const decision = decisionId
      ? dmn.decisions.find((d) => d.id === decisionId)
      : dmn.decisions[0];
    if (!decision) throw new Error(decisionId ? `No decision "${decisionId}" in ${file.name}.` : `No decision in ${file.name}.`);
    return { st, file, dmn, decision };
  };

  /** Read-modify-write with validation + lint feedback. */
  async function mutate(
    label: string,
    fn: (xml: string, d: ParsedBpmnDiagram, selection: string[], processId: string) => { xml: string; result?: Record<string, unknown> } | { error: string },
    meta: { fileName?: string; processId?: string } = {}
  ): Promise<Result> {
    try {
      const { st, file, processId, d } = await load(meta.fileName, meta.processId);
      const r = fn(file.xml, d, st.selection, processId);
      if ('error' in r) return fail(r.error);
      if (r.xml === file.xml) return fail('The change had no effect on the diagram (check ids and values).');
      const nd = parseBpmnXml(r.xml, processId); // never store invalid XML
      const ns = await store.update(r.xml, { fileName: file.name, label });
      const errors = lintDiagram(nd).filter((i) => i.severity === 'error').slice(0, 5);
      return ok({ ok: true, file: file.name, version: ns.version, ...r.result, ...(errors.length ? { remainingErrors: errors.map((e) => `${e.code}: ${e.message}`) } : {}) });
    } catch (e) {
      return fail(errMsg(e));
    }
  }

  const reg = (name: string, description: string, inputSchema: z.ZodRawShape, handler: (args: any) => Promise<Result>, readOnly = false) =>
    server.registerTool(
      name,
      { description, inputSchema, annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: name.startsWith('flowable_') } },
      async (args: any) => {
        try {
          return await handler(args ?? {});
        } catch (e) {
          return fail(errMsg(e));
        }
      }
    );

  // =============================== READ / ANALYZE ===============================

  reg(
    'get_project',
    'Overview of the multi-file FlowLens project (BPMN + DMN): every file and its processes/decisions, the active file, and the active BPMN process nodes/flows or DMN decision tables. Start here.',
    { includeXml: z.boolean().default(false).describe('Also return the full XML of the active file') },
    async ({ includeXml }) => {
      const { st, file, kind } = await loadFile();
      const d = kind === 'bpmn' ? parseBpmnXml(file.xml) : null;
      const dmn = kind === 'dmn' ? parseDmnXml(file.xml) : null;
      return ok({
        fileName: file.name,
        activeFileName: st.activeFileName,
        activeProcessId: d?.process.id ?? null,
        kind,
        files: st.files.map((f) => fileBrief(st, f)),
        version: st.version,
        lastUpdatedBy: st.updatedBy,
        userSelection: st.selection,
        ...(d
          ? {
              process: { id: d.process.id, name: d.process.name, executable: d.process.isExecutable },
              counts: { nodes: d.nodes.length, flows: d.sequenceFlows.length, files: st.files.length },
              nodes: d.nodes.map(nodeBrief),
              flows: d.sequenceFlows.map(flowBrief),
            }
          : {
              decisions: dmn!.decisions.map((x) => ({ id: x.id, name: x.name, hitPolicy: x.table.hitPolicy, rules: x.table.rules.length })),
              counts: { decisions: dmn!.decisions.length, files: st.files.length },
            }),
        ...(includeXml ? { xml: file.xml } : {}),
      });
    },
    true
  );

  reg(
    'list_files',
    'List every BPMN file in the project with its process definitions and mark the active file.',
    {},
    async () => {
      const st = await store.get();
      return ok({ activeFileName: st.activeFileName, files: st.files.map((f) => fileBrief(st, f)) });
    },
    true
  );

  reg(
    'get_file',
    'Full XML and process list of one BPMN file in the project (active file when omitted).',
    { file: z.string().optional().describe('File name; omit for the active file') },
    async ({ file }) => {
      const st = await store.get();
      const target = resolveFile(st, file);
      const kind = target.kind ?? fileKind(target.name);
      return ok({
        name: target.name,
        active: target.name === st.activeFileName,
        kind,
        ...(kind === 'dmn' ? { decisions: listDecisions(target.xml) } : { processes: listProcesses(target.xml) }),
        xml: target.xml,
      });
    },
    true
  );

  reg(
    'get_xml',
    'Full BPMN 2.0 XML (Flowable dialect) of one file in the project (active file when omitted).',
    { file: z.string().optional().describe('File name; omit for the active file') },
    async ({ file }) => {
      const st = await store.get();
      return ok(resolveFile(st, file).xml);
    },
    true
  );

  reg(
    'list_elements',
    'Search nodes and/or sequence flows of the open project by kind, BPMN type or text (matches id, name, script, fields, expressions, attributes).',
    {
      kind: z.enum(['nodes', 'flows', 'all']).default('all'),
      type: z.string().optional().describe('BPMN element, e.g. userTask, serviceTask, exclusiveGateway, boundaryEvent'),
      query: z.string().optional().describe('Case-insensitive text to look for'),
      file: z.string().optional().describe('File name; omit for the active file'),
    },
    async ({ kind, type, query, file }) => {
      const { d } = await load(file);
      const q = query?.toLowerCase();
      const nodes = d.nodes.filter((n) => {
        if (type && n.type !== type) return false;
        if (!q) return true;
        const hay = [n.id, n.name, n.documentation, n.flowable.scriptText, ...n.flowable.fields.map((f) => `${f.name} ${f.stringValue ?? ''} ${f.expression ?? ''}`), ...Object.values(n.attributes)].join(' ').toLowerCase();
        return hay.includes(q);
      });
      const flows = d.sequenceFlows.filter((f) => !type && (!q || [f.id, f.name, f.conditionExpression, f.sourceRef, f.targetRef].join(' ').toLowerCase().includes(q)));
      return ok({ ...(kind !== 'flows' ? { nodes: nodes.map(nodeBrief) } : {}), ...(kind !== 'nodes' ? { flows: flows.map(flowBrief) } : {}) });
    },
    true
  );

  reg(
    'get_element',
    'Full details of one node or sequence flow: all attributes, script, fields, listeners, event definition, multi-instance, bounds, connected flows and its XML.',
    { id: z.string(), file: z.string().optional().describe('File name; omit for the active file') },
    async ({ id, file }) => {
      const { d } = await load(file);
      const n = d.nodes.find((x) => x.id === id);
      if (n) return ok(nodeDetail(d, n));
      const f = d.sequenceFlows.find((x) => x.id === id);
      if (f) return ok({ ...flowBrief(f), skipExpression: f.skipExpression, listeners: f.listeners, xml: f.rawXml });
      return fail(`No node or flow with id "${id}".`);
    },
    true
  );

  reg(
    'analyze_project',
    'Rule-based review of one BPMN file for common Flowable mistakes (missing start/end, unreachable nodes, gateways without default, empty scripts, missing HTTP url, bad timer durations, ...). Returns issues with element ids and fix hints.',
    { file: z.string().optional().describe('File name; omit for the active file') },
    async ({ file }) => {
      const st = await store.get();
      const { file: target, kind } = await loadFile(file);
      if (kind === 'dmn') {
        const dmn = parseDmnXml(target.xml);
        const issues = lintDmnDocument(dmn);
        const count = (s: string) => issues.filter((i) => i.severity === s).length;
        return ok({
          file: target.name,
          kind,
          summary: { errors: count('error'), warnings: count('warning'), info: count('info'), decisions: dmn.decisions.length },
          issues,
        });
      }

      const d = parseBpmnXml(target.xml);
      const issues = lintDiagram(d);
      // Cross-file checks: Call Activities resolve process keys, DMN tasks resolve decision keys.
      const processKeys = new Set(
        st.files
          .filter((f) => (f.kind ?? fileKind(f.name)) === 'bpmn')
          .flatMap((f) => listProcesses(f.xml).map((p) => p.id))
      );
      const decisionKeys = new Set(
        st.files
          .filter((f) => (f.kind ?? fileKind(f.name)) === 'dmn')
          .flatMap((f) => listDecisions(f.xml).map((x) => x.id))
      );
      for (const n of d.nodes) {
        if (n.type === 'callActivity' && n.flowable.calledElement && !processKeys.has(n.flowable.calledElement)) {
          issues.unshift({
            severity: 'error',
            code: 'CALL_TARGET_MISSING',
            elementId: n.id,
            message: `Call activity ${n.name} (${n.id}) calls "${n.flowable.calledElement}", but no project file defines that process key.`,
            hint: 'Create the target file/process or deploy it separately from another application.',
          });
        }
        if (n.type === 'serviceTask' && n.flowable.serviceType === 'dmn') {
          const field = n.flowable.fields.find((f) => f.name === 'decisionTableReferenceKey');
          const key = field?.stringValue || field?.expression;
          if (key && !decisionKeys.has(key)) {
            issues.unshift({
              severity: 'error',
              code: 'DMN_TARGET_MISSING',
              elementId: n.id,
              message: `DMN task ${n.name} (${n.id}) references decision "${key}", but no project DMN file defines that decision key.`,
              hint: 'Create the decision table in a .dmn file or deploy it separately.',
            });
          }
        }
      }
      const count = (s: string) => issues.filter((i) => i.severity === s).length;
      return ok({
        file: target.name,
        kind,
        summary: { errors: count('error'), warnings: count('warning'), info: count('info'), nodes: d.nodes.length, flows: d.sequenceFlows.length },
        issues,
      });
    },
    true
  );

  reg(
    'get_node_catalog',
    'All node types that can be added (catalog ids for add_node / add_nodes) with presets, plus the valid attribute keys per BPMN element for "attrs".',
    { group: z.enum(CATALOG_GROUPS as unknown as [string, ...string[]]).optional() },
    async ({ group }) =>
      ok({
        nodeTypes: FLOWABLE_NODE_CATALOG.filter((e) => !group || e.group === group).map((e) => ({
          catalogId: e.id,
          element: e.element,
          group: e.group,
          label: e.label,
          description: e.description,
          presetAttrs: e.attrs,
          presetFields: e.fields?.map((f) => f.name),
          eventDefinition: e.eventDefinition?.type,
          needsHost: e.needsHost || undefined,
        })),
        attributeKeys: describeAttributes(),
      }),
    true
  );

  // =============================== EDIT ===============================

  reg(
    'add_node',
    'Add ONE node of a catalog type to the open project (the UI updates live). Optionally connect it from an existing node and set properties.',
    {
      catalogId: z.string().describe('From get_node_catalog, e.g. serviceTask-http, userTask, exclusiveGateway, boundary-timer'),
      name: z.string().optional(),
      connectFromId: z.string().optional().describe('Existing node id to draw a sequence flow from'),
      parentId: z.string().optional().describe('Sub-process id to create the node in'),
      hostId: z.string().optional().describe('Required for boundary events: the activity they attach to'),
      changes: changesSchema.optional(),
      file: z.string().optional().describe('Target file name; omit for the active file'),
    },
    async (a) =>
      mutate('add_node', (xml, d, sel, processId) => {
        const entry = getCatalogEntry(a.catalogId);
        if (!entry) return { error: `Unknown catalogId "${a.catalogId}". Use get_node_catalog.` };
        const changes = a.changes ? sanitizeChanges(a.changes, [], a.catalogId) : undefined;
        const r = addNodeToXml(xml, entry, { name: a.name, connectFromId: a.connectFromId ?? null, parentId: a.parentId ?? null, hostId: a.hostId ?? sel[0] ?? null, processId, changes });
        if ('error' in r) return r;
        return { xml: r.xml, result: { id: r.id } };
      }, { fileName: a.file })
  );

  reg(
    'add_nodes',
    'Add SEVERAL nodes and their connections in one call (a mini flow). Nodes are created in order; connections may reference refs from this call, existing node ids, or "SELECTED". Gateways: give outgoing connections names/conditions and exactly one isDefault.',
    planSchema,
    async (a) =>
      mutate('add_nodes', (xml, d, sel, processId) => {
        const plan = sanitizePlan(a, { diagram: d, selectedNodeId: sel.find((i) => d.nodes.some((n) => n.id === i)) ?? null, maxNodes: 30 });
        const r = applyPlanToXml(xml, plan, {
          selectedNodeId: sel.find((i) => d.nodes.some((n) => n.id === i)) ?? null,
          processId,
        });
        if ('error' in r) return r;
        return { xml: r.xml, result: { created: r.idByRef, warnings: [...(plan.warnings ?? []), ...r.warnings] } };
      }, { fileName: a.file })
  );

  reg(
    'update_node',
    'Change a node: rename it and/or change properties (attributes, script, fields, listeners, event definition, multi-instance, form properties, call-activity mappings).',
    { id: z.string(), name: z.string().optional(), changes: changesSchema.optional(), file: z.string().optional().describe('Target file name; omit for the active file') },
    async (a) =>
      mutate('update_node', (xml, d) => {
        if (!d.nodes.some((n) => n.id === a.id)) return { error: `No node "${a.id}".` };
        const warnings: string[] = [];
        const changes = { ...(a.changes ? sanitizeChanges(a.changes, warnings, a.id) : {}), ...(a.name !== undefined ? { name: a.name } : {}) };
        return { xml: applyNodeChanges(xml, a.id, changes), result: warnings.length ? { warnings } : {} };
      }, { fileName: a.file })
  );

  reg(
    'update_flow',
    'Change a sequence flow: name, condition (JUEL; empty string removes it), skip expression, whether it is the default flow of its gateway, take-listener script.',
    {
      id: z.string(),
      name: z.string().optional(),
      condition: z.string().optional(),
      skipExpression: z.string().optional(),
      isDefault: z.boolean().optional(),
      takeListenerScript: z.string().optional().describe('Script run when the flow is taken; empty string removes it'),
      file: z.string().optional().describe('Target file name; omit for the active file'),
    },
    async (a) =>
      mutate('update_flow', (xml, d) => {
        const flow = d.sequenceFlows.find((f) => f.id === a.id);
        if (!flow) return { error: `No flow "${a.id}".` };
        const others = flow.listeners.filter((l) => l.implementationType !== 'script');
        const listeners =
          a.takeListenerScript === undefined
            ? undefined
            : a.takeListenerScript
            ? [...others, { kind: 'executionListener' as const, event: 'take', implementationType: 'script' as const, implementation: 'script', scriptFormat: 'javascript', scriptCode: a.takeListenerScript, fields: [] }]
            : others;
        return { xml: updateSequenceFlow(xml, a.id, { name: a.name, conditionExpression: a.condition, skipExpression: a.skipExpression, isDefault: a.isDefault, listeners }) };
      }, { fileName: a.file })
  );

  reg(
    'connect_nodes',
    'Draw a sequence flow between two existing nodes, optionally with name/condition/default.',
    { sourceId: z.string(), targetId: z.string(), name: z.string().optional(), condition: z.string().optional(), isDefault: z.boolean().optional(), file: z.string().optional().describe('Target file name; omit for the active file') },
    async (a) =>
      mutate('connect_nodes', (xml) => {
        const r = addSequenceFlow(xml, a.sourceId, a.targetId);
        if ('error' in r) return r;
        const out = a.name || a.condition || a.isDefault ? updateSequenceFlow(r.xml, r.id, { name: a.name, conditionExpression: a.isDefault ? undefined : a.condition, isDefault: a.isDefault || undefined }) : r.xml;
        return { xml: out, result: { flowId: r.id } };
      }, { fileName: a.file })
  );

  reg(
    'delete_elements',
    'Delete nodes and/or flows by id. Deleting a node also removes its connected flows, attached boundary events and (for sub-processes) nested elements.',
    { ids: z.array(z.string()).min(1), file: z.string().optional().describe('Target file name; omit for the active file') },
    async ({ ids, file }) =>
      mutate('delete_elements', (xml, d) => {
        const known = new Set([...d.nodes.map((n) => n.id), ...d.sequenceFlows.map((f) => f.id)]);
        const missing = ids.filter((i: string) => !known.has(i));
        if (missing.length === ids.length) return { error: `None of the ids exist: ${missing.join(', ')}` };
        let cur = xml;
        for (const id of ids) if (known.has(id)) cur = deleteElementFromXml(cur, id);
        return { xml: cur, result: missing.length ? { notFound: missing } : {} };
      }, { fileName: file })
  );

  reg(
    'move_node',
    'Change position and/or size of a node in the diagram (pixels). Nested elements and attached boundary events follow; flows are re-routed.',
    { id: z.string(), x: z.number().optional(), y: z.number().optional(), width: z.number().optional(), height: z.number().optional(), file: z.string().optional().describe('Target file name; omit for the active file') },
    async (a) =>
      mutate('move_node', (xml, d) => {
        const n = d.nodes.find((x) => x.id === a.id);
        if (!n) return { error: `No node "${a.id}".` };
        const b = { x: a.x ?? n.bounds.x, y: a.y ?? n.bounds.y, width: a.width ?? n.bounds.width, height: a.height ?? n.bounds.height };
        return { xml: setNodeBoundsInXml(xml, a.id, b, n.bounds) };
      }, { fileName: a.file })
  );

  reg(
    'set_process',
    'Change process-level properties: id (key), name, executable flag.',
    { id: z.string().optional(), name: z.string().optional(), isExecutable: z.boolean().optional(), file: z.string().optional().describe('Target file name; omit for the active file') },
    async (a) => mutate('set_process', (xml, _d, _sel, processId) => ({ xml: updateProcessMeta(xml, a, processId) }), { fileName: a.file })
  );

  reg(
    'set_xml',
    'Set the BPMN 2.0 XML of one file (validated first). The file is created if it does not exist; the active file is used when no name is given. Prefer the granular tools for small changes.',
    { xml: z.string(), fileName: z.string().optional().describe('Target file name (creates it when missing); omit for the active file') },
    async (a) => {
      try {
        const st = await store.get();
        const target = a.fileName || st.activeFileName;
        if (fileKind(target) === 'dmn') parseDmnXml(a.xml);
        else parseBpmnXml(a.xml);
        const ns = await store.update(a.xml, { fileName: target, label: 'set_xml' });
        return ok({ ok: true, fileName: ns.activeFileName, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'new_project',
    'Create a new blank process file (start → end) and activate it. Existing files are kept.',
    { key: z.string().default('myProcess'), name: z.string().default('My process'), fileName: z.string().optional() },
    async (a) => {
      try {
        const st = await store.get();
        let fileName = sanitizeFileName(a.fileName || `${a.key}.bpmn20.xml`);
        if (st.files.some((f) => f.name === fileName)) {
          if (a.fileName) return fail(`File "${fileName}" already exists. Use create_file with another name or set_xml to replace it.`);
          fileName = uniqueFileName(st.files, fileName);
        }
        const ns = await store.update(createBlankProcessXml(a.key, a.name), { fileName, label: 'new_project' });
        return ok({ ok: true, fileName: ns.activeFileName, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'create_file',
    'Create another BPMN file in the project (blank start → end unless xml is given) and activate it. Use this for a child/sub-flow that a Call Activity will reference.',
    {
      fileName: z.string().optional().describe('Defaults to <key>.bpmn20.xml'),
      key: z.string().optional().describe('Process definition key; generated when omitted'),
      name: z.string().optional().describe('Process name'),
      xml: z.string().optional().describe('Full BPMN XML; overrides the blank template'),
    },
    async (a) => {
      try {
        const st = await store.get();
        const key = a.key || uniqueProcessKey(st.files, 'process');
        let fileName = sanitizeFileName(a.fileName || `${key}.bpmn20.xml`);
        if (st.files.some((f) => f.name === fileName)) {
          if (a.fileName) return fail(`File "${fileName}" already exists.`);
          fileName = uniqueFileName(st.files, fileName);
        }
        const xml = a.xml || createBlankProcessXml(key, a.name || 'New process');
        parseBpmnXml(xml);
        const ns = await store.update(xml, { fileName, label: 'create_file' });
        return ok({ ok: true, fileName: ns.activeFileName, key, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'create_dmn_file',
    'Create a new DMN decision-table file and activate it. The decision key is what BPMN DMN tasks reference via decisionTableReferenceKey.',
    {
      fileName: z.string().optional().describe('Defaults to <key>.dmn'),
      key: z.string().optional().describe('Decision key; generated when omitted'),
      name: z.string().optional().describe('Decision name'),
    },
    async (a) => {
      try {
        const st = await store.get();
        const key = a.key || uniqueDecisionKey(st.files, 'decision');
        let fileName = sanitizeFileName(a.fileName || `${key}.dmn`);
        if (!/\.dmn$/i.test(fileName)) fileName = `${fileName}.dmn`;
        if (st.files.some((f) => f.name === fileName)) {
          if (a.fileName) return fail(`File "${fileName}" already exists.`);
          fileName = uniqueFileName(st.files, fileName);
        }
        const xml = createBlankDmnXml(key, a.name || 'New decision');
        parseDmnXml(xml);
        const ns = await store.update(xml, { fileName, label: 'create_dmn_file' });
        return ok({ ok: true, fileName: ns.activeFileName, key, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'list_decisions',
    'List DMN decisions in the project (all DMN files, or one file), with key, name and hit policy.',
    { file: z.string().optional().describe('Limit to one DMN file; omit for all DMN files') },
    async ({ file }) => {
      try {
        const st = await store.get();
        const files = file ? [resolveFile(st, file)] : st.files;
        const decisions = files
          .filter((f) => (f.kind ?? fileKind(f.name)) === 'dmn')
          .flatMap((f) =>
            parseDmnXml(f.xml).decisions.map((d) => ({
              file: f.name,
              id: d.id,
              name: d.name,
              hitPolicy: d.table.hitPolicy,
              inputs: d.table.inputs.map((x) => x.expression),
              outputs: d.table.outputs.map((x) => x.name),
              rules: d.table.rules.length,
            }))
          );
        return ok({ decisions });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
    true
  );

  reg(
    'get_decision',
    'Full details of one DMN decision table: inputs, outputs and rules.',
    {
      file: z.string().optional().describe('DMN file; omit to search the active file'),
      decisionId: z.string().optional().describe('Decision key/id; omit for the first decision'),
    },
    async ({ file, decisionId }) => {
      try {
        const { file: target, decision } = await loadDmn(file, decisionId);
        return ok({ file: target.name, ...decision });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
    true
  );

  reg(
    'update_decision_table',
    'Replace or update a DMN decision table: hit policy, input columns, output columns and rule rows. Omitted arrays keep their current value.',
    {
      file: z.string().optional().describe('DMN file; omit for the active DMN file'),
      decisionId: z.string().optional().describe('Decision key/id; omit for the first decision'),
      hitPolicy: z.string().optional().describe('UNIQUE, FIRST, ANY, COLLECT, RULE ORDER, OUTPUT ORDER, PRIORITY'),
      inputs: z.array(dmnInputSchema).optional(),
      outputs: z.array(dmnOutputSchema).optional(),
      rules: z.array(dmnRuleSchema).optional(),
    },
    async (a) => {
      try {
        const { file, decision } = await loadDmn(a.file, a.decisionId);
        const next: DmnDecisionTable = {
          ...decision.table,
          ...(a.hitPolicy ? { hitPolicy: a.hitPolicy } : {}),
          ...(a.inputs
            ? { inputs: a.inputs.map((x: any, i: number) => ({ ...x, id: x.id || '', label: x.label, expression: x.expression, typeRef: x.typeRef })) }
            : {}),
          ...(a.outputs
            ? { outputs: a.outputs.map((x: any, i: number) => ({ ...x, id: x.id || '', name: x.name || `output${i + 1}` })) }
            : {}),
          ...(a.rules
            ? { rules: a.rules.map((x: any) => ({ ...x, id: x.id || '', inputEntries: x.inputEntries ?? [], outputEntries: x.outputEntries ?? [] })) }
            : {}),
        };
        const xml = updateDmnDecisionTable(file.xml, decision.id, next);
        parseDmnXml(xml);
        const ns = await store.update(xml, { fileName: file.name, label: 'update_decision_table' });
        return ok({ ok: true, file: file.name, decision: decision.id, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'update_decision_meta',
    'Rename a DMN decision or change its key (the key used by BPMN DMN tasks).',
    {
      file: z.string().optional().describe('DMN file; omit for the active DMN file'),
      decisionId: z.string(),
      newId: z.string().optional().describe('New decision key'),
      name: z.string().optional(),
    },
    async (a) => {
      try {
        const { file } = await loadDmn(a.file, a.decisionId);
        const xml = updateDmnDecisionMeta(file.xml, a.decisionId, { id: a.newId, name: a.name });
        parseDmnXml(xml);
        const ns = await store.update(xml, { fileName: file.name, label: 'update_decision_meta' });
        return ok({ ok: true, file: file.name, decisionId: a.newId || a.decisionId, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'delete_file',
    'Delete one BPMN or DMN file from the project.',
    { fileName: z.string() },
    async ({ fileName }) => {
      try {
        const ns = await store.deleteFile(fileName, { label: 'delete_file' });
        return ok({ ok: true, activeFileName: ns.activeFileName, files: ns.files.map((f) => f.name), version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'rename_file',
    'Rename a BPMN file in the project (the process key inside the XML is unchanged).',
    { fileName: z.string(), newName: z.string() },
    async ({ fileName, newName }) => {
      try {
        const ns = await store.renameFile(fileName, sanitizeFileName(newName), { label: 'rename_file' });
        return ok({ ok: true, activeFileName: ns.activeFileName, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg(
    'set_active_file',
    'Open/activate a BPMN file in the UI, optionally selecting one of its process definitions.',
    { fileName: z.string(), process: z.string().optional().describe('Process id inside that file') },
    async ({ fileName, process }) => {
      try {
        const ns = await store.setActiveFile(fileName, process);
        return ok({ ok: true, activeFileName: ns.activeFileName, activeProcessId: ns.activeProcessId ?? null, version: ns.version });
      } catch (e) {
        return fail(errMsg(e));
      }
    }
  );

  reg('undo', 'Undo your last change (up to 30 steps). Refused if the user edited the project in the UI after that change.', {}, async () => {
    try {
      const s = await store.undo();
      return s ? ok({ ok: true, version: s.version }) : fail('Nothing to undo.');
    } catch (e) {
      return fail(errMsg(e));
    }
  });

  reg(
    'select_elements',
    'Highlight / select elements in the FlowLens UI so the user sees what you are talking about.',
    { ids: z.array(z.string()) },
    async ({ ids }) => {
      await store.select(ids);
      return ok({ ok: true });
    }
  );

  // =============================== FLOWABLE ===============================

  reg('flowable_list_definitions', 'List process definitions registered in Flowable (latest versions).', {}, async () => ok((await flowable().listDefinitions()).map((d) => ({ key: d.key, name: d.name, version: d.version, deploymentId: d.deploymentId }))), true);

  reg(
    'flowable_deploy',
    'Register (deploy) every BPMN file in the project in ONE Flowable deployment, so Call Activities can resolve processes defined in other files.',
    {},
    async () => {
      const st = await store.get();
      const { d } = await load();
      const dep = await flowable().deploy(st.files.map((f) => ({ name: f.name, content: f.xml })));
      return ok({ deploymentId: dep.id, processKey: d.process.id, files: st.files.map((f) => f.name) });
    }
  );

  async function runSummary(pid: string) {
    const c = flowable();
    const [inst, kids] = await Promise.all([c.getHistoricInstance(pid), c.listChildInstances(pid)]);
    const ids = [pid, ...kids.map((k) => k.id)];
    const [acts, tasks, jobs, vars] = await Promise.all([
      Promise.all(ids.map((i) => c.listActivities(i))),
      Promise.all(ids.map((i) => c.listTasks(i))),
      Promise.all(ids.map((i) => c.listJobs(i))),
      c.listVariables(pid),
    ]);
    return {
      instanceId: pid,
      state: inst.endTime ? 'finished' : 'running',
      trace: acts.flat().map((a) => `${a.activityId}${a.endTime ? '' : ' (active)'}`),
      openTasks: tasks.flat().map((t) => ({ id: t.id, name: t.name, node: t.taskDefinitionKey, assignee: t.assignee })),
      jobs: jobs.flat().map((j) => ({ kind: j.kind, node: j.elementId, retries: j.retries, due: j.dueDate, error: j.exceptionMessage })),
      variables: Object.fromEntries(vars.map((v) => [v.name, v.value])),
    };
  }

  reg(
    'flowable_start',
    'Start an instance of the active process in Flowable (optionally deploying every project file first, so Call Activities can resolve child processes) and return the first status snapshot.',
    { variables: z.record(z.string(), z.unknown()).optional(), deployFirst: z.boolean().default(true) },
    async ({ variables, deployFirst }) => {
      const st = await store.get();
      const { d } = await load();
      const c = flowable();
      if (deployFirst) await c.deploy(st.files.map((f) => ({ name: f.name, content: f.xml })));
      const p = await c.startProcess(d.process.id, variables as Record<string, unknown> | undefined);
      await new Promise((r) => setTimeout(r, 1200));
      return ok(await runSummary(p.id));
    }
  );

  reg('flowable_run_status', 'Trace, open tasks, jobs/errors and variables of a Flowable process instance.', { instanceId: z.string() }, async ({ instanceId }) => ok(await runSummary(instanceId)), true);

  reg(
    'flowable_complete_task',
    'Complete a user task of a running instance with optional variables (e.g. {"approved": true}), then return the new status.',
    { taskId: z.string(), instanceId: z.string().optional(), variables: z.record(z.string(), z.unknown()).optional() },
    async ({ taskId, instanceId, variables }) => {
      await flowable().completeTask(taskId, variables as Record<string, unknown> | undefined);
      if (!instanceId) return ok({ ok: true });
      await new Promise((r) => setTimeout(r, 1200));
      return ok(await runSummary(instanceId));
    }
  );
}

export function createMcpServer(store: ProjectStore): McpServer {
  const server = new McpServer(
    { name: 'flowlens', version: '1.0.0' },
    {
      instructions:
        'FlowLens exposes the multi-file Flowable/BPMN project that is open in the user\'s browser. Call get_project first; use list_files / get_file to inspect other files. Call analyze_project / get_element to understand a file. Use get_node_catalog to see addable node types, then create_file / add_node / add_nodes / update_node / update_flow / connect_nodes / delete_elements to edit; pass "file" to target a file other than the active one. The UI updates live and every change can be undone with undo. Use flowable_* tools to deploy all files and run; a Call Activity resolves a process key defined in any project file. All BPMN conditions are JUEL (${...}).',
    }
  );
  registerTools(server, store);
  return server;
}
