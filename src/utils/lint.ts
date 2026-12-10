/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { BpmnNode, ParsedBpmnDiagram } from '../types/bpmn';

export type LintSeverity = 'error' | 'warning' | 'info';
export interface LintIssue {
  severity: LintSeverity;
  code: string;
  elementId?: string;
  message: string;
  hint?: string;
}

const ACTIVITIES = new Set([
  'userTask', 'serviceTask', 'scriptTask', 'businessRuleTask', 'sendTask', 'receiveTask',
  'manualTask', 'task', 'callActivity', 'subProcess', 'adHocSubProcess', 'transaction',
]);

/** Rule-based checks for common Flowable modelling mistakes (no LLM involved). */
export function lintDiagram(d: ParsedBpmnDiagram): LintIssue[] {
  const issues: LintIssue[] = [];
  const add = (severity: LintSeverity, code: string, message: string, elementId?: string, hint?: string) =>
    issues.push({ severity, code, message, elementId, hint });
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const out = (n: BpmnNode) => d.sequenceFlows.filter((f) => f.sourceRef === n.id);
  const inc = (n: BpmnNode) => d.sequenceFlows.filter((f) => f.targetRef === n.id);
  const field = (n: BpmnNode, name: string) => n.flowable.fields.find((f) => f.name === name);

  if (!d.process.isExecutable) add('warning', 'NOT_EXECUTABLE', 'Process is marked isExecutable="false"; Flowable will not start it.', undefined, 'Set isExecutable to true.');

  for (const f of d.sequenceFlows) {
    if (!byId.has(f.sourceRef) || !byId.has(f.targetRef))
      add('error', 'FLOW_REF_MISSING', `Flow ${f.id} points to a missing node (${f.sourceRef} → ${f.targetRef}).`, f.id, 'Delete the flow or reconnect it.');
  }

  const top = d.nodes.filter((n) => !n.parentId && n.type !== 'textAnnotation');
  const starts = top.filter((n) => n.type === 'startEvent');
  if (!starts.length) add('error', 'NO_START', 'The process has no start event.', undefined, 'Add a start event.');
  const noneStarts = starts.filter((n) => !n.eventDefinitionType);
  if (noneStarts.length > 1) add('error', 'MULTIPLE_NONE_START', `Multiple none start events (${noneStarts.map((n) => n.id).join(', ')}); Flowable rejects this.`, noneStarts[1].id, 'Keep one none start event or give the others an event definition.');
  if (!top.some((n) => n.type === 'endEvent')) add('warning', 'NO_END', 'The process has no end event.', undefined, 'Add an end event at the end of each path.');

  for (const n of d.nodes) {
    if (n.type === 'textAnnotation') continue;
    const outs = out(n);
    const ins = inc(n);
    const f = n.flowable;

    // reachability / dead ends
    if (!ins.length && n.type !== 'startEvent' && n.type !== 'boundaryEvent' && !n.parentId?.length && !d.nodes.some((x) => x.id === n.parentId && x.attributes.triggeredByEvent === 'true'))
      add('warning', 'UNREACHABLE', `${n.name} (${n.id}) has no incoming flow and can never run.`, n.id, 'Connect it from a previous step.');
    if (n.parentId && !ins.length && n.type !== 'startEvent' && n.type !== 'boundaryEvent')
      add('warning', 'UNREACHABLE', `${n.name} (${n.id}) inside its sub-process has no incoming flow.`, n.id);
    if (!outs.length && n.type !== 'endEvent' && n.type !== 'startEvent' && !(n.type === 'boundaryEvent' && n.eventDefinitionType === 'compensate') && n.type !== 'intermediateThrowEvent') {
      if (n.type === 'boundaryEvent') add('warning', 'BOUNDARY_NO_OUTGOING', `Boundary event ${n.name} (${n.id}) has no outgoing flow, so its trigger leads nowhere.`, n.id, 'Connect it to a handler step.');
      else add('warning', 'DEAD_END', `${n.name} (${n.id}) has no outgoing flow (the path ends silently).`, n.id, 'Connect it to the next step or an end event.');
    }
    if (n.type === 'startEvent' && !outs.length) add('error', 'START_NO_OUTGOING', `Start event ${n.id} has no outgoing flow.`, n.id);

    // gateways
    if (n.type === 'exclusiveGateway' || n.type === 'inclusiveGateway') {
      if (outs.length > 1) {
        const plain = outs.filter((x) => !x.conditionExpression && !x.isDefault);
        if (plain.length) add('warning', 'GATEWAY_FLOW_NO_CONDITION', `Gateway ${n.name} (${n.id}): flow(s) ${plain.map((x) => x.id).join(', ')} have no condition and are not default.`, n.id, 'Add a condition or mark one flow as default.');
        else if (!outs.some((x) => x.isDefault)) add('info', 'GATEWAY_NO_DEFAULT', `Gateway ${n.name} (${n.id}) has no default flow; the instance fails if no condition is true.`, n.id, 'Mark one flow as default.');
      }
      if (ins.length > 1 && outs.length === 1 && n.type === 'exclusiveGateway') { /* valid merge */ }
    }
    if (n.type === 'parallelGateway' && outs.some((x) => x.conditionExpression))
      add('info', 'PARALLEL_CONDITION', `Parallel gateway ${n.id}: conditions on outgoing flows are ignored.`, n.id);
    if (n.type === 'eventBasedGateway') {
      for (const x of outs) {
        const t = byId.get(x.targetRef);
        if (t && !(t.type === 'intermediateCatchEvent' || t.type === 'receiveTask'))
          add('error', 'EVENT_GATEWAY_TARGET', `Event-based gateway ${n.id} must lead to catch events, but ${x.targetRef} is ${t.type}.`, n.id);
      }
    }

    // activities
    if (n.type === 'userTask' && !f.assignee && !f.candidateUsers && !f.candidateGroups)
      add('warning', 'USERTASK_NO_ASSIGNEE', `User task ${n.name} (${n.id}) has no assignee or candidates; nobody will see it in a task list.`, n.id, 'Set an assignee, candidate users or candidate groups.');
    if (n.type === 'scriptTask') {
      if (!f.scriptText?.trim()) add('error', 'SCRIPT_EMPTY', `Script task ${n.name} (${n.id}) has no script.`, n.id, 'Add a script body.');
      if (!f.scriptFormat) add('error', 'SCRIPT_NO_FORMAT', `Script task ${n.name} (${n.id}) has no scriptFormat.`, n.id, 'Set scriptFormat (javascript or groovy).');
    }
    if (n.type === 'callActivity' && !f.calledElement) add('error', 'CALL_NO_TARGET', `Call activity ${n.name} (${n.id}) has no calledElement.`, n.id, 'Set the key of the process to call.');
    if (n.type === 'serviceTask' || n.type === 'sendTask') {
      const t = f.serviceType;
      if (t === 'http' && !(field(n, 'requestUrl')?.stringValue || field(n, 'requestUrl')?.expression)) add('error', 'HTTP_NO_URL', `HTTP task ${n.name} (${n.id}) has no requestUrl.`, n.id, 'Add the requestUrl field.');
      if (t === 'mail' && !['to', 'cc', 'bcc'].some((k) => field(n, k))) add('error', 'MAIL_NO_RECIPIENT', `Mail task ${n.name} (${n.id}) has no recipient (to/cc/bcc).`, n.id);
      if (n.type === 'serviceTask' && !t && !f.className && !f.expression && !f.delegateExpression)
        add('error', 'SERVICE_NO_IMPL', `Service task ${n.name} (${n.id}) has no implementation (class, expression, delegateExpression or type).`, n.id);
    }
    if (n.multiInstance && !n.multiInstance.collection && !n.multiInstance.loopCardinality)
      add('error', 'MI_NO_SOURCE', `Multi-instance ${n.name} (${n.id}) needs a collection or a loopCardinality.`, n.id);

    // events
    if (n.type === 'boundaryEvent' && !n.attachedToRef) add('error', 'BOUNDARY_NO_HOST', `Boundary event ${n.id} is not attached to an activity.`, n.id);
    if (n.type === 'boundaryEvent' && n.attachedToRef && !byId.has(n.attachedToRef)) add('error', 'BOUNDARY_BAD_HOST', `Boundary event ${n.id} is attached to missing node ${n.attachedToRef}.`, n.id);
    if (n.type === 'boundaryEvent' && n.attachedToRef && byId.has(n.attachedToRef) && !ACTIVITIES.has(byId.get(n.attachedToRef)!.type))
      add('error', 'BOUNDARY_HOST_TYPE', `Boundary event ${n.id} must be attached to an activity, not ${byId.get(n.attachedToRef)!.type}.`, n.id);
    if (n.eventDefinitionType === 'timer') {
      const p = n.eventDefinitionProps ?? {};
      const v = p.timeDuration ?? p.timeCycle ?? p.timeDate;
      if (!v) add('error', 'TIMER_EMPTY', `Timer ${n.name} (${n.id}) has no duration, cycle or date.`, n.id);
      else if (p.timeDuration && !/^\$\{/.test(p.timeDuration) && !/^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/.test(p.timeDuration))
        add('warning', 'TIMER_FORMAT', `Timer ${n.id}: "${p.timeDuration}" is not an ISO-8601 duration (e.g. PT30S, PT2H, P1D).`, n.id);
    }
    if (['message', 'signal'].includes(n.eventDefinitionType ?? '') && !n.eventDefinitionProps?.messageRef && !n.eventDefinitionProps?.signalRef && !n.eventDefinitionProps?.messageExpression)
      add('warning', 'EVENT_NO_REF', `${n.eventDefinitionType} event ${n.id} has no ${n.eventDefinitionType} name.`, n.id);
  }

  // fork/join balance of parallel gateways
  const par = d.nodes.filter((n) => n.type === 'parallelGateway');
  const forks = par.filter((n) => inc(n).length <= 1 && out(n).length > 1).length;
  const joins = par.filter((n) => inc(n).length > 1 && out(n).length <= 1).length;
  if (forks !== joins) add('info', 'PARALLEL_UNBALANCED', `${forks} parallel fork(s) but ${joins} join(s). Unjoined branches keep running independently.`, undefined, 'Join parallel branches with a second parallel gateway if they must sync.');

  const order = { error: 0, warning: 1, info: 2 } as const;
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}
