/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

/**
 * DOM-based BPMN 2.0 / Flowable XML editing primitives.
 * All functions take XML text and return new XML text (pure, no UI state).
 *
 * Attribute key convention (used by NodeChanges.attrs and the node catalog):
 *   'flowable:assignee'  -> Flowable extension attribute
 *   'calledElement'      -> plain BPMN attribute
 * A null value removes the attribute.
 */
import {
  BpmnBounds,
  BpmnMultiInstance,
  BpmnWaypoint,
  CallActivityParameter,
  FlowableFormProperty,
  FlowableListener,
} from '../types/bpmn';
import {
  CatalogEntry,
  EditableField,
  EventDefinitionKind,
} from '../data/flowableNodeCatalog';
import { computeOrthogonalWaypoints, getDirectChildrenByLocalName, getLocalName } from './bpmnParser';
import { simplifyWaypoints } from './flowRouting';

const FLOWABLE_NS = 'http://flowable.org/bpmn';
const DC_NS = 'http://www.omg.org/spec/DD/20100524/DC';
const DI_NS = 'http://www.omg.org/spec/DD/20100524/DI';
const BPMNDI_NS = 'http://www.omg.org/spec/BPMN/20100524/DI';
const EXT_PREFIXES = ['flowable', 'activiti', 'camunda'];

export interface NodeSnippet {
  name: string;
  element: string;
  xml: string;
  width: number;
  height: number;
}

export interface EventDefinitionChange {
  type: EventDefinitionKind;
  props: Record<string, string>;
}

export interface NodeChanges {
  name?: string;
  documentation?: string;
  attrs?: Record<string, string | null>;
  script?: string;
  fields?: EditableField[];
  eventDefinition?: EventDefinitionChange | null;
  multiInstance?: BpmnMultiInstance | null;
  inParameters?: CallActivityParameter[];
  outParameters?: CallActivityParameter[];
  formProperties?: FlowableFormProperty[];
  listeners?: FlowableListener[];
}

export interface FlowChanges {
  name?: string;
  conditionExpression?: string;
  skipExpression?: string | null;
  isDefault?: boolean;
  listeners?: FlowableListener[];
}

// ------------------------------------------------------------------ helpers

function parseDoc(xml: string): Document | null {
  const doc = new DOMParser().parseFromString(xml.trim(), 'application/xml');
  return doc.getElementsByTagName('parsererror').length > 0 ? null : doc;
}

function serialize(doc: Document): string {
  return new XMLSerializer().serializeToString(doc);
}

function allElements(doc: Document): Element[] {
  return Array.from(doc.getElementsByTagName('*'));
}

function findById(doc: Document, id: string): Element | null {
  for (const el of allElements(doc)) {
    const ln = getLocalName(el);
    if (ln.startsWith('BPMN')) continue;
    if (el.getAttribute('id') === id) return el;
  }
  return null;
}

function getProcess(doc: Document, processId?: string | null): Element | null {
  const processes = allElements(doc).filter((e) => getLocalName(e) === 'process');
  if (processId) {
    const selected = processes.find((e) => e.getAttribute('id') === processId);
    if (selected) return selected;
  }
  return processes[0] ?? null;
}

export interface PlaceholderFlow {
  flowId: string;
  startId: string;
  endId: string;
}

/**
 * Detect the placeholder of a brand-new project (`startEvent -> endEvent`) so the first
 * inserted activity can replace it instead of leaving a bypass directly to the end event.
 */
export function findPlaceholderFlow(xml: string): PlaceholderFlow | null {
  const doc = parseDoc(xml);
  if (!doc) return null;
  const process = getProcess(doc);
  if (!process) return null;

  let start: Element | null = null;
  let end: Element | null = null;
  let flow: Element | null = null;
  for (const child of Array.from(process.children)) {
    const ln = getLocalName(child);
    if (ln === 'startEvent') {
      if (start) return null;
      start = child;
    } else if (ln === 'endEvent') {
      if (end) return null;
      end = child;
    } else if (ln === 'sequenceFlow') {
      if (flow) return null;
      flow = child;
    } else {
      return null;
    }
  }
  if (!start || !end || !flow) return null;

  const startId = start.getAttribute('id') || '';
  const endId = end.getAttribute('id') || '';
  const flowId = flow.getAttribute('id') || '';
  if (!flowId || flow.getAttribute('sourceRef') !== startId || flow.getAttribute('targetRef') !== endId) {
    return null;
  }
  return { flowId, startId, endId };
}

function flowablePrefix(doc: Document): string {
  const root = doc.documentElement;
  const existing = root.lookupPrefix(FLOWABLE_NS);
  if (existing) return existing;
  root.setAttribute('xmlns:flowable', FLOWABLE_NS);
  return 'flowable';
}

function nsPrefix(doc: Document, ns: string, fallback: string): string {
  const root = doc.documentElement;
  const existing = root.lookupPrefix(ns);
  if (existing) return existing;
  root.setAttribute(`xmlns:${fallback}`, ns);
  return fallback;
}

/** Create an element in the same BPMN namespace/prefix as `ref`. */
function bpmnEl(ref: Element, name: string): Element {
  const doc = ref.ownerDocument;
  return doc.createElementNS(ref.namespaceURI, ref.prefix ? `${ref.prefix}:${name}` : name);
}

function flowableEl(doc: Document, name: string): Element {
  return doc.createElementNS(FLOWABLE_NS, `${flowablePrefix(doc)}:${name}`);
}

function findExtAttr(el: Element, local: string): Attr | null {
  for (const a of Array.from(el.attributes)) {
    if (a.localName === local && a.prefix && EXT_PREFIXES.includes(a.prefix)) return a;
  }
  return null;
}

function setAttrKey(el: Element, key: string, value: string | null) {
  if (key.startsWith('flowable:')) {
    const local = key.slice('flowable:'.length);
    const existing = findExtAttr(el, local);
    if (value === null || value === '') {
      if (existing) el.removeAttributeNode(existing);
    } else if (existing) {
      existing.value = value;
    } else {
      const prefix = flowablePrefix(el.ownerDocument);
      el.setAttributeNS(FLOWABLE_NS, `${prefix}:${local}`, value);
    }
    return;
  }
  if (value === null || value === '') el.removeAttribute(key);
  else el.setAttribute(key, value);
}

function setText(doc: Document, el: Element, content: string) {
  while (el.firstChild) el.removeChild(el.firstChild);
  if (/[<>&]|\$\{|\n/.test(content)) el.appendChild(doc.createCDATASection(content));
  else el.textContent = content;
}

function removeChildren(parent: Element, localNames: string[]) {
  for (const child of Array.from(parent.children)) {
    if (localNames.includes(getLocalName(child))) parent.removeChild(child);
  }
}

/** Insert after documentation / extensionElements (schema order), else first. */
function insertAfterHeader(parent: Element, child: Element) {
  let anchor: Element | null = null;
  for (const c of Array.from(parent.children)) {
    const ln = getLocalName(c);
    if (ln === 'documentation' || ln === 'extensionElements') anchor = c;
  }
  if (anchor) parent.insertBefore(child, anchor.nextSibling);
  else parent.insertBefore(child, parent.firstChild);
}

function getOrCreateExtensionElements(el: Element): Element {
  const existing = getDirectChildrenByLocalName(el, 'extensionElements')[0];
  if (existing) return existing;
  const ext = bpmnEl(el, 'extensionElements');
  const doc = getDirectChildrenByLocalName(el, 'documentation')[0];
  if (doc) el.insertBefore(ext, doc.nextSibling);
  else el.insertBefore(ext, el.firstChild);
  return ext;
}

function dropEmptyExtensionElements(el: Element) {
  const ext = getDirectChildrenByLocalName(el, 'extensionElements')[0];
  if (ext && ext.children.length === 0) el.removeChild(ext);
}

function ensureTopLevel(doc: Document, tag: 'message' | 'signal' | 'escalation', id: string) {
  if (!id || /[${}]/.test(id)) return; // expressions / empty are not references
  const exists = allElements(doc).some((e) => getLocalName(e) === tag && e.getAttribute('id') === id);
  if (exists) return;
  const process = getProcess(doc);
  if (!process || !process.parentNode) return;
  const el = bpmnEl(process, tag);
  el.setAttribute('id', id);
  el.setAttribute('name', id);
  if (tag === 'escalation') el.setAttribute('escalationCode', id);
  // top-level definitions must precede <process>
  process.parentNode.insertBefore(el, process);
}

function uniqueId(doc: Document, base: string): string {
  const ids = new Set(allElements(doc).map((e) => e.getAttribute('id')).filter(Boolean) as string[]);
  let n = 1;
  while (ids.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

// -------------------------------------------------------------- DI helpers

function getPlane(doc: Document): Element | null {
  return allElements(doc).find((e) => getLocalName(e) === 'BPMNPlane') ?? null;
}

function readShapeBounds(doc: Document): Map<string, BpmnBounds> {
  const map = new Map<string, BpmnBounds>();
  for (const s of allElements(doc)) {
    if (getLocalName(s) !== 'BPMNShape') continue;
    const id = s.getAttribute('bpmnElement');
    const b = getDirectChildrenByLocalName(s, 'Bounds')[0];
    if (!id || !b) continue;
    map.set(id, {
      x: parseFloat(b.getAttribute('x') || '0'),
      y: parseFloat(b.getAttribute('y') || '0'),
      width: parseFloat(b.getAttribute('width') || '100'),
      height: parseFloat(b.getAttribute('height') || '80'),
    });
  }
  return map;
}

function addShapeDi(doc: Document, id: string, b: BpmnBounds, extra: Record<string, string> = {}) {
  const plane = getPlane(doc);
  if (!plane) return;
  const dc = nsPrefix(doc, DC_NS, 'omgdc');
  const shape = doc.createElementNS(plane.namespaceURI, plane.prefix ? `${plane.prefix}:BPMNShape` : 'BPMNShape');
  shape.setAttribute('id', `shape_${id}`);
  shape.setAttribute('bpmnElement', id);
  for (const [k, v] of Object.entries(extra)) shape.setAttribute(k, v);
  const bounds = doc.createElementNS(DC_NS, `${dc}:Bounds`);
  bounds.setAttribute('x', String(Math.round(b.x)));
  bounds.setAttribute('y', String(Math.round(b.y)));
  bounds.setAttribute('width', String(b.width));
  bounds.setAttribute('height', String(b.height));
  shape.appendChild(bounds);
  plane.appendChild(shape);
}

function addEdgeDi(doc: Document, id: string, src: BpmnBounds | undefined, tgt: BpmnBounds | undefined) {
  const plane = getPlane(doc);
  if (!plane || !src || !tgt) return;
  const di = nsPrefix(doc, DI_NS, 'omgdi');
  const edge = doc.createElementNS(plane.namespaceURI, plane.prefix ? `${plane.prefix}:BPMNEdge` : 'BPMNEdge');
  edge.setAttribute('id', `edge_${id}`);
  edge.setAttribute('bpmnElement', id);
  for (const wp of computeOrthogonalWaypoints(src, tgt)) {
    const w = doc.createElementNS(DI_NS, `${di}:waypoint`);
    w.setAttribute('x', String(Math.round(wp.x)));
    w.setAttribute('y', String(Math.round(wp.y)));
    edge.appendChild(w);
  }
  plane.appendChild(edge);
}

function edgeEl(doc: Document, id: string): Element | null {
  return (
    allElements(doc).find(
      (e) => getLocalName(e) === 'BPMNEdge' && e.getAttribute('bpmnElement') === id
    ) ?? null
  );
}

/** Replace the waypoints of a sequence flow / association edge (creates the BPMNEdge if needed). */
function writeEdgeWaypoints(doc: Document, id: string, waypoints: BpmnWaypoint[]): boolean {
  const plane = getPlane(doc);
  if (!plane) return false;
  const di = nsPrefix(doc, DI_NS, 'omgdi');
  let edge = edgeEl(doc, id);
  if (!edge) {
    edge = doc.createElementNS(plane.namespaceURI, plane.prefix ? `${plane.prefix}:BPMNEdge` : 'BPMNEdge');
    edge.setAttribute('id', `edge_${id}`);
    edge.setAttribute('bpmnElement', id);
    plane.appendChild(edge);
  }

  for (const child of Array.from(edge.children)) {
    if (getLocalName(child) === 'waypoint') edge.removeChild(child);
  }

  // BPMN DI requires waypoints before an optional BPMNLabel child.
  const label = Array.from(edge.children).find((c) => getLocalName(c) === 'BPMNLabel') ?? null;
  for (const p of simplifyWaypoints(waypoints)) {
    const w = doc.createElementNS(DI_NS, `${di}:waypoint`);
    w.setAttribute('x', String(Math.round(p.x)));
    w.setAttribute('y', String(Math.round(p.y)));
    if (label) edge.insertBefore(w, label);
    else edge.appendChild(w);
  }
  return true;
}

/**
 * Set the route of a connection (interactive edge dragging on the canvas).
 * The two end points are usually on the node borders; callers keep them fixed.
 */
export function setFlowWaypointsInXml(
  xml: string,
  flowId: string,
  waypoints: BpmnWaypoint[]
): string {
  const doc = parseDoc(xml);
  if (!doc || waypoints.length < 2) return xml;
  if (!findById(doc, flowId)) return xml;
  return writeEdgeWaypoints(doc, flowId, waypoints) ? serialize(doc) : xml;
}

/** Drop manual bends and rebuild the shortest orthogonal route between the two nodes. */
export function resetFlowWaypointsInXml(xml: string, flowId: string): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const flow = findById(doc, flowId);
  if (!flow) return xml;
  const shapes = readShapeBounds(doc);
  const source = shapes.get(flow.getAttribute('sourceRef') || '');
  const target = shapes.get(flow.getAttribute('targetRef') || '');
  if (!source || !target) return xml;
  return writeEdgeWaypoints(doc, flowId, computeOrthogonalWaypoints(source, target))
    ? serialize(doc)
    : xml;
}

function overlaps(a: BpmnBounds, b: BpmnBounds, margin = 24): boolean {
  return !(
    a.x + a.width + margin <= b.x ||
    b.x + b.width + margin <= a.x ||
    a.y + a.height + margin <= b.y ||
    b.y + b.height + margin <= a.y
  );
}

function findFreeSpot(
  taken: BpmnBounds[],
  want: { x: number; y: number },
  size: { width: number; height: number },
  skip: (b: BpmnBounds) => boolean = () => false
): { x: number; y: number } {
  // Search a grid around the wanted spot, nearest free cell wins (prefers staying in the same column).
  let best: { x: number; y: number; cost: number } | null = null;
  for (let col = 0; col <= 6; col++) {
    for (let row = -6; row <= 6; row++) {
      const cand = { x: want.x + col * (size.width + 50), y: want.y + row * (size.height + 30), ...size };
      if (taken.some((t) => !skip(t) && overlaps(cand, t))) continue;
      const cost = col * 2 + Math.abs(row) * 1.5 + (cand.y < 20 ? 3 : 0);
      if (!best || cost < best.cost) best = { x: cand.x, y: cand.y, cost };
    }
  }
  return best ? { x: best.x, y: best.y } : want;
}

// ------------------------------------------------------------ node editing

function writeFields(doc: Document, el: Element, fields: EditableField[]) {
  const ext = getOrCreateExtensionElements(el);
  removeChildren(el, ['field']);
  removeChildren(ext, ['field']);
  for (const f of fields) {
    if (!f.name.trim() || f.value === '') continue;
    ext.appendChild(buildFieldEl(doc, f));
  }
  dropEmptyExtensionElements(el);
}

function buildFieldEl(doc: Document, f: EditableField): Element {
  const fe = flowableEl(doc, 'field');
  fe.setAttribute('name', f.name.trim());
  const v = flowableEl(doc, f.kind === 'expression' ? 'expression' : 'string');
  setText(doc, v, f.value);
  fe.appendChild(v);
  return fe;
}

function writeListeners(doc: Document, el: Element, listeners: FlowableListener[]) {
  const ext = getOrCreateExtensionElements(el);
  removeChildren(ext, ['executionListener', 'taskListener']);
  for (const l of listeners) {
    const le = flowableEl(doc, l.kind);
    le.setAttribute('event', l.event || 'start');
    if (l.implementationType === 'script') {
      le.setAttribute('type', 'script'); // Flowable requires type="script" next to the <script> child
      const s = flowableEl(doc, 'script');
      s.setAttribute('scriptFormat', l.scriptFormat || 'javascript');
      setText(doc, s, l.scriptCode || '');
      le.appendChild(s);
    } else if (l.implementation) {
      const attr = l.implementationType; // class | expression | delegateExpression
      le.setAttribute(attr, l.implementation);
    }
    for (const f of l.fields || []) {
      if (f.stringValue || f.expression) {
        le.appendChild(
          buildFieldEl(doc, {
            name: f.name,
            kind: f.expression ? 'expression' : 'string',
            value: (f.expression ?? f.stringValue) as string,
          })
        );
      }
    }
    ext.appendChild(le);
  }
  dropEmptyExtensionElements(el);
}

function writeInOut(doc: Document, el: Element, tag: 'in' | 'out', params: CallActivityParameter[]) {
  const ext = getOrCreateExtensionElements(el);
  removeChildren(ext, [tag]);
  for (const p of params) {
    if (!p.target.trim()) continue;
    const pe = flowableEl(doc, tag);
    if (p.sourceExpression) pe.setAttribute('sourceExpression', p.sourceExpression);
    else if (p.source) pe.setAttribute('source', p.source);
    pe.setAttribute('target', p.target);
    ext.appendChild(pe);
  }
  dropEmptyExtensionElements(el);
}

function writeFormProperties(doc: Document, el: Element, props: FlowableFormProperty[]) {
  const ext = getOrCreateExtensionElements(el);
  removeChildren(ext, ['formProperty']);
  for (const p of props) {
    if (!p.id.trim()) continue;
    const fe = flowableEl(doc, 'formProperty');
    fe.setAttribute('id', p.id.trim());
    if (p.name) fe.setAttribute('name', p.name);
    if (p.type) fe.setAttribute('type', p.type);
    if (p.required) fe.setAttribute('required', 'true');
    if (p.readable === false) fe.setAttribute('readable', 'false');
    if (p.writable === false) fe.setAttribute('writable', 'false');
    if (p.variable) fe.setAttribute('variable', p.variable);
    if (p.expression) fe.setAttribute('expression', p.expression);
    if (p.defaultExpression) fe.setAttribute('default', p.defaultExpression);
    ext.appendChild(fe);
  }
  dropEmptyExtensionElements(el);
}

function writeEventDefinition(doc: Document, el: Element, def: EventDefinitionChange | null) {
  removeChildren(el, [
    'timerEventDefinition',
    'errorEventDefinition',
    'messageEventDefinition',
    'signalEventDefinition',
    'escalationEventDefinition',
    'compensateEventDefinition',
    'terminateEventDefinition',
    'conditionalEventDefinition',
    'cancelEventDefinition',
  ]);
  if (!def) return;
  const de = bpmnEl(el, `${def.type}EventDefinition`);
  const p = def.props;
  const text = (name: string, v?: string) => {
    if (!v) return;
    const c = bpmnEl(el, name);
    setText(doc, c, v);
    de.appendChild(c);
  };
  const attr = (name: string, v?: string) => {
    if (v) de.setAttribute(name, v);
  };
  switch (def.type) {
    case 'timer':
      text('timeDate', p.timeDate);
      text('timeDuration', p.timeDuration);
      text('timeCycle', p.timeCycle);
      break;
    case 'error':
      attr('errorRef', p.errorRef);
      if (p.errorVariableName) setAttrKey(de, 'flowable:errorVariableName', p.errorVariableName);
      break;
    case 'message':
      attr('messageRef', p.messageRef);
      if (p.messageRef) ensureTopLevel(doc, 'message', p.messageRef);
      break;
    case 'signal':
      attr('signalRef', p.signalRef);
      if (p.signalRef) ensureTopLevel(doc, 'signal', p.signalRef);
      break;
    case 'escalation':
      attr('escalationRef', p.escalationRef);
      if (p.escalationRef) ensureTopLevel(doc, 'escalation', p.escalationRef);
      break;
    case 'conditional':
      text('condition', p.condition || '${true}');
      break;
    case 'compensate':
      attr('activityRef', p.activityRef);
      break;
  }
  el.appendChild(de);
}

function writeMultiInstance(doc: Document, el: Element, mi: BpmnMultiInstance | null) {
  removeChildren(el, ['multiInstanceLoopCharacteristics']);
  if (!mi) return;
  const me = bpmnEl(el, 'multiInstanceLoopCharacteristics');
  me.setAttribute('isSequential', String(mi.sequential));
  setAttrKey(me, 'flowable:collection', mi.collection || null);
  setAttrKey(me, 'flowable:elementVariable', mi.elementVariable || null);
  if (mi.loopCardinality) {
    const c = bpmnEl(el, 'loopCardinality');
    setText(doc, c, mi.loopCardinality);
    me.appendChild(c);
  }
  if (mi.completionCondition) {
    const c = bpmnEl(el, 'completionCondition');
    setText(doc, c, mi.completionCondition);
    me.appendChild(c);
  }
  insertAfterHeader(el, me);
}

function applyChangesToElement(doc: Document, el: Element, ch: NodeChanges) {
  const local = getLocalName(el);

  if (ch.name !== undefined) setAttrKey(el, 'name', ch.name);

  if (ch.documentation !== undefined) {
    if (local === 'textAnnotation') {
      let t = getDirectChildrenByLocalName(el, 'text')[0];
      if (!t) {
        t = bpmnEl(el, 'text');
        el.appendChild(t);
      }
      t.textContent = ch.documentation;
    } else {
      removeChildren(el, ['documentation']);
      if (ch.documentation.trim()) {
        const d = bpmnEl(el, 'documentation');
        d.textContent = ch.documentation;
        el.insertBefore(d, el.firstChild);
      }
    }
  }

  if (ch.attrs) for (const [k, v] of Object.entries(ch.attrs)) setAttrKey(el, k, v);

  if (ch.script !== undefined) {
    let s = getDirectChildrenByLocalName(el, 'script')[0];
    if (!s) {
      s = bpmnEl(el, 'script');
      el.appendChild(s);
    }
    setText(doc, s, ch.script);
  }
  if (ch.fields) writeFields(doc, el, ch.fields);
  if (ch.listeners) writeListeners(doc, el, ch.listeners);
  if (ch.inParameters) writeInOut(doc, el, 'in', ch.inParameters);
  if (ch.outParameters) writeInOut(doc, el, 'out', ch.outParameters);
  if (ch.formProperties) writeFormProperties(doc, el, ch.formProperties);
  if (ch.eventDefinition !== undefined) writeEventDefinition(doc, el, ch.eventDefinition);
  if (ch.multiInstance !== undefined) writeMultiInstance(doc, el, ch.multiInstance);
}

/** Apply any combination of property changes to one BPMN node. */
export function applyNodeChanges(xml: string, nodeId: string, changes: NodeChanges): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const el = findById(doc, nodeId);
  if (!el) return xml;
  applyChangesToElement(doc, el, changes);
  return serialize(doc);
}

export function updateSequenceFlow(xml: string, flowId: string, ch: FlowChanges): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const flow = findById(doc, flowId);
  if (!flow) return xml;
  if (ch.name !== undefined) setAttrKey(flow, 'name', ch.name);
  if (ch.skipExpression !== undefined) setAttrKey(flow, 'flowable:skipExpression', ch.skipExpression);
  if (ch.conditionExpression !== undefined) {
    removeChildren(flow, ['conditionExpression']);
    if (ch.conditionExpression.trim()) {
      const c = bpmnEl(flow, 'conditionExpression');
      const xsi = 'http://www.w3.org/2001/XMLSchema-instance';
      c.setAttributeNS(xsi, 'xsi:type', 'tFormalExpression');
      setText(doc, c, ch.conditionExpression.trim());
      flow.appendChild(c);
    }
  }
  if (ch.listeners) writeListeners(doc, flow, ch.listeners);
  if (ch.isDefault !== undefined) {
    const src = findById(doc, flow.getAttribute('sourceRef') || '');
    if (src) {
      if (ch.isDefault) src.setAttribute('default', flowId);
      else if (src.getAttribute('default') === flowId) src.removeAttribute('default');
    }
  }
  return serialize(doc);
}

// ----------------------------------------------------------- add / delete

function defaultSize(entry: CatalogEntry): { width: number; height: number } {
  switch (entry.element) {
    case 'startEvent':
    case 'endEvent':
    case 'intermediateCatchEvent':
    case 'intermediateThrowEvent':
    case 'boundaryEvent':
      return { width: 36, height: 36 };
    case 'exclusiveGateway':
    case 'parallelGateway':
    case 'inclusiveGateway':
    case 'eventBasedGateway':
    case 'complexGateway':
      return { width: 50, height: 50 };
    case 'subProcess':
    case 'adHocSubProcess':
    case 'transaction':
      return { width: 320, height: 180 };
    case 'textAnnotation':
      return { width: 160, height: 50 };
    default:
      return { width: 100, height: 80 };
  }
}

const SNIPPET_ELEMENTS = new Set([
  'startEvent',
  'endEvent',
  'intermediateCatchEvent',
  'intermediateThrowEvent',
  'userTask',
  'serviceTask',
  'scriptTask',
  'businessRuleTask',
  'sendTask',
  'receiveTask',
  'manualTask',
  'task',
  'callActivity',
  'exclusiveGateway',
  'parallelGateway',
  'inclusiveGateway',
  'eventBasedGateway',
  'complexGateway',
  'textAnnotation',
]);

/** Serialize one reusable node (single element, no container/boundary children) as a snippet. */
export function createNodeSnippet(xml: string, nodeId: string, name: string): NodeSnippet | { error: string } {
  const doc = parseDoc(xml);
  if (!doc) return { error: 'Current XML is invalid' };
  const el = findById(doc, nodeId);
  if (!el) return { error: `No node "${nodeId}"` };
  const element = getLocalName(el);
  if (!SNIPPET_ELEMENTS.has(element)) {
    return { error: 'Save a task, event (except boundary), gateway or annotation as a snippet.' };
  }
  const shape = shapeEl(doc, nodeId);
  const bounds = readShapeBounds(doc).get(nodeId);
  const fallback = defaultSize({
    id: element,
    element: element as any,
    label: element,
    group: 'Tasks',
    defaultName: element,
    description: '',
  });
  return {
    name: name.trim() || el.getAttribute('name') || element,
    element,
    xml: serializeNode(el),
    width: bounds?.width ?? fallback.width,
    height: bounds?.height ?? fallback.height,
  };
}

function serializeNode(el: Element): string {
  const serializer = new XMLSerializer();
  return serializer.serializeToString(el);
}

/** Insert a saved single-node snippet at a diagram position. */
export function insertNodeSnippet(
  xml: string,
  snippet: NodeSnippet,
  position: { x: number; y: number },
  parentId?: string | null,
  processId?: string | null
): { xml: string; id: string } | { error: string } {
  const doc = parseDoc(xml);
  if (!doc) return { error: 'Current XML is invalid' };
  const process = getProcess(doc, processId);
  if (!process) return { error: 'No <process> element found' };

  const temp = new DOMParser().parseFromString(snippet.xml, 'application/xml');
  if (temp.getElementsByTagName('parsererror').length) return { error: 'Invalid snippet XML' };
  const imported = doc.importNode(temp.documentElement, true) as Element;

  const used = new Set(allElements(doc).map((e) => e.getAttribute('id')).filter(Boolean) as string[]);
  const makeId = (base: string) => {
    let n = 1;
    while (used.has(`${base}_${n}`)) n++;
    const id = `${base}_${n}`;
    used.add(id);
    return id;
  };
  const elements = [imported, ...Array.from(imported.getElementsByTagName('*'))];
  const idMap = new Map<string, string>();
  for (const el of elements) {
    const old = el.getAttribute('id');
    if (!old) continue;
    const newId = makeId(old.replace(/[^A-Za-z0-9_]/g, '_'));
    idMap.set(old, newId);
    el.setAttribute('id', newId);
  }
  for (const el of elements) {
    for (const attr of ['attachedToRef', 'sourceRef', 'targetRef', 'default']) {
      const value = el.getAttribute(attr);
      if (value && idMap.has(value)) el.setAttribute(attr, idMap.get(value)!);
    }
  }

  const container =
    (parentId && findById(doc, parentId)) || process;
  container.appendChild(imported);
  const newId = imported.getAttribute('id')!;
  const extra: Record<string, string> = {};
  if (['exclusiveGateway', 'inclusiveGateway', 'eventBasedGateway'].includes(getLocalName(imported))) {
    extra.isMarkerVisible = 'true';
  }
  addShapeDi(doc, newId, { x: position.x, y: position.y, width: snippet.width, height: snippet.height }, extra);
  return { xml: serialize(doc), id: newId };
}

export interface AddNodeOptions {
  name?: string;
  /** Existing node to connect from (sequence flow, or association for annotations). */
  connectFromId?: string | null;
  /** Position the node after this one without creating a flow. */
  layoutAfterId?: string | null;
  /** Container (process if omitted) the node is created in. */
  parentId?: string | null;
  /** Host activity for boundary events. */
  hostId?: string | null;
  /** Active <process> id when one XML file contains several process definitions. */
  processId?: string | null;
  /** Explicit diagram position (used by drag-and-drop from the palette). */
  position?: { x: number; y: number } | null;
  /** Extra property overrides applied after the catalog defaults (e.g. from an AI assistant). */
  changes?: NodeChanges;
}

export function addNodeToXml(
  xml: string,
  entry: CatalogEntry,
  opts: AddNodeOptions = {}
): { xml: string; id: string } | { error: string } {
  // Adding the first activity after the start event replaces the new-project placeholder.
  const placeholder = opts.connectFromId ? findPlaceholderFlow(xml) : null;
  const baseXml =
    placeholder &&
    opts.connectFromId === placeholder.startId &&
    entry.element !== 'textAnnotation' &&
    !entry.needsHost
      ? deleteElementFromXml(xml, placeholder.flowId)
      : xml;

  const doc = parseDoc(baseXml);
  if (!doc) return { error: 'Current XML is invalid' };
  const process = getProcess(doc, opts.processId);
  if (!process) return { error: 'No <process> element found' };

  if (entry.needsHost && (!opts.hostId || !findById(doc, opts.hostId))) {
    return { error: 'Boundary events must be attached to a task or sub-process. Select one first.' };
  }

  let container: Element = process;
  if (opts.parentId && !entry.needsHost) {
    const p = findById(doc, opts.parentId);
    if (p && ['subProcess', 'adHocSubProcess', 'transaction'].includes(getLocalName(p))) container = p;
  }

  const id = uniqueId(doc, entry.element);
  const el = bpmnEl(process, entry.element);
  el.setAttribute('id', id);
  const name = opts.name ?? entry.defaultName;
  if (entry.element === 'textAnnotation') {
    const t = bpmnEl(process, 'text');
    t.textContent = name;
    el.appendChild(t);
  } else if (name) {
    el.setAttribute('name', name);
  }
  if (entry.needsHost && opts.hostId) el.setAttribute('attachedToRef', opts.hostId);

  // Catalog defaults, then caller overrides
  applyChangesToElement(doc, el, {
    attrs: entry.attrs,
    script: entry.script,
    fields: entry.fields,
    eventDefinition: entry.eventDefinition
      ? { type: entry.eventDefinition.type, props: entry.eventDefinition.props ?? {} }
      : undefined,
    multiInstance: entry.multiInstance,
  });
  if (opts.changes) applyChangesToElement(doc, el, opts.changes);

  // Insert before any DI / after existing flow elements: append to container
  container.appendChild(el);

  // ---- layout ----
  const shapes = readShapeBounds(doc);
  const size = defaultSize(entry);
  const taken = Array.from(shapes.values());
  let pos = { x: 120, y: 120 };
  const anchorId = opts.connectFromId || opts.layoutAfterId;
  const from = anchorId ? shapes.get(anchorId) : undefined;
  const host = opts.hostId ? shapes.get(opts.hostId) : undefined;
  const parentB = container !== process ? shapes.get(container.getAttribute('id') || '') : undefined;

  if (entry.needsHost && host) {
    pos = { x: host.x + host.width / 2 - size.width / 2, y: host.y + host.height - size.height / 2 };
  } else if (from) {
    pos = findFreeSpot(taken, { x: from.x + from.width + 70, y: from.y + from.height / 2 - size.height / 2 }, size);
  } else if (parentB) {
    pos = findFreeSpot(
      taken,
      { x: parentB.x + 24, y: parentB.y + 50 },
      size,
      (b) => b === parentB
    );
  } else if (taken.length) {
    const right = Math.max(...taken.map((b) => b.x + b.width));
    const midY = taken.reduce((s, b) => s + b.y + b.height / 2, 0) / taken.length;
    pos = findFreeSpot(taken, { x: right + 70, y: midY - size.height / 2 }, size);
  }

  if (opts.position) {
    pos = { x: Math.round(opts.position.x), y: Math.round(opts.position.y) };
  }

  const extra: Record<string, string> = {};
  if (['exclusiveGateway', 'inclusiveGateway', 'eventBasedGateway'].includes(entry.element)) extra.isMarkerVisible = 'true';
  if (['subProcess', 'adHocSubProcess', 'transaction'].includes(entry.element)) extra.isExpanded = 'true';
  const bounds = { ...pos, ...size };
  addShapeDi(doc, id, bounds, extra);
  shapes.set(id, bounds);

  if (opts.connectFromId && !entry.needsHost && findById(doc, opts.connectFromId)) {
    connectInDoc(doc, opts.connectFromId, id, shapes, entry.element === 'textAnnotation');
  }

  return { xml: serialize(doc), id };
}

function connectInDoc(
  doc: Document,
  sourceId: string,
  targetId: string,
  shapes: Map<string, BpmnBounds>,
  asAssociation = false
): string {
  const src = findById(doc, sourceId);
  const container = src?.parentElement ?? getProcess(doc);
  if (!src || !container) return '';
  const ref = getProcess(doc) ?? container;
  const flowId = uniqueId(doc, asAssociation ? 'association' : 'flow');
  const fe = bpmnEl(ref, asAssociation ? 'association' : 'sequenceFlow');
  fe.setAttribute('id', flowId);
  fe.setAttribute('sourceRef', sourceId);
  fe.setAttribute('targetRef', targetId);
  if (asAssociation) fe.setAttribute('associationDirection', 'None');
  container.appendChild(fe);
  addEdgeDi(doc, flowId, shapes.get(sourceId), shapes.get(targetId));
  return flowId;
}

export function addSequenceFlow(
  xml: string,
  sourceId: string,
  targetId: string
): { xml: string; id: string } | { error: string } {
  const doc = parseDoc(xml);
  if (!doc) return { error: 'Current XML is invalid' };
  if (sourceId === targetId) return { error: 'Source and target must differ' };
  if (!findById(doc, sourceId) || !findById(doc, targetId)) return { error: 'Source or target not found' };
  const id = connectInDoc(doc, sourceId, targetId, readShapeBounds(doc));
  return { xml: serialize(doc), id };
}

/** Reconnect one end of a sequence flow to another node and rebuild its DI route. */
export function reconnectSequenceFlow(
  xml: string,
  flowId: string,
  endpoint: 'source' | 'target',
  nodeId: string
): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const flow = findById(doc, flowId);
  const node = findById(doc, nodeId);
  if (!flow || !node) return xml;
  const attr = endpoint === 'source' ? 'sourceRef' : 'targetRef';
  if (flow.getAttribute(attr) === nodeId) return xml;
  flow.setAttribute(attr, nodeId);
  const shapes = readShapeBounds(doc);
  const source = shapes.get(flow.getAttribute('sourceRef') || '');
  const target = shapes.get(flow.getAttribute('targetRef') || '');
  if (source && target) {
    writeEdgeWaypoints(doc, flowId, computeOrthogonalWaypoints(source, target));
  }
  return serialize(doc);
}

export function deleteElementFromXml(xml: string, elementId: string): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const root = findById(doc, elementId);
  if (!root) return xml;

  const removed = new Set<string>();
  const addTree = (el: Element) => {
    const id = el.getAttribute('id');
    if (id) removed.add(id);
    for (const d of Array.from(el.getElementsByTagName('*'))) {
      const did = d.getAttribute('id');
      if (did) removed.add(did);
    }
  };
  addTree(root);

  // Fixpoint: flows / associations touching removed nodes, boundary events on removed hosts
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of allElements(doc)) {
      const ln = getLocalName(e);
      const id = e.getAttribute('id');
      if (!id || removed.has(id) || ln.startsWith('BPMN')) continue;
      const hit =
        ((ln === 'sequenceFlow' || ln === 'association') &&
          (removed.has(e.getAttribute('sourceRef') || '') || removed.has(e.getAttribute('targetRef') || ''))) ||
        (ln === 'boundaryEvent' && removed.has(e.getAttribute('attachedToRef') || ''));
      if (hit) {
        addTree(e);
        changed = true;
      }
    }
  }

  const toRemove: Element[] = [];
  for (const e of allElements(doc)) {
    const ln = getLocalName(e);
    const id = e.getAttribute('id');
    if (ln === 'BPMNShape' || ln === 'BPMNEdge') {
      if (removed.has(e.getAttribute('bpmnElement') || '')) toRemove.push(e);
    } else if (id && removed.has(id)) {
      toRemove.push(e);
    } else if (e.getAttribute('default') && removed.has(e.getAttribute('default')!)) {
      e.removeAttribute('default');
    }
  }
  for (const e of toRemove) e.parentNode?.removeChild(e);
  return serialize(doc);
}

/** Minimal runnable process: start -> end, with a diagram. */
export function createBlankProcessXml(key = 'myProcess', name = 'My process'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:flowable="${FLOWABLE_NS}"
             xmlns:bpmndi="${BPMNDI_NS}"
             xmlns:omgdc="${DC_NS}"
             xmlns:omgdi="${DI_NS}"
             targetNamespace="http://flowable.org/samples">
  <process id="${key}" name="${name}" isExecutable="true">
    <startEvent id="start" name="Start"/>
    <sequenceFlow id="flow_1" sourceRef="start" targetRef="end"/>
    <endEvent id="end" name="End"/>
  </process>
  <bpmndi:BPMNDiagram id="diagram_1">
    <bpmndi:BPMNPlane id="plane_1" bpmnElement="${key}">
      <bpmndi:BPMNShape id="shape_start" bpmnElement="start"><omgdc:Bounds x="100" y="182" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_end" bpmnElement="end"><omgdc:Bounds x="260" y="182" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="edge_flow_1" bpmnElement="flow_1"><omgdi:waypoint x="136" y="200"/><omgdi:waypoint x="260" y="200"/></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</definitions>
`;
}

/** Edit process-level attributes (id / name / executable / documentation). */
export function updateProcessMeta(
  xml: string,
  meta: { id?: string; name?: string; isExecutable?: boolean },
  processId?: string | null
): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const p = getProcess(doc, processId);
  if (!p) return xml;
  const oldId = p.getAttribute('id');
  if (meta.id && meta.id !== oldId) {
    p.setAttribute('id', meta.id);
    const plane = allElements(doc).find(
      (e) => getLocalName(e) === 'BPMNPlane' && e.getAttribute('bpmnElement') === oldId
    );
    if (plane) plane.setAttribute('bpmnElement', meta.id);
  }
  if (meta.name !== undefined) setAttrKey(p, 'name', meta.name);
  if (meta.isExecutable !== undefined) p.setAttribute('isExecutable', String(meta.isExecutable));
  return serialize(doc);
}

// ------------------------------------------------------------ geometry edit

function descendantIds(el: Element): string[] {
  return Array.from(el.getElementsByTagName('*'))
    .map((d) => d.getAttribute('id'))
    .filter(Boolean) as string[];
}

/** Ids that must travel with `id`: itself, nested elements and boundary events on moved hosts. */
function movedSet(doc: Document, id: string): Set<string> {
  const moved = new Set<string>([id]);
  const root = findById(doc, id);
  if (root) descendantIds(root).forEach((d) => moved.add(d));
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of allElements(doc)) {
      if (getLocalName(e) !== 'boundaryEvent') continue;
      const bid = e.getAttribute('id');
      if (bid && !moved.has(bid) && moved.has(e.getAttribute('attachedToRef') || '')) {
        moved.add(bid);
        changed = true;
      }
    }
  }
  return moved;
}

function shapeEl(doc: Document, id: string): Element | null {
  return allElements(doc).find((e) => getLocalName(e) === 'BPMNShape' && e.getAttribute('bpmnElement') === id) ?? null;
}

function writeBounds(shape: Element, b: BpmnBounds) {
  const be = getDirectChildrenByLocalName(shape, 'Bounds')[0];
  if (!be) return;
  be.setAttribute('x', String(Math.round(b.x)));
  be.setAttribute('y', String(Math.round(b.y)));
  be.setAttribute('width', String(Math.round(b.width)));
  be.setAttribute('height', String(Math.round(b.height)));
}

/** Re-route (or shift) every edge touching a moved/resized element. */
function rerouteEdges(doc: Document, moved: Set<string>, dx: number, dy: number) {
  const shapes = readShapeBounds(doc);
  const di = nsPrefix(doc, DI_NS, 'omgdi');
  for (const edge of allElements(doc)) {
    if (getLocalName(edge) !== 'BPMNEdge') continue;
    const flow = findById(doc, edge.getAttribute('bpmnElement') || '');
    if (!flow) continue;
    const s = flow.getAttribute('sourceRef') || '';
    const t = flow.getAttribute('targetRef') || '';
    if (!moved.has(s) && !moved.has(t)) continue;
    const wps = getDirectChildrenByLocalName(edge, 'waypoint');
    if (moved.has(s) && moved.has(t) && (dx || dy)) {
      for (const w of wps) {
        w.setAttribute('x', String(Math.round(parseFloat(w.getAttribute('x') || '0') + dx)));
        w.setAttribute('y', String(Math.round(parseFloat(w.getAttribute('y') || '0') + dy)));
      }
      continue;
    }
    const sb = shapes.get(s);
    const tb = shapes.get(t);
    if (!sb || !tb) continue;
    wps.forEach((w) => edge.removeChild(w));
    for (const p of computeOrthogonalWaypoints(sb, tb)) {
      const w = doc.createElementNS(DI_NS, `${di}:waypoint`);
      w.setAttribute('x', String(Math.round(p.x)));
      w.setAttribute('y', String(Math.round(p.y)));
      edge.appendChild(w);
    }
  }
}

/** Move several nodes by the same delta in one mutation (multi-selection drag). */
export function moveNodesInXml(xml: string, ids: string[], dx: number, dy: number): string {
  if (!ids.length || (!dx && !dy)) return xml;
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const moved = new Set<string>();
  for (const id of ids) {
    const set = movedSet(doc, id);
    set.forEach((mid) => moved.add(mid));
  }
  if (!moved.size) return xml;
  const shapes = readShapeBounds(doc);
  for (const mid of moved) {
    const b = shapes.get(mid);
    const shape = shapeEl(doc, mid);
    if (!b || !shape) continue;
    writeBounds(shape, { ...b, x: b.x + dx, y: b.y + dy });
  }
  rerouteEdges(doc, moved, dx, dy);
  return serialize(doc);
}

/**
 * Set position / size of a node. Nested elements and attached boundary events follow a move;
 * connected sequence flows are re-routed. `fallback` is used when the node has no BPMNShape yet.
 */
export function setNodeBoundsInXml(xml: string, id: string, b: BpmnBounds, fallback?: BpmnBounds): string {
  const doc = parseDoc(xml);
  if (!doc || !findById(doc, id)) return xml;
  let shape = shapeEl(doc, id);
  if (!shape) {
    if (!fallback || !getPlane(doc)) return xml;
    addShapeDi(doc, id, fallback);
    shape = shapeEl(doc, id);
    if (!shape) return xml;
  }
  const old = readShapeBounds(doc).get(id)!;
  const dx = b.x - old.x;
  const dy = b.y - old.y;
  const moved = movedSet(doc, id);

  if (dx || dy) {
    for (const mid of moved) {
      if (mid === id) continue;
      const sh = shapeEl(doc, mid);
      const cur = readShapeBounds(doc).get(mid);
      if (sh && cur) writeBounds(sh, { ...cur, x: cur.x + dx, y: cur.y + dy });
    }
  }
  writeBounds(shape, b);
  // For pure moves of a group keep inner edges rigid; a resize re-routes the node's own edges.
  const sizeChanged = b.width !== old.width || b.height !== old.height;
  rerouteEdges(doc, moved, dx, dy);
  if (sizeChanged) rerouteEdges(doc, new Set([id]), 0, 0);
  return serialize(doc);
}
