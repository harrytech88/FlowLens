/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import {
  BpmnAssociation,
  BpmnBounds,
  BpmnCategory,
  BpmnCodeSnippet,
  BpmnElementType,
  BpmnNode,
  BpmnProcessMetadata,
  BpmnProcessSummary,
  BpmnSequenceFlow,
  BpmnWaypoint,
  CallActivityParameter,
  FlowableFieldExtension,
  FlowableFormProperty,
  FlowableListener,
  ParsedBpmnDiagram,
} from '../types/bpmn';

const SUPPORTED_NODE_TYPES: Record<string, BpmnCategory> = {
  startEvent: 'event',
  endEvent: 'event',
  intermediateCatchEvent: 'event',
  intermediateThrowEvent: 'event',
  boundaryEvent: 'event',
  userTask: 'task',
  serviceTask: 'task',
  scriptTask: 'task',
  businessRuleTask: 'task',
  sendTask: 'task',
  receiveTask: 'task',
  manualTask: 'task',
  task: 'task',
  callActivity: 'task',
  subProcess: 'subprocess',
  adHocSubProcess: 'subprocess',
  transaction: 'subprocess',
  exclusiveGateway: 'gateway',
  parallelGateway: 'gateway',
  inclusiveGateway: 'gateway',
  eventBasedGateway: 'gateway',
  complexGateway: 'gateway',
  textAnnotation: 'annotation',
};

export function getLocalName(el: Element): string {
  return el.localName || el.tagName.split(':').pop() || el.tagName;
}

export function getAttr(el: Element, ...names: string[]): string | undefined {
  for (const name of names) {
    const direct = el.getAttribute(name);
    if (direct !== null && direct !== '') return direct;

    const prefixes = ['flowable:', 'activiti:', 'camunda:', 'bpmn:', 'bpmn2:', 'omgdc:', 'dc:', 'omgdi:', 'di:'];
    for (const prefix of prefixes) {
      const val = el.getAttribute(`${prefix}${name}`);
      if (val !== null && val !== '') return val;
    }
  }
  // Fallback: scan attributes by localName
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const attrLocal = attr.localName || attr.name.split(':').pop() || attr.name;
    if (names.includes(attrLocal) && attr.value !== '') {
      return attr.value;
    }
  }
  return undefined;
}

function getChildrenByLocalName(parent: Element | Document, localName: string): Element[] {
  const results: Element[] = [];
  const all = parent.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (getLocalName(all[i]) === localName) {
      results.push(all[i]);
    }
  }
  return results;
}

export function getDirectChildrenByLocalName(parent: Element, localName: string): Element[] {
  const results: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (getLocalName(child) === localName) {
      results.push(child);
    }
  }
  return results;
}

function formatXmlSnippet(el: Element): string {
  const serializer = new XMLSerializer();
  const raw = serializer.serializeToString(el);
  // Clean up redundant xmlns declarations introduced by XMLSerializer on child nodes
  const cleaned = raw
    .replace(/\s+xmlns(:[a-zA-Z0-9_-]+)?="[^"]*"/g, '')
    .trim();
  return cleaned;
}

function extractDocumentation(el: Element): string | undefined {
  const docs = getDirectChildrenByLocalName(el, 'documentation');
  if (docs.length > 0 && docs[0].textContent) {
    return docs[0].textContent.trim();
  }
  return undefined;
}

function extractFields(parentEl: Element): FlowableFieldExtension[] {
  const fields: FlowableFieldExtension[] = [];
  const fieldEls = getDirectChildrenByLocalName(parentEl, 'field');
  for (const fEl of fieldEls) {
    const name = getAttr(fEl, 'name') || 'unnamedField';
    let stringValue = getAttr(fEl, 'stringValue', 'string');
    let expression = getAttr(fEl, 'expression');

    const strChildren = getDirectChildrenByLocalName(fEl, 'string');
    if (!stringValue && strChildren.length > 0 && strChildren[0].textContent) {
      stringValue = strChildren[0].textContent.trim();
    }
    const exprChildren = getDirectChildrenByLocalName(fEl, 'expression');
    if (!expression && exprChildren.length > 0 && exprChildren[0].textContent) {
      expression = exprChildren[0].textContent.trim();
    }

    fields.push({ name, stringValue, expression });
  }
  return fields;
}

export function extractListeners(el: Element): FlowableListener[] {
  const listeners: FlowableListener[] = [];
  const extElements = getDirectChildrenByLocalName(el, 'extensionElements');
  const containers = extElements.length > 0 ? extElements : [el];

  for (const container of containers) {
    for (const kind of ['executionListener', 'taskListener'] as const) {
      const listenerEls = getDirectChildrenByLocalName(container, kind);
      for (const lEl of listenerEls) {
        const event = getAttr(lEl, 'event') || 'start';
        const classVal = getAttr(lEl, 'class');
        const exprVal = getAttr(lEl, 'expression');
        const delegateVal = getAttr(lEl, 'delegateExpression');
        const scriptEls = getDirectChildrenByLocalName(lEl, 'script');

        let implementationType: FlowableListener['implementationType'] = 'class';
        let implementation = '';
        let scriptFormat: string | undefined;
        let scriptCode: string | undefined;

        if (scriptEls.length > 0) {
          implementationType = 'script';
          scriptFormat = getAttr(scriptEls[0], 'scriptFormat', 'language') || 'groovy';
          scriptCode = (scriptEls[0].textContent || '').trim();
          implementation = `${scriptFormat} script`;
        } else if (delegateVal) {
          implementationType = 'delegateExpression';
          implementation = delegateVal;
        } else if (exprVal) {
          implementationType = 'expression';
          implementation = exprVal;
        } else if (classVal) {
          implementationType = 'class';
          implementation = classVal;
        }

        const fields = extractFields(lEl);
        listeners.push({
          kind,
          event,
          implementationType,
          implementation,
          scriptFormat,
          scriptCode,
          fields,
        });
      }
    }
  }
  return listeners;
}

function extractFormProperties(el: Element): FlowableFormProperty[] {
  const props: FlowableFormProperty[] = [];
  const extElements = getDirectChildrenByLocalName(el, 'extensionElements');
  for (const ext of extElements) {
    const propEls = getDirectChildrenByLocalName(ext, 'formProperty');
    for (const pEl of propEls) {
      props.push({
        id: getAttr(pEl, 'id') || '',
        name: getAttr(pEl, 'name') || getAttr(pEl, 'id') || '',
        type: getAttr(pEl, 'type') || 'string',
        required: getAttr(pEl, 'required') === 'true',
        readable: getAttr(pEl, 'readable') !== 'false',
        writable: getAttr(pEl, 'writable') !== 'false',
        expression: getAttr(pEl, 'expression'),
        variable: getAttr(pEl, 'variable'),
        defaultExpression: getAttr(pEl, 'default'),
      });
    }
  }
  return props;
}

function extractCallActivityParams(
  el: Element
): { inParameters: CallActivityParameter[]; outParameters: CallActivityParameter[] } {
  const inParameters: CallActivityParameter[] = [];
  const outParameters: CallActivityParameter[] = [];
  const extElements = getDirectChildrenByLocalName(el, 'extensionElements');
  for (const ext of extElements) {
    for (const inEl of getDirectChildrenByLocalName(ext, 'in')) {
      const target = getAttr(inEl, 'target');
      if (target) {
        inParameters.push({
          source: getAttr(inEl, 'source'),
          sourceExpression: getAttr(inEl, 'sourceExpression'),
          target,
        });
      }
    }
    for (const outEl of getDirectChildrenByLocalName(ext, 'out')) {
      const target = getAttr(outEl, 'target');
      if (target) {
        outParameters.push({
          source: getAttr(outEl, 'source'),
          sourceExpression: getAttr(outEl, 'sourceExpression'),
          target,
        });
      }
    }
  }
  return { inParameters, outParameters };
}

export function extractMultiInstance(el: Element): BpmnNode['multiInstance'] {
  const mi = getDirectChildrenByLocalName(el, 'multiInstanceLoopCharacteristics')[0];
  if (!mi) return undefined;
  const text = (name: string) =>
    getDirectChildrenByLocalName(mi, name)[0]?.textContent?.trim() || undefined;
  return {
    sequential: getAttr(mi, 'isSequential') === 'true',
    collection: getAttr(mi, 'collection'),
    elementVariable: getAttr(mi, 'elementVariable'),
    loopCardinality: text('loopCardinality'),
    completionCondition: text('completionCondition'),
  };
}

export function extractEventDefinition(el: Element): {
  type?: BpmnNode['eventDefinitionType'];
  detail?: string;
  props?: Record<string, string>;
} {
  const defs: Array<{ tag: string; type: NonNullable<BpmnNode['eventDefinitionType']> }> = [
    { tag: 'timerEventDefinition', type: 'timer' },
    { tag: 'errorEventDefinition', type: 'error' },
    { tag: 'messageEventDefinition', type: 'message' },
    { tag: 'signalEventDefinition', type: 'signal' },
    { tag: 'escalationEventDefinition', type: 'escalation' },
    { tag: 'compensateEventDefinition', type: 'compensate' },
    { tag: 'terminateEventDefinition', type: 'terminate' },
    { tag: 'conditionalEventDefinition', type: 'conditional' },
    { tag: 'cancelEventDefinition', type: 'cancel' },
  ];

  for (const def of defs) {
    const children = getDirectChildrenByLocalName(el, def.tag);
    if (children.length > 0) {
      const defEl = children[0];
      let detail = '';
      if (def.type === 'timer') {
        const dur = getDirectChildrenByLocalName(defEl, 'timeDuration')[0]?.textContent?.trim();
        const date = getDirectChildrenByLocalName(defEl, 'timeDate')[0]?.textContent?.trim();
        const cycle = getDirectChildrenByLocalName(defEl, 'timeCycle')[0]?.textContent?.trim();
        detail = dur ? `Duration: ${dur}` : cycle ? `Cycle: ${cycle}` : date ? `Date: ${date}` : '';
      } else if (def.type === 'error') {
        const errRef = getAttr(defEl, 'errorRef');
        const errVar = getAttr(defEl, 'errorVariableName');
        detail = [errRef ? `errorRef: ${errRef}` : '', errVar ? `var: ${errVar}` : ''].filter(Boolean).join(' · ');
      } else if (def.type === 'message') {
        const msgRef = getAttr(defEl, 'messageRef');
        const msgExp = getAttr(defEl, 'messageExpression');
        detail = msgRef || msgExp || '';
      } else if (def.type === 'signal') {
        const sigRef = getAttr(defEl, 'signalRef');
        detail = sigRef || '';
      }
      const props: Record<string, string> = {};
      for (const key of ['timeDuration', 'timeDate', 'timeCycle', 'condition']) {
        const v = getDirectChildrenByLocalName(defEl, key)[0]?.textContent?.trim();
        if (v) props[key] = v;
      }
      for (const key of ['errorRef', 'errorVariableName', 'messageRef', 'messageExpression', 'signalRef', 'escalationRef', 'activityRef']) {
        const v = getAttr(defEl, key);
        if (v) props[key] = v;
      }
      return { type: def.type, detail: detail || undefined, props };
    }
  }
  return {};
}

function buildNodeCodeSnippets(node: BpmnNode): BpmnCodeSnippet[] {
  const snippets: BpmnCodeSnippet[] = [];
  const f = node.flowable;

  // 1. Script Task code
  if (f.scriptText) {
    const rawLang = (f.scriptFormat || 'groovy').toLowerCase();
    const language: BpmnCodeSnippet['language'] =
      rawLang.includes('js') || rawLang.includes('javascript') || rawLang.includes('ecmascript')
        ? 'javascript'
        : rawLang.includes('py')
        ? 'python'
        : rawLang.includes('juel')
        ? 'juel'
        : 'groovy';

    snippets.push({
      id: `${node.id}-script`,
      label: `Script (${f.scriptFormat || 'groovy'})`,
      language,
      code: f.scriptText,
      sourceAttribute: '<script>',
    });
  }

  // 2. Delegate Expression / Expression / Java Class
  if (f.delegateExpression) {
    snippets.push({
      id: `${node.id}-delegate-expr`,
      label: 'Delegate Expression',
      language: 'juel',
      code: f.delegateExpression,
      sourceAttribute: 'flowable:delegateExpression',
    });
  }

  if (f.expression) {
    snippets.push({
      id: `${node.id}-expr`,
      label: f.resultVariable ? `Expression → ${f.resultVariable}` : 'Flowable Expression',
      language: 'juel',
      code: f.expression,
      sourceAttribute: 'flowable:expression',
    });
  }

  if (f.className) {
    snippets.push({
      id: `${node.id}-class`,
      label: 'Java Delegate Class',
      language: 'java',
      code: f.className,
      sourceAttribute: 'flowable:class',
    });
  }

  // 3. HTTP / Mail / DMN / Shell / Field Injections
  if (f.fields.length > 0) {
    if (f.serviceType === 'http') {
      const method = f.fields.find((fl) => fl.name === 'requestMethod')?.stringValue || 'GET';
      const url =
        f.fields.find((fl) => fl.name === 'requestUrl')?.stringValue ||
        f.fields.find((fl) => fl.name === 'requestUrl')?.expression ||
        '';
      const headers = f.fields.find((fl) => fl.name === 'requestHeaders')?.stringValue;
      const body =
        f.fields.find((fl) => fl.name === 'requestBody')?.stringValue ||
        f.fields.find((fl) => fl.name === 'requestBody')?.expression;

      const lines = [`${method} ${url}`];
      if (headers) lines.push(headers);
      if (body) lines.push('', body);

      snippets.push({
        id: `${node.id}-http`,
        label: 'HTTP Task Request',
        language: 'http',
        code: lines.join('\n'),
        sourceAttribute: 'flowable:type="http"',
      });
    } else {
      const formattedFields = f.fields
        .map((fl) => {
          const val = fl.expression ? fl.expression : JSON.stringify(fl.stringValue ?? '');
          return `${fl.name}: ${val}`;
        })
        .join('\n');

      snippets.push({
        id: `${node.id}-fields`,
        label: f.serviceType ? `Task Config (${f.serviceType})` : 'Field Injections',
        language: f.serviceType === 'dmn' ? 'dmn' : f.serviceType === 'shell' ? 'shell' : 'juel',
        code: formattedFields,
        sourceAttribute: 'flowable:field',
      });
    }
  }

  // 4. UserTask assignment / form expression
  if (node.type === 'userTask') {
    const userTaskLines: string[] = [];
    if (f.assignee) userTaskLines.push(`assignee = ${f.assignee}`);
    if (f.candidateGroups) userTaskLines.push(`candidateGroups = [${f.candidateGroups}]`);
    if (f.candidateUsers) userTaskLines.push(`candidateUsers = [${f.candidateUsers}]`);
    if (f.formKey) userTaskLines.push(`formKey = "${f.formKey}"`);
    if (f.dueDate) userTaskLines.push(`dueDate = "${f.dueDate}"`);
    if (userTaskLines.length > 0 && snippets.length === 0) {
      snippets.push({
        id: `${node.id}-usertask-meta`,
        label: 'User Task Binding',
        language: 'juel',
        code: userTaskLines.join('\n'),
        sourceAttribute: 'flowable:userTask',
      });
    }
  }

  // 5. CallActivity bindings
  if (node.type === 'callActivity' && f.calledElement) {
    const lines = [`callProcess("${f.calledElement}")`];
    for (const p of f.inParameters) {
      lines.push(`  in:  ${p.source || p.sourceExpression} -> ${p.target}`);
    }
    for (const p of f.outParameters) {
      lines.push(`  out: ${p.source || p.sourceExpression} -> ${p.target}`);
    }
    snippets.push({
      id: `${node.id}-call-activity`,
      label: 'Call Activity Mapping',
      language: 'juel',
      code: lines.join('\n'),
      sourceAttribute: 'calledElement',
    });
  }

  // 6. Listeners with scripts or expressions
  f.listeners.forEach((listener, idx) => {
    if (listener.scriptCode) {
      snippets.push({
        id: `${node.id}-listener-${idx}`,
        label: `${listener.kind} [${listener.event}]`,
        language: listener.scriptFormat?.toLowerCase().includes('js') ? 'javascript' : 'groovy',
        code: listener.scriptCode,
        sourceAttribute: `flowable:${listener.kind}`,
      });
    } else if (listener.implementation) {
      snippets.push({
        id: `${node.id}-listener-${idx}`,
        label: `${listener.kind} [${listener.event}]`,
        language: listener.implementationType === 'class' ? 'java' : 'juel',
        code: listener.implementation,
        sourceAttribute: `flowable:${listener.kind}`,
      });
    }
  });

  // 7. Event definition detail (timer, error, message)
  if (node.eventDefinitionType && node.eventDefinitionDetail && snippets.length === 0) {
    snippets.push({
      id: `${node.id}-event-def`,
      label: `${node.eventDefinitionType.toUpperCase()} Definition`,
      language: 'juel',
      code: node.eventDefinitionDetail,
      sourceAttribute: `${node.eventDefinitionType}EventDefinition`,
    });
  }

  return snippets;
}

/** List every `<process>` in one BPMN resource without loading the whole diagram. */
export function listProcesses(xmlString: string): BpmnProcessSummary[] {
  try {
    const xmlDoc = new DOMParser().parseFromString(xmlString.trim(), 'application/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) return [];
    return getChildrenByLocalName(xmlDoc, 'process').map((el) => ({
      id: getAttr(el, 'id') || 'process_1',
      name: getAttr(el, 'name') || getAttr(el, 'id') || 'Unnamed process',
      isExecutable: getAttr(el, 'isExecutable') !== 'false',
    }));
  } catch {
    return [];
  }
}

export function parseBpmnXml(xmlString: string, processId?: string): ParsedBpmnDiagram {
  const warnings: string[] = [];
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlString.trim(), 'application/xml');

  const parserErrors = xmlDoc.getElementsByTagName('parsererror');
  if (parserErrors.length > 0) {
    const errText = parserErrors[0].textContent || 'Invalid XML syntax';
    throw new Error(`XML Parse Error: ${errText.split('\n')[0]}`);
  }

  const definitionsEls = getChildrenByLocalName(xmlDoc, 'definitions');
  const targetNamespace =
    definitionsEls.length > 0 ? getAttr(definitionsEls[0], 'targetNamespace') : undefined;

  const processEls = getChildrenByLocalName(xmlDoc, 'process');
  if (processEls.length === 0) {
    throw new Error('No <process> element found in BPMN 2.0 XML document.');
  }

  const processes: BpmnProcessSummary[] = processEls.map((el) => ({
    id: getAttr(el, 'id') || 'process_1',
    name: getAttr(el, 'name') || getAttr(el, 'id') || 'Unnamed process',
    isExecutable: getAttr(el, 'isExecutable') !== 'false',
  }));
  const primaryProcessEl =
    (processId && processEls.find((el) => getAttr(el, 'id') === processId)) || processEls[0];
  const activeProcessId = getAttr(primaryProcessEl, 'id') || 'process_1';
  const processMeta: BpmnProcessMetadata = {
    id: getAttr(primaryProcessEl, 'id') || 'process_1',
    name: getAttr(primaryProcessEl, 'name') || getAttr(primaryProcessEl, 'id') || 'Unnamed Flowable Process',
    isExecutable: getAttr(primaryProcessEl, 'isExecutable') !== 'false',
    documentation: extractDocumentation(primaryProcessEl),
    versionTag: getAttr(primaryProcessEl, 'versionTag'),
    candidateStarterGroups: getAttr(primaryProcessEl, 'candidateStarterGroups'),
    candidateStarterUsers: getAttr(primaryProcessEl, 'candidateStarterUsers'),
    targetNamespace,
  };

  // Extract BPMNDI shapes and edges
  const shapeBoundsMap = new Map<string, BpmnBounds>();
  const edgeWaypointsMap = new Map<string, { waypoints: BpmnWaypoint[]; labelBounds?: BpmnBounds }>();

  // Only read DI from the plane of the selected process; a file may contain several processes.
  const planes = getChildrenByLocalName(xmlDoc, 'BPMNPlane');
  const activePlane =
    planes.find((p) => getAttr(p, 'bpmnElement') === activeProcessId) ??
    (planes.length === 1 ? planes[0] : undefined);
  const diRoot = activePlane ?? xmlDoc;

  const bpmnShapes = getChildrenByLocalName(diRoot, 'BPMNShape');
  for (const shapeEl of bpmnShapes) {
    const bpmnElementId = getAttr(shapeEl, 'bpmnElement');
    if (!bpmnElementId) continue;
    const boundsEls = getDirectChildrenByLocalName(shapeEl, 'Bounds');
    if (boundsEls.length > 0) {
      const b = boundsEls[0];
      const x = parseFloat(getAttr(b, 'x') || '0');
      const y = parseFloat(getAttr(b, 'y') || '0');
      const width = parseFloat(getAttr(b, 'width') || '100');
      const height = parseFloat(getAttr(b, 'height') || '80');
      if (!Number.isNaN(x) && !Number.isNaN(y)) {
        shapeBoundsMap.set(bpmnElementId, { x, y, width, height });
      }
    }
  }

  const bpmnEdges = getChildrenByLocalName(diRoot, 'BPMNEdge');
  for (const edgeEl of bpmnEdges) {
    const bpmnElementId = getAttr(edgeEl, 'bpmnElement');
    if (!bpmnElementId) continue;
    const waypointEls = getDirectChildrenByLocalName(edgeEl, 'waypoint');
    const waypoints: BpmnWaypoint[] = [];
    for (const wpEl of waypointEls) {
      const x = parseFloat(getAttr(wpEl, 'x') || '0');
      const y = parseFloat(getAttr(wpEl, 'y') || '0');
      if (!Number.isNaN(x) && !Number.isNaN(y)) {
        waypoints.push({ x, y });
      }
    }
    let labelBounds: BpmnBounds | undefined;
    const labelEls = getDirectChildrenByLocalName(edgeEl, 'BPMNLabel');
    if (labelEls.length > 0) {
      const bEls = getDirectChildrenByLocalName(labelEls[0], 'Bounds');
      if (bEls.length > 0) {
        const b = bEls[0];
        labelBounds = {
          x: parseFloat(getAttr(b, 'x') || '0'),
          y: parseFloat(getAttr(b, 'y') || '0'),
          width: parseFloat(getAttr(b, 'width') || '80'),
          height: parseFloat(getAttr(b, 'height') || '24'),
        };
      }
    }
    if (waypoints.length >= 2) {
      edgeWaypointsMap.set(bpmnElementId, { waypoints, labelBounds });
    }
  }

  const nodes: BpmnNode[] = [];
  const sequenceFlows: BpmnSequenceFlow[] = [];
  const associations: BpmnAssociation[] = [];

  // Recursive collector for process and subprocess elements
  function collectElementsFromContainer(containerEl: Element, parentId?: string) {
    for (let i = 0; i < containerEl.children.length; i++) {
      const el = containerEl.children[i];
      const localName = getLocalName(el);

      if (localName in SUPPORTED_NODE_TYPES) {
        const id = getAttr(el, 'id') || `${localName}_${nodes.length + 1}`;
        const type = localName as BpmnElementType;
        const category = SUPPORTED_NODE_TYPES[localName];
        const name = getAttr(el, 'name') || '';

        // Extract script if scriptTask
        let scriptText: string | undefined;
        const scriptEls = getDirectChildrenByLocalName(el, 'script');
        if (scriptEls.length > 0 && scriptEls[0].textContent) {
          scriptText = scriptEls[0].textContent.trim();
        }

        // Extract text if textAnnotation
        let annotationText: string | undefined;
        if (type === 'textAnnotation') {
          const textEls = getDirectChildrenByLocalName(el, 'text');
          if (textEls.length > 0 && textEls[0].textContent) {
            annotationText = textEls[0].textContent.trim();
          } else if (el.textContent) {
            annotationText = el.textContent.trim();
          }
        }

        // Extract fields from extensionElements or direct children
        const extEls = getDirectChildrenByLocalName(el, 'extensionElements');
        const fields: FlowableFieldExtension[] = [
          ...extractFields(el),
          ...extEls.flatMap((ext) => extractFields(ext)),
        ];

        // Extract decisionTableReferenceKey if DMN
        let decisionTableReferenceKey: string | undefined;
        for (const f of fields) {
          if (f.name === 'decisionTableReferenceKey' && f.stringValue) {
            decisionTableReferenceKey = f.stringValue;
          }
        }

        // Extract custom flowable attributes
        const customAttributes: Record<string, string> = {};
        const allAttributes: Record<string, string> = {};
        for (let a = 0; a < el.attributes.length; a++) {
          const attr = el.attributes[a];
          if (!attr.name.startsWith('xmlns')) allAttributes[attr.name] = attr.value;
          if (
            attr.name.startsWith('flowable:') ||
            attr.name.startsWith('activiti:') ||
            attr.name.startsWith('camunda:')
          ) {
            customAttributes[attr.name] = attr.value;
          }
        }

        const { inParameters, outParameters } = extractCallActivityParams(el);
        const eventDef = extractEventDefinition(el);
        const explicitBounds = shapeBoundsMap.get(id);

        const defaultWidth =
          category === 'event'
            ? 36
            : category === 'gateway'
            ? 50
            : category === 'annotation'
            ? 190
            : category === 'subprocess'
            ? 360
            : 150;
        const defaultHeight =
          category === 'event'
            ? 36
            : category === 'gateway'
            ? 50
            : category === 'annotation'
            ? 68
            : category === 'subprocess'
            ? 200
            : 84;

        const node: BpmnNode = {
          id,
          name: name || (type === 'textAnnotation' ? annotationText?.slice(0, 32) || 'Note' : id),
          type,
          category,
          documentation: extractDocumentation(el),
          bounds: explicitBounds || {
            x: 0,
            y: 0,
            width: defaultWidth,
            height: defaultHeight,
          },
          parentId,
          eventDefinitionType: eventDef.type,
          eventDefinitionDetail: eventDef.detail,
          eventDefinitionProps: eventDef.props,
          multiInstance: extractMultiInstance(el),
          attributes: allAttributes,
          attachedToRef: getAttr(el, 'attachedToRef'),
          cancelActivity: getAttr(el, 'cancelActivity') !== 'false',
          defaultFlowId: getAttr(el, 'default'),
          flowable: {
            assignee: getAttr(el, 'assignee'),
            candidateUsers: getAttr(el, 'candidateUsers'),
            candidateGroups: getAttr(el, 'candidateGroups'),
            formKey: getAttr(el, 'formKey'),
            dueDate: getAttr(el, 'dueDate'),
            priority: getAttr(el, 'priority'),
            async: getAttr(el, 'async', 'asyncBefore') === 'true',
            exclusive: getAttr(el, 'exclusive') !== 'false',
            isForCompensation: getAttr(el, 'isForCompensation') === 'true',
            className: getAttr(el, 'class'),
            expression: getAttr(el, 'expression'),
            delegateExpression: getAttr(el, 'delegateExpression'),
            serviceType: getAttr(el, 'type'),
            resultVariable: getAttr(el, 'resultVariableName', 'resultVariable'),
            scriptFormat: getAttr(el, 'scriptFormat'),
            scriptText,
            autoStoreVariables: getAttr(el, 'autoStoreVariables') === 'true',
            calledElement: getAttr(el, 'calledElement'),
            inheritVariables: getAttr(el, 'inheritVariables') === 'true',
            ruleVariablesInput: getAttr(el, 'ruleVariablesInput'),
            rules: getAttr(el, 'rules'),
            decisionTableReferenceKey,
            triggerable: getAttr(el, 'triggerable') === 'true',
            skipExpression: getAttr(el, 'skipExpression'),
            fields,
            formProperties: extractFormProperties(el),
            listeners: extractListeners(el),
            inParameters,
            outParameters,
            customAttributes,
          },
          annotationText,
          codeSnippets: [],
          incomingFlowIds: [],
          outgoingFlowIds: [],
          attachedNoteIds: [],
          rawXml: formatXmlSnippet(el),
        };

        node.codeSnippets = buildNodeCodeSnippets(node);
        nodes.push(node);

        if (category === 'subprocess') {
          collectElementsFromContainer(el, id);
        }
      } else if (localName === 'sequenceFlow') {
        const id = getAttr(el, 'id') || `flow_${sequenceFlows.length + 1}`;
        const sourceRef = getAttr(el, 'sourceRef') || '';
        const targetRef = getAttr(el, 'targetRef') || '';
        const name = getAttr(el, 'name');
        const skipExpression = getAttr(el, 'skipExpression');

        let conditionExpression: string | undefined;
        let conditionLanguage: string | undefined;
        const condEls = getDirectChildrenByLocalName(el, 'conditionExpression');
        if (condEls.length > 0) {
          conditionExpression = (condEls[0].textContent || '').trim();
          conditionLanguage = getAttr(condEls[0], 'language');
        }

        const diEdge = edgeWaypointsMap.get(id);

        sequenceFlows.push({
          id,
          name,
          sourceRef,
          targetRef,
          conditionExpression,
          conditionLanguage,
          skipExpression,
          waypoints: diEdge?.waypoints || [],
          labelBounds: diEdge?.labelBounds,
          listeners: extractListeners(el),
          rawXml: formatXmlSnippet(el),
        });
      } else if (localName === 'association') {
        const id = getAttr(el, 'id') || `assoc_${associations.length + 1}`;
        const sourceRef = getAttr(el, 'sourceRef') || '';
        const targetRef = getAttr(el, 'targetRef') || '';
        const associationDirection = getAttr(el, 'associationDirection');
        const diEdge = edgeWaypointsMap.get(id);
        associations.push({
          id,
          sourceRef,
          targetRef,
          associationDirection,
          waypoints: diEdge?.waypoints || [],
        });
      }
    }
  }

  // Only the selected process contributes nodes/flows; other <process> elements in the same
  // file are independent process definitions and must not be mixed onto this canvas.
  collectElementsFromContainer(primaryProcessEl);

  // Keep legacy support for single-process files whose notes live at collaboration level.
  if (processEls.length === 1) {
    const collaborations = getChildrenByLocalName(xmlDoc, 'collaboration');
    for (const collabEl of collaborations) {
      collectElementsFromContainer(collabEl);
    }
  }

  const nodeMap = new Map<string, BpmnNode>();
  for (const n of nodes) {
    nodeMap.set(n.id, n);
  }

  // Wire sequence flows to nodes & mark default flows
  for (const flow of sequenceFlows) {
    const src = nodeMap.get(flow.sourceRef);
    const tgt = nodeMap.get(flow.targetRef);
    if (src) {
      src.outgoingFlowIds.push(flow.id);
      if (src.defaultFlowId === flow.id) {
        flow.isDefault = true;
      }
      // If a gateway or task has outgoing conditional flows, also attach condition expressions to source node's codeSnippets
      if (flow.conditionExpression) {
        src.codeSnippets.push({
          id: `${src.id}-cond-${flow.id}`,
          label: `Branch → ${flow.name || tgt?.name || flow.targetRef}`,
          language: 'juel',
          code: flow.conditionExpression,
          sourceAttribute: 'conditionExpression',
        });
      }
    }
    if (tgt) {
      tgt.incomingFlowIds.push(flow.id);
    }
  }

  // Wire associations (e.g. textAnnotation <-> task/gateway/event)
  for (const assoc of associations) {
    const src = nodeMap.get(assoc.sourceRef);
    const tgt = nodeMap.get(assoc.targetRef);
    if (src?.type === 'textAnnotation' && tgt) {
      tgt.attachedNoteIds.push(src.id);
    } else if (tgt?.type === 'textAnnotation' && src) {
      src.attachedNoteIds.push(tgt.id);
    }
  }

  const hasExplicitDiCoordinates = shapeBoundsMap.size > 0;
  if (!hasExplicitDiCoordinates) {
    warnings.push(
      'No <bpmndi:BPMNDiagram> layout coordinates found in XML; applied automatic topological workflow layout.'
    );
  }

  // Ensure every node and edge has valid coordinates
  applyAutoLayoutForMissingBounds(nodes, sequenceFlows, associations, shapeBoundsMap);

  // Calculate overall canvas bounding box
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    minX = Math.min(minX, n.bounds.x);
    minY = Math.min(minY, n.bounds.y);
    maxX = Math.max(maxX, n.bounds.x + n.bounds.width);
    maxY = Math.max(maxY, n.bounds.y + n.bounds.height + (n.codeSnippets.length > 0 ? 32 : 0));
  }
  for (const f of sequenceFlows) {
    for (const wp of f.waypoints) {
      minX = Math.min(minX, wp.x);
      minY = Math.min(minY, wp.y);
      maxX = Math.max(maxX, wp.x);
      maxY = Math.max(maxY, wp.y);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 1000;
    maxY = 600;
  }

  const padding = 80;
  const canvasBounds = {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
    width: Math.max(600, maxX - minX + padding * 2),
    height: Math.max(400, maxY - minY + padding * 2),
  };

  return {
    process: processMeta,
    processes,
    nodes,
    sequenceFlows,
    associations,
    hasExplicitDiCoordinates,
    canvasBounds,
    warnings,
  };
}

function applyAutoLayoutForMissingBounds(
  nodes: BpmnNode[],
  sequenceFlows: BpmnSequenceFlow[],
  associations: BpmnAssociation[],
  explicitShapeBounds: Map<string, BpmnBounds>
) {
  const nodeMap = new Map<string, BpmnNode>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  // Position nodes that lack explicit BPMNShape coordinates using a BFS rank layout
  const unpositionedFlowNodes = nodes.filter(
    (n) => !explicitShapeBounds.has(n.id) && n.type !== 'textAnnotation' && n.type !== 'boundaryEvent'
  );

  if (unpositionedFlowNodes.length > 0) {
    const ranks = new Map<string, number>();
    const startNodes = unpositionedFlowNodes.filter(
      (n) => n.type === 'startEvent' || n.incomingFlowIds.length === 0
    );

    const queue: Array<{ id: string; rank: number }> = startNodes.map((n) => ({
      id: n.id,
      rank: 0,
    }));
    const visited = new Set<string>();

    while (queue.length > 0) {
      const current = queue.shift()!;
      const existingRank = ranks.get(current.id) ?? -1;
      if (current.rank > existingRank) {
        ranks.set(current.id, current.rank);
      }
      if (visited.has(current.id)) continue;
      visited.add(current.id);

      const node = nodeMap.get(current.id);
      if (!node) continue;
      for (const outFlowId of node.outgoingFlowIds) {
        const flow = sequenceFlows.find((sf) => sf.id === outFlowId);
        if (flow && !visited.has(flow.targetRef)) {
          queue.push({ id: flow.targetRef, rank: current.rank + 1 });
        }
      }
    }

    // Group by rank
    const rankBuckets = new Map<number, BpmnNode[]>();
    for (const n of unpositionedFlowNodes) {
      const r = ranks.get(n.id) ?? 0;
      const list = rankBuckets.get(r) || [];
      list.push(n);
      rankBuckets.set(r, list);
    }

    const startX = 120;
    const centerY = 300;
    const rankSpacingX = 240;
    const rowSpacingY = 160;

    for (const [rank, group] of rankBuckets.entries()) {
      const totalHeight = (group.length - 1) * rowSpacingY;
      group.forEach((node, idx) => {
        const cx = startX + rank * rankSpacingX;
        const cy = centerY - totalHeight / 2 + idx * rowSpacingY;
        node.bounds = {
          x: Math.round(cx - node.bounds.width / 2),
          y: Math.round(cy - node.bounds.height / 2),
          width: node.bounds.width,
          height: node.bounds.height,
        };
      });
    }
  }

  // Position boundary events on their attached host task if missing bounds
  for (const node of nodes) {
    if (node.type === 'boundaryEvent' && !explicitShapeBounds.has(node.id) && node.attachedToRef) {
      const host = nodeMap.get(node.attachedToRef);
      if (host) {
        node.bounds = {
          x: host.bounds.x + host.bounds.width - 44,
          y: host.bounds.y + host.bounds.height - 18,
          width: 36,
          height: 36,
        };
      }
    }
  }

  // Position textAnnotations above/below their associated node if missing bounds
  let noteFallbackOffset = 0;
  for (const node of nodes) {
    if (node.type === 'textAnnotation' && !explicitShapeBounds.has(node.id)) {
      const assoc = associations.find((a) => a.sourceRef === node.id || a.targetRef === node.id);
      const otherId = assoc ? (assoc.sourceRef === node.id ? assoc.targetRef : assoc.sourceRef) : undefined;
      const targetNode = otherId ? nodeMap.get(otherId) : undefined;
      if (targetNode) {
        node.bounds = {
          x: targetNode.bounds.x,
          y: Math.max(30, targetNode.bounds.y - 110),
          width: 200,
          height: 70,
        };
      } else {
        node.bounds = {
          x: 120 + noteFallbackOffset * 230,
          y: 60,
          width: 200,
          height: 70,
        };
        noteFallbackOffset++;
      }
    }
  }

  // Compute waypoints for any sequenceFlow that doesn't have explicit valid waypoints
  for (const flow of sequenceFlows) {
    const hasValidWaypoints =
      flow.waypoints.length >= 2 &&
      flow.waypoints.some((wp) => wp.x !== 0 || wp.y !== 0) &&
      (flow.waypoints[0].x !== flow.waypoints[flow.waypoints.length - 1].x ||
        flow.waypoints[0].y !== flow.waypoints[flow.waypoints.length - 1].y);

    if (!hasValidWaypoints) {
      const src = nodeMap.get(flow.sourceRef);
      const tgt = nodeMap.get(flow.targetRef);
      if (src && tgt) {
        flow.waypoints = computeOrthogonalWaypoints(src.bounds, tgt.bounds);
      }
    }
  }

  // Compute waypoints for any association that doesn't have explicit waypoints
  for (const assoc of associations) {
    if (assoc.waypoints.length < 2) {
      const src = nodeMap.get(assoc.sourceRef);
      const tgt = nodeMap.get(assoc.targetRef);
      if (src && tgt) {
        assoc.waypoints = [
          {
            x: src.bounds.x + src.bounds.width / 2,
            y: src.bounds.y + src.bounds.height / 2,
          },
          {
            x: tgt.bounds.x + tgt.bounds.width / 2,
            y: tgt.bounds.y + tgt.bounds.height / 2,
          },
        ];
      }
    }
  }
}

export function computeOrthogonalWaypoints(src: BpmnBounds, tgt: BpmnBounds): BpmnWaypoint[] {
  const srcCenterX = src.x + src.width / 2;
  const srcCenterY = src.y + src.height / 2;
  const tgtCenterX = tgt.x + tgt.width / 2;
  const tgtCenterY = tgt.y + tgt.height / 2;

  // Normal left-to-right flow
  if (tgt.x >= src.x + src.width - 10) {
    const startX = src.x + src.width;
    const startY = srcCenterY;
    const endX = tgt.x;
    const endY = tgtCenterY;

    if (Math.abs(startY - endY) < 8) {
      return [
        { x: startX, y: startY },
        { x: endX, y: endY },
      ];
    }

    const midX = Math.round((startX + endX) / 2);
    return [
      { x: startX, y: startY },
      { x: midX, y: startY },
      { x: midX, y: endY },
      { x: endX, y: endY },
    ];
  }

  // Vertical or loop-back flow
  const startX = srcCenterX;
  const startY = tgtCenterY > srcCenterY ? src.y + src.height : src.y;
  const endX = tgtCenterX;
  const endY = tgtCenterY > srcCenterY ? tgt.y : tgt.y + tgt.height;

  return [
    { x: startX, y: startY },
    { x: startX, y: Math.round((startY + endY) / 2) },
    { x: endX, y: Math.round((startY + endY) / 2) },
    { x: endX, y: endY },
  ];
}

function setPrefixedAttr(el: Element, localAttrName: string, value: string) {
  for (let i = 0; i < el.attributes.length; i++) {
    const attr = el.attributes[i];
    const attrLocal = attr.localName || attr.name.split(':').pop() || attr.name;
    if (attrLocal === localAttrName) {
      el.setAttribute(attr.name, value);
      return;
    }
  }
  el.setAttribute(`flowable:${localAttrName}`, value);
}

function setElementTextOrCdata(xmlDoc: Document, el: Element, content: string) {
  while (el.firstChild) {
    el.removeChild(el.firstChild);
  }
  if (content.includes('<') || content.includes('&') || content.includes('${') || content.includes('\n')) {
    el.appendChild(xmlDoc.createCDATASection(content));
  } else {
    el.textContent = content;
  }
}

function updateFieldElementValue(xmlDoc: Document, fieldEl: Element, newValue: string) {
  const exprChildren = getDirectChildrenByLocalName(fieldEl, 'expression');
  if (exprChildren.length > 0) {
    setElementTextOrCdata(xmlDoc, exprChildren[0], newValue);
    return;
  }
  const strChildren = getDirectChildrenByLocalName(fieldEl, 'string');
  if (strChildren.length > 0) {
    setElementTextOrCdata(xmlDoc, strChildren[0], newValue);
    return;
  }
  if (fieldEl.hasAttribute('expression') || fieldEl.hasAttribute('flowable:expression')) {
    setPrefixedAttr(fieldEl, 'expression', newValue);
    return;
  }
  setPrefixedAttr(fieldEl, 'stringValue', newValue);
}

export interface NodeEditPayload {
  name?: string;
  documentation?: string;
  codeUpdates?: Record<string, string>;
}

export function updateBpmnNodeInXml(
  xmlString: string,
  nodeId: string,
  updates: NodeEditPayload
): string {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlString.trim(), 'application/xml');
  if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
    return xmlString;
  }

  // Find target element by id
  let targetEl: Element | null = null;
  const allEls = xmlDoc.getElementsByTagName('*');
  for (let i = 0; i < allEls.length; i++) {
    if (getAttr(allEls[i], 'id') === nodeId && getLocalName(allEls[i]) !== 'BPMNShape') {
      targetEl = allEls[i];
      break;
    }
  }

  if (!targetEl) {
    return xmlString;
  }

  const localName = getLocalName(targetEl);

  // 1. Update Element Name
  if (updates.name !== undefined) {
    if (localName === 'textAnnotation') {
      if (targetEl.hasAttribute('name')) {
        targetEl.setAttribute('name', updates.name);
      }
    } else {
      targetEl.setAttribute('name', updates.name);
    }
  }

  // 2. Update Documentation (or textAnnotation <text>)
  if (updates.documentation !== undefined) {
    if (localName === 'textAnnotation') {
      const textEls = getDirectChildrenByLocalName(targetEl, 'text');
      if (textEls.length > 0) {
        textEls[0].textContent = updates.documentation;
      } else {
        const tag = targetEl.prefix ? `${targetEl.prefix}:text` : 'text';
        const newTextEl = xmlDoc.createElementNS(targetEl.namespaceURI, tag);
        newTextEl.textContent = updates.documentation;
        targetEl.appendChild(newTextEl);
      }
    } else {
      const docEls = getDirectChildrenByLocalName(targetEl, 'documentation');
      const trimmedDoc = updates.documentation.trim();
      if (trimmedDoc.length > 0) {
        if (docEls.length > 0) {
          docEls[0].textContent = updates.documentation;
        } else {
          const tag = targetEl.prefix ? `${targetEl.prefix}:documentation` : 'documentation';
          const newDocEl = xmlDoc.createElementNS(targetEl.namespaceURI, tag);
          newDocEl.textContent = updates.documentation;
          targetEl.insertBefore(newDocEl, targetEl.firstChild);
        }
      } else if (docEls.length > 0) {
        targetEl.removeChild(docEls[0]);
      }
    }
  }

  // 3. Update Existing Code Blocks
  if (updates.codeUpdates) {
    const extEls = getDirectChildrenByLocalName(targetEl, 'extensionElements');
    const allFieldEls = [
      ...getDirectChildrenByLocalName(targetEl, 'field'),
      ...extEls.flatMap((ext) => getDirectChildrenByLocalName(ext, 'field')),
    ];

    for (const [snippetId, newCode] of Object.entries(updates.codeUpdates)) {
      if (snippetId === `${nodeId}-script`) {
        const scriptEls = getDirectChildrenByLocalName(targetEl, 'script');
        if (scriptEls.length > 0) {
          setElementTextOrCdata(xmlDoc, scriptEls[0], newCode);
        }
      } else if (snippetId === `${nodeId}-delegate-expr`) {
        setPrefixedAttr(targetEl, 'delegateExpression', newCode.trim());
      } else if (snippetId === `${nodeId}-expr`) {
        setPrefixedAttr(targetEl, 'expression', newCode.trim());
      } else if (snippetId === `${nodeId}-class`) {
        setPrefixedAttr(targetEl, 'class', newCode.trim());
      } else if (snippetId === `${nodeId}-http`) {
        const lines = newCode.split('\n');
        const firstLine = (lines[0] || '').trim();
        const spaceIdx = firstLine.indexOf(' ');
        const method = spaceIdx > 0 ? firstLine.slice(0, spaceIdx).trim() : 'GET';
        const url = spaceIdx > 0 ? firstLine.slice(spaceIdx + 1).trim() : firstLine;

        const blankLineIdx = lines.findIndex((l, idx) => idx > 0 && l.trim() === '');
        const headerLines =
          blankLineIdx > 0 ? lines.slice(1, blankLineIdx) : lines.slice(1);
        const bodyLines = blankLineIdx > 0 ? lines.slice(blankLineIdx + 1) : [];

        for (const fEl of allFieldEls) {
          const fName = getAttr(fEl, 'name');
          if (fName === 'requestMethod') {
            updateFieldElementValue(xmlDoc, fEl, method);
          } else if (fName === 'requestUrl') {
            updateFieldElementValue(xmlDoc, fEl, url);
          } else if (fName === 'requestHeaders' && headerLines.length > 0) {
            updateFieldElementValue(xmlDoc, fEl, headerLines.join('\n'));
          } else if (fName === 'requestBody' && bodyLines.length > 0) {
            updateFieldElementValue(xmlDoc, fEl, bodyLines.join('\n'));
          }
        }
      } else if (snippetId === `${nodeId}-fields`) {
        const lines = newCode.split('\n');
        for (const line of lines) {
          const colonIdx = line.indexOf(':');
          if (colonIdx <= 0) continue;
          const fName = line.slice(0, colonIdx).trim();
          let fVal = line.slice(colonIdx + 1).trim();
          if (fVal.startsWith('"') && fVal.endsWith('"') && fVal.length >= 2) {
            try {
              fVal = JSON.parse(fVal);
            } catch {
              fVal = fVal.slice(1, -1);
            }
          }
          const matchingField = allFieldEls.find((fEl) => getAttr(fEl, 'name') === fName);
          if (matchingField) {
            updateFieldElementValue(xmlDoc, matchingField, fVal);
          }
        }
      } else if (snippetId === `${nodeId}-usertask-meta`) {
        const lines = newCode.split('\n');
        for (const line of lines) {
          const eqIdx = line.indexOf('=');
          if (eqIdx <= 0) continue;
          const key = line.slice(0, eqIdx).trim();
          let val = line.slice(eqIdx + 1).trim();
          if (
            (val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith('[') && val.endsWith(']'))
          ) {
            val = val.slice(1, -1).trim();
          }
          if (['assignee', 'candidateGroups', 'candidateUsers', 'formKey', 'dueDate'].includes(key)) {
            setPrefixedAttr(targetEl, key, val);
          }
        }
      } else if (snippetId.startsWith(`${nodeId}-listener-`)) {
        const idxStr = snippetId.slice(`${nodeId}-listener-`.length);
        const listenerIdx = parseInt(idxStr, 10);
        const containers = extEls.length > 0 ? extEls : [targetEl];
        const listenerEls: Element[] = [];
        for (const c of containers) {
          listenerEls.push(
            ...getDirectChildrenByLocalName(c, 'executionListener'),
            ...getDirectChildrenByLocalName(c, 'taskListener')
          );
        }
        const targetListener = listenerEls[listenerIdx];
        if (targetListener) {
          const scriptChildren = getDirectChildrenByLocalName(targetListener, 'script');
          if (scriptChildren.length > 0) {
            setElementTextOrCdata(xmlDoc, scriptChildren[0], newCode);
          } else if (getAttr(targetListener, 'delegateExpression')) {
            setPrefixedAttr(targetListener, 'delegateExpression', newCode.trim());
          } else if (getAttr(targetListener, 'expression')) {
            setPrefixedAttr(targetListener, 'expression', newCode.trim());
          } else {
            setPrefixedAttr(targetListener, 'class', newCode.trim());
          }
        }
      } else if (snippetId.startsWith(`${nodeId}-cond-`)) {
        const flowId = snippetId.slice(`${nodeId}-cond-`.length);
        for (let i = 0; i < allEls.length; i++) {
          if (
            getLocalName(allEls[i]) === 'sequenceFlow' &&
            getAttr(allEls[i], 'id') === flowId
          ) {
            const condEls = getDirectChildrenByLocalName(allEls[i], 'conditionExpression');
            if (condEls.length > 0) {
              setElementTextOrCdata(xmlDoc, condEls[0], newCode.trim());
            }
            break;
          }
        }
      }
    }
  }

  const serializer = new XMLSerializer();
  return serializer.serializeToString(xmlDoc);
}

