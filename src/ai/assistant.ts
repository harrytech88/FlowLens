/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { BpmnNode, ParsedBpmnDiagram } from '../types/bpmn';
import { RunSnapshot } from '../hooks/useFlowableRun';
import { NodeChanges } from '../utils/bpmnEditor';
import { callLlmJson, LlmTurn } from './llmClient';
import { describeAttributes, describeCatalog } from './planPrompt';
import { sanitizeChanges, sanitizePlan } from './planSanitizer';
import { NodePlan } from './nodeAssistant';

export interface AssistantEdits {
  updateNodes: Array<{ id: string; name?: string; changes?: NodeChanges }>;
  updateFlows: Array<{ id: string; name?: string; condition?: string; skipExpression?: string; isDefault?: boolean }>;
  deleteIds: string[];
  add?: NodePlan;
}

export interface AssistantReply {
  answer: string;
  suggestions: string[];
  edits?: AssistantEdits;
  startVariables?: Record<string, unknown>;
  warnings: string[];
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantRequest {
  question: string;
  diagram: ParsedBpmnDiagram;
  selection: { nodeIds: string[]; flowIds: string[] };
  run: RunSnapshot | null;
  history: ChatTurn[];
}

const clip = (s: string | undefined, n: number) => (s && s.length > n ? s.slice(0, n) + '…' : s ?? '');

function nodeLine(n: BpmnNode): string {
  const f = n.flowable;
  const parts: string[] = [`${n.id} <${n.type}> "${n.name}"`];
  if (n.parentId) parts.push(`in:${n.parentId}`);
  if (n.attachedToRef) parts.push(`on:${n.attachedToRef}`);
  const attrs = Object.entries(n.attributes).filter(([k]) => !['id', 'name'].includes(k));
  if (attrs.length) parts.push(attrs.map(([k, v]) => `${k}=${clip(v, 80)}`).join(' '));
  if (f.scriptText) parts.push(`script(${f.scriptFormat || 'groovy'}): ${clip(f.scriptText, 400)}`);
  if (f.fields.length) parts.push('fields: ' + f.fields.map((x) => `${x.name}=${clip(x.expression ?? x.stringValue, 100)}`).join('; '));
  if (n.eventDefinitionType) parts.push(`event:${n.eventDefinitionType} ${JSON.stringify(n.eventDefinitionProps ?? {})}`);
  if (n.multiInstance) parts.push('multiInstance:' + JSON.stringify(n.multiInstance));
  if (f.listeners.length)
    parts.push('listeners: ' + f.listeners.map((l) => `${l.kind}[${l.event}] ${l.scriptCode ? 'script: ' + clip(l.scriptCode, 150) : l.implementation}`).join('; '));
  if (f.formProperties.length) parts.push('form: ' + f.formProperties.map((p) => `${p.id}:${p.type}${p.required ? '*' : ''}`).join(','));
  if (n.documentation) parts.push(`doc: ${clip(n.documentation, 200)}`);
  return '- ' + parts.join(' | ');
}

function runSummary(run: RunSnapshot): string {
  const lines: string[] = [`instance ${run.instanceId} ${run.finished ? 'finished' : 'running'}`];
  lines.push(
    'activities: ' +
      run.activities.slice(0, 60).map((a) => `${a.activityId}${a.endTime ? '' : '(active)'}`).join(' > ')
  );
  const failed = run.jobs.filter((j) => j.exceptionMessage || j.kind === 'deadletter-jobs');
  if (failed.length) lines.push('failed jobs: ' + failed.map((j) => `${j.elementId}: ${clip(j.exceptionMessage ?? '', 300)}`).join(' || '));
  const waiting = run.jobs.filter((j) => j.kind === 'timer-jobs');
  if (waiting.length) lines.push('timers waiting: ' + waiting.map((j) => `${j.elementId} due ${j.dueDate}`).join('; '));
  if (run.tasks.length) lines.push('open tasks: ' + run.tasks.map((t) => `${t.name}(${t.taskDefinitionKey})`).join(', '));
  if (run.variables.length) lines.push('variables: ' + clip(JSON.stringify(Object.fromEntries(run.variables.map((v) => [v.name, v.value]))), 800));
  return lines.join('\n');
}

/**
 * History design: earlier turns are sent as real chat messages (question text / answer text only).
 * The bulky process context is attached to the LATEST user message only, so it is always current
 * (the user may have edited the flow in between) and is not repeated for every past turn.
 */
const MAX_HISTORY_TURNS = 8;
const MAX_HISTORY_CHARS = 5000;
export function buildHistory(history: ChatTurn[]): LlmTurn[] {
  const out: LlmTurn[] = [];
  let used = 0;
  for (const t of [...history].reverse().slice(0, MAX_HISTORY_TURNS)) {
    const content = clip(t.text, 1500);
    used += content.length;
    if (used > MAX_HISTORY_CHARS && out.length) break;
    out.unshift({ role: t.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift(); // must start with a user turn
  return out;
}

export function buildAssistantPrompt(req: AssistantRequest): { system: string; user: string; history: LlmTurn[] } {
  const system = `You are the AI assistant of FlowLens, a Flowable (BPMN 2.0) process viewer/editor. You answer questions about the process, review it, recommend improvements and, when asked, edit it.

# Language
Detect the language of the user's LATEST message (English or Vietnamese) and write "answer", "suggestions" and any names you create (node names, flow labels, documentation) in that language. Vietnamese must use proper diacritics. Keep ids, BPMN element names, JUEL expressions, variable names, attribute keys and code in English/ASCII.

# Style
- Answer ONLY what was asked. Use short sentences and as few words as possible. No introduction, no recap of the question, no filler, no repetition.
- Default length: 1-4 sentences or up to 5 short bullets (under about 100 words). Go longer only if the user explicitly asks for detail or documentation.
- Put element ids in \`code\` when you mention them.
- Earlier messages of this conversation are provided as chat turns; use them for follow-ups ("it", "that node"). The process data below is always the CURRENT state and wins over anything said earlier.

# Output
Reply with ONE JSON object only:
{
  "answer": "markdown: short sentences, '-' bullets, **bold**, \`code\`",
  "suggestions": [] or at most 2 very short follow-up questions, only when clearly useful,
  "edits": null | {
    "updateNodes": [ { "id": "existing node id", "name": "optional new name", "changes": { optional NodeChanges } } ],
    "updateFlows": [ { "id": "existing flow id", "name": "...", "condition": "JUEL or empty string to remove", "skipExpression": "...", "isDefault": true|false } ],
    "deleteIds": ["existing node or flow ids to delete"],
    "add": null | { "nodes": [ {"ref","catalogId","name","host","changes"} ], "connections": [ {"from","to","name","condition","isDefault"} ] }
  },
  "startVariables": null | { "var": "value" }
}

# Rules
- Answer questions (meaning, how it works, search, "which node does X", review, risks, recommendations, documentation, diagnosing the last run) with "answer" only (name the relevant element ids in \`code\`), "edits": null.
- Set "edits" ONLY when the user explicitly asks to change, fix, add, remove or apply something. Then also explain in "answer" what you changed. Never invent ids: only edit ids that appear in the process below. Prefer editing the user's selection; touch other elements only if necessary.
- NodeChanges keys (all optional): "attrs" {"<attribute key>": "value" or null to remove}, "script", "fields" [{"name","kind":"string|expression","value"}] (replaces ALL fields of the node, so include the existing ones you want to keep), "eventDefinition" {"type","props"}, "multiInstance", "documentation", "listeners" (replaces all listeners), "formProperties", "inParameters", "outParameters". Use only attribute keys listed below.
- "add" uses the same format as the node generator: catalogId MUST come from the catalog; connections may use "SELECTED" (first selected node) or existing ids. At most 10 new nodes.
- Use "startVariables" when the user asks for test data / variables to start the process.
- If the user asks about something not in the process, say so. Do not make up behaviour; base explanations on the process data and standard Flowable semantics.

# Node catalog (for "add")
${describeCatalog()}

# Attribute keys per element
${describeAttributes()}`;

  const d = req.diagram;
  const sel = new Set([...req.selection.nodeIds, ...req.selection.flowIds]);
  const selNodes = d.nodes.filter((n) => sel.has(n.id));
  const selFlows = d.sequenceFlows.filter((f) => sel.has(f.id));
  const nodes = d.nodes.filter((n) => n.type !== 'textAnnotation').map(nodeLine).join('\n');
  const notes = d.nodes.filter((n) => n.type === 'textAnnotation').map((n) => `- ${n.id}: ${clip(n.annotationText, 150)}`).join('\n');
  const flows = d.sequenceFlows
    .map((f) => `- ${f.id}: ${f.sourceRef} -> ${f.targetRef}${f.name ? ` "${f.name}"` : ''}${f.conditionExpression ? ` if ${f.conditionExpression}` : ''}${f.isDefault ? ' (default)' : ''}`)
    .join('\n');

  const user = `# Process
id: ${d.process.id} | name: "${d.process.name}"${d.process.documentation ? ` | doc: ${clip(d.process.documentation, 300)}` : ''}

## Nodes
${nodes}
${notes ? `\n## Notes\n${notes}\n` : ''}
## Sequence flows
${flows}

# User selection
${
  sel.size
    ? `Nodes: ${selNodes.map((n) => n.id).join(', ') || '(none)'} | Flows: ${selFlows.map((f) => f.id).join(', ') || '(none)'}\n\nXML of the selection:\n${[...selNodes.map((n) => n.rawXml), ...selFlows.map((f) => f.rawXml)].join('\n').slice(0, 6000)}`
    : 'Nothing selected: the question is about the whole flow.'
}

# Last run on Flowable
${req.run ? runSummary(req.run) : '(no run yet)'}

# User's message
${req.question}`;
  return { system, user, history: buildHistory(req.history) };
}

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

export function sanitizeReply(raw: any, req: AssistantRequest): AssistantReply {
  const warnings: string[] = [];
  const ids = new Set([...req.diagram.nodes.map((n) => n.id), ...req.diagram.sequenceFlows.map((f) => f.id)]);
  const nodeIds = new Set(req.diagram.nodes.map((n) => n.id));
  const flowIds = new Set(req.diagram.sequenceFlows.map((f) => f.id));

  let edits: AssistantEdits | undefined;
  if (raw?.edits && typeof raw.edits === 'object') {
    const e = raw.edits;
    const updateNodes = arr(e.updateNodes)
      .filter((u) => nodeIds.has(str(u?.id) ?? ''))
      .map((u) => ({ id: u.id as string, name: str(u.name), changes: sanitizeChanges(u.changes, warnings, u.id) }))
      .filter((u) => u.name !== undefined || u.changes);
    const updateFlows = arr(e.updateFlows)
      .filter((u) => flowIds.has(str(u?.id) ?? ''))
      .map((u) => ({
        id: u.id as string,
        name: str(u.name),
        condition: str(u.condition),
        skipExpression: str(u.skipExpression),
        isDefault: typeof u.isDefault === 'boolean' ? u.isDefault : undefined,
      }));
    const deleteIds = arr(e.deleteIds).filter((x): x is string => typeof x === 'string' && ids.has(x));
    let add: NodePlan | undefined;
    if (e.add && arr(e.add.nodes).length) {
      add = sanitizePlan(e.add, {
        diagram: req.diagram,
        selectedNodeId: req.selection.nodeIds[0] ?? null,
        maxNodes: 10,
      });
      warnings.push(...(add.warnings ?? []));
    }
    if (updateNodes.length || updateFlows.length || deleteIds.length || add?.nodes.length) {
      edits = { updateNodes, updateFlows, deleteIds, add };
    }
  }

  const vars = raw?.startVariables && typeof raw.startVariables === 'object' && !Array.isArray(raw.startVariables) ? raw.startVariables : undefined;
  return {
    answer: str(raw?.answer)?.trim() || '(empty answer)',
    suggestions: arr(raw?.suggestions).filter((x): x is string => typeof x === 'string').slice(0, 2),
    edits,
    startVariables: vars && Object.keys(vars).length ? vars : undefined,
    warnings,
  };
}

export async function askAssistant(req: AssistantRequest): Promise<AssistantReply> {
  const { system, user, history } = buildAssistantPrompt(req);
  return sanitizeReply(await callLlmJson(system, user, history), req);
}
