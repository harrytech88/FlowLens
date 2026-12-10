/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { FLOWABLE_NODE_CATALOG } from '../data/flowableNodeCatalog';
import { ParsedBpmnDiagram } from '../types/bpmn';
import { NodeChanges } from '../utils/bpmnEditor';
import { buildPlanPrompt } from './planPrompt';
import { sanitizePlan } from './planSanitizer';

export const DEFAULT_MAX_NODES = 10;
export const HARD_MAX_NODES = 50;
const MAX_KEY = 'flowlens.ai.maxNodes';

export const clampMaxNodes = (n: number) =>
  Number.isFinite(n) ? Math.min(HARD_MAX_NODES, Math.max(1, Math.round(n))) : DEFAULT_MAX_NODES;
export const loadMaxNodes = () => clampMaxNodes(parseInt(localStorage.getItem(MAX_KEY) ?? '', 10));
export const saveMaxNodes = (n: number) => localStorage.setItem(MAX_KEY, String(clampMaxNodes(n)));
/** Use this as `from` / `to` in a connection to refer to the node selected on the canvas. */
export const SELECTED = 'SELECTED';

export interface PlannedNode {
  /** Local alias used by connections (e.g. "n1"). */
  ref: string;
  /** id from FLOWABLE_NODE_CATALOG */
  catalogId: string;
  name?: string;
  /** For boundary events: ref of a planned node, or the id of an existing activity. */
  host?: string;
  changes?: NodeChanges;
}

export interface PlannedConnection {
  /** ref of a planned node, an existing node id, or SELECTED */
  from: string;
  to: string;
  name?: string;
  condition?: string;
  isDefault?: boolean;
}

export interface NodePlan {
  nodes: PlannedNode[];
  connections: PlannedConnection[];
  rationale?: string;
  warnings?: string[];
}

export interface NodeAssistantContext {
  diagram: ParsedBpmnDiagram;
  selectedNodeId?: string | null;
  /** Upper bound of nodes in one plan (user setting). */
  maxNodes?: number;
}

export interface LlmStatus {
  configured: boolean;
  model?: string;
  baseUrl?: string;
}

export async function fetchLlmStatus(): Promise<LlmStatus> {
  try {
    const r = await fetch('/llm/status');
    return r.ok ? await r.json() : { configured: false };
  } catch {
    return { configured: false };
  }
}

/**
 * "Describe a flow in words -> up to ctx.maxNodes configured nodes".
 * Implementations may be swapped with `registerNodeAssistant()`.
 */
export interface NodeAssistant {
  readonly label: string;
  plan(prompt: string, ctx: NodeAssistantContext): Promise<NodePlan>;
}

/** Offline fallback: keyword match against the catalog -> a single node. */
export const keywordAssistant: NodeAssistant = {
  label: 'Keyword matcher (no LLM configured)',
  async plan(prompt) {
    // Vietnamese hints -> English keywords the catalog understands
    const VI: Array<[RegExp, string]> = [
      [/phê duyệt|duyệt|xét duyệt|người dùng|nhập liệu|biểu mẫu/, 'approve review human form'],
      [/gọi api|gọi dịch vụ|http|webhook|yêu cầu http/, 'api http rest call'],
      [/gửi (e-?mail|thư|mail)|email|thông báo/, 'email mail notify'],
      [/chờ|hẹn giờ|trì hoãn|thời gian|quá hạn|sla/, 'wait delay timer sla timeout'],
      [/kịch bản|mã|tính toán|script/, 'script code compute calculate'],
      [/điều kiện|nếu|rẽ nhánh|quyết định/, 'if branch decision condition'],
      [/song song|đồng thời/, 'fork join concurrent'],
      [/lỗi|ngoại lệ|thất bại/, 'error catch failure'],
      [/quy tắc|bảng quyết định/, 'rule decision'],
    ];
    const hints = VI.filter(([re]) => re.test(prompt.toLowerCase())).map(([, k]) => k).join(' ');
    const p = (prompt + ' ' + hints).toLowerCase();
    let best = { score: 0, id: 'task' };
    for (const e of FLOWABLE_NODE_CATALOG) {
      const hay = [e.label, e.description, e.element, ...(e.keywords ?? [])].join(' ').toLowerCase();
      let score = 0;
      for (const w of p.split(/\W+/).filter((w) => w.length > 2)) if (hay.includes(w)) score++;
      for (const k of e.keywords ?? []) if (p.includes(k)) score += 3;
      if (score > best.score) best = { score, id: e.id };
    }
    const urlMatch = prompt.match(/https?:\/\/\S+/);
    const changes: NodeChanges | undefined =
      urlMatch && best.id === 'serviceTask-http'
        ? { fields: [{ name: 'requestUrl', kind: 'string', value: urlMatch[0] }] }
        : undefined;
    return {
      nodes: [{ ref: 'n1', catalogId: best.id, changes }],
      connections: [{ from: SELECTED, to: 'n1' }],
      rationale: 'Keyword matching only creates one node. Set LLM_API_KEY (and optionally LLM_BASE_URL / LLM_MODEL) to generate whole flows.',
    };
  },
};

/**
 * LLM assistant: the dev server (vite.config.ts) forwards the prompt to Gemini and keeps the
 * API key server-side. The prompt contains the complete node catalog.
 */
export const llmAssistant: NodeAssistant = {
  label: 'LLM',
  async plan(prompt, ctx) {
    const { system, user } = buildPlanPrompt(prompt, ctx);
    let res: Response;
    try {
      res = await fetch('/llm/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ system, prompt: user }),
      });
    } catch {
      return keywordAssistant.plan(prompt, ctx);
    }
    if (res.status === 503 || res.status === 404) return keywordAssistant.plan(prompt, ctx);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || `LLM request failed (${res.status})`);
    let raw: unknown;
    try {
      // some providers wrap JSON in a markdown fence
      const t = String(body.text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
      raw = JSON.parse(t);
    } catch {
      throw new Error('The model did not return valid JSON. Try rephrasing the prompt.');
    }
    return sanitizePlan(raw, ctx);
  },
};

let current: NodeAssistant = llmAssistant;
export const registerNodeAssistant = (a: NodeAssistant) => {
  current = a;
};
export const getNodeAssistant = () => current;
