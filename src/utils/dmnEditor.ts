/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { DmnDecisionTable } from '../types/bpmn';
import { getDirectChildrenByLocalName, getLocalName } from './bpmnParser';

const DMN_NS = 'https://www.omg.org/spec/DMN/20191111/MODEL/';
const DMNDI_NS = 'https://www.omg.org/spec/DMN/20191111/DMNDI/';
const DC_NS = 'http://www.omg.org/spec/DD/20100524/DC';
const DI_NS = 'http://www.omg.org/spec/DD/20100524/DI';

function parseDoc(xml: string): Document | null {
  const doc = new DOMParser().parseFromString(xml.trim(), 'application/xml');
  return doc.getElementsByTagName('parsererror').length > 0 ? null : doc;
}

function serialize(doc: Document): string {
  return new XMLSerializer().serializeToString(doc);
}

function dmnEl(ref: Element, name: string): Element {
  return ref.ownerDocument.createElementNS(ref.namespaceURI || DMN_NS, ref.prefix ? `${ref.prefix}:${name}` : name);
}

function setText(doc: Document, el: Element, content: string) {
  while (el.firstChild) el.removeChild(el.firstChild);
  if (/[<>&]|\$\{|\n/.test(content)) el.appendChild(doc.createCDATASection(content));
  else el.textContent = content;
}

function allIds(doc: Document): Set<string> {
  const ids = new Set<string>();
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    const id = el.getAttribute('id');
    if (id) ids.add(id);
  }
  return ids;
}

function uniqueId(doc: Document, base: string, used: Set<string>): string {
  let n = 1;
  while (used.has(`${base}_${n}`)) n++;
  const id = `${base}_${n}`;
  used.add(id);
  return id;
}

function blankDecisionXml(key: string, name: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="${DMN_NS}"
             xmlns:dmndi="${DMNDI_NS}"
             xmlns:dc="${DC_NS}"
             xmlns:di="${DI_NS}"
             id="Definitions_1"
             name="${name.replace(/"/g, '&quot;')}"
             namespace="http://flowable.org/dmn">
  <decision id="${key.replace(/"/g, '&quot;')}" name="${name.replace(/"/g, '&quot;')}">
    <decisionTable id="${key}_table" hitPolicy="UNIQUE">
      <input id="input_1" label="Input">
        <inputExpression id="inputExpression_1" typeRef="string">
          <text>input</text>
        </inputExpression>
      </input>
      <output id="output_1" name="result" label="Result" typeRef="string" />
    </decisionTable>
  </decision>
</definitions>
`;
}

/** Create a DMN file with one decision table (used by the UI and MCP). */
export function createBlankDmnXml(key = 'decision', name = 'Decision'): string {
  return blankDecisionXml(key, name);
}

/** Replace the editable parts of one decision table while preserving the rest of the DMN file. */
export function updateDmnDecisionTable(xml: string, decisionId: string, table: DmnDecisionTable): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const decision = Array.from(doc.getElementsByTagName('*')).find(
    (el) => getLocalName(el) === 'decision' && el.getAttribute('id') === decisionId
  );
  if (!decision) return xml;

  let tableEl = getDirectChildrenByLocalName(decision, 'decisionTable')[0];
  if (!tableEl) {
    tableEl = dmnEl(decision, 'decisionTable');
    tableEl.setAttribute('id', `${decisionId}_table`);
    decision.appendChild(tableEl);
  }
  tableEl.setAttribute('hitPolicy', table.hitPolicy || 'UNIQUE');

  const preserved = Array.from(tableEl.children).filter(
    (c) => !['input', 'output', 'rule'].includes(getLocalName(c))
  );
  while (tableEl.firstChild) tableEl.removeChild(tableEl.firstChild);

  const used = allIds(doc);
  const ensureId = (id: string | undefined, base: string) => {
    if (id && !used.has(id)) {
      used.add(id);
      return id;
    }
    return uniqueId(doc, base, used);
  };

  for (const [i, input] of table.inputs.entries()) {
    const inputEl = dmnEl(tableEl, 'input');
    inputEl.setAttribute('id', ensureId(input.id, `input_${i + 1}`));
    if (input.label) inputEl.setAttribute('label', input.label);
    const expr = dmnEl(inputEl, 'inputExpression');
    expr.setAttribute('id', ensureId(undefined, `inputExpression_${i + 1}`));
    if (input.typeRef) expr.setAttribute('typeRef', input.typeRef);
    const text = dmnEl(expr, 'text');
    setText(doc, text, input.expression);
    expr.appendChild(text);
    inputEl.appendChild(expr);
    tableEl.appendChild(inputEl);
  }

  for (const [i, output] of table.outputs.entries()) {
    const outputEl = dmnEl(tableEl, 'output');
    outputEl.setAttribute('id', ensureId(output.id, `output_${i + 1}`));
    outputEl.setAttribute('name', output.name || `output${i + 1}`);
    if (output.label) outputEl.setAttribute('label', output.label);
    if (output.typeRef) outputEl.setAttribute('typeRef', output.typeRef);
    tableEl.appendChild(outputEl);
  }

  for (const c of preserved) tableEl.appendChild(c);

  for (const [i, rule] of table.rules.entries()) {
    const ruleEl = dmnEl(tableEl, 'rule');
    ruleEl.setAttribute('id', ensureId(rule.id, `rule_${i + 1}`));
    if (rule.description?.trim()) {
      const d = dmnEl(ruleEl, 'description');
      setText(doc, d, rule.description.trim());
      ruleEl.appendChild(d);
    }
    for (let j = 0; j < table.inputs.length; j++) {
      const entry = dmnEl(ruleEl, 'inputEntry');
      entry.setAttribute('id', ensureId(undefined, `inputEntry_${i + 1}_${j + 1}`));
      const text = dmnEl(entry, 'text');
      setText(doc, text, rule.inputEntries[j] ?? '');
      entry.appendChild(text);
      ruleEl.appendChild(entry);
    }
    for (let j = 0; j < table.outputs.length; j++) {
      const entry = dmnEl(ruleEl, 'outputEntry');
      entry.setAttribute('id', ensureId(undefined, `outputEntry_${i + 1}_${j + 1}`));
      const text = dmnEl(entry, 'text');
      setText(doc, text, rule.outputEntries[j] ?? '');
      entry.appendChild(text);
      ruleEl.appendChild(entry);
    }
    tableEl.appendChild(ruleEl);
  }

  return serialize(doc);
}

/** Rename a decision / change its key in one DMN file. */
export function updateDmnDecisionMeta(
  xml: string,
  decisionId: string,
  meta: { id?: string; name?: string }
): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const decision = Array.from(doc.getElementsByTagName('*')).find(
    (el) => getLocalName(el) === 'decision' && el.getAttribute('id') === decisionId
  );
  if (!decision) return xml;
  if (meta.id && meta.id !== decisionId) decision.setAttribute('id', meta.id);
  if (meta.name !== undefined) decision.setAttribute('name', meta.name);
  return serialize(doc);
}

/** Add a new decision (with an empty table) to an existing DMN file. */
export function addDmnDecision(xml: string, id: string, name: string): string {
  const doc = parseDoc(xml);
  if (!doc) return xml;
  const root = doc.documentElement;
  if (getLocalName(root) !== 'definitions') return xml;
  const decision = doc.createElementNS(root.namespaceURI || DMN_NS, root.prefix ? `${root.prefix}:decision` : 'decision');
  decision.setAttribute('id', id);
  decision.setAttribute('name', name);
  const table = dmnEl(decision, 'decisionTable');
  table.setAttribute('id', `${id}_table`);
  table.setAttribute('hitPolicy', 'UNIQUE');
  decision.appendChild(table);
  root.appendChild(decision);
  return serialize(doc);
}
