/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

// Pure data (no React): which Flowable / BPMN attributes each element type supports.
// Used by the property editor, the AI prompts and the MCP server.

export type AttrKind = 'text' | 'bool' | 'select' | 'outgoing-flow' | 'host';
export interface AttrSpec {
  key: string; // 'flowable:xxx' or core attribute name
  label: string;
  kind?: AttrKind;
  options?: string[];
  /** For bool: value assumed when the attribute is absent */
  defaultBool?: boolean;
  placeholder?: string;
}

export const A = (key: string, label: string, extra: Partial<AttrSpec> = {}): AttrSpec => ({ key, label, ...extra });

export const ACTIVITY_COMMON: AttrSpec[] = [
  A('flowable:async', 'Asynchronous', { kind: 'bool' }),
  A('flowable:exclusive', 'Exclusive job', { kind: 'bool', defaultBool: true }),
  A('isForCompensation', 'Is compensation handler', { kind: 'bool' }),
  A('flowable:skipExpression', 'Skip expression', { placeholder: '${skip}' }),
];

export const TYPE_SPECS: Record<string, AttrSpec[]> = {
  userTask: [
    A('flowable:assignee', 'Assignee', { placeholder: '${initiator} or user id' }),
    A('flowable:candidateUsers', 'Candidate users', { placeholder: 'alice,bob' }),
    A('flowable:candidateGroups', 'Candidate groups', { placeholder: 'managers,support' }),
    A('flowable:formKey', 'Form key'),
    A('flowable:dueDate', 'Due date', { placeholder: 'ISO date or ${expr}' }),
    A('flowable:priority', 'Priority', { placeholder: '50' }),
    A('flowable:category', 'Category'),
    A('flowable:formFieldValidation', 'Form field validation', { kind: 'bool', defaultBool: true }),
  ],
  serviceTask: [
    A('flowable:type', 'Task type', {
      kind: 'select',
      options: ['', 'http', 'mail', 'shell', 'dmn', 'external-worker', 'camel', 'mule', 'case', 'send-event'],
    }),
    A('flowable:class', 'Java class', { placeholder: 'com.example.MyDelegate' }),
    A('flowable:expression', 'Expression', { placeholder: '${bean.method(execution)}' }),
    A('flowable:delegateExpression', 'Delegate expression', { placeholder: '${myDelegate}' }),
    A('flowable:resultVariableName', 'Result variable'),
    A('flowable:topic', 'External worker topic'),
    A('flowable:triggerable', 'Triggerable', { kind: 'bool' }),
    A('flowable:useLocalScopeForResultVariable', 'Result var in local scope', { kind: 'bool' }),
  ],
  scriptTask: [
    A('scriptFormat', 'Script format', { kind: 'select', options: ['javascript', 'groovy', 'juel'] }),
    A('flowable:resultVariable', 'Result variable'),
    A('flowable:autoStoreVariables', 'Auto-store variables', { kind: 'bool' }),
  ],
  businessRuleTask: [
    A('flowable:type', 'Task type', { kind: 'select', options: ['', 'dmn'] }),
    A('flowable:ruleVariablesInput', 'Rule input variables'),
    A('flowable:rules', 'Rules'),
    A('flowable:resultVariable', 'Result variable'),
    A('flowable:exclude', 'Exclude rules', { kind: 'bool' }),
  ],
  callActivity: [
    A('calledElement', 'Called process key', { placeholder: 'helloProcess' }),
    A('flowable:calledElementType', 'Called element type', { kind: 'select', options: ['', 'key', 'id'] }),
    A('flowable:inheritVariables', 'Inherit variables', { kind: 'bool' }),
    A('flowable:businessKey', 'Business key expression'),
    A('flowable:inheritBusinessKey', 'Inherit business key', { kind: 'bool' }),
    A('flowable:completeAsync', 'Complete async', { kind: 'bool' }),
    A('flowable:fallbackToDefaultTenant', 'Fallback to default tenant', { kind: 'bool' }),
    A('flowable:processInstanceName', 'Process instance name'),
  ],
  subProcess: [A('triggeredByEvent', 'Triggered by event (event sub-process)', { kind: 'bool' })],
  transaction: [],
  adHocSubProcess: [A('ordering', 'Ordering', { kind: 'select', options: ['Parallel', 'Sequential'] })],
  startEvent: [
    A('flowable:initiator', 'Initiator variable', { placeholder: 'initiator' }),
    A('flowable:formKey', 'Form key'),
    A('isInterrupting', 'Interrupting (event sub-process)', { kind: 'bool', defaultBool: true }),
  ],
  boundaryEvent: [
    A('attachedToRef', 'Attached to', { kind: 'host' }),
    A('cancelActivity', 'Interrupting (cancel activity)', { kind: 'bool', defaultBool: true }),
  ],
  exclusiveGateway: [A('default', 'Default flow', { kind: 'outgoing-flow' })],
  inclusiveGateway: [A('default', 'Default flow', { kind: 'outgoing-flow' })],
  complexGateway: [A('default', 'Default flow', { kind: 'outgoing-flow' })],
};

