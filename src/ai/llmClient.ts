/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

/** Thin client of the dev server's /llm/plan endpoint (see vite.config.ts). */
export class LlmUnavailableError extends Error {
  constructor() {
    super('LLM is not configured on the dev server (set LLM_API_KEY).');
  }
}

export interface LlmTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** `history` = earlier turns (oldest first); `prompt` is the latest user message. */
export async function callLlmJson(system: string, prompt: string, history: LlmTurn[] = []): Promise<any> {
  let res: Response;
  try {
    res = await fetch('/llm/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ system, prompt, history }),
    });
  } catch {
    throw new LlmUnavailableError();
  }
  if (res.status === 503 || res.status === 404) throw new LlmUnavailableError();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `LLM request failed (${res.status})`);
  const text = String(body.text ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/, '');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The model did not return valid JSON. Try rephrasing the question.');
  }
}
