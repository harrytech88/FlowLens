/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useMemo } from 'react';
import { computeLineDiff } from '../utils/xmlDiff';

interface DiffViewProps {
  oldText: string;
  newText: string;
  oldLabel?: string;
  newLabel?: string;
}

type Row =
  | { kind: 'same' | 'add' | 'remove'; text: string; oldLine: number | null; newLine: number | null }
  | { kind: 'gap'; count: number };

export const DiffView: React.FC<DiffViewProps> = ({ oldText, newText, oldLabel = 'Current', newLabel = 'Proposed' }) => {
  const diff = useMemo(() => computeLineDiff(oldText, newText), [oldText, newText]);

  const rows = useMemo<Row[]>(() => {
    const changed = new Set<number>();
    diff.lines.forEach((line, i) => {
      if (line.kind !== 'same') changed.add(i);
    });
    const isNearChange = (i: number) => {
      for (let d = -4; d <= 4; d++) if (changed.has(i + d)) return true;
      return false;
    };
    const out: Row[] = [];
    let gap = 0;
    for (let i = 0; i < diff.lines.length; i++) {
      const line = diff.lines[i];
      if (line.kind === 'same' && !isNearChange(i)) {
        gap++;
        continue;
      }
      if (gap) {
        out.push({ kind: 'gap', count: gap });
        gap = 0;
      }
      out.push(line);
    }
    if (gap) out.push({ kind: 'gap', count: gap });
    return out;
  }, [diff]);

  return (
    <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
      <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
        <span>
          <span className="font-semibold text-slate-700">{oldLabel}</span> →{' '}
          <span className="font-semibold text-slate-700">{newLabel}</span>
        </span>
        <span className="font-mono">
          <span className="text-emerald-600">+{diff.added}</span>{' '}
          <span className="text-red-500">-{diff.removed}</span>
        </span>
      </div>
      <div className="max-h-[52vh] overflow-auto text-[11px] font-mono leading-5">
        <table className="w-full border-collapse">
          <tbody>
            {rows.map((row, i) =>
              row.kind === 'gap' ? (
                <tr key={`gap-${i}`} className="bg-slate-50 text-slate-400">
                  <td className="w-12 text-right pr-2 select-none" />
                  <td className="w-12 text-right pr-2 select-none" />
                  <td className="px-3 py-0.5">… {row.count} unchanged line{row.count === 1 ? '' : 's'} …</td>
                </tr>
              ) : (
                <tr
                  key={`line-${i}`}
                  className={
                    row.kind === 'add'
                      ? 'bg-emerald-50 text-emerald-900'
                      : row.kind === 'remove'
                      ? 'bg-red-50 text-red-900'
                      : 'text-slate-700'
                  }
                >
                  <td className="w-12 text-right pr-2 select-none text-slate-300">{row.oldLine ?? ''}</td>
                  <td className="w-12 text-right pr-2 select-none text-slate-300">{row.newLine ?? ''}</td>
                  <td className="px-3 py-0.5 whitespace-pre-wrap break-all">
                    {row.kind === 'add' ? '+' : row.kind === 'remove' ? '-' : ' '} {row.text}
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
