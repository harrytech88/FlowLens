/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  User,
  Zap,
} from 'lucide-react';
import { ParsedBpmnDiagram } from '../types/bpmn';
import { ProcessExecutionState, UserTaskInstance } from '../types/execution';
import { CodeHighlight } from './CodeHighlight';

interface RunInspectorPanelProps {
  diagram: ParsedBpmnDiagram;
  executionState: ProcessExecutionState;
  onFocusNode: (nodeId: string) => void;
  onOpenUserTaskModal: (task: UserTaskInstance) => void;
  onCompleteUserTask: (taskId: string, formData: Record<string, any>) => void;
  onTriggerSlaBreach: (timerId: string) => void;
  onTriggerException: (nodeId: string, errorCode?: string) => void;
  onUpdateVariables: (vars: Record<string, any>) => void;
  onStepForward: () => void;
  onReset: () => void;
}

export const RunInspectorPanel: React.FC<RunInspectorPanelProps> = ({
  diagram,
  executionState,
  onFocusNode,
  onOpenUserTaskModal,
  onCompleteUserTask,
  onTriggerSlaBreach,
  onTriggerException,
  onUpdateVariables,
  onStepForward,
  onReset,
}) => {
  const {
    status,
    variables,
    tokens,
    completedNodeIds,
    activeNodeIds,
    userTasks,
    activeTimers,
    logs,
    stepCount,
  } = executionState;

  const [activeSubTab, setActiveSubTab] = useState<'timeline' | 'variables' | 'tokens'>('timeline');
  const [editingVariables, setEditingVariables] = useState(false);
  const [variablesJsonDraft, setVariablesJsonDraft] = useState('');
  const [varJsonError, setVarJsonError] = useState<string | null>(null);

  const activeTokens = tokens.filter((t) => t.state !== 'completed');
  const activeUserTask = userTasks[0];
  const activeTimer = activeTimers[0];

  // Find candidate node for exception simulation (e.g. taskChargePayment or any serviceTask)
  const candidateErrorNode =
    diagram.nodes.find((n) => activeNodeIds.includes(n.id) && n.category === 'task') ||
    diagram.nodes.find((n) => n.id === 'taskChargePayment') ||
    diagram.nodes.find((n) => n.type === 'serviceTask');

  const startEditVariables = () => {
    setVariablesJsonDraft(JSON.stringify(variables, null, 2));
    setVarJsonError(null);
    setEditingVariables(true);
  };

  const saveEditVariables = () => {
    try {
      const parsed = JSON.parse(variablesJsonDraft);
      onUpdateVariables(parsed);
      setEditingVariables(false);
      setVarJsonError(null);
    } catch (err: any) {
      setVarJsonError(err.message || 'Invalid JSON syntax');
    }
  };

  return (
    <div className="flex flex-col h-full bg-white divide-y divide-slate-200">
      {/* 1. Header & Live Status */}
      <div className="p-4 bg-slate-50/70">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                status === 'running'
                  ? 'bg-emerald-500 animate-ping'
                  : status === 'waiting_user'
                  ? 'bg-sky-500 animate-pulse'
                  : status === 'completed'
                  ? 'bg-emerald-500'
                  : 'bg-amber-500'
              }`}
            />
            <span className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
              {status === 'waiting_user'
                ? 'Waiting on User Task'
                : status === 'completed'
                ? 'Workflow Completed'
                : status === 'running'
                ? 'Simulating Workflow'
                : 'Process Ready'}
            </span>
          </div>

          <span className="font-mono text-xs text-slate-500 tabular-nums">
            Step {stepCount}
          </span>
        </div>

        {/* Quick summary stats */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs pt-1">
          <div className="p-2 bg-white rounded-lg border border-slate-200 shadow-2xs">
            <div className="font-semibold text-slate-900 font-mono text-sm">
              {activeTokens.length}
            </div>
            <div className="text-[10.5px] text-slate-500">Active Tokens</div>
          </div>
          <div className="p-2 bg-white rounded-lg border border-slate-200 shadow-2xs">
            <div className="font-semibold text-emerald-600 font-mono text-sm">
              {completedNodeIds.length}
            </div>
            <div className="text-[10.5px] text-slate-500">Nodes Passed</div>
          </div>
          <div className="p-2 bg-white rounded-lg border border-slate-200 shadow-2xs">
            <div className="font-semibold text-blue-600 font-mono text-sm">
              {Object.keys(variables).length}
            </div>
            <div className="text-[10.5px] text-slate-500">Variables</div>
          </div>
        </div>
      </div>

      {/* 2. Interactive Action Callouts (User Task, SLA, Exception) */}
      <div className="p-4 space-y-3 bg-white">
        {/* Active User Task Card */}
        {activeUserTask && (
          <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900">
                <User className="w-4 h-4 text-sky-600" />
                <span>Action Needed: {activeUserTask.name}</span>
              </div>
              <button
                type="button"
                onClick={() => onFocusNode(activeUserTask.nodeId)}
                className="text-[11px] text-sky-700 hover:text-sky-900 flex items-center gap-1 font-mono"
              >
                <span>#{activeUserTask.nodeId}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            <p className="text-xs text-sky-800 m-0 leading-relaxed">
              {activeUserTask.documentation || 'This task requires manual decision input to proceed.'}
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenUserTaskModal(activeUserTask)}
                className="flex-1 py-1.5 px-3 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-xs"
              >
                Fill Form &amp; Decide →
              </button>
              <button
                type="button"
                onClick={() =>
                  onCompleteUserTask(activeUserTask.id, {
                    decision: 'APPROVED',
                    approvedAmount: 125000,
                  })
                }
                className="py-1.5 px-3 bg-white hover:bg-sky-100 text-sky-800 border border-sky-300 rounded-lg text-xs font-medium transition-colors cursor-pointer"
              >
                Quick Approve
              </button>
            </div>
          </div>
        )}

        {/* Active SLA Timer Card */}
        {activeTimer && (
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2 shadow-xs">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                <Clock className="w-4 h-4 text-amber-600" />
                <span>SLA Policy Active: {activeTimer.durationText}</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-900">
                {activeTimer.cancelActivity ? 'Interrupting' : 'Non-Interrupting'}
              </span>
            </div>

            <p className="text-xs text-amber-800 m-0">
              Triggering SLA breach simulates a timeout escalation path without stopping the main underwriter review.
            </p>

            <button
              type="button"
              onClick={() => onTriggerSlaBreach(activeTimer.id)}
              className="w-full py-1.5 px-3 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Trigger SLA Breach Now (Simulate 4h Expiry)</span>
            </button>
          </div>
        )}

        {/* Exception / Failure Simulator Card */}
        {candidateErrorNode && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                <AlertOctagon className="w-3.5 h-3.5 text-red-500" />
                <span>Exception &amp; Boundary Handler</span>
              </span>
              <span className="text-[11px] font-mono text-slate-500">
                #{candidateErrorNode.id}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-600 m-0">
              Simulate an unhandled exception or decline error to test boundary event rollback saga logic.
            </p>
            <button
              type="button"
              onClick={() => onTriggerException(candidateErrorNode.id, 'PAYMENT_DECLINED')}
              className="w-full py-1.5 px-3 bg-white hover:bg-red-50 text-red-700 border border-red-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Simulate Error ({candidateErrorNode.name.slice(0, 24)}...)</span>
            </button>
          </div>
        )}
      </div>

      {/* 3. Subtabs: Timeline | Variables | Tokens */}
      <div className="flex border-b border-slate-200 bg-slate-50 text-xs font-medium">
        <button
          type="button"
          onClick={() => setActiveSubTab('timeline')}
          className={`flex-1 py-2 text-center transition-colors border-b-2 ${
            activeSubTab === 'timeline'
              ? 'border-blue-600 text-blue-600 bg-white font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Timeline &amp; Audit ({logs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('variables')}
          className={`flex-1 py-2 text-center transition-colors border-b-2 ${
            activeSubTab === 'variables'
              ? 'border-blue-600 text-blue-600 bg-white font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Variables ({Object.keys(variables).length})
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('tokens')}
          className={`flex-1 py-2 text-center transition-colors border-b-2 ${
            activeSubTab === 'tokens'
              ? 'border-blue-600 text-blue-600 bg-white font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Tokens ({tokens.length})
        </button>
      </div>

      {/* 4. Subtab Content */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {/* Timeline Tab */}
        {activeSubTab === 'timeline' && (
          <div className="p-4 space-y-3">
            {logs.map((log) => (
              <div
                key={log.id}
                className="flex items-start gap-2.5 text-xs pb-3 border-b border-slate-100 last:border-none"
              >
                <div className="mt-0.5 shrink-0">
                  {log.level === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  ) : log.level === 'warn' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  ) : log.level === 'error' ? (
                    <AlertOctagon className="w-3.5 h-3.5 text-red-600" />
                  ) : (
                    <div className="w-2 h-2 rounded-full bg-blue-500 my-1 mx-0.5" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">
                      {log.nodeName || 'Process Engine'}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">
                      {new Date(log.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>

                  <p className="text-slate-700 m-0 leading-relaxed break-words">
                    {log.message}
                  </p>

                  {log.nodeId && (
                    <button
                      type="button"
                      onClick={() => onFocusNode(log.nodeId!)}
                      className="text-[10px] font-mono text-blue-600 hover:text-blue-800 underline block"
                    >
                      Focus #{log.nodeId} on diagram
                    </button>
                  )}

                  {log.details && (
                    <pre className="text-[10.5px] font-mono bg-slate-900 text-slate-300 p-2 rounded-md overflow-x-auto max-h-32 m-0 mt-1">
                      {typeof log.details === 'string'
                        ? log.details
                        : JSON.stringify(log.details, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Variables Tab */}
        {activeSubTab === 'variables' && (
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Process Variables Data Store
              </span>
              {editingVariables ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingVariables(false)}
                    className="text-xs text-slate-500 hover:text-slate-700 px-2 py-1"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={saveEditVariables}
                    className="text-xs bg-blue-600 text-white font-medium px-2.5 py-1 rounded-md hover:bg-blue-500"
                  >
                    Save Changes
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={startEditVariables}
                  className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                >
                  Edit Variables JSON
                </button>
              )}
            </div>

            {editingVariables ? (
              <div className="space-y-2">
                <textarea
                  value={variablesJsonDraft}
                  onChange={(e) => setVariablesJsonDraft(e.target.value)}
                  rows={14}
                  className="w-full p-3 font-mono text-xs bg-slate-900 text-emerald-300 rounded-lg border border-slate-700 leading-relaxed focus:outline-none"
                />
                {varJsonError && (
                  <div className="text-xs text-red-600">{varJsonError}</div>
                )}
              </div>
            ) : (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                {Object.entries(variables).map(([key, val]) => (
                  <div
                    key={key}
                    className="p-2.5 flex items-start justify-between gap-3 text-xs hover:bg-slate-50 transition-colors"
                  >
                    <span className="font-mono font-semibold text-slate-800 shrink-0">
                      {key}
                    </span>
                    <div className="font-mono text-right text-slate-600 truncate max-w-[200px]">
                      {typeof val === 'object' ? (
                        <span className="text-blue-700">{JSON.stringify(val)}</span>
                      ) : typeof val === 'number' ? (
                        <span className="text-emerald-700 font-bold">{val}</span>
                      ) : typeof val === 'boolean' ? (
                        <span className="text-purple-700 font-bold">{String(val)}</span>
                      ) : (
                        <span>"{String(val)}"</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tokens Tab */}
        {activeSubTab === 'tokens' && (
          <div className="p-4 space-y-3">
            <div className="text-xs text-slate-500 mb-2">
              Every BPMN execution token represents an active execution pointer in the workflow.
            </div>

            {tokens.map((token) => (
              <div
                key={token.id}
                className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                  token.state === 'active'
                    ? 'border-blue-500/80 bg-blue-50/40'
                    : token.state === 'waiting_user'
                    ? 'border-sky-500/80 bg-sky-50/40'
                    : 'border-slate-200 bg-slate-50 opacity-60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <GitBranch className="w-3.5 h-3.5 text-blue-600" />
                    <span>Token #{token.tokenId}</span>
                  </span>
                  <span
                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded font-medium uppercase ${
                      token.state === 'active'
                        ? 'bg-blue-600 text-white'
                        : token.state === 'waiting_user'
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {token.state}
                  </span>
                </div>

                <div className="flex items-center justify-between text-slate-600 text-[11px]">
                  <span>Current Node:</span>
                  <button
                    type="button"
                    onClick={() => onFocusNode(token.currentNodeId)}
                    className="font-mono text-blue-700 hover:underline"
                  >
                    #{token.currentNodeId}
                  </button>
                </div>

                <div className="text-[10.5px] font-mono text-slate-400">
                  Path: {token.history.join(' → ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 5. Bottom Quick Action Footer */}
      <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onReset}
          className="flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 px-2 py-1.5 transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Reset Run</span>
        </button>

        <button
          type="button"
          onClick={onStepForward}
          disabled={status === 'completed'}
          className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Execute Step</span>
        </button>
      </div>
    </div>
  );
};
