/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

export type ExecutionStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'waiting_user'
  | 'waiting_timer'
  | 'completed'
  | 'terminated'
  | 'error';

export interface ExecutionToken {
  id: string;
  tokenId: number;
  currentNodeId: string;
  scopeId: string; // root process ID or subProcess ID
  state: 'active' | 'waiting_user' | 'waiting_timer' | 'completed' | 'error';
  parentTokenId?: string;
  createdAt: number;
  history: string[]; // Node IDs visited in order
}

export interface ExecutionLogEntry {
  id: string;
  timestamp: number;
  nodeId?: string;
  nodeName?: string;
  nodeType?: string;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
  details?: Record<string, any> | string;
}

export interface UserTaskInstance {
  id: string;
  nodeId: string;
  name: string;
  documentation?: string;
  assignee?: string;
  candidateGroups?: string;
  dueDate?: string;
  priority?: string;
  formProperties: Array<{
    id: string;
    name: string;
    type: string;
    required?: boolean;
    readable?: boolean;
    writable?: boolean;
    expression?: string;
    variable?: string;
    defaultExpression?: string;
  }>;
  formValues: Record<string, any>;
  tokenId: string;
  createdAt: number;
}

export interface ActiveTimerInstance {
  id: string;
  boundaryNodeId: string;
  attachedToNodeId: string;
  durationText: string;
  durationSeconds: number;
  remainingSeconds: number;
  cancelActivity: boolean;
  isSla: boolean;
  tokenId: string;
}

export interface ProcessExecutionState {
  instanceId: string;
  status: ExecutionStatus;
  variables: Record<string, any>;
  tokens: ExecutionToken[];
  completedNodeIds: string[];
  activeNodeIds: string[];
  activeFlowIds: string[];
  traversedFlowIds: string[];
  userTasks: UserTaskInstance[];
  activeTimers: ActiveTimerInstance[];
  logs: ExecutionLogEntry[];
  stepCount: number;
  startedAt?: number;
  endedAt?: number;
  speedMs: number; // delay between auto steps in ms (e.g. 1000 = 1s)
  isAutoRunning: boolean;
}
