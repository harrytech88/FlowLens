/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlowableClient,
  FlowableJob,
  FlowableTask,
  FlowableVariable,
  HistoricActivity,
  HistoricInstance,
  JobKind,
} from '../api/flowable';
import { ParsedBpmnDiagram } from '../types/bpmn';

export interface RunSnapshot {
  instanceId: string;
  instance: HistoricInstance | null;
  finished: boolean;
  activities: HistoricActivity[]; // root + child (call activity) instances
  tasks: FlowableTask[];
  variables: FlowableVariable[];
  jobs: FlowableJob[];
  updatedAt: number;
}

export type NodeRunStatus = 'completed' | 'active' | 'error';

export interface RunOverlay {
  nodeStatus: Record<string, NodeRunStatus>;
  traversedFlowIds: Set<string>;
}

export const EMPTY_OVERLAY: RunOverlay = { nodeStatus: {}, traversedFlowIds: new Set() };

/** Map Flowable trace data onto BPMN element ids of the diagram being displayed. */
export function computeRunOverlay(diagram: ParsedBpmnDiagram, snap: RunSnapshot | null): RunOverlay {
  if (!snap) return EMPTY_OVERLAY;
  const known = new Set(diagram.nodes.map((n) => n.id));
  const nodeStatus: Record<string, NodeRunStatus> = {};

  for (const a of snap.activities) {
    // Only the root instance maps 1:1 to the displayed diagram
    if (a.processInstanceId !== snap.instanceId || !known.has(a.activityId)) continue;
    const prev = nodeStatus[a.activityId];
    if (!a.endTime) nodeStatus[a.activityId] = 'active';
    else if (prev !== 'active') nodeStatus[a.activityId] = 'completed';
  }
  // Flowable records boundary events as soon as the host starts; only show ones that actually fired
  // (i.e. something downstream of them ran).
  for (const n of diagram.nodes) {
    if (n.type !== 'boundaryEvent' || !nodeStatus[n.id]) continue;
    const fired = diagram.sequenceFlows.some((f) => f.sourceRef === n.id && nodeStatus[f.targetRef]);
    if (!fired) delete nodeStatus[n.id];
  }
  for (const j of snap.jobs) {
    const failed = j.kind === 'deadletter-jobs' || (j.exceptionMessage && (j.retries ?? 1) <= 0);
    if (failed && j.elementId && known.has(j.elementId)) nodeStatus[j.elementId] = 'error';
  }

  const traversedFlowIds = new Set<string>();
  for (const f of diagram.sequenceFlows) {
    const s = nodeStatus[f.sourceRef];
    const t = nodeStatus[f.targetRef];
    if (s && t && s !== 'active') traversedFlowIds.add(f.id);
  }
  return { nodeStatus, traversedFlowIds };
}

export function useFlowableRun(client: FlowableClient) {
  const clientRef = useRef(client);
  clientRef.current = client;

  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pidRef = useRef<string | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async (pid?: string) => {
    const id = pid ?? pidRef.current;
    if (!id || inFlight.current) return;
    inFlight.current = true;
    const c = clientRef.current;
    try {
      const [instance, children] = await Promise.all([
        c.getHistoricInstance(id).catch(() => null),
        c.listChildInstances(id),
      ]);
      const ids = [id, ...children.map((x) => x.id)];
      const [acts, tasks, jobs, variables] = await Promise.all([
        Promise.all(ids.map((i) => c.listActivities(i))),
        Promise.all(ids.map((i) => c.listTasks(i))),
        Promise.all(ids.map((i) => c.listJobs(i))),
        c.listVariables(id),
      ]);
      if (pidRef.current !== id) return; // user switched instance meanwhile
      const activities = acts.flat().sort((a, b) => a.startTime.localeCompare(b.startTime));
      setSnapshot({
        instanceId: id,
        instance,
        finished: Boolean(instance?.endTime),
        activities,
        tasks: tasks.flat(),
        variables,
        jobs: jobs.flat(),
        updatedAt: Date.now(),
      });
      setError(instance ? null : `Instance ${id} not found`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
    }
  }, []);

  const attach = useCallback(
    async (pid: string) => {
      pidRef.current = pid;
      setSnapshot(null);
      await refresh(pid);
    },
    [refresh]
  );

  const start = useCallback(
    async (processKey: string, variables?: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        const p = await clientRef.current.startProcess(processKey, variables);
        await attach(p.id);
        return p.id;
      } catch (e) {
        setError((e as Error).message);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [attach]
  );

  const act = useCallback(
    async (fn: () => Promise<unknown>) => {
      setError(null);
      try {
        await fn();
        // Async jobs need a moment before they show up
        await refresh();
        setTimeout(() => void refresh(), 700);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [refresh]
  );

  const completeTask = useCallback(
    (taskId: string, vars?: Record<string, unknown>) => act(() => clientRef.current.completeTask(taskId, vars)),
    [act]
  );
  const sendMessage = useCallback(
    (name: string) => act(() => clientRef.current.sendMessage(pidRef.current!, name)),
    [act]
  );
  const jobAction = useCallback(
    (kind: JobKind, id: string) => act(() => clientRef.current.jobAction(kind, id)),
    [act]
  );

  const clear = useCallback(() => {
    pidRef.current = null;
    setSnapshot(null);
    setError(null);
  }, []);

  // Poll while the instance is running
  const polling = snapshot !== null && !snapshot.finished;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void refresh(), 1500);
    return () => clearInterval(t);
  }, [polling, refresh]);

  return useMemo(
    () => ({ snapshot, error, busy, start, attach, refresh, completeTask, sendMessage, jobAction, clear }),
    [snapshot, error, busy, start, attach, refresh, completeTask, sendMessage, jobAction, clear]
  );
}
