/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

/**
 * Thin client for the Flowable REST API (process-api).
 * Mirrors the calls used by /runner/index.html. In dev the Vite server proxies
 * `/api/*` to Flowable (see vite.config.ts) so the browser never hits CORS.
 */

export interface FlowableConfig {
  baseUrl: string;
  username: string;
  password: string;
}

export const DEFAULT_FLOWABLE_CONFIG: FlowableConfig = {
  baseUrl: '/api',
  username: 'admin',
  password: 'test',
};

const CONFIG_KEY = 'flowlens.flowable.config';

export function loadFlowableConfig(): FlowableConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) return { ...DEFAULT_FLOWABLE_CONFIG, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return DEFAULT_FLOWABLE_CONFIG;
}

export function saveFlowableConfig(cfg: FlowableConfig) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

export class FlowableError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// ---- Response shapes (only the fields we use) ----
export interface ProcessDefinition {
  id: string;
  key: string;
  name?: string;
  version: number;
  deploymentId: string;
  resourceName?: string;
  description?: string;
}

export interface HistoricInstance {
  id: string;
  processDefinitionId: string;
  processDefinitionKey?: string;
  businessKey?: string;
  startTime: string;
  endTime?: string | null;
  deleteReason?: string | null;
}

export interface HistoricActivity {
  id: string;
  activityId: string;
  activityName?: string;
  activityType: string;
  processInstanceId: string;
  processDefinitionId: string;
  startTime: string;
  endTime?: string | null;
  durationInMillis?: number | null;
  assignee?: string | null;
  taskId?: string | null;
  calledProcessInstanceId?: string | null;
}

export interface RuntimeInstance {
  id: string;
  processDefinitionId: string;
  processDefinitionKey?: string;
  businessKey?: string;
  startTime: string;
  suspended?: boolean;
}

export interface InstanceQuery {
  processDefinitionKey?: string;
  businessKey?: string;
  /** true = finished only, false = running only, undefined = both (historic query only) */
  finished?: boolean;
  size?: number;
}

export interface FlowableTask {
  id: string;
  name: string;
  assignee?: string | null;
  processInstanceId: string;
  taskDefinitionKey: string;
  createTime: string;
  dueDate?: string | null;
  description?: string | null;
}

export interface FlowableVariable {
  name: string;
  value: unknown;
  type?: string;
}

export type JobKind = 'jobs' | 'timer-jobs' | 'deadletter-jobs';

export interface FlowableJob {
  id: string;
  kind: JobKind;
  elementId?: string;
  elementName?: string;
  retries?: number;
  dueDate?: string | null;
  exceptionMessage?: string | null;
}

export interface Paged<T> {
  data: T[];
}

export function createFlowableClient(cfg: FlowableConfig) {
  const auth = 'Basic ' + btoa(`${cfg.username}:${cfg.password}`);

  async function raw(method: string, path: string, body?: unknown, form?: FormData): Promise<Response> {
    const headers: Record<string, string> = { Authorization: auth };
    let payload: BodyInit | undefined;
    if (form) payload = form;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res: Response;
    try {
      // An absolute URL would be blocked by CORS in the browser, so route it through the dev
      // server's /api proxy and tell the proxy where to forward it.
      let url = cfg.baseUrl.replace(/\/$/, '') + path;
      if (/^https?:\/\//i.test(cfg.baseUrl) && typeof window !== 'undefined' && new URL(cfg.baseUrl).origin !== window.location.origin) {
        headers['X-Flowable-Target'] = cfg.baseUrl.replace(/\/$/, '');
        url = '/api' + path;
      }
      res = await fetch(url, { method, headers, body: payload });
    } catch (e) {
      throw new FlowableError(
        `Cannot reach Flowable at ${cfg.baseUrl}: ${(e as Error).message}`,
        0
      );
    }
    if (!res.ok) {
      let msg = `${res.status} ${res.statusText}`;
      try {
        const j = await res.clone().json();
        msg = j.message || msg;
        if (j.exception && j.exception !== j.message) msg += ' — ' + String(j.exception).replace(/\s+/g, ' ').slice(0, 400);
      } catch {
        /* not json */
      }
      throw new FlowableError(msg, res.status);
    }
    return res;
  }

  async function json<T>(method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
    const res = await raw(method, path, body, form);
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  const list = async <T>(path: string): Promise<T[]> => (await json<Paged<T>>('GET', path)).data ?? [];
  const quiet = async <T>(p: Promise<T[]>): Promise<T[]> => p.catch(() => []);
  const toVars = (v: Record<string, unknown> = {}) =>
    Object.entries(v).map(([name, value]) => ({ name, value }));

  return {
    // ---------- Repository ----------
    /** Register (deploy) one or more BPMN files in a single deployment. */
    async deploy(files: Array<{ name: string; content: string | Blob }>) {
      const form = new FormData();
      for (const f of files) {
        const blob = typeof f.content === 'string' ? new Blob([f.content], { type: 'application/xml' }) : f.content;
        form.append('file', blob, f.name);
      }
      return json<{ id: string; name?: string }>('POST', '/repository/deployments', undefined, form);
    },

    /** Unregister: removes the deployment (and with cascade its running/historic instances). */
    async deleteDeployment(deploymentId: string, cascade = true) {
      await raw('DELETE', `/repository/deployments/${deploymentId}${cascade ? '?cascade=true' : ''}`);
    },

    listDefinitions: () =>
      list<ProcessDefinition>('/repository/process-definitions?latest=true&size=100&sort=name'),

    async getDefinitionXml(definitionId: string): Promise<string> {
      const res = await raw('GET', `/repository/process-definitions/${definitionId}/resourcedata`);
      return res.text();
    },

    // ---------- Runtime ----------
    startProcess: (key: string, variables?: Record<string, unknown>) =>
      json<{ id: string; processDefinitionId: string }>('POST', '/runtime/process-instances', {
        processDefinitionKey: key,
        variables: toVars(variables),
      }),

    completeTask: (taskId: string, variables?: Record<string, unknown>) =>
      json<void>('POST', `/runtime/tasks/${taskId}`, { action: 'complete', variables: toVars(variables) }),

    async sendMessage(processInstanceId: string, messageName: string) {
      const ex = await list<{ id: string }>(
        `/runtime/executions?processInstanceId=${processInstanceId}&messageEventSubscriptionName=${encodeURIComponent(messageName)}`
      );
      if (!ex.length) throw new FlowableError(`No execution waiting for message "${messageName}"`, 404);
      await json('PUT', `/runtime/executions/${ex[0].id}`, { action: 'messageEventReceived', messageName });
    },

    async sendSignal(signalName: string) {
      await json('PUT', '/runtime/executions', { action: 'signalEventReceived', signalName });
    },

    // ---------- Monitoring ----------
    async listRuntimeInstances(query: InstanceQuery = {}): Promise<RuntimeInstance[]> {
      const params = new URLSearchParams({ size: String(query.size ?? 50) });
      if (query.processDefinitionKey) params.set('processDefinitionKey', query.processDefinitionKey);
      if (query.businessKey) params.set('businessKey', query.businessKey);
      const rows = await quiet(list<RuntimeInstance>(`/runtime/process-instances?${params}`));
      return rows.sort((a, b) => String(b.startTime).localeCompare(String(a.startTime)));
    },
    async listHistoricInstances(query: InstanceQuery = {}): Promise<HistoricInstance[]> {
      const params = new URLSearchParams({ size: String(query.size ?? 50) });
      if (query.processDefinitionKey) params.set('processDefinitionKey', query.processDefinitionKey);
      if (query.businessKey) params.set('businessKey', query.businessKey);
      if (query.finished !== undefined) params.set('finished', String(query.finished));
      const rows = await quiet(list<HistoricInstance>(`/history/historic-process-instances?${params}`));
      return rows.sort((a, b) => String(b.startTime).localeCompare(String(a.startTime)));
    },
    async suspendProcessInstance(id: string, suspend: boolean) {
      await json('PUT', `/runtime/process-instances/${id}`, { action: suspend ? 'suspend' : 'activate' });
    },
    async deleteProcessInstance(id: string, reason = 'Deleted from FlowLens') {
      await raw('DELETE', `/runtime/process-instances/${id}?deleteReason=${encodeURIComponent(reason)}`);
    },
    async deleteHistoricProcessInstance(id: string) {
      await raw('DELETE', `/history/historic-process-instances/${id}`);
    },
    getHistoricInstance: (pid: string) => json<HistoricInstance>('GET', `/history/historic-process-instances/${pid}`),
    listChildInstances: (pid: string) =>
      quiet(list<{ id: string; processDefinitionId: string }>(`/runtime/process-instances?superProcessInstanceId=${pid}`)),
    listTasks: (pid: string) => quiet(list<FlowableTask>(`/runtime/tasks?processInstanceId=${pid}`)),
    listActivities: (pid: string) =>
      quiet(list<HistoricActivity>(`/history/historic-activity-instances?processInstanceId=${pid}&sort=startTime&size=500`)),
    async listVariables(pid: string): Promise<FlowableVariable[]> {
      const rows = await quiet(
        list<{ variable: FlowableVariable }>(`/history/historic-variable-instances?processInstanceId=${pid}&size=200`)
      );
      return rows.map((r) => r.variable);
    },
    async listJobs(pid: string): Promise<FlowableJob[]> {
      const kinds: JobKind[] = ['jobs', 'timer-jobs', 'deadletter-jobs'];
      const all = await Promise.all(
        kinds.map(async (kind) =>
          (await quiet(list<Omit<FlowableJob, 'kind'>>(`/management/${kind}?processInstanceId=${pid}`))).map((j) => ({
            ...j,
            kind,
          }))
        )
      );
      return all.flat();
    },
    async jobAction(kind: JobKind, id: string) {
      if (kind === 'jobs') await json('POST', `/management/jobs/${id}`, { action: 'execute' });
      else await json('POST', `/management/${kind}/${id}`, { action: 'move' });
    },
    async jobStacktrace(kind: JobKind, id: string): Promise<string> {
      return (await raw('GET', `/management/${kind}/${id}/exception-stacktrace`)).text();
    },
  };
}

export type FlowableClient = ReturnType<typeof createFlowableClient>;
