/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { BpmnElementType, BpmnMultiInstance } from '../types/bpmn';

export type CatalogGroup = 'Events' | 'Tasks' | 'Gateways' | 'Sub-processes' | 'Artifacts';

export type EventDefinitionKind =
  | 'timer'
  | 'error'
  | 'message'
  | 'signal'
  | 'escalation'
  | 'compensate'
  | 'terminate'
  | 'conditional'
  | 'cancel';

export interface EditableField {
  name: string;
  kind: 'string' | 'expression';
  value: string;
}

export interface CatalogEntry {
  id: string;
  element: BpmnElementType;
  label: string;
  group: CatalogGroup;
  description: string;
  defaultName: string;
  /** Attribute defaults. Keys follow bpmnEditor conventions (core attrs un-prefixed, rest flowable:*). */
  attrs?: Record<string, string>;
  fields?: EditableField[];
  script?: string;
  eventDefinition?: { type: EventDefinitionKind; props?: Record<string, string> };
  multiInstance?: BpmnMultiInstance;
  /** The element has an inline <script> body (script task). */
  supportsScript?: boolean;
  /** Boundary events must be attached to an activity. */
  needsHost?: boolean;
  /** Prefer these task kinds when the AI assistant picks a node type. */
  keywords?: string[];
}

/** All Flowable-executable BPMN building blocks that can be added from the UI. */
export const FLOWABLE_NODE_CATALOG: CatalogEntry[] = [
  // ---------------- Events ----------------
  { id: 'startEvent', element: 'startEvent', label: 'Start Event', group: 'Events', defaultName: 'Start',
    description: 'None start event. Process begins when started via API.' },
  { id: 'startEvent-timer', element: 'startEvent', label: 'Timer Start Event', group: 'Events', defaultName: 'Timer start',
    description: 'Starts the process on a schedule (cycle / date).',
    eventDefinition: { type: 'timer', props: { timeCycle: 'R/PT1H' } }, keywords: ['schedule', 'cron', 'every'] },
  { id: 'startEvent-message', element: 'startEvent', label: 'Message Start Event', group: 'Events', defaultName: 'Message start',
    description: 'Starts the process when a named message arrives.',
    eventDefinition: { type: 'message', props: { messageRef: 'newMessage' } } },
  { id: 'startEvent-signal', element: 'startEvent', label: 'Signal Start Event', group: 'Events', defaultName: 'Signal start',
    description: 'Starts the process when a signal is broadcast.',
    eventDefinition: { type: 'signal', props: { signalRef: 'newSignal' } } },
  { id: 'startEvent-conditional', element: 'startEvent', label: 'Conditional Start Event (event sub-process)', group: 'Events', defaultName: 'Condition start',
    description: 'Starts an event sub-process when a condition expression becomes true.',
    eventDefinition: { type: 'conditional', props: { condition: '${amount > 1000}' } }, keywords: ['condition', 'conditional', 'when'] },
  { id: 'startEvent-error', element: 'startEvent', label: 'Error Start Event (event sub-process)', group: 'Events', defaultName: 'Error start',
    description: 'Starts an event sub-process when a BPMN error is thrown in the parent scope.',
    eventDefinition: { type: 'error', props: { errorRef: 'myError' } } },
  { id: 'startEvent-escalation', element: 'startEvent', label: 'Escalation Start Event (event sub-process)', group: 'Events', defaultName: 'Escalation start',
    description: 'Starts an event sub-process when an escalation is thrown in the parent scope.',
    eventDefinition: { type: 'escalation', props: { escalationRef: 'myEscalation' } } },
  { id: 'endEvent', element: 'endEvent', label: 'End Event', group: 'Events', defaultName: 'End',
    description: 'Ends a path of the process.' },
  { id: 'endEvent-error', element: 'endEvent', label: 'Error End Event', group: 'Events', defaultName: 'Error end',
    description: 'Ends the path by throwing a BPMN error (caught by boundary / event sub-process).',
    eventDefinition: { type: 'error', props: { errorRef: 'myError' } } },
  { id: 'endEvent-terminate', element: 'endEvent', label: 'Terminate End Event', group: 'Events', defaultName: 'Terminate',
    description: 'Terminates the whole process instance immediately.',
    eventDefinition: { type: 'terminate' } },
  { id: 'endEvent-escalation', element: 'endEvent', label: 'Escalation End Event', group: 'Events', defaultName: 'Escalate',
    description: 'Ends the path throwing an escalation.',
    eventDefinition: { type: 'escalation', props: { escalationRef: 'myEscalation' } } },
  { id: 'catch-timer', element: 'intermediateCatchEvent', label: 'Timer Catch Event', group: 'Events', defaultName: 'Wait',
    description: 'Waits for a duration / date.',
    eventDefinition: { type: 'timer', props: { timeDuration: 'PT1M' } }, keywords: ['wait', 'delay', 'sleep'] },
  { id: 'endEvent-cancel', element: 'endEvent', label: 'Cancel End Event (transaction)', group: 'Events', defaultName: 'Cancel',
    description: 'Cancels the enclosing transaction sub-process and triggers compensation.',
    eventDefinition: { type: 'cancel' } },
  { id: 'catch-message', element: 'intermediateCatchEvent', label: 'Message Catch Event', group: 'Events', defaultName: 'Wait for message',
    description: 'Waits until a named message is received.',
    eventDefinition: { type: 'message', props: { messageRef: 'newMessage' } } },
  { id: 'catch-signal', element: 'intermediateCatchEvent', label: 'Signal Catch Event', group: 'Events', defaultName: 'Wait for signal',
    description: 'Waits for a signal.',
    eventDefinition: { type: 'signal', props: { signalRef: 'newSignal' } } },
  { id: 'catch-conditional', element: 'intermediateCatchEvent', label: 'Conditional Catch Event', group: 'Events', defaultName: 'Wait for condition',
    description: 'Waits until a condition expression becomes true.',
    eventDefinition: { type: 'conditional' } },
  { id: 'throw-none', element: 'intermediateThrowEvent', label: 'Intermediate Throw (None)', group: 'Events', defaultName: 'Milestone',
    description: 'Marks a milestone; no effect.' },
  { id: 'throw-signal', element: 'intermediateThrowEvent', label: 'Signal Throw Event', group: 'Events', defaultName: 'Send signal',
    description: 'Broadcasts a signal.',
    eventDefinition: { type: 'signal', props: { signalRef: 'newSignal' } } },
  { id: 'throw-escalation', element: 'intermediateThrowEvent', label: 'Escalation Throw Event', group: 'Events', defaultName: 'Escalate',
    description: 'Throws an escalation.',
    eventDefinition: { type: 'escalation', props: { escalationRef: 'myEscalation' } } },
  { id: 'throw-compensate', element: 'intermediateThrowEvent', label: 'Compensation Throw Event', group: 'Events', defaultName: 'Compensate',
    description: 'Triggers compensation of completed activities.',
    eventDefinition: { type: 'compensate' } },
  { id: 'boundary-conditional', element: 'boundaryEvent', label: 'Conditional Boundary Event', group: 'Events', defaultName: 'On condition', needsHost: true,
    description: 'Fires while the host activity is active as soon as a condition expression is true.',
    attrs: { cancelActivity: 'true' }, eventDefinition: { type: 'conditional', props: { condition: '${amount > 1000}' } },
    keywords: ['condition', 'conditional', 'when'] },
  { id: 'boundary-compensate', element: 'boundaryEvent', label: 'Compensation Boundary Event', group: 'Events', defaultName: 'Compensation', needsHost: true,
    description: 'Marks the host activity as compensable (link it to a compensation handler task).',
    eventDefinition: { type: 'compensate' } },
  { id: 'boundary-cancel', element: 'boundaryEvent', label: 'Cancel Boundary Event (transaction)', group: 'Events', defaultName: 'On cancel', needsHost: true,
    description: 'Attached to a transaction sub-process; fires when the transaction is cancelled.',
    eventDefinition: { type: 'cancel' } },
  { id: 'boundary-timer', element: 'boundaryEvent', label: 'Timer Boundary Event', group: 'Events', defaultName: 'Timeout', needsHost: true,
    description: 'Fires when the host activity runs longer than a duration (SLA / escalation).',
    attrs: { cancelActivity: 'true' }, eventDefinition: { type: 'timer', props: { timeDuration: 'PT30M' } },
    keywords: ['sla', 'timeout', 'escalation'] },
  { id: 'boundary-error', element: 'boundaryEvent', label: 'Error Boundary Event', group: 'Events', defaultName: 'On error', needsHost: true,
    description: 'Catches a BPMN error thrown by the host activity (e.g. HTTP 4XX).',
    eventDefinition: { type: 'error' }, keywords: ['catch', 'failure'] },
  { id: 'boundary-message', element: 'boundaryEvent', label: 'Message Boundary Event', group: 'Events', defaultName: 'On message', needsHost: true,
    description: 'Catches a message while host activity is active.',
    attrs: { cancelActivity: 'true' }, eventDefinition: { type: 'message', props: { messageRef: 'newMessage' } } },
  { id: 'boundary-signal', element: 'boundaryEvent', label: 'Signal Boundary Event', group: 'Events', defaultName: 'On signal', needsHost: true,
    description: 'Catches a signal while host activity is active.',
    attrs: { cancelActivity: 'true' }, eventDefinition: { type: 'signal', props: { signalRef: 'newSignal' } } },
  { id: 'boundary-escalation', element: 'boundaryEvent', label: 'Escalation Boundary Event', group: 'Events', defaultName: 'On escalation', needsHost: true,
    description: 'Catches an escalation from a call activity / sub-process.',
    attrs: { cancelActivity: 'true' }, eventDefinition: { type: 'escalation', props: { escalationRef: 'myEscalation' } } },

  // ---------------- Tasks ----------------
  { id: 'userTask', element: 'userTask', label: 'User Task', group: 'Tasks', defaultName: 'User task',
    description: 'Human work item; assignee / candidate users & groups, form, due date.',
    attrs: { 'flowable:candidateGroups': 'users' }, keywords: ['approve', 'review', 'human', 'manual input', 'form'] },
  { id: 'serviceTask-class', element: 'serviceTask', label: 'Service Task (Java class)', group: 'Tasks', defaultName: 'Service task',
    description: 'Calls a JavaDelegate class on the classpath.',
    attrs: { 'flowable:class': 'com.example.MyDelegate' }, keywords: ['java', 'delegate'] },
  { id: 'serviceTask-expression', element: 'serviceTask', label: 'Service Task (expression)', group: 'Tasks', defaultName: 'Evaluate expression',
    description: 'Evaluates a JUEL expression, optionally storing the result.',
    attrs: { 'flowable:expression': '${myBean.doWork(execution)}' }, keywords: ['juel', 'bean', 'spring'] },
  { id: 'serviceTask-delegateExpression', element: 'serviceTask', label: 'Service Task (delegate expression)', group: 'Tasks', defaultName: 'Delegate',
    description: 'Resolves a delegate bean via expression.',
    attrs: { 'flowable:delegateExpression': '${myDelegate}' } },
  { id: 'serviceTask-http', element: 'serviceTask', label: 'HTTP Task', group: 'Tasks', defaultName: 'Call API',
    description: 'Calls an HTTP endpoint (REST call), response stored as variables.',
    attrs: { 'flowable:type': 'http', 'flowable:async': 'true' },
    fields: [
      { name: 'requestMethod', kind: 'string', value: 'GET' },
      { name: 'requestUrl', kind: 'string', value: 'https://httpbin.org/get' },
      { name: 'requestHeaders', kind: 'string', value: '' },
      { name: 'requestBody', kind: 'string', value: '' },
      { name: 'failStatusCodes', kind: 'string', value: '5XX' },
      { name: 'handleStatusCodes', kind: 'string', value: '4XX' },
      { name: 'saveResponseParameters', kind: 'string', value: 'true' },
      { name: 'resultVariablePrefix', kind: 'string', value: 'api' },
    ], keywords: ['rest', 'api', 'http', 'webhook', 'request', 'call'] },
  { id: 'serviceTask-mail', element: 'serviceTask', label: 'Mail Task', group: 'Tasks', defaultName: 'Send email',
    description: 'Sends an e-mail.',
    attrs: { 'flowable:type': 'mail' },
    fields: [
      { name: 'to', kind: 'string', value: 'user@example.com' },
      { name: 'from', kind: 'string', value: 'noreply@example.com' },
      { name: 'subject', kind: 'string', value: 'Subject' },
      { name: 'html', kind: 'expression', value: '<p>Hello ${name}</p>' },
    ], keywords: ['email', 'mail', 'notify'] },
  { id: 'serviceTask-shell', element: 'serviceTask', label: 'Shell Task', group: 'Tasks', defaultName: 'Run command',
    description: 'Executes an OS shell command.',
    attrs: { 'flowable:type': 'shell' },
    fields: [
      { name: 'command', kind: 'string', value: 'echo' },
      { name: 'arg1', kind: 'string', value: 'hello' },
      { name: 'outputVariable', kind: 'string', value: 'shellOutput' },
    ] },
  { id: 'serviceTask-dmn', element: 'serviceTask', label: 'DMN Decision Task', group: 'Tasks', defaultName: 'Decide',
    description: 'Invokes a DMN decision table.',
    attrs: { 'flowable:type': 'dmn' },
    fields: [{ name: 'decisionTableReferenceKey', kind: 'string', value: 'myDecision' }], keywords: ['rule', 'decision'] },
  { id: 'serviceTask-camel', element: 'serviceTask', label: 'Camel Task', group: 'Tasks', defaultName: 'Camel route',
    description: 'Invokes an Apache Camel route (needs the flowable-camel module on the server).',
    attrs: { 'flowable:type': 'camel' } },
  { id: 'serviceTask-mule', element: 'serviceTask', label: 'Mule Task', group: 'Tasks', defaultName: 'Mule flow',
    description: 'Invokes a Mule flow (needs the flowable-mule module on the server).',
    attrs: { 'flowable:type': 'mule' } },
  { id: 'serviceTask-case', element: 'serviceTask', label: 'Case Task (CMMN)', group: 'Tasks', defaultName: 'Start case',
    description: 'Starts a CMMN case instance.',
    attrs: { 'flowable:type': 'case', 'flowable:caseDefinitionKey': 'myCase' } },
  { id: 'serviceTask-external', element: 'serviceTask', label: 'External Worker Task', group: 'Tasks', defaultName: 'External work',
    description: 'Job picked up by an external worker polling a topic.',
    attrs: { 'flowable:type': 'external-worker', 'flowable:topic': 'myTopic' } },
  { id: 'scriptTask', element: 'scriptTask', label: 'Script Task', group: 'Tasks', defaultName: 'Script',
    description: 'Runs an inline script (JavaScript / Groovy) with access to `execution`.',
    attrs: { scriptFormat: 'javascript' }, script: "execution.setVariable('result', 'ok');", supportsScript: true,
    keywords: ['code', 'javascript', 'groovy', 'compute', 'calculate', 'transform'] },
  { id: 'businessRuleTask', element: 'businessRuleTask', label: 'Business Rule Task', group: 'Tasks', defaultName: 'Business rule',
    description: 'Fires Drools business rules (needs the rules module). For DMN decision tables use "DMN Decision Task".',
    attrs: { 'flowable:ruleVariablesInput': '${order}', 'flowable:resultVariable': 'rulesOutput' } },
  { id: 'sendTask', element: 'sendTask', label: 'Send Task', group: 'Tasks', defaultName: 'Send',
    description: 'Sends a message (implemented like a service task).',
    attrs: { 'flowable:type': 'mail' },
    fields: [
      { name: 'to', kind: 'string', value: 'user@example.com' },
      { name: 'from', kind: 'string', value: 'noreply@example.com' },
      { name: 'subject', kind: 'string', value: 'Subject' },
      { name: 'text', kind: 'string', value: 'Hello' },
    ] },
  { id: 'receiveTask', element: 'receiveTask', label: 'Receive Task', group: 'Tasks', defaultName: 'Wait for trigger',
    description: 'Waits until triggered via the execution API.' },
  { id: 'manualTask', element: 'manualTask', label: 'Manual Task', group: 'Tasks', defaultName: 'Manual task',
    description: 'Work done outside the engine; passes through.' },
  { id: 'task', element: 'task', label: 'Task (generic)', group: 'Tasks', defaultName: 'Task',
    description: 'Untyped task; passes through.' },
  { id: 'callActivity', element: 'callActivity', label: 'Call Activity', group: 'Tasks', defaultName: 'Call process',
    description: 'Invokes another process definition by key.',
    attrs: { calledElement: 'helloProcess', 'flowable:inheritVariables': 'true' }, keywords: ['subflow', 'reuse'] },
  { id: 'userTask-multi', element: 'userTask', label: 'User Task (multi-instance)', group: 'Tasks', defaultName: 'Approve each',
    description: 'One user task per item of a collection (parallel).',
    attrs: { 'flowable:assignee': '${approver}' },
    multiInstance: { sequential: false, collection: 'approvers', elementVariable: 'approver' } },

  // ---------------- Gateways ----------------
  { id: 'exclusiveGateway', element: 'exclusiveGateway', label: 'Exclusive Gateway (XOR)', group: 'Gateways', defaultName: 'Decision',
    description: 'Takes the first outgoing flow whose condition is true, otherwise the default.', keywords: ['if', 'branch', 'decision'] },
  { id: 'parallelGateway', element: 'parallelGateway', label: 'Parallel Gateway (AND)', group: 'Gateways', defaultName: 'Parallel',
    description: 'Forks into all outgoing flows / joins all incoming flows.', keywords: ['fork', 'join', 'concurrent'] },
  { id: 'inclusiveGateway', element: 'inclusiveGateway', label: 'Inclusive Gateway (OR)', group: 'Gateways', defaultName: 'Inclusive',
    description: 'Takes every outgoing flow whose condition is true.' },
  { id: 'eventBasedGateway', element: 'eventBasedGateway', label: 'Event-based Gateway', group: 'Gateways', defaultName: 'Wait for first event',
    description: 'Continues with whichever catch event happens first.' },

  // ---------------- Sub-processes ----------------
  { id: 'subProcess', element: 'subProcess', label: 'Sub-process', group: 'Sub-processes', defaultName: 'Sub-process',
    description: 'Embedded sub-process (own scope, boundary events).' },
  { id: 'subProcess-event', element: 'subProcess', label: 'Event Sub-process', group: 'Sub-processes', defaultName: 'Event sub-process',
    description: 'Triggered by an event (error, timer, message) inside the parent scope.',
    attrs: { triggeredByEvent: 'true' } },
  { id: 'transaction', element: 'transaction', label: 'Transaction', group: 'Sub-processes', defaultName: 'Transaction',
    description: 'Transactional sub-process with compensation.' },
  { id: 'adHocSubProcess', element: 'adHocSubProcess', label: 'Ad-hoc Sub-process', group: 'Sub-processes', defaultName: 'Ad-hoc',
    description: 'Contained activities executed in any order.' },

  // ---------------- Artifacts ----------------
  { id: 'textAnnotation', element: 'textAnnotation', label: 'Text Annotation', group: 'Artifacts', defaultName: 'Note',
    description: 'Comment attached to an element (not executed).' },
];

export const CATALOG_GROUPS: CatalogGroup[] = ['Events', 'Tasks', 'Gateways', 'Sub-processes', 'Artifacts'];

export function getCatalogEntry(id: string): CatalogEntry | undefined {
  return FLOWABLE_NODE_CATALOG.find((e) => e.id === id);
}
