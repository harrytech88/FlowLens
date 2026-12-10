/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Loader2, Play, Send, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { askAssistant, AssistantEdits, AssistantReply, ChatTurn } from '../ai/assistant';
import { detectLang, Lang, loadLang, saveLang, strings } from '../ai/i18n';
import { LlmUnavailableError } from '../ai/llmClient';
import { RunSnapshot } from '../hooks/useFlowableRun';
import { ParsedBpmnDiagram } from '../types/bpmn';

interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  error?: boolean;
  reply?: AssistantReply;
  editState?: 'pending' | 'applied' | 'dismissed';
  undoXml?: string;
}

export type AssistantApplyResult =
  | { prevXml: string; warnings: string[] }
  | { error: string }
  | { cancelled: true };

interface Props {
  isOpen: boolean;
  diagram: ParsedBpmnDiagram;
  selection: { nodeIds: string[]; flowIds: string[] };
  run: RunSnapshot | null;
  onClose: () => void;
  /** Select (and focus) elements on the canvas */
  onSelectIds: (ids: string[]) => void;
  /** Review and apply edits to the XML; resolves after the diff dialog is confirmed or cancelled */
  onApplyEdits: (edits: AssistantEdits) => Promise<AssistantApplyResult>;
  onRestoreXml: (xml: string) => void;
  /** Start the active process with the generated test variables. */
  onRunWithVariables?: (vars: Record<string, unknown>) => void;
}

/** Minimal markdown: paragraphs, "-" lists, **bold**, `code`. */
const Inline: React.FC<{ text: string; isId: (s: string) => boolean; onId: (s: string) => void }> = ({ text, isId, onId }) => (
  <>
    {text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
      p.startsWith('**') && p.endsWith('**') && p.length > 4 ? (
        <strong key={i}>{p.slice(2, -2)}</strong>
      ) : p.startsWith('`') && p.endsWith('`') && p.length > 2 && isId(p.slice(1, -1)) ? (
        <button
          key={i}
          type="button"
          onClick={() => onId(p.slice(1, -1))}
          title="Show on canvas"
          className="px-1 py-0.5 rounded bg-violet-50 border border-violet-200 text-[11px] font-mono text-violet-800 hover:bg-violet-100"
        >
          {p.slice(1, -1)}
        </button>
      ) : p.startsWith('`') && p.endsWith('`') && p.length > 2 ? (
        <code key={i} className="px-1 py-0.5 rounded bg-slate-100 text-[11px] font-mono text-slate-800">
          {p.slice(1, -1)}
        </code>
      ) : (
        <React.Fragment key={i}>{p}</React.Fragment>
      )
    )}
  </>
);

const Markdown: React.FC<{ text: string; isId: (s: string) => boolean; onId: (s: string) => void }> = ({ text, isId, onId }) => {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) {
      blocks.push(
        <ul key={blocks.length} className="list-disc pl-5 my-1 space-y-0.5">
          {list.map((l, i) => (
            <li key={i}>
              <Inline text={l} isId={isId} onId={onId} />
            </li>
          ))}
        </ul>
      );
      list = [];
    }
  };
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) list.push(m[1]);
    else {
      flush();
      if (line.trim()) {
        const h = line.match(/^#{1,4}\s+(.*)$/);
        blocks.push(
          <p key={blocks.length} className={`my-1 ${h ? 'font-semibold' : ''}`}>
            <Inline text={h ? h[1] : line} isId={isId} onId={onId} />
          </p>
        );
      }
    }
  }
  flush();
  return <>{blocks}</>;
};

export const AssistantPanel: React.FC<Props> = ({
  isOpen,
  diagram,
  selection,
  run,
  onClose,
  onSelectIds,
  onApplyEdits,
  onRestoreXml,
  onRunWithVariables,
}) => {
  const [lang, setLang] = useState<Lang>(loadLang);
  const t = strings(lang);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const selCount = selection.nodeIds.length + selection.flowIds.length;
  const [scope, setScope] = useState<'all' | 'selection'>('all');
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);

  // follow the selection: something selected -> ask about it, nothing -> whole flow
  useEffect(() => {
    setScope(selCount ? 'selection' : 'all');
  }, [selCount]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  const names = useMemo(() => {
    const m = new Map<string, string>();
    diagram.nodes.forEach((n) => m.set(n.id, n.name || n.id));
    diagram.sequenceFlows.forEach((f) => m.set(f.id, f.name || f.id));
    return m;
  }, [diagram]);

  const send = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    // reply in the user's language; also switch the UI language when clearly detectable
    const d = detectLang(q);
    if (d && d !== lang) {
      setLang(d);
      saveLang(d);
    }
    const history: ChatTurn[] = messages.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    setMessages((ms) => [...ms, { id: nextId.current++, role: 'user', text: q }]);
    setInput('');
    setBusy(true);
    try {
      const reply = await askAssistant({
        question: q,
        diagram,
        selection: scope === 'selection' ? selection : { nodeIds: [], flowIds: [] },
        run,
        history,
      });
      setMessages((ms) => [
        ...ms,
        { id: nextId.current++, role: 'assistant', text: reply.answer, reply, editState: reply.edits ? 'pending' : undefined },
      ]);
    } catch (e) {
      const text = e instanceof LlmUnavailableError ? t.needsLlm : (e as Error).message;
      setMessages((ms) => [...ms, { id: nextId.current++, role: 'assistant', text, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const [applyingId, setApplyingId] = useState<number | null>(null);
  const apply = async (m: Message) => {
    if (!m.reply?.edits) return;
    setApplyingId(m.id);
    try {
      const r = await onApplyEdits(m.reply.edits);
      if ('cancelled' in r) return;
      if ('error' in r) {
        setMessages((ms) => [...ms, { id: nextId.current++, role: 'assistant', text: r.error, error: true }]);
        return;
      }
      setMessages((ms) => ms.map((x) => (x.id === m.id ? { ...x, editState: 'applied', undoXml: r.prevXml } : x)));
    } finally {
      setApplyingId(null);
    }
  };

  const editLines = (e: AssistantEdits): string[] => [
    ...e.updateNodes.map((u) => {
      const bits = [u.name !== undefined ? `name → "${u.name}"` : '', ...Object.keys(u.changes ?? {})].filter(Boolean);
      return `${t.updNode} ${names.get(u.id) ?? u.id} (${u.id}): ${bits.join(', ')}`;
    }),
    ...e.updateFlows.map((u) => {
      const bits = [u.name !== undefined && `name → "${u.name}"`, u.condition !== undefined && `condition → ${u.condition || '∅'}`, u.isDefault !== undefined && `default=${u.isDefault}`, u.skipExpression !== undefined && 'skip'].filter(Boolean);
      return `${t.updFlow} ${u.id}: ${bits.join(', ')}`;
    }),
    ...e.deleteIds.map((id) => `${t.del} ${names.get(id) ?? id} (${id})`),
    ...(e.add?.nodes.length ? [`${t.add}: ${e.add.nodes.map((n) => n.name || n.catalogId).join(' → ')}`] : []),
  ];

  const quick = (['explain', 'issues', 'improve', 'diagnose', 'testData', 'document'] as const).filter(
    (k) => k !== 'diagnose' || run
  );

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className={`absolute left-3 top-3 bottom-16 w-[400px] max-w-[calc(100%-1.5rem)] z-30 bg-white border border-violet-200 rounded-xl shadow-xl flex-col overflow-hidden ${
        isOpen ? 'flex' : 'hidden'
      }`}
    >
      <div className="px-3 py-2 bg-violet-600 text-white flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="w-4 h-4" /> {t.title}
        </div>
        <div className="flex items-center gap-1">
          <div className="flex rounded-md overflow-hidden border border-violet-400 text-[11px]">
            {(['en', 'vi'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => {
                  setLang(l);
                  saveLang(l);
                }}
                className={`px-1.5 py-0.5 ${lang === l ? 'bg-white text-violet-700 font-semibold' : 'hover:bg-violet-500'}`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <button type="button" title={t.clear} onClick={() => setMessages([])} className="p-1 hover:bg-violet-500 rounded">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={onClose} className="p-1 hover:bg-violet-500 rounded">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scope */}
      <div className="px-3 py-1.5 border-b border-slate-100 flex items-center gap-2 text-[11px]">
        <div className="flex rounded-md bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-2 py-0.5 rounded ${scope === 'all' ? 'bg-white shadow-xs font-medium' : 'text-slate-500'}`}
          >
            {t.scopeAll}
          </button>
          <button
            type="button"
            disabled={!selCount}
            onClick={() => setScope('selection')}
            className={`px-2 py-0.5 rounded disabled:opacity-40 ${scope === 'selection' ? 'bg-white shadow-xs font-medium' : 'text-slate-500'}`}
          >
            {t.scopeSel(selCount)}
          </button>
        </div>
        {scope === 'selection' && selCount > 0 && (
          <span className="truncate text-slate-500 font-mono">
            {[...selection.nodeIds, ...selection.flowIds].map((id) => names.get(id) ?? id).join(', ')}
          </span>
        )}
      </div>

      {/* Conversation */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-3 text-xs text-slate-800">
        {!messages.length && <p className="text-slate-500 leading-relaxed">{t.empty}</p>}
        {messages.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : ''}>
            <div
              className={`max-w-[92%] rounded-lg px-3 py-2 ${
                m.role === 'user' ? 'bg-violet-600 text-white' : m.error ? 'bg-red-50 border border-red-200 text-red-800' : 'bg-slate-50 border border-slate-200'
              }`}
            >
              {m.role === 'user' || m.error ? <span className="whitespace-pre-wrap">{m.text}</span> : <Markdown text={m.text} isId={(s) => names.has(s)} onId={(s) => onSelectIds([s])} />}

              {m.reply?.startVariables && (
                <div className="mt-2 pt-2 border-t border-slate-200">
                  <div className="text-[11px] text-slate-500 mb-1 flex items-center justify-between">
                    <span>{t.startVars}</span>
                    <div className="flex items-center gap-2">
                      {onRunWithVariables && (
                        <button
                          type="button"
                          className="flex items-center gap-1 text-emerald-700 hover:underline"
                          onClick={() => onRunWithVariables(m.reply!.startVariables!)}
                          title="Start the active process with these variables"
                        >
                          <Play className="w-3 h-3" /> Run
                        </button>
                      )}
                      <button
                        type="button"
                        className="flex items-center gap-1 text-violet-700 hover:underline"
                        onClick={() => navigator.clipboard.writeText(JSON.stringify(m.reply!.startVariables))}
                      >
                        <Copy className="w-3 h-3" /> {t.copy}
                      </button>
                    </div>
                  </div>
                  <pre className="m-0 p-2 bg-slate-900 text-emerald-300 rounded text-[11px] overflow-x-auto">
                    {JSON.stringify(m.reply.startVariables, null, 2)}
                  </pre>
                </div>
              )}

              {m.reply?.edits && (
                <div className="mt-2 pt-2 border-t border-slate-200">
                  <div className="text-[11px] font-semibold text-slate-700 mb-1">{t.proposed}</div>
                  <ul className="m-0 pl-4 list-disc text-[11px] text-slate-700 space-y-0.5">
                    {editLines(m.reply.edits).map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                  {m.reply.warnings.length > 0 && (
                    <ul className="m-0 mt-1 pl-4 list-disc text-[11px] text-amber-700">
                      {m.reply.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-2 flex gap-1.5">
                    {m.editState === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void apply(m)}
                          disabled={applyingId === m.id}
                          className="px-2.5 py-1 rounded bg-emerald-600 text-white font-medium hover:bg-emerald-500 disabled:opacity-60 flex items-center gap-1"
                        >
                          {applyingId === m.id && <Loader2 className="w-3 h-3 animate-spin" />}
                          {t.apply}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMessages((ms) => ms.map((x) => (x.id === m.id ? { ...x, editState: 'dismissed' } : x)))}
                          className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200"
                        >
                          {t.dismiss}
                        </button>
                      </>
                    )}
                    {m.editState === 'applied' && (
                      <>
                        <span className="flex items-center gap-1 text-emerald-700 font-medium">
                          <Check className="w-3.5 h-3.5" /> {t.applied}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onRestoreXml(m.undoXml!);
                            setMessages((ms) => ms.map((x) => (x.id === m.id ? { ...x, editState: 'pending', undoXml: undefined } : x)));
                          }}
                          className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200"
                        >
                          <Undo2 className="w-3 h-3" /> {t.undo}
                        </button>
                      </>
                    )}
                    {m.editState === 'dismissed' && <span className="text-slate-400">{t.dismiss}</span>}
                  </div>
                </div>
              )}

              {m.reply && m.reply.suggestions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {m.reply.suggestions.map((s, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => send(s)}
                      className="px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-violet-800 hover:bg-violet-100 text-[11px] text-left"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-1.5 text-slate-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t.thinking}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Quick actions + input */}
      <div className="border-t border-slate-100 px-3 pt-2 pb-3 space-y-2">
        <div className="flex flex-wrap gap-1">
          {quick.map((k) => (
            <button
              key={k}
              type="button"
              disabled={busy}
              onClick={() => send(t.quickPrompt[k])}
              className="px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-[11px] disabled:opacity-50"
            >
              {t.quick[k]}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5 items-end">
          <textarea
            value={input}
            rows={2}
            placeholder={t.placeholder}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(input);
              }
            }}
            className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-violet-500 resize-none"
          />
          <button
            type="button"
            disabled={busy || !input.trim()}
            onClick={() => send(input)}
            title={t.send}
            className="p-2 rounded-lg bg-violet-600 text-white hover:bg-violet-500 disabled:opacity-40"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
