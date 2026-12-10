/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { useEffect, useRef, useState } from 'react';
import { ProjectFile } from '../types/bpmn';

export type SyncStatus = 'connecting' | 'connected' | 'offline';

interface Options {
  files: ProjectFile[];
  activeFileName: string;
  activeProcessId: string | null;
  selectionIds: string[];
  /** An MCP agent changed the project: adopt it. */
  onRemoteFiles: (
    files: ProjectFile[],
    activeFileName: string | undefined,
    activeProcessId: string | undefined,
    label: string | undefined
  ) => void;
  /** An MCP agent asked to highlight elements. */
  onRemoteSelect: (ids: string[]) => void;
}

interface RemoteState {
  files?: ProjectFile[];
  activeFileName?: string;
  activeProcessId?: string;
  xml?: string;
  fileName?: string;
  label?: string;
  updatedBy?: string;
}

const post = (path: string, body: unknown) =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function normalizeState(
  st: RemoteState
): { files: ProjectFile[]; activeFileName: string; activeProcessId?: string } | null {
  if (Array.isArray(st.files) && st.files.length) {
    const files = st.files
      .filter((f) => Boolean(f && typeof f.name === 'string' && typeof f.xml === 'string'))
      .map((f) => ({
        name: f.name,
        xml: f.xml,
        kind: f.kind === 'dmn' || /\.dmn$/i.test(f.name) ? ('dmn' as const) : ('bpmn' as const),
      }));
    if (!files.length) return null;
    const active =
      st.activeFileName && files.some((f) => f.name === st.activeFileName)
        ? st.activeFileName
        : files[0].name;
    return { files, activeFileName: active, activeProcessId: st.activeProcessId };
  }
  // Backward compatibility with the old single-file state / SSE event.
  if (typeof st.xml === 'string' && st.xml.trim()) {
    const name = st.fileName || 'project.bpmn20.xml';
    return {
      files: [{ name, xml: st.xml, kind: /\.dmn$/i.test(name) ? 'dmn' : 'bpmn' }],
      activeFileName: name,
    };
  }
  return null;
}

const signature = (files: ProjectFile[], activeFileName: string, activeProcessId: string | null) =>
  JSON.stringify({
    activeFileName,
    activeProcessId: activeProcessId ?? '',
    files: files.map((f) => [f.name, f.xml]),
  });

/**
 * Keeps the multi-file project open in the UI mirrored on the MCP server (/flowlens/*, proxied by Vite):
 *  - browser edits/files are pushed (debounced), so agents always read the current project;
 *  - agent edits arrive over Server-Sent Events and replace the open project.
 */
export function useProjectSync({
  files,
  activeFileName,
  activeProcessId,
  selectionIds,
  onRemoteFiles,
  onRemoteSelect,
}: Options): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>('connecting');
  const latest = useRef({ files, activeFileName, activeProcessId, onRemoteFiles, onRemoteSelect });
  latest.current = { files, activeFileName, activeProcessId, onRemoteFiles, onRemoteSelect };
  const lastSynced = useRef<string | null>(null); // project known to be identical on the server
  const ready = useRef(false);

  // ---- connect: reconcile once, then listen for agent changes ----
  useEffect(() => {
    let es: EventSource | null = null;
    let cancelled = false;

    const reconcile = async () => {
      const r = await fetch('/flowlens/state');
      if (!r.ok) throw new Error('state ' + r.status);
      const st: RemoteState = await r.json();
      if (cancelled) return;
      const cur = latest.current;
      const remote = normalizeState(st);
      const localSig = signature(cur.files, cur.activeFileName, cur.activeProcessId);
      if (remote) {
        const remoteSig = signature(
          remote.files,
          remote.activeFileName,
          remote.activeProcessId ?? cur.activeProcessId
        );
        // A persisted project (from the previous UI session, an agent, or disk) wins on load.
        const persisted =
          st.updatedBy === 'agent' || st.updatedBy === 'browser' || st.updatedBy === 'disk';
        if (remoteSig !== localSig) {
          if (persisted) {
            lastSynced.current = remoteSig;
            cur.onRemoteFiles(remote.files, remote.activeFileName, remote.activeProcessId, st.label);
          } else {
            lastSynced.current = localSig;
            await post('/flowlens/browser/state', {
              files: cur.files,
              activeFileName: cur.activeFileName,
              activeProcessId: cur.activeProcessId,
            });
          }
        } else {
          lastSynced.current = localSig;
        }
      } else {
        lastSynced.current = localSig;
        await post('/flowlens/browser/state', {
          files: cur.files,
          activeFileName: cur.activeFileName,
          activeProcessId: cur.activeProcessId,
        });
      }
      ready.current = true;
    };

    const open = () => {
      es = new EventSource('/flowlens/events');
      es.onopen = () => {
        reconcile()
          .then(() => !cancelled && setStatus('connected'))
          .catch(() => !cancelled && setStatus('offline'));
      };
      es.onerror = () => {
        ready.current = false;
        setStatus('offline');
      };
      es.onmessage = (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === 'state' && msg.by === 'agent') {
          const remote = normalizeState(msg);
          const cur = latest.current;
          if (remote) {
            const remoteSig = signature(
              remote.files,
              remote.activeFileName,
              remote.activeProcessId ?? cur.activeProcessId
            );
            if (remoteSig !== signature(cur.files, cur.activeFileName, cur.activeProcessId)) {
              lastSynced.current = remoteSig;
              cur.onRemoteFiles(remote.files, remote.activeFileName, remote.activeProcessId, msg.label);
            }
          }
        } else if (msg.type === 'select') {
          latest.current.onRemoteSelect(Array.isArray(msg.ids) ? msg.ids : []);
        }
      };
    };
    open();
    return () => {
      cancelled = true;
      es?.close();
    };
  }, []);

  // ---- push local edits (debounced) ----
  const localSig = signature(files, activeFileName, activeProcessId);
  useEffect(() => {
    if (!ready.current || localSig === lastSynced.current) return;
    const t = setTimeout(() => {
      lastSynced.current = localSig;
      post('/flowlens/browser/state', {
        files: latest.current.files,
        activeFileName: latest.current.activeFileName,
        activeProcessId: latest.current.activeProcessId,
      }).catch(() => setStatus('offline'));
    }, 500);
    return () => clearTimeout(t);
  }, [localSig, status]);

  // ---- selection ----
  const selKey = selectionIds.join('|');
  useEffect(() => {
    if (status !== 'connected') return;
    const t = setTimeout(() => {
      post('/flowlens/browser/selection', { ids: selectionIds }).catch(() => undefined);
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey, status]);

  return status;
}
