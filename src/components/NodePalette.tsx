/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useMemo, useState } from 'react';
import { Search, Trash2, X } from 'lucide-react';
import { FLOWABLE_NODE_CATALOG, CatalogEntry } from '../data/flowableNodeCatalog';
import { StoredNodeSnippet } from '../utils/snippetStore';

export const PALETTE_MIME = 'application/x-flowlens-node';
export const SNIPPET_MIME = 'application/x-flowlens-snippet';

interface NodePaletteProps {
  isOpen: boolean;
  snippets?: StoredNodeSnippet[];
  onDeleteSnippet?: (id: string) => void;
  onClose: () => void;
}

const GROUPS = ['Events', 'Tasks', 'Gateways', 'Sub-processes', 'Artifacts'];

export const NodePalette: React.FC<NodePaletteProps> = ({
  isOpen,
  snippets = [],
  onDeleteSnippet,
  onClose,
}) => {
  const [query, setQuery] = useState('');

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GROUPS.map((group) => ({
      group,
      entries: FLOWABLE_NODE_CATALOG.filter((entry) => {
        if (entry.group !== group) return false;
        if (!q) return true;
        return `${entry.label} ${entry.description} ${entry.keywords?.join(' ') ?? ''} ${entry.element}`
          .toLowerCase()
          .includes(q);
      }),
    })).filter((g) => g.entries.length);
  }, [query]);

  if (!isOpen) return null;

  const drag = (e: React.DragEvent, entry: CatalogEntry) => {
    e.dataTransfer.setData(PALETTE_MIME, entry.id);
    e.dataTransfer.setData('text/plain', entry.label);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const dragSnippet = (e: React.DragEvent, snippet: StoredNodeSnippet) => {
    e.dataTransfer.setData(SNIPPET_MIME, snippet.id);
    e.dataTransfer.setData('text/plain', snippet.name);
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <div
      className="absolute left-3 top-3 bottom-16 w-60 z-20 bg-white/97 backdrop-blur border border-slate-200 rounded-xl shadow-xl flex flex-col overflow-hidden"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-slate-800">Node palette</div>
          <div className="text-[10px] text-slate-400">Drag onto the canvas</div>
        </div>
        <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md" title="Close palette">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="p-2 border-b border-slate-100">
        <div className="relative">
          <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a node…"
            className="w-full h-7 pl-7 pr-2 text-[11px] bg-slate-50 border border-slate-200 rounded-md focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {snippets.length > 0 && (
          <div>
            <div className="px-1 pb-1 text-[9.5px] font-semibold uppercase tracking-wider text-violet-500">My snippets</div>
            <div className="space-y-0.5">
              {snippets.map((snippet) => (
                <div
                  key={snippet.id}
                  draggable
                  onDragStart={(e) => dragSnippet(e, snippet)}
                  title={`${snippet.name} · ${snippet.element}`}
                  className="group flex items-center gap-2 px-2 py-1.5 rounded-md border border-transparent hover:border-violet-200 hover:bg-violet-50/70 cursor-grab active:cursor-grabbing"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-violet-300 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-medium text-slate-700 truncate">{snippet.name}</span>
                    <span className="block text-[9.5px] font-mono text-slate-400 truncate">{snippet.element}</span>
                  </span>
                  {onDeleteSnippet && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSnippet(snippet.id);
                      }}
                      className="p-1 text-slate-300 hover:text-red-600 opacity-0 group-hover:opacity-100"
                      title="Delete snippet"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {grouped.map(({ group, entries }) => (
          <div key={group}>
            <div className="px-1 pb-1 text-[9.5px] font-semibold uppercase tracking-wider text-slate-400">{group}</div>
            <div className="space-y-0.5">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  draggable
                  onDragStart={(e) => drag(e, entry)}
                  title={entry.description}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-md border border-transparent hover:border-blue-200 hover:bg-blue-50/70 cursor-grab active:cursor-grabbing"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-medium text-slate-700 truncate">{entry.label}</span>
                    <span className="block text-[9.5px] font-mono text-slate-400 truncate">{entry.element}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
        {!grouped.length && <div className="px-2 py-6 text-center text-[11px] text-slate-400">No matching nodes.</div>}
      </div>
    </div>
  );
};
