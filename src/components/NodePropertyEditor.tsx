/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  BpmnNode,
  BpmnSequenceFlow,
  BpmnBounds,
  CallActivityParameter,
  FlowableFormProperty,
  FlowableListener,
  ParsedBpmnDiagram,
} from '../types/bpmn';
import { EditableField, EventDefinitionKind } from '../data/flowableNodeCatalog';
import { FlowChanges, NodeChanges } from '../utils/bpmnEditor';
import type { ProjectProcessTarget } from '../utils/projectFiles';
import type { ProjectDecisionTarget } from '../types/bpmn';
import { FormDesignerDialog } from './FormDesignerDialog';
import { ACTIVITY_COMMON, AttrSpec, TYPE_SPECS } from '../data/attributeSpecs';

// ---------------------------------------------------------------- spec

const ACTIVITY_TYPES = new Set([
  'userTask', 'serviceTask', 'scriptTask', 'businessRuleTask', 'sendTask', 'receiveTask',
  'manualTask', 'task', 'callActivity', 'subProcess', 'adHocSubProcess', 'transaction',
]);
const EVENT_TYPES = new Set(['startEvent', 'endEvent', 'intermediateCatchEvent', 'intermediateThrowEvent', 'boundaryEvent']);
const FIELD_TYPES = new Set(['serviceTask', 'sendTask', 'businessRuleTask', 'userTask']);
const FIELD_NAME_SUGGESTIONS: Record<string, string[]> = {
  http: ['requestMethod', 'requestUrl', 'requestHeaders', 'requestBody', 'requestTimeout', 'disallowRedirects', 'failStatusCodes', 'handleStatusCodes', 'ignoreException', 'saveRequestVariables', 'saveResponseParameters', 'resultVariablePrefix', 'saveResponseVariableAsJson'],
  mail: ['to', 'from', 'subject', 'cc', 'bcc', 'text', 'html', 'htmlVar', 'textVar', 'charset', 'ignoreException', 'exceptionVariableName'],
  shell: ['command', 'arg1', 'arg2', 'arg3', 'arg4', 'arg5', 'wait', 'redirectError', 'cleanEnv', 'outputVariable', 'errorCodeVariable', 'directory'],
  dmn: ['decisionTableReferenceKey', 'decisionTaskThrowErrorOnNoHits', 'fallbackToDefaultTenant'],
};

export function readAttr(node: BpmnNode, key: string): string {
  if (key.startsWith('flowable:')) {
    const local = key.slice('flowable:'.length);
    for (const p of ['flowable', 'activiti', 'camunda']) {
      const v = node.attributes[`${p}:${local}`];
      if (v !== undefined) return v;
    }
    return '';
  }
  return node.attributes[key] ?? '';
}

// ---------------------------------------------------------------- UI kit

const inputCls =
  'w-full px-2 py-1.5 text-xs text-slate-900 bg-white border border-slate-300 focus:border-blue-600 rounded-md focus:outline-none font-mono';

const Section: React.FC<{ title: string; children: React.ReactNode; action?: React.ReactNode }> = ({
  title,
  children,
  action,
}) => (
  <div>
    <div className="flex items-center justify-between mb-2">
      <h3 className="text-xs font-semibold text-slate-900">{title}</h3>
      {action}
    </div>
    {children}
  </div>
);

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block">
    <span className="block text-[11px] text-slate-500 mb-0.5">{label}</span>
    {children}
  </label>
);

const AddBtn: React.FC<{ onClick: () => void; label?: string }> = ({ onClick, label = 'Add' }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800"
  >
    <Plus className="w-3 h-3" /> {label}
  </button>
);

const DelBtn: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} title="Remove" className="p-1 text-slate-400 hover:text-red-600 shrink-0">
    <Trash2 className="w-3.5 h-3.5" />
  </button>
);

/** Local draft list so half-typed rows (which the XML would drop) don't vanish. */
function useDraft<T>(resetKey: string, initial: T[]): [T[], (next: T[]) => void] {
  const [items, setItems] = useState<T[]>(initial);
  useEffect(() => {
    setItems(initial);
  }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return [items, setItems];
}

// ---------------------------------------------------------------- editor

interface NodePropertyEditorProps {
  node: BpmnNode;
  diagram: ParsedBpmnDiagram;
  onChange: (changes: NodeChanges) => void;
  onBoundsChange?: (b: BpmnBounds) => void;
  /** Every process in the multi-file project; used as Call Activity targets. */
  projectProcesses?: ProjectProcessTarget[];
  onOpenProcess?: (fileName: string, processId: string) => void;
  /** Every decision in the project; used as DMN task targets. */
  projectDecisions?: ProjectDecisionTarget[];
  onOpenDecision?: (fileName: string, decisionId: string) => void;
}

export const NodePropertyEditor: React.FC<NodePropertyEditorProps> = ({
  node,
  diagram,
  onChange,
  onBoundsChange,
  projectProcesses,
  onOpenProcess,
  projectDecisions,
  onOpenDecision,
}) => {
  const f = node.flowable;
  const isActivity = ACTIVITY_TYPES.has(node.type);
  const isEvent = EVENT_TYPES.has(node.type);
  const specs = [...(TYPE_SPECS[node.type] ?? []), ...(isActivity ? ACTIVITY_COMMON : [])];
  const key = `${diagram.process.id}:${node.id}`;

  const outgoing = diagram.sequenceFlows.filter((s) => s.sourceRef === node.id);
  const hosts = diagram.nodes.filter((n) => ACTIVITY_TYPES.has(n.type) && n.id !== node.id);

  const setAttr = (k: string, v: string | null) => onChange({ attrs: { [k]: v } });

  const renderAttr = (s: AttrSpec) => {
    const raw = readAttr(node, s.key);
    if (s.kind === 'bool') {
      const def = s.defaultBool ?? false;
      const checked = raw === '' ? def : raw === 'true';
      return (
        <label key={s.key} className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setAttr(s.key, e.target.checked === def ? null : String(e.target.checked))}
          />
          {s.label}
        </label>
      );
    }
    if (s.kind === 'select' || s.kind === 'outgoing-flow' || s.kind === 'host') {
      const opts: Array<{ v: string; l: string }> =
        s.kind === 'outgoing-flow'
          ? [{ v: '', l: '(none)' }, ...outgoing.map((o) => ({ v: o.id, l: `${o.id}${o.name ? ` — ${o.name}` : ''} → ${o.targetRef}` }))]
          : s.kind === 'host'
          ? hosts.map((h) => ({ v: h.id, l: `${h.name} (#${h.id})` }))
          : (s.options ?? []).map((o) => ({ v: o, l: o || '(none)' }));
      return (
        <Row key={s.key} label={s.label}>
          <select value={raw} onChange={(e) => setAttr(s.key, e.target.value || null)} className={inputCls}>
            {raw && !opts.some((o) => o.v === raw) && <option value={raw}>{raw}</option>}
            {opts.map((o) => (
              <option key={o.v} value={o.v}>
                {o.l}
              </option>
            ))}
          </select>
        </Row>
      );
    }
    return (
      <Row key={s.key} label={s.label}>
        <input
          value={raw}
          placeholder={s.placeholder}
          onChange={(e) => setAttr(s.key, e.target.value || null)}
          className={inputCls}
        />
      </Row>
    );
  };

  // ---- fields
  const toEditable = (): EditableField[] =>
    f.fields.map((x) => ({
      name: x.name,
      kind: x.expression ? 'expression' : 'string',
      value: x.expression ?? x.stringValue ?? '',
    }));
  const [fields, setFields] = useDraft<EditableField>(key, toEditable());
  const commitFields = (next: EditableField[]) => {
    setFields(next);
    onChange({ fields: next });
  };
  const suggestions = FIELD_NAME_SUGGESTIONS[f.serviceType ?? ''] ?? (node.type === 'businessRuleTask' ? FIELD_NAME_SUGGESTIONS.dmn : []);

  const setFieldValue = (name: string, value: string | null) => {
    const exists = fields.some((x) => x.name === name);
    if (!value) {
      if (exists) commitFields(fields.filter((x) => x.name !== name));
      return;
    }
    commitFields(
      exists
        ? fields.map((x) => (x.name === name ? { ...x, value } : x))
        : [...fields, { name, kind: 'string', value }]
    );
  };
  const dmnTask = (node.type === 'serviceTask' || node.type === 'businessRuleTask') && f.serviceType === 'dmn';
  const decisionKey = fields.find((x) => x.name === 'decisionTableReferenceKey')?.value ?? '';
  const decisionTarget = projectDecisions?.find((d) => d.decisionId === decisionKey);

  // ---- listeners
  const [listeners, setListeners] = useDraft<FlowableListener>(key, f.listeners);
  const commitListeners = (next: FlowableListener[]) => {
    setListeners(next);
    onChange({ listeners: next });
  };

  // ---- call activity params
  const [inP, setInP] = useDraft<CallActivityParameter>(key, f.inParameters);
  const [outP, setOutP] = useDraft<CallActivityParameter>(key, f.outParameters);

  // ---- form properties
  const [formProps, setFormProps] = useDraft<FlowableFormProperty>(key, f.formProperties);
  const [isFormDesignerOpen, setIsFormDesignerOpen] = useState(false);
  const commitFormProps = (next: FlowableFormProperty[]) => {
    setFormProps(next);
    onChange({ formProperties: next });
  };

  const evDef = node.eventDefinitionType
    ? { type: node.eventDefinitionType as EventDefinitionKind, props: node.eventDefinitionProps ?? {} }
    : null;
  const setEvType = (t: string) =>
    onChange({ eventDefinition: t ? { type: t as EventDefinitionKind, props: {} } : null });
  const setEvProp = (p: string, v: string) =>
    evDef && onChange({ eventDefinition: { type: evDef.type, props: { ...evDef.props, [p]: v } } });

  const mi = node.multiInstance;
  const setMi = (patch: Partial<NonNullable<typeof mi>>) =>
    onChange({ multiInstance: { sequential: false, ...mi, ...patch } });

  const evProps: Record<string, Array<[string, string]>> = {
    timer: [['timeDuration', 'Duration (ISO-8601)'], ['timeDate', 'Date'], ['timeCycle', 'Cycle (R3/PT10S)']],
    error: [['errorRef', 'Error code'], ['errorVariableName', 'Store error in variable']],
    message: [['messageRef', 'Message name']],
    signal: [['signalRef', 'Signal name']],
    escalation: [['escalationRef', 'Escalation code']],
    conditional: [['condition', 'Condition (JUEL)']],
    compensate: [['activityRef', 'Activity to compensate (optional)']],
  };

  const listenerEvents = (l: FlowableListener) =>
    l.kind === 'taskListener' ? ['create', 'assignment', 'complete', 'delete'] : ['start', 'end', 'take'];

  return (
    <div className="space-y-5">
      {onBoundsChange && node.type !== 'textAnnotation' && (
        <Section title="Position & size (px)">
          <div className="grid grid-cols-4 gap-2">
            {(['x', 'y', 'width', 'height'] as const).map((k) => (
              <label key={k} className="block">
                <span className="block text-[11px] text-slate-500 mb-0.5">{k === 'width' ? 'W' : k === 'height' ? 'H' : k.toUpperCase()}</span>
                <input
                  type="number"
                  value={Math.round(node.bounds[k])}
                  min={k === 'width' || k === 'height' ? 10 : undefined}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) onBoundsChange({ ...node.bounds, [k]: v });
                  }}
                  className={inputCls}
                />
              </label>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 m-0">You can also drag the node on the canvas in Edit Mode.</p>
        </Section>
      )}

      {specs.length > 0 && (
        <Section title="Flowable properties">
          <div className="space-y-2.5">{specs.map(renderAttr)}</div>
        </Section>
      )}

      {node.type === 'scriptTask' && (
        <Section title="Script">
          <textarea
            value={f.scriptText ?? ''}
            onChange={(e) => onChange({ script: e.target.value })}
            rows={7}
            spellCheck={false}
            className={`${inputCls} text-emerald-300 bg-[#0B1120] leading-relaxed`}
          />
        </Section>
      )}

      {isEvent && (
        <Section title="Event definition">
          <div className="space-y-2.5">
            <Row label="Trigger type">
              <select value={evDef?.type ?? ''} onChange={(e) => setEvType(e.target.value)} className={inputCls}>
                <option value="">None</option>
                {['timer', 'error', 'message', 'signal', 'escalation', 'conditional', 'terminate', 'compensate', 'cancel'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Row>
            {evDef &&
              (evProps[evDef.type] ?? []).map(([p, label]) => (
                <Row key={p} label={label}>
                  <input value={evDef.props[p] ?? ''} onChange={(e) => setEvProp(p, e.target.value)} className={inputCls} />
                </Row>
              ))}
          </div>
        </Section>
      )}

      {isActivity && node.category !== 'annotation' && node.type !== 'callActivity' && (
        <Section
          title="Multi-instance"
          action={
            mi ? (
              <button type="button" className="text-[11px] text-red-600" onClick={() => onChange({ multiInstance: null })}>
                Remove
              </button>
            ) : (
              <AddBtn onClick={() => setMi({ sequential: false })} label="Enable" />
            )
          }
        >
          {mi && (
            <div className="space-y-2.5">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={mi.sequential} onChange={(e) => setMi({ sequential: e.target.checked })} />
                Sequential (otherwise parallel)
              </label>
              <Row label="Collection (variable / expression)">
                <input value={mi.collection ?? ''} onChange={(e) => setMi({ collection: e.target.value })} className={inputCls} />
              </Row>
              <Row label="Element variable">
                <input value={mi.elementVariable ?? ''} onChange={(e) => setMi({ elementVariable: e.target.value })} className={inputCls} />
              </Row>
              <Row label="Loop cardinality">
                <input value={mi.loopCardinality ?? ''} onChange={(e) => setMi({ loopCardinality: e.target.value })} className={inputCls} />
              </Row>
              <Row label="Completion condition">
                <input
                  value={mi.completionCondition ?? ''}
                  onChange={(e) => setMi({ completionCondition: e.target.value })}
                  placeholder="${nrOfCompletedInstances == nrOfInstances}"
                  className={inputCls}
                />
              </Row>
            </div>
          )}
        </Section>
      )}

      {dmnTask && (
        <Section title="Decision table">
          <select
            value={decisionKey}
            onChange={(e) => setFieldValue('decisionTableReferenceKey', e.target.value || null)}
            className={inputCls}
          >
            <option value="">— choose a decision in this project —</option>
            {projectDecisions?.map((d) => (
              <option key={`${d.fileName}:${d.decisionId}`} value={d.decisionId}>
                {d.decisionName} · {d.decisionId} ({d.fileName})
              </option>
            ))}
            {decisionKey && !decisionTarget && (
              <option value={decisionKey}>{decisionKey} (not in project)</option>
            )}
          </select>
          {decisionKey && !decisionTarget && (
            <p className="mt-1 text-[11px] text-amber-700">
              No DMN file in this project defines decision key{' '}
              <span className="font-mono">{decisionKey}</span>.
            </p>
          )}
          {decisionTarget && onOpenDecision && (
            <button
              type="button"
              onClick={() => onOpenDecision(decisionTarget.fileName, decisionTarget.decisionId)}
              className="mt-2 flex items-center gap-1 text-[11px] font-medium text-violet-600 hover:text-violet-800"
            >
              Open {decisionTarget.decisionName}
              <span className="font-mono text-slate-400">({decisionTarget.fileName})</span>
            </button>
          )}
          <div className="mt-2 space-y-1 text-[11px] text-slate-600">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={(fields.find((x) => x.name === 'decisionTaskThrowErrorOnNoHits')?.value ?? '') === 'true'}
                onChange={(e) => setFieldValue('decisionTaskThrowErrorOnNoHits', e.target.checked ? 'true' : null)}
              />
              Throw error when no rule is hit
            </label>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={(fields.find((x) => x.name === 'fallbackToDefaultTenant')?.value ?? '') === 'true'}
                onChange={(e) => setFieldValue('fallbackToDefaultTenant', e.target.checked ? 'true' : null)}
              />
              Fallback to default tenant
            </label>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Double-click the task on the canvas to open the decision table.
          </p>
        </Section>
      )}

      {(FIELD_TYPES.has(node.type) || fields.length > 0) && (
        <Section
          title={`Field injections (${fields.length})`}
          action={<AddBtn onClick={() => commitFields([...fields, { name: '', kind: 'string', value: '' }])} />}
        >
          <datalist id={`field-names-${node.id}`}>
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <div className="space-y-2">
            {fields.map((fl, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <div className="flex-1 space-y-1">
                  <div className="flex gap-1">
                    <input
                      list={`field-names-${node.id}`}
                      value={fl.name}
                      placeholder="name"
                      onChange={(e) => commitFields(fields.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                      className={inputCls}
                    />
                    <select
                      value={fl.kind}
                      onChange={(e) =>
                        commitFields(fields.map((x, j) => (j === i ? { ...x, kind: e.target.value as EditableField['kind'] } : x)))
                      }
                      className={`${inputCls} w-28`}
                    >
                      <option value="string">string</option>
                      <option value="expression">expression</option>
                    </select>
                  </div>
                  <textarea
                    value={fl.value}
                    rows={fl.value.includes('\n') ? 3 : 1}
                    placeholder="value"
                    onChange={(e) => commitFields(fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                    className={inputCls}
                  />
                </div>
                <DelBtn onClick={() => commitFields(fields.filter((_, j) => j !== i))} />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 mt-1 m-0">Fields with an empty value are not written to the XML.</p>
        </Section>
      )}

      {node.type === 'callActivity' && (() => {
        const target = projectProcesses?.find((p) => p.processId === f.calledElement);
        const missing = Boolean(f.calledElement) && !target;
        return (
          <Section title="Called process">
            <select
              value={f.calledElement ?? ''}
              onChange={(e) => setAttr('calledElement', e.target.value || null)}
              className={inputCls}
            >
              <option value="">— choose a process in this project —</option>
              {projectProcesses?.map((p) => (
                <option key={`${p.fileName}:${p.processId}`} value={p.processId}>
                  {p.processName} · {p.processId} ({p.fileName})
                </option>
              ))}
              {f.calledElement && !target && (
                <option value={f.calledElement}>{f.calledElement} (not in project)</option>
              )}
            </select>
            {missing && (
              <p className="mt-1 text-[11px] text-amber-700">
                No process with key <span className="font-mono">{f.calledElement}</span> in this project.
                It may be deployed from another application.
              </p>
            )}
            {target && onOpenProcess && (
              <button
                type="button"
                onClick={() => onOpenProcess(target.fileName, target.processId)}
                className="mt-2 flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800"
              >
                Open {target.processName}
                <span className="font-mono text-slate-400">({target.fileName})</span>
              </button>
            )}
            <p className="mt-1 text-[11px] text-slate-400">
              Double-click the Call Activity on the canvas to open its process.
            </p>
          </Section>
        );
      })()}

      {node.type === 'callActivity' &&
        (['in', 'out'] as const).map((dir) => {
          const list = dir === 'in' ? inP : outP;
          const setList = dir === 'in' ? setInP : setOutP;
          const commit = (next: CallActivityParameter[]) => {
            setList(next);
            onChange(dir === 'in' ? { inParameters: next } : { outParameters: next });
          };
          return (
            <Section
              key={dir}
              title={`${dir === 'in' ? 'Input' : 'Output'} parameters (${list.length})`}
              action={<AddBtn onClick={() => commit([...list, { source: '', target: '' }])} />}
            >
              <div className="space-y-1.5">
                {list.map((p, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <input
                      value={p.sourceExpression ?? p.source ?? ''}
                      placeholder="source / ${expr}"
                      onChange={(e) => {
                        const v = e.target.value;
                        commit(list.map((x, j) => (j === i ? { ...x, source: v.includes('${') ? undefined : v, sourceExpression: v.includes('${') ? v : undefined } : x)));
                      }}
                      className={inputCls}
                    />
                    <span className="text-slate-400">→</span>
                    <input
                      value={p.target}
                      placeholder="target"
                      onChange={(e) => commit(list.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)))}
                      className={inputCls}
                    />
                    <DelBtn onClick={() => commit(list.filter((_, j) => j !== i))} />
                  </div>
                ))}
              </div>
            </Section>
          );
        })}

      {(node.type === 'userTask' || node.type === 'startEvent') && (
        <Section
          title={`Form properties (${formProps.length})`}
          action={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsFormDesignerOpen(true)}
                className="text-[11px] font-medium text-violet-600 hover:text-violet-800"
              >
                Designer
              </button>
              <AddBtn
                onClick={() => {
                  const next = [...formProps, { id: '', name: '', type: 'string', required: false, readable: true, writable: true }];
                  setFormProps(next);
                  onChange({ formProperties: next });
                }}
              />
            </div>
          }
        >
          <div className="space-y-2">
            {formProps.map((p, i) => {
              const upd = (patch: Partial<FlowableFormProperty>) => {
                const next = formProps.map((x, j) => (j === i ? { ...x, ...patch } : x));
                setFormProps(next);
                onChange({ formProperties: next });
              };
              return (
                <div key={i} className="border border-slate-200 rounded-md p-2 space-y-1">
                  <div className="flex gap-1">
                    <input value={p.id} placeholder="id" onChange={(e) => upd({ id: e.target.value })} className={inputCls} />
                    <input value={p.name} placeholder="label" onChange={(e) => upd({ name: e.target.value })} className={inputCls} />
                    <select value={p.type} onChange={(e) => upd({ type: e.target.value })} className={`${inputCls} w-24`}>
                      {['string', 'long', 'double', 'boolean', 'date', 'enum'].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                    <DelBtn
                      onClick={() => {
                        const next = formProps.filter((_, j) => j !== i);
                        setFormProps(next);
                        onChange({ formProperties: next });
                      }}
                    />
                  </div>
                  <div className="flex gap-3 text-[11px] text-slate-600">
                    <label><input type="checkbox" checked={!!p.required} onChange={(e) => upd({ required: e.target.checked })} /> required</label>
                    <label><input type="checkbox" checked={p.readable !== false} onChange={(e) => upd({ readable: e.target.checked })} /> readable</label>
                    <label><input type="checkbox" checked={p.writable !== false} onChange={(e) => upd({ writable: e.target.checked })} /> writable</label>
                  </div>
                  <div className="flex gap-1">
                    <input value={p.variable ?? ''} placeholder="variable" onChange={(e) => upd({ variable: e.target.value })} className={inputCls} />
                    <input value={p.defaultExpression ?? ''} placeholder="default" onChange={(e) => upd({ defaultExpression: e.target.value })} className={inputCls} />
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {node.type !== 'textAnnotation' && (
        <Section
          title={`Listeners (${listeners.length})`}
          action={
            <AddBtn
              onClick={() =>
                commitListeners([
                  ...listeners,
                  {
                    kind: node.type === 'userTask' ? 'taskListener' : 'executionListener',
                    event: node.type === 'userTask' ? 'create' : 'start',
                    implementationType: 'expression',
                    implementation: '',
                    fields: [],
                  },
                ])
              }
            />
          }
        >
          <div className="space-y-2">
            {listeners.map((l, i) => {
              const upd = (patch: Partial<FlowableListener>) =>
                commitListeners(listeners.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="border border-slate-200 rounded-md p-2 space-y-1">
                  <div className="flex gap-1">
                    <select
                      value={l.kind}
                      onChange={(e) => {
                        const kind = e.target.value as FlowableListener['kind'];
                        upd({ kind, event: kind === 'taskListener' ? 'create' : 'start' });
                      }}
                      className={inputCls}
                    >
                      <option value="executionListener">execution</option>
                      {node.type === 'userTask' && <option value="taskListener">task</option>}
                    </select>
                    <select value={l.event} onChange={(e) => upd({ event: e.target.value })} className={inputCls}>
                      {listenerEvents(l).map((ev) => (
                        <option key={ev}>{ev}</option>
                      ))}
                    </select>
                    <select
                      value={l.implementationType}
                      onChange={(e) => upd({ implementationType: e.target.value as FlowableListener['implementationType'] })}
                      className={inputCls}
                    >
                      <option value="class">class</option>
                      <option value="expression">expression</option>
                      <option value="delegateExpression">delegateExpression</option>
                      <option value="script">script</option>
                    </select>
                    <DelBtn onClick={() => commitListeners(listeners.filter((_, j) => j !== i))} />
                  </div>
                  {l.implementationType === 'script' ? (
                    <>
                      <input
                        value={l.scriptFormat ?? 'javascript'}
                        onChange={(e) => upd({ scriptFormat: e.target.value })}
                        className={inputCls}
                      />
                      <textarea
                        value={l.scriptCode ?? ''}
                        rows={3}
                        onChange={(e) => upd({ scriptCode: e.target.value })}
                        className={inputCls}
                      />
                    </>
                  ) : (
                    <input
                      value={l.implementation}
                      placeholder={l.implementationType === 'class' ? 'com.example.Listener' : '${bean.method(execution)}'}
                      onChange={(e) => upd({ implementation: e.target.value })}
                      className={inputCls}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <FormDesignerDialog
        isOpen={isFormDesignerOpen}
        fields={formProps}
        onChange={commitFormProps}
        onClose={() => setIsFormDesignerOpen(false)}
      />
    </div>
  );
};

// ---------------------------------------------------------------- flow editor

export const FlowPropertyEditor: React.FC<{
  flow: BpmnSequenceFlow;
  onChange: (c: FlowChanges) => void;
}> = ({ flow, onChange }) => {
  return (
    <div className="space-y-2.5">
      <Row label="Name">
        <input value={flow.name ?? ''} onChange={(e) => onChange({ name: e.target.value })} className={inputCls} />
      </Row>
      <Row label="Condition expression">
        <textarea
          value={flow.conditionExpression ?? ''}
          rows={2}
          placeholder="${approved == true}"
          onChange={(e) => onChange({ conditionExpression: e.target.value })}
          className={inputCls}
        />
      </Row>
      <Row label="Take listener script (runs when the flow is taken)">
        <textarea
          value={flow.listeners.find((l) => l.implementationType === 'script')?.scriptCode ?? ''}
          rows={3}
          spellCheck={false}
          placeholder="execution.setVariable('branch', 'yes');"
          onChange={(e) => {
            const others = flow.listeners.filter((l) => l.implementationType !== 'script');
            const code = e.target.value;
            onChange({
              listeners: code
                ? [
                    ...others,
                    { kind: 'executionListener', event: 'take', implementationType: 'script', implementation: 'script', scriptFormat: 'javascript', scriptCode: code, fields: [] },
                  ]
                : others,
            });
          }}
          className={inputCls}
        />
      </Row>
      <Row label="Skip expression">
        <input
          value={flow.skipExpression ?? ''}
          onChange={(e) => onChange({ skipExpression: e.target.value || null })}
          className={inputCls}
        />
      </Row>
      {(
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={!!flow.isDefault} onChange={(e) => onChange({ isDefault: e.target.checked })} />
          Default flow of its source
        </label>
      )}
    </div>
  );
};
