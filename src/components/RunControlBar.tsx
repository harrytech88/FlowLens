/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  UserCheck,
  Zap,
} from 'lucide-react';
import { ProcessExecutionState } from '../types/execution';

interface RunControlBarProps {
  executionState: ProcessExecutionState;
  onToggleAutoRun: () => void;
  onStepForward: () => void;
  onReset: () => void;
  onChangeSpeed: (speedMs: number) => void;
  onOpenUserTaskModal: () => void;
  onTriggerSlaBreach: () => void;
  onTriggerSimulatedError: () => void;
}

export const RunControlBar: React.FC<RunControlBarProps> = ({
  executionState,
  onToggleAutoRun,
  onStepForward,
  onReset,
  onChangeSpeed,
  onOpenUserTaskModal,
  onTriggerSlaBreach,
  onTriggerSimulatedError,
}) => {
  const { status, isAutoRunning, speedMs, stepCount, tokens, userTasks, activeTimers } =
    executionState;

  const activeTokensCount = tokens.filter((t) => t.state !== 'completed').length;
  const hasUserTask = userTasks.length > 0;
  const hasTimers = activeTimers.length > 0;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center gap-2 bg-slate-900/95 text-white backdrop-blur-md px-3.5 py-2 rounded-xl shadow-xl border border-slate-700/80 max-w-[94vw] transition-all"
    >
      {/* Playhead Controls */}
      <div className="flex items-center gap-1.5 pr-2.5 border-r border-slate-700">
        <button
          type="button"
          onClick={onToggleAutoRun}
          disabled={status === 'completed'}
          title={isAutoRunning ? 'Pause auto-run (Space)' : 'Start auto-run'}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
            isAutoRunning
              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm'
              : status === 'completed'
              ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
              : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
          }`}
        >
          {isAutoRunning ? (
            <>
              <Pause className="w-3.5 h-3.5 fill-current" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{status === 'idle' ? 'Start Run' : 'Resume'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onStepForward}
          disabled={status === 'completed' || isAutoRunning}
          title="Execute Single BPMN Step"
          className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-slate-200 text-xs font-medium rounded-lg transition-colors cursor-pointer"
        >
          <SkipForward className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Step</span>
        </button>

        <button
          type="button"
          onClick={onReset}
          title="Reset Process to Start"
          className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Speed Selector */}
      <div className="hidden md:flex items-center gap-1 text-[11px] font-mono text-slate-400 pr-2.5 border-r border-slate-700">
        <FastForward className="w-3 h-3 text-slate-500" />
        <select
          value={speedMs}
          onChange={(e) => onChangeSpeed(Number(e.target.value))}
          className="bg-slate-800 text-slate-200 border-none rounded px-1.5 py-1 text-xs focus:outline-none cursor-pointer"
        >
          <option value={2000}>0.5x Slow</option>
          <option value={1200}>1x Normal</option>
          <option value={600}>2x Fast</option>
          <option value={200}>5x Rapid</option>
        </select>
      </div>

      {/* Dynamic Status Badge */}
      <div className="flex items-center gap-2 pl-1">
        {status === 'completed' ? (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-950/80 border border-emerald-500/40 text-emerald-400 text-xs font-medium">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Completed ({stepCount} steps)</span>
          </div>
        ) : status === 'waiting_user' ? (
          <button
            type="button"
            onClick={onOpenUserTaskModal}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-950/90 border border-sky-400 text-sky-300 hover:bg-sky-900 text-xs font-medium animate-pulse transition-colors cursor-pointer"
          >
            <UserCheck className="w-3.5 h-3.5 text-sky-400" />
            <span>User Action Required →</span>
          </button>
        ) : isAutoRunning ? (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-950/60 border border-emerald-600/30 text-emerald-300 text-xs font-mono">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <span>Running · Step {stepCount}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono">
            <span>Step {stepCount}</span>
            {activeTokensCount > 1 && (
              <span className="px-1.5 py-0.5 rounded bg-blue-900/60 text-blue-300 text-[10px] font-semibold border border-blue-700/50">
                {activeTokensCount} Parallel Tokens
              </span>
            )}
          </div>
        )}
      </div>

      {/* Quick Action Simulation Buttons */}
      <div className="flex items-center gap-1.5 pl-1.5 ml-auto border-l border-slate-700">
        {hasTimers && (
          <button
            type="button"
            onClick={onTriggerSlaBreach}
            title="Fast-forward and simulate 4-hour SLA timer breach"
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-amber-900/60 hover:bg-amber-800 text-amber-200 border border-amber-600/60 rounded-md transition-colors cursor-pointer"
          >
            <Clock className="w-3 h-3 text-amber-400" />
            <span className="hidden sm:inline">Trigger SLA Breach</span>
          </button>
        )}

        <button
          type="button"
          onClick={onTriggerSimulatedError}
          title="Simulate service/payment exception to trigger boundary error event"
          className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-red-950/60 hover:bg-red-900 text-red-200 border border-red-700/50 rounded-md transition-colors cursor-pointer"
        >
          <AlertOctagon className="w-3 h-3 text-red-400" />
          <span className="hidden sm:inline">Simulate Exception</span>
        </button>
      </div>
    </div>
  );
};
