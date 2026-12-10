/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useRef, useState } from 'react';
import { Check, FileCode2, Pencil, Plus, Table2, Trash2, X } from 'lucide-react';
import { BpmnProcessSummary, ProjectFile } from '../types/bpmn';
import type { DmnDecisionSummary } from '../utils/dmnParser';

interface ProjectFilesBarProps {
  files: ProjectFile[];
  activeFileName: string;
  processes: BpmnProcessSummary[];
  activeProcessId: string | null;
  decisions?: DmnDecisionSummary[];
  activeDecisionId?: string | null;
  /** Files whose XML differs from the last deployment. */
  dirtyFiles?: ReadonlySet<string>;
  onSelectFile: (name: string) => void;
  onSelectProcess: (id: string) => void;
  onSelectDecision?: (id: string) => void;
  onCreateFile: () => void;
  onCreateDmnFile: () => void;
  onRenameFile: (name: string) => void;
  onDeleteFile: (name: string) => void;
}

export const ProjectFilesBar: React.FC<ProjectFilesBarProps> = ({
  files,
  activeFileName,
  processes,
  activeProcessId,
  decisions = [],
  activeDecisionId,
  dirtyFiles,
  onSelectFile,
  onSelectProcess,
  onSelectDecision,
  onCreateFile,
  onCreateDmnFile,
  onRenameFile,
  onDeleteFile,
}) => {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(activeFileName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRenaming(false);
    setDraft(activeFileName);
  }, [activeFileName]);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  const commitRename = () => {
    const next = draft.trim();
    if (next && next !== activeFileName) onRenameFile(next);
    setRenaming(false);
  };

  return (
    <div className="h-10 shrink-0 flex items-center gap-2 px-3 bg-white border-b border-slate-200 z-10">
      <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
        {files.map((file) => {
          const active = file.name === activeFileName;
          return (
            <button
              key={file.name}
              type="button"
              onClick={() => onSelectFile(file.name)}
              title={file.name}
              className={`group flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs whitespace-nowrap border transition-colors ${
                active
                  ? 'bg-blue-50 text-blue-700 border-blue-200 font-semibold'
                  : 'text-slate-600 border-transparent hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {file.kind === 'dmn' ? (
                <Table2 className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-violet-600' : 'text-slate-400'}`} />
              ) : (
                <FileCode2 className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
              )}
              <span className="max-w-[190px] truncate">{file.name}</span>
              {dirtyFiles?.has(file.name) && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" title="Not deployed" />
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={onCreateFile}
          title="Create a new BPMN flow"
          className="flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium text-slate-600 hover:text-blue-700 hover:bg-blue-50 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>BPMN</span>
        </button>
        <button
          type="button"
          onClick={onCreateDmnFile}
          title="Create a new DMN decision table"
          className="flex items-center gap-1 h-7 px-2 rounded-md text-xs font-medium text-slate-600 hover:text-violet-700 hover:bg-violet-50 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>DMN</span>
        </button>
      </div>

      <div className="w-px h-5 bg-slate-200 shrink-0" />

      {renaming ? (
        <div className="flex items-center gap-1 min-w-0">
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') setRenaming(false);
            }}
            className="h-7 w-56 px-2 text-xs font-mono border border-blue-400 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
          <button type="button" onClick={commitRename} className="p-1 text-emerald-600 hover:bg-emerald-50 rounded" title="Rename">
            <Check className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => setRenaming(false)} className="p-1 text-slate-400 hover:bg-slate-100 rounded" title="Cancel">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setDraft(activeFileName);
              setRenaming(true);
            }}
            className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-md"
            title="Rename active file"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteFile(activeFileName)}
            disabled={files.length <= 1}
            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
            title={files.length <= 1 ? 'A project needs at least one file' : 'Delete active file'}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1" />

      {processes.length > 1 && (
        <label className="flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0">
          <span className="hidden sm:inline">Process</span>
          <select
            value={activeProcessId ?? ''}
            onChange={(e) => onSelectProcess(e.target.value)}
            className="h-7 max-w-[220px] px-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-500"
          >
            {processes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.id}
              </option>
            ))}
          </select>
        </label>
      )}

      {decisions.length > 1 && onSelectDecision && (
        <label className="flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0">
          <span className="hidden sm:inline">Decision</span>
          <select
            value={activeDecisionId ?? ''}
            onChange={(e) => onSelectDecision(e.target.value)}
            className="h-7 max-w-[220px] px-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-violet-500"
          >
            {decisions.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} · {d.id}
              </option>
            ))}
          </select>
        </label>
      )}

      <span className="hidden md:inline text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
        {files.length} file{files.length === 1 ? '' : 's'}
      </span>
    </div>
  );
};
