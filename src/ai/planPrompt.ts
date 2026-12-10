/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { FLOWABLE_NODE_CATALOG, CATALOG_GROUPS } from '../data/flowableNodeCatalog';
import { ACTIVITY_COMMON, TYPE_SPECS } from '../data/attributeSpecs';
import { DEFAULT_MAX_NODES, type NodeAssistantContext } from './nodeAssistant';

/** Every catalog entry, so the model knows exactly which node types exist and how they are preset. */
export function describeCatalog(): string {
  const lines: string[] = [];
  for (const group of CATALOG_GROUPS) {
    lines.push(`## ${group}`);
    for (const e of FLOWABLE_NODE_CATALOG.filter((x) => x.group === group)) {
      const preset: string[] = [];
      if (e.attrs) preset.push(`attrs ${JSON.stringify(e.attrs)}`);
      if (e.fields?.length) preset.push(`fields [${e.fields.map((f) => f.name).join(', ')}]`);
      if (e.eventDefinition) preset.push(`eventDefinition ${e.eventDefinition.type}`);
      if (e.multiInstance) preset.push('multiInstance');
      if (e.needsHost) preset.push('REQUIRES "host" (activity it is attached to)');
      lines.push(
        `- "${e.id}" = <${e.element}> ${e.label}: ${e.description}${preset.length ? ` Preset: ${preset.join('; ')}.` : ''}`
      );
    }
  }
  return lines.join('\n');
}

/** Attribute keys that may appear in `changes.attrs` per BPMN element. */
export function describeAttributes(): string {
  const fmt = (specs: typeof ACTIVITY_COMMON) => specs.map((s) => `${s.key}${s.options ? `(${s.options.filter(Boolean).join('|')})` : s.kind === 'bool' ? '(true|false)' : ''}`).join(', ');
  const lines = Object.entries(TYPE_SPECS)
    .filter(([, v]) => v.length)
    .map(([k, v]) => `- <${k}>: ${fmt(v)}`);
  lines.push(`- every activity (tasks, call activity, sub-process) additionally: ${fmt(ACTIVITY_COMMON)}`);
  return lines.join('\n');
}

export function buildPlanPrompt(userPrompt: string, ctx: NodeAssistantContext): { system: string; user: string } {
  const max = ctx.maxNodes ?? DEFAULT_MAX_NODES;
  const ids = FLOWABLE_NODE_CATALOG.map((e) => e.id).join(', ');
  const system = `You design Flowable (BPMN 2.0) process fragments. Turn the user's request into a plan of AT MOST ${max} nodes plus the sequence flows between them, using ONLY the node types in the catalog below.

# Language
The request may be in English or Vietnamese. Write node names, connection labels and documentation in the language of the request (Vietnamese with proper diacritics). Keep ids, JUEL expressions, variable names, attribute keys, URLs and script code in English/ASCII.

# Output format
Reply with ONE JSON object and nothing else:
{
  "rationale": "ONE short sentence",
  "nodes": [
    { "ref": "n1", "catalogId": "<catalog id>", "name": "Short human name",
      "host": "<ref or existing node id, boundary events only>",
      "changes": { ... optional overrides ... } }
  ],
  "connections": [
    { "from": "SELECTED" | "<ref>" | "<existing node id>", "to": "<ref>" | "<existing node id>",
      "name": "optional label", "condition": "optional JUEL like \${approved == true}", "isDefault": false }
  ]
}

# Rules
- Keep text short: node names 1-4 words, connection labels 1-2 words, documentation one short sentence.
- Create the minimum number of nodes that fulfils the request; never more than ${max}. Prefer fewer, well-configured nodes over many generic ones.
- "catalogId" MUST be exactly one of: ${ids}.
- Order "nodes" in execution order. "ref" values are unique short strings (n1, n2, ...).
- Connect the first new node(s) from "SELECTED" when the user has a node selected (see context), otherwise from the existing node that logically precedes them, or leave the first node without an incoming connection (e.g. a start event when the process has none).
- Do not add a startEvent / endEvent when the process already has one unless the user asks. Do add an endEvent when you finish a branch that has no continuation, and you may connect your last node to an EXISTING node id to rejoin the flow.
- Exclusive/inclusive gateways: every outgoing connection gets a "name"; all but one get a "condition" using JUEL (\${var == value}); mark exactly one outgoing connection "isDefault": true (it has no condition). Parallel gateways: no conditions. Close a parallel split with a second parallelGateway to join.
- Boundary events (ids starting "boundary-") need "host" and may start a connection (from = the boundary event ref) but never receive one.
- Configure nodes via "changes" (all keys optional):
  - "attrs": { "<attribute key>": "<string value>" } using ONLY the keys listed under "Attribute keys" for that element. "flowable:*" keys are Flowable extension attributes, others are plain BPMN attributes.
  - "fields": [ { "name": "requestUrl", "kind": "string" | "expression", "value": "..." } ] for service/http/mail/shell/dmn tasks. HTTP task fields: requestMethod, requestUrl, requestHeaders, requestBody, failStatusCodes, handleStatusCodes, saveResponseParameters, resultVariablePrefix. Mail: to, from, subject, html/text. DMN: decisionTableReferenceKey.
  - "script": "..." for scriptTask (default scriptFormat javascript; use execution.setVariable('x', v) / execution.getVariable('x')).
  - "eventDefinition": { "type": "timer|error|message|signal|escalation|conditional|terminate", "props": { timeDuration | timeCycle | timeDate | errorRef | messageRef | signalRef | escalationRef | condition } } (ISO-8601 durations like PT30M).
  - "multiInstance": { "sequential": false, "collection": "approvers", "elementVariable": "approver", "loopCardinality": "", "completionCondition": "" }
  - "documentation": "what this step does"
  - "listeners": [ { "kind": "executionListener" | "taskListener", "event": "start|end|take" (task: create|assignment|complete|delete), "script": "...", "scriptFormat": "javascript", OR "class" / "expression" / "delegateExpression": "..." } ] - any node can run a script or expression when it starts/ends; only user tasks have taskListeners.
  - Scripts: scriptTask has a "script" body; every other node can run scripts through "listeners". Use "script" only for scriptTask.
  - "formProperties": [ { "id": "approved", "name": "Approved?", "type": "boolean", "required": true } ] for user tasks that collect input.
  - "inParameters"/"outParameters": [ { "source": "x", "target": "y" } ] for call activities.
- Use JUEL expressions with \${...} for dynamic values. Use realistic ids/keys/variables from the request. Never invent node types or attribute keys.

# Node catalog (id = <bpmn element> label: description. Preset)
${describeCatalog()}

# Attribute keys per element (for changes.attrs)
${describeAttributes()}`;

  const nodes = ctx.diagram.nodes
    .filter((n) => n.type !== 'textAnnotation')
    .map((n) => `- ${n.id} <${n.type}> "${n.name}"`)
    .join('\n');
  const sel = ctx.selectedNodeId ? ctx.diagram.nodes.find((n) => n.id === ctx.selectedNodeId) : undefined;
  const user = `# Process context
Process: ${ctx.diagram.process.id} ("${ctx.diagram.process.name}")
Selected node: ${sel ? `${sel.id} <${sel.type}> "${sel.name}" (use "SELECTED" to connect from it)` : 'none'}
Existing nodes:
${nodes || '(none)'}

# User request
${userPrompt}`;
  return { system, user };
}
