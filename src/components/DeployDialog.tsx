/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileCode2, Table2, X } from 'lucide-react';
import { ProjectFile } from '../types/bpmn';
import { computeDeployPreflight } from '../utils/deployPreflight';
import { DiffView } from './DiffView';

interface DeployDialogProps {
  isOpen: boolean;
  files: ProjectFile[];
  deployedFiles: Record<string, string> | null;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

interface Entry {
  name: string;
  status: 'added' | 'changed' | 'unchanged' | 'removed';
  file?: ProjectFile;
  oldXml: string;
  newXml: string;
}

export const DeployDialog: React.FC<DeployDialogProps> = ({
  isOpen,
  files,
  deployedFiles,
  confirmLabel = 'Deploy',
  onCancel,
  onConfirm,
}) => {
  const preflight = useMemo(() => computeDeployPreflight(files, deployedFiles), [files, deployedFiles]);
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = files.map((file) => {
      const oldXml = deployedFiles?.[file.name] ?? '';
      const status: Entry['status'] =
        oldXml === '' ? 'added' : oldXml === file.xml ? 'unchanged' : 'changed';
      return { name: file.name, status, file, oldXml, newXml: file.xml };
    });
    if (deployedFiles) {
      for (const name of Object.keys(deployedFiles)) {
        if (!files.some((f) => f.name === name)) {
          list.push({ name, status: 'removed', oldXml: deployedFiles[name], newXml: '' });
        }
      }
    }
    return list;
  }, [files, deployedFiles]);

  const [selected, setSelected] = useState('');
  useEffect(() => {
    if (!isOpen) return;
    const firstChanged = entries.find((e) => e.status === 'changed' || e.status === 'added' || e.status === 'removed');
    setSelected((firstChanged ?? entries[0])?.name ?? '');
  }, [isOpen, entries]);

  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isOpen) setBusy(false);
  }, [isOpen]);

  if (!isOpen) return null;
  const current = entries.find((e) => e.name === selected) ?? entries[0];
  const changed = entries.filter((e) => e.status !== 'unchanged');

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Review deployment</h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              {files.length} file{files.length === 1 ? '' : 's'} · {changed.length} changed · one Flowable deployment
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] min-h-0 flex-1">
          <div className="border-r border-slate-200 overflow-y-auto bg-slate-50/60">
            {entries.map((entry) => {
              const active = entry.name === current?.name;
              return (
                <button
                  key={entry.name}
                  type="button"
                  onClick={() => setSelected(entry.name)}
                  className={`w-full text-left px-3 py-2 border-b border-slate-100 flex items-start gap-2 ${
                    active ? 'bg-white border-l-2 border-l-blue-500' : 'hover:bg-white/70 border-l-2 border-l-transparent'
                  }`}
                >
                  {entry.file?.kind === 'dmn' ? (
                    <Table2 className="w-3.5 h-3.5 text-violet-500 shrink-0 mt-0.5" />
                  ) : (
                    <FileCode2 className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-medium text-slate-800 truncate">{entry.name}</span>
                    <span
                      className={`block text-[10px] font-mono ${
                        entry.status === 'added'
                          ? 'text-emerald-600'
                          : entry.status === 'removed'
                          ? 'text-red-500'
                          : entry.status === 'changed'
                          ? 'text-amber-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {entry.status}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="min-h-0 overflow-y-auto p-4 space-y-3">
            {(preflight.errors.length > 0 || preflight.warnings.length > 0) && (
              <div className="space-y-1.5">
                {preflight.errors.map((issue, i) => (
                  <div key={`e-${i}`} className="flex gap-1.5 text-[11.5px] text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      <span className="font-semibold">{issue.code}</span>
                      {issue.file ? ` (${issue.file})` : ''}: {issue.message}
                    </span>
                  </div>
                ))}
                {preflight.warnings.map((issue, i) => (
                  <div key={`w-${i}`} className="flex gap-1.5 text-[11.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      <span className="font-semibold">{issue.code}</span>: {issue.message}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {preflight.errors.length === 0 && (
              <div className="flex items-center gap-1.5 text-[11.5px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Preflight passed. Duplicate keys and missing external references would be listed above.
              </div>
            )}

            {current && <DiffView oldText={current.oldXml} newText={current.newXml} oldLabel="Deployed" newLabel="Editor" />}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-slate-200 bg-slate-50">
          <span className="text-[11px] text-slate-500">
            {preflight.errors.length
              ? `${preflight.errors.length} error(s) must be fixed before deploying.`
              : 'All project files deploy together so cross-file Call Activity/DMN references resolve.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="h-8 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={busy || !preflight.ok}
              className="h-8 px-3 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md disabled:opacity-40 flex items-center gap-1.5"
            >
              {busy && <span className="w-3 h-3 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
