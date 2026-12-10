/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Eye, Plus, Trash2, X } from 'lucide-react';
import { FlowableFormProperty } from '../types/bpmn';

interface FormDesignerDialogProps {
  isOpen: boolean;
  fields: FlowableFormProperty[];
  onChange: (fields: FlowableFormProperty[]) => void;
  onClose: () => void;
}

const inputCls =
  'w-full h-7 px-2 text-[11px] text-slate-800 bg-white border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none';

const TYPES = ['string', 'long', 'double', 'boolean', 'date', 'enum'];

const blank = (index: number): FlowableFormProperty => ({
  id: `field_${index + 1}`,
  name: `Field ${index + 1}`,
  type: 'string',
  required: false,
  readable: true,
  writable: true,
});

export const FormDesignerDialog: React.FC<FormDesignerDialogProps> = ({ isOpen, fields, onChange, onClose }) => {
  const [tab, setTab] = useState<'design' | 'preview'>('design');
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [submitted, setSubmitted] = useState<Record<string, unknown> | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setTab('design');
    setValues({});
    setSubmitted(null);
    setErrors([]);
  }, [isOpen]);

  const visibleFields = useMemo(
    () => fields.filter((f) => f.writable !== false && f.readable !== false),
    [fields]
  );

  if (!isOpen) return null;

  const update = (index: number, patch: Partial<FlowableFormProperty>) =>
    onChange(fields.map((f, i) => (i === index ? { ...f, ...patch } : f)));

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const submitPreview = () => {
    const errs: string[] = [];
    for (const f of visibleFields) {
      if (f.required && (values[f.id] === undefined || values[f.id] === '')) errs.push(`${f.name || f.id} is required.`);
    }
    setErrors(errs);
    setSubmitted(errs.length ? null : { ...values });
  };

  const renderPreviewField = (f: FlowableFormProperty) => {
    const common = 'w-full h-8 px-2 text-xs border border-slate-300 rounded-md focus:border-blue-500 focus:outline-none';
    const value = values[f.id];
    if (f.type === 'boolean') {
      return (
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.checked }))}
          className="h-4 w-4"
        />
      );
    }
    if (f.type === 'long' || f.type === 'double') {
      return (
        <input
          type="number"
          value={typeof value === 'number' || typeof value === 'string' ? value : ''}
          onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value === '' ? '' : Number(e.target.value) }))}
          className={common}
        />
      );
    }
    if (f.type === 'date') {
      return (
        <input
          type="date"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
          className={common}
        />
      );
    }
    if (f.type === 'enum') {
      return (
        <input
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
          placeholder="enum value"
          className={common}
        />
      );
    }
    return (
      <input
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
        className={common}
      />
    );
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Form designer</h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              Edit Flowable form properties and preview the form. Preview values are local only.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setTab('design')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md ${
                  tab === 'design' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                Designer
              </button>
              <button
                type="button"
                onClick={() => setTab('preview')}
                className={`flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md ${
                  tab === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                <Eye className="w-3 h-3" /> Preview
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-5">
          {tab === 'design' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">{fields.length} field(s)</span>
                <button
                  type="button"
                  onClick={() => onChange([...fields, blank(fields.length)])}
                  className="flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800"
                >
                  <Plus className="w-3 h-3" /> Add field
                </button>
              </div>
              {!fields.length && (
                <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                  No form fields. Add one to design the user task form.
                </div>
              )}
              {fields.map((f, i) => (
                <div key={i} className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_110px_auto] gap-2">
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">Field id</span>
                      <input value={f.id} onChange={(e) => update(i, { id: e.target.value })} className={inputCls} />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">Label</span>
                      <input value={f.name} onChange={(e) => update(i, { name: e.target.value })} className={inputCls} />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">Type</span>
                      <select value={f.type} onChange={(e) => update(i, { type: e.target.value })} className={inputCls}>
                        {TYPES.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </select>
                    </label>
                    <div className="flex items-end gap-0.5">
                      <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="p-1.5 text-slate-400 hover:text-slate-800 disabled:opacity-30" title="Move up">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => move(i, 1)} disabled={i === fields.length - 1} className="p-1.5 text-slate-400 hover:text-slate-800 disabled:opacity-30" title="Move down">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => onChange(fields.filter((_, j) => j !== i))} className="p-1.5 text-slate-400 hover:text-red-600" title="Remove field">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">Variable</span>
                      <input value={f.variable ?? ''} onChange={(e) => update(i, { variable: e.target.value })} placeholder="process variable" className={inputCls} />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-slate-500 mb-0.5">Default expression</span>
                      <input value={f.defaultExpression ?? ''} onChange={(e) => update(i, { defaultExpression: e.target.value })} placeholder="${expression}" className={inputCls} />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-4 mt-2 text-[11px] text-slate-600">
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={!!f.required} onChange={(e) => update(i, { required: e.target.checked })} /> required
                    </label>
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={f.readable !== false} onChange={(e) => update(i, { readable: e.target.checked })} /> readable
                    </label>
                    <label className="flex items-center gap-1">
                      <input type="checkbox" checked={f.writable !== false} onChange={(e) => update(i, { writable: e.target.checked })} /> writable
                    </label>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="max-w-xl mx-auto space-y-4">
              <div className="text-xs text-slate-500">Preview of the writable fields. Required fields are validated locally.</div>
              {!visibleFields.length && <div className="text-xs text-slate-400">No writable fields.</div>}
              {visibleFields.map((f) => (
                <label key={f.id} className="block">
                  <span className="block text-xs font-medium text-slate-700 mb-1">
                    {f.name || f.id}
                    {f.required && <span className="text-red-500"> *</span>}
                    <span className="ml-1 text-[10px] font-mono text-slate-400">{f.type}</span>
                  </span>
                  {renderPreviewField(f)}
                </label>
              ))}
              {errors.length > 0 && (
                <div className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                  {errors.join(' ')}
                </div>
              )}
              {submitted && (
                <div>
                  <div className="flex items-center gap-1 text-[11px] text-emerald-700 font-medium mb-1">
                    <Check className="w-3.5 h-3.5" /> Form payload
                  </div>
                  <pre className="m-0 p-3 bg-slate-950 text-emerald-300 rounded-lg text-[11px] overflow-auto">
                    {JSON.stringify(submitted, null, 2)}
                  </pre>
                </div>
              )}
              <button
                type="button"
                onClick={submitPreview}
                className="h-8 px-3 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md"
              >
                Validate form
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end px-5 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
