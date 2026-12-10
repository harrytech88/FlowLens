/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Box,
  FileCode2,
  GitBranch,
  Search,
  Table2,
  Zap,
} from 'lucide-react';

export type PaletteItemKind = 'file' | 'process' | 'decision' | 'node' | 'flow' | 'action';

export interface PaletteItem {
  id: string;
  kind: PaletteItemKind;
  label: string;
  detail?: string;
  keywords?: string;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  items: PaletteItem[];
  onClose: () => void;
}

const KIND_LABEL: Record<PaletteItemKind, string> = {
  action: 'Actions',
  file: 'Files',
  process: 'Processes',
  decision: 'Decisions',
  node: 'Nodes',
  flow: 'Connections',
};

const KIND_ORDER: PaletteItemKind[] = ['action', 'file', 'process', 'decision', 'node', 'flow'];

const KindIcon: React.FC<{ kind: PaletteItemKind }> = ({ kind }) => {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (kind) {
    case 'file':
      return <FileCode2 className={`${cls} text-blue-500`} />;
    case 'process':
      return <GitBranch className={`${cls} text-blue-500`} />;
    case 'decision':
      return <Table2 className={`${cls} text-violet-500`} />;
    case 'flow':
      return <ArrowRight className={`${cls} text-slate-400`} />;
    case 'action':
      return <Zap className={`${cls} text-amber-500`} />;
    default:
      return <Box className={`${cls} text-slate-500`} />;
  }
};

export const CommandPalette: React.FC<CommandPaletteProps> = ({ isOpen, items, onClose }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActive(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      `${item.label} ${item.detail ?? ''} ${item.keywords ?? ''} ${KIND_LABEL[item.kind]}`
        .toLowerCase()
        .includes(q)
    );
  }, [items, query]);

  const grouped = useMemo(() => {
    const groups = new Map<PaletteItemKind, PaletteItem[]>();
    for (const item of filtered.slice(0, 200)) {
      const list = groups.get(item.kind) ?? [];
      list.push(item);
      groups.set(item.kind, list);
    }
    return KIND_ORDER.flatMap((kind) => {
      const list = groups.get(kind);
      return list?.length ? [{ kind, items: list }] : [];
    });
  }, [filtered]);

  const flat = useMemo(() => grouped.flatMap((g) => g.items), [grouped]);
  const activeItem = flat[Math.min(active, flat.length - 1)];

  useEffect(() => {
    if (active >= flat.length) setActive(Math.max(0, flat.length - 1));
  }, [active, flat.length]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-palette-index="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!isOpen) return null;

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    item.run();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-slate-950/40 backdrop-blur-[2px] p-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((n) => Math.min(flat.length - 1, n + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((n) => Math.max(0, n - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(activeItem);
              }
            }}
            placeholder="Search files, processes, decisions, nodes, connections, actions…"
            className="flex-1 min-w-0 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-slate-100 border border-slate-200 rounded">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[55vh] overflow-y-auto py-2">
          {!flat.length && (
            <div className="px-4 py-10 text-center text-sm text-slate-400">No matching results.</div>
          )}
          {grouped.map((group) => (
            <div key={group.kind} className="pb-1">
              <div className="px-4 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {KIND_LABEL[group.kind]}
              </div>
              {group.items.map((item) => {
                const index = flat.indexOf(item);
                const isActive = index === active;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-palette-index={index}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => run(item)}
                    className={`w-full flex items-center gap-3 px-4 py-2 text-left transition-colors ${
                      isActive ? 'bg-blue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <KindIcon kind={item.kind} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-xs font-medium truncate ${isActive ? 'text-blue-800' : 'text-slate-800'}`}>
                        {item.label}
                      </span>
                      {item.detail && (
                        <span className="block text-[10.5px] text-slate-400 truncate font-mono">{item.detail}</span>
                      )}
                    </span>
                    {isActive && <kbd className="text-[10px] font-mono text-slate-400">↵</kbd>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="px-4 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-[10.5px] text-slate-400">
          <span>↑↓ navigate · ↵ open · ESC close</span>
          <span className="font-mono">Ctrl/⌘ K</span>
        </div>
      </div>
    </div>
  );
};
