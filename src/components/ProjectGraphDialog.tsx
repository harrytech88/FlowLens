/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useMemo } from 'react';
import { AlertTriangle, GitBranch, X } from 'lucide-react';
import { ProjectGraph, ProjectGraphNode } from '../utils/projectGraph';

interface ProjectGraphDialogProps {
  isOpen: boolean;
  graph: ProjectGraph;
  onClose: () => void;
  onOpenNode: (node: ProjectGraphNode) => void;
}

const NODE_W = 220;
const NODE_H = 58;
const COL_W = 280;
const ROW_H = 78;

const truncate = (value: string, max = 30) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

export const ProjectGraphDialog: React.FC<ProjectGraphDialogProps> = ({ isOpen, graph, onClose, onOpenNode }) => {
  const layout = useMemo(() => {
    const groups = new Map<string, ProjectGraphNode[]>();
    for (const node of graph.nodes) {
      const file = node.kind === 'missing' ? 'Missing references' : node.file;
      const list = groups.get(file) ?? [];
      list.push(node);
      groups.set(file, list);
    }
    const positions = new Map<string, { x: number; y: number }>();
    let col = 0;
    let maxRows = 1;
    for (const [, list] of groups) {
      list.sort((a, b) => {
        const rank = (n: ProjectGraphNode) => (n.kind === 'process' ? 0 : n.kind === 'decision' ? 1 : 2);
        return rank(a) - rank(b) || a.label.localeCompare(b.label);
      });
      maxRows = Math.max(maxRows, list.length);
      list.forEach((node, row) => {
        positions.set(node.id, { x: 30 + col * COL_W, y: 50 + row * ROW_H });
      });
      col++;
    }
    return {
      groups,
      positions,
      width: Math.max(640, 60 + col * COL_W),
      height: Math.max(320, 100 + maxRows * ROW_H),
    };
  }, [graph.nodes]);

  if (!isOpen) return null;

  const center = (id: string, side: 'left' | 'right') => {
    const p = layout.positions.get(id);
    if (!p) return null;
    return { x: p.x + (side === 'right' ? NODE_W : 0), y: p.y + NODE_H / 2 };
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-blue-600" />
              Project dependency graph
            </h2>
            <p className="mt-0.5 text-[11.5px] text-slate-500">
              BPMN Call Activities and DMN tasks, grouped by file. Click a process or decision to open it.
            </p>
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

        {(graph.missing.length > 0 || graph.cycles.length > 0 || graph.duplicates.length > 0) && (
          <div className="px-4 py-2 border-b border-slate-200 bg-amber-50/60 flex flex-wrap gap-2 text-[11px]">
            {graph.missing.map((n) => (
              <span key={n.id} className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700">
                Missing {n.missingKind}: {n.missingKey}
              </span>
            ))}
            {graph.cycles.map((cycle, i) => (
              <span key={`cycle-${i}`} className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Call Activity cycle ({cycle.length - 1} nodes)
              </span>
            ))}
            {graph.duplicates.map((d) => (
              <span key={`${d.kind}-${d.key}`} className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700">
                Duplicate {d.kind} key: {d.key}
              </span>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-auto bg-[#F8FAFC] p-4">
          <svg width={layout.width} height={layout.height} className="block">
            <defs>
              <marker id="graph-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#64748B" />
              </marker>
              <marker id="graph-arrow-red" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" fill="#DC2626" />
              </marker>
            </defs>

            {graph.edges.map((edge) => {
              const from = center(edge.from, 'right');
              const to = center(edge.to, 'left');
              if (!from || !to) return null;
              const dx = Math.max(50, Math.abs(to.x - from.x) / 2);
              const d = `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`;
              const danger = edge.missing || edge.cycle;
              return (
                <g key={edge.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={danger ? '#DC2626' : edge.kind === 'dmnTask' ? '#7C3AED' : '#64748B'}
                    strokeWidth={danger ? 2 : 1.5}
                    strokeDasharray={danger ? '5 3' : edge.kind === 'dmnTask' ? '3 2' : undefined}
                    markerEnd={danger ? 'url(#graph-arrow-red)' : 'url(#graph-arrow)'}
                  />
                  <title>
                    {edge.kind === 'callActivity' ? 'Call Activity' : 'DMN task'} {edge.label || edge.sourceElementId}
                  </title>
                </g>
              );
            })}

            {Array.from(layout.groups.entries()).map(([file, list], col) => (
              <g key={file}>
                <text x={30 + col * COL_W} y={26} fontSize="10" fontWeight="700" fill="#64748B" fontFamily="ui-monospace, monospace">
                  {truncate(file, 34)}
                </text>
                {list.map((node) => {
                  const p = layout.positions.get(node.id)!;
                  const missing = node.kind === 'missing';
                  const fill = missing ? '#FEF2F2' : node.kind === 'decision' ? '#F5F3FF' : '#EFF6FF';
                  const stroke = missing ? '#DC2626' : node.kind === 'decision' ? '#8B5CF6' : '#3B82F6';
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${p.x}, ${p.y})`}
                      onClick={() => !missing && onOpenNode(node)}
                      style={{ cursor: missing ? 'default' : 'pointer' }}
                    >
                      <rect width={NODE_W} height={NODE_H} rx={8} fill={fill} stroke={stroke} strokeWidth={1.4} />
                      <text x={10} y={18} fontSize="9" fontFamily="ui-monospace, monospace" fill={stroke} fontWeight="700">
                        {missing ? 'MISSING' : node.kind === 'decision' ? 'DMN DECISION' : 'BPMN PROCESS'}
                      </text>
                      <text x={10} y={33} fontSize="11" fontWeight="600" fill="#0F172A">
                        {truncate(node.label, 32)}
                      </text>
                      <text x={10} y={47} fontSize="8.5" fontFamily="ui-monospace, monospace" fill="#64748B">
                        {truncate(node.kind === 'missing' ? node.missingKey || node.label : node.processId || node.decisionId || '', 38)}
                      </text>
                    </g>
                  );
                })}
              </g>
            ))}
          </svg>
        </div>

        <div className="px-5 py-2 border-t border-slate-200 bg-slate-50 flex items-center gap-4 text-[10.5px] text-slate-500">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-100 border border-blue-400" /> BPMN process
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-violet-100 border border-violet-400" /> DMN decision
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-50 border border-red-400" /> missing reference
          </span>
          <span>Click a node to open it.</span>
        </div>
      </div>
    </div>
  );
};
