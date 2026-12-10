/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

export type BpmnCategory =
  | 'event'
  | 'task'
  | 'gateway'
  | 'subprocess'
  | 'annotation'
  | 'container';

export type BpmnElementType =
  | 'startEvent'
  | 'endEvent'
  | 'intermediateCatchEvent'
  | 'intermediateThrowEvent'
  | 'boundaryEvent'
  | 'userTask'
  | 'serviceTask'
  | 'scriptTask'
  | 'businessRuleTask'
  | 'sendTask'
  | 'receiveTask'
  | 'manualTask'
  | 'task'
  | 'callActivity'
  | 'subProcess'
  | 'adHocSubProcess'
  | 'transaction'
  | 'exclusiveGateway'
  | 'parallelGateway'
  | 'inclusiveGateway'
  | 'eventBasedGateway'
  | 'complexGateway'
  | 'textAnnotation'
  | 'lane'
  | 'participant';

export interface BpmnBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BpmnWaypoint {
  x: number;
  y: number;
}

export interface FlowableFieldExtension {
  name: string;
  stringValue?: string;
  expression?: string;
}

export interface FlowableFormProperty {
  id: string;
  name: string;
  type: string;
  required?: boolean;
  readable?: boolean;
  writable?: boolean;
  expression?: string;
  variable?: string;
  defaultExpression?: string;
}

export interface FlowableListener {
  kind: 'executionListener' | 'taskListener';
  event: string;
  implementationType: 'class' | 'expression' | 'delegateExpression' | 'script';
  implementation: string;
  scriptFormat?: string;
  scriptCode?: string;
  fields: FlowableFieldExtension[];
}

export interface CallActivityParameter {
  source?: string;
  sourceExpression?: string;
  target: string;
}

export interface BpmnMultiInstance {
  sequential: boolean;
  collection?: string;
  elementVariable?: string;
  loopCardinality?: string;
  completionCondition?: string;
}

export interface BpmnCodeSnippet {
  id: string;
  label: string;
  language: 'groovy' | 'javascript' | 'python' | 'juel' | 'java' | 'http' | 'xml' | 'dmn' | 'shell';
  code: string;
  sourceAttribute: string;
}

export interface BpmnNode {
  id: string;
  name: string;
  type: BpmnElementType;
  category: BpmnCategory;
  documentation?: string;
  bounds: BpmnBounds;
  parentId?: string;

  // Event specifics
  eventDefinitionType?: 'timer' | 'error' | 'message' | 'signal' | 'escalation' | 'compensate' | 'terminate' | 'conditional' | 'cancel';
  eventDefinitionDetail?: string;
  /** Raw editable properties of the event definition (timeDuration, errorRef, messageRef, ...) */
  eventDefinitionProps?: Record<string, string>;
  multiInstance?: BpmnMultiInstance;
  /** Every XML attribute of the element by qualified name (e.g. 'flowable:assignee'). */
  attributes: Record<string, string>;
  attachedToRef?: string;
  cancelActivity?: boolean;

  // Gateway & Flow specifics
  defaultFlowId?: string;

  // Flowable Task Properties
  flowable: {
    assignee?: string;
    candidateUsers?: string;
    candidateGroups?: string;
    formKey?: string;
    dueDate?: string;
    priority?: string;
    async?: boolean;
    exclusive?: boolean;
    isForCompensation?: boolean;
    className?: string;
    expression?: string;
    delegateExpression?: string;
    serviceType?: string; // e.g., 'http', 'mail', 'dmn', 'camel', 'external-worker', 'shell'
    resultVariable?: string;
    scriptFormat?: string;
    scriptText?: string;
    autoStoreVariables?: boolean;
    calledElement?: string;
    inheritVariables?: boolean;
    ruleVariablesInput?: string;
    rules?: string;
    decisionTableReferenceKey?: string;
    triggerable?: boolean;
    skipExpression?: string;
    fields: FlowableFieldExtension[];
    formProperties: FlowableFormProperty[];
    listeners: FlowableListener[];
    inParameters: CallActivityParameter[];
    outParameters: CallActivityParameter[];
    customAttributes: Record<string, string>;
  };

  // Text Annotation content
  annotationText?: string;

  // Extracted code blocks for direct viewing on canvas & sidebar
  codeSnippets: BpmnCodeSnippet[];

  // Connected sequence flows & notes
  incomingFlowIds: string[];
  outgoingFlowIds: string[];
  attachedNoteIds: string[];

  // Raw XML snippet of this node
  rawXml: string;
}

export interface BpmnSequenceFlow {
  id: string;
  name?: string;
  sourceRef: string;
  targetRef: string;
  conditionExpression?: string;
  conditionLanguage?: string;
  isDefault?: boolean;
  skipExpression?: string;
  waypoints: BpmnWaypoint[];
  labelBounds?: BpmnBounds;
  listeners: FlowableListener[];
  rawXml: string;
}

export interface BpmnAssociation {
  id: string;
  sourceRef: string;
  targetRef: string;
  associationDirection?: string;
  waypoints: BpmnWaypoint[];
}

export interface BpmnProcessMetadata {
  id: string;
  name: string;
  isExecutable: boolean;
  documentation?: string;
  versionTag?: string;
  candidateStarterGroups?: string;
  candidateStarterUsers?: string;
  targetNamespace?: string;
}

/** Compact process info used by the multi-file workspace / call-activity resolver. */
export interface BpmnProcessSummary {
  id: string;
  name: string;
  isExecutable: boolean;
}

export type ProjectFileKind = 'bpmn' | 'dmn';

/** One BPMN or DMN resource in the open project. */
export interface ProjectFile {
  name: string;
  xml: string;
  kind: ProjectFileKind;
}

// ------------------------------------------------------------------- DMN

export interface DmnInput {
  id: string;
  label?: string;
  expression: string;
  typeRef?: string;
}

export interface DmnOutput {
  id: string;
  name: string;
  label?: string;
  typeRef?: string;
}

export interface DmnRule {
  id: string;
  description?: string;
  inputEntries: string[];
  outputEntries: string[];
}

export interface DmnDecisionTable {
  id: string;
  hitPolicy: string;
  inputs: DmnInput[];
  outputs: DmnOutput[];
  rules: DmnRule[];
}

export interface DmnDecision {
  id: string;
  name: string;
  table: DmnDecisionTable;
}

export interface DmnDocument {
  decisions: DmnDecision[];
}

/** Cross-file reference used by the DMN task picker. */
export interface ProjectDecisionTarget {
  fileName: string;
  decisionId: string;
  decisionName: string;
}

export interface ParsedBpmnDiagram {
  process: BpmnProcessMetadata;
  /** Every <process> in the file (the active one is `process`). */
  processes: BpmnProcessSummary[];
  nodes: BpmnNode[];
  sequenceFlows: BpmnSequenceFlow[];
  associations: BpmnAssociation[];
  hasExplicitDiCoordinates: boolean;
  canvasBounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
  warnings: string[];
}

export interface SampleWorkflowPreset {
  id: string;
  title: string;
  domain: string;
  description: string;
  highlights: string[];
  xml: string;
}
