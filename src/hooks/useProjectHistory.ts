/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ProjectFile } from '../types/bpmn';

interface ProjectSnapshot {
  files: ProjectFile[];
  activeFileName: string;
}

interface HistoryOptions {
  limit?: number;
  /** Changes inside this window are grouped into one undo step. */
  coalesceMs?: number;
}

const cloneFiles = (files: ProjectFile[]): ProjectFile[] =>
  files.map((f) => ({ name: f.name, xml: f.xml, kind: f.kind }));

const cloneSnapshot = (snapshot: ProjectSnapshot): ProjectSnapshot => ({
  files: cloneFiles(snapshot.files),
  activeFileName: snapshot.activeFileName,
});

const filesEqual = (a: ProjectFile[], b: ProjectFile[]) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Project-level undo/redo with typing coalescing.
 *
 * A burst of XML changes (typing in the DMN table, inspector fields, dragging)
 * becomes one history entry after a short idle window. File create/rename/delete
 * and switching files are captured as their own steps.
 */
export function useProjectHistory(
  files: ProjectFile[],
  activeFileName: string,
  setFiles: React.Dispatch<React.SetStateAction<ProjectFile[]>>,
  setActiveFileName: React.Dispatch<React.SetStateAction<string>>,
  { limit = 60, coalesceMs = 600 }: HistoryOptions = {}
) {
  const currentRef = useRef<ProjectSnapshot>({ files: cloneFiles(files), activeFileName });
  const lastStableRef = useRef<ProjectSnapshot>({ files: cloneFiles(files), activeFileName });
  const pendingRef = useRef<{ snapshot: ProjectSnapshot; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const pastRef = useRef<ProjectSnapshot[]>([]);
  const futureRef = useRef<ProjectSnapshot[]>([]);
  const applyingRef = useRef(false);
  const [, forceRender] = useState(0);

  const bump = useCallback(() => forceRender((n) => n + 1), []);

  const flush = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) {
      lastStableRef.current = cloneSnapshot(currentRef.current);
      return;
    }
    if (pending.timer) clearTimeout(pending.timer);
    pendingRef.current = null;

    const current = currentRef.current;
    if (!filesEqual(pending.snapshot.files, current.files)) {
      pastRef.current.push(cloneSnapshot(pending.snapshot));
      if (pastRef.current.length > limit) pastRef.current.shift();
      futureRef.current = [];
      bump();
    }
    lastStableRef.current = cloneSnapshot(current);
  }, [bump, limit]);

  // Watch edits and create a history checkpoint after the user pauses.
  useEffect(() => {
    const current: ProjectSnapshot = { files: cloneFiles(files), activeFileName };
    currentRef.current = current;

    if (applyingRef.current) {
      applyingRef.current = false;
      lastStableRef.current = cloneSnapshot(current);
      return;
    }

    if (filesEqual(current.files, lastStableRef.current.files)) {
      // Only the active file changed: no history entry, but keep the snapshot current.
      if (pendingRef.current) flush();
      lastStableRef.current = { ...lastStableRef.current, activeFileName };
      return;
    }

    if (!pendingRef.current) {
      pendingRef.current = { snapshot: cloneSnapshot(lastStableRef.current), timer: null };
      futureRef.current = [];
      bump();
    }
    if (pendingRef.current.timer) clearTimeout(pendingRef.current.timer);
    pendingRef.current.timer = setTimeout(() => flush(), coalesceMs);
  }, [files, activeFileName, coalesceMs, flush, bump]);

  const undo = useCallback(() => {
    flush();
    const prev = pastRef.current.pop();
    if (!prev) return false;
    futureRef.current.push(cloneSnapshot(currentRef.current));
    applyingRef.current = true;
    setFiles(prev.files);
    setActiveFileName(prev.activeFileName);
    bump();
    return true;
  }, [flush, setFiles, setActiveFileName, bump]);

  const redo = useCallback(() => {
    flush();
    const next = futureRef.current.pop();
    if (!next) return false;
    pastRef.current.push(cloneSnapshot(currentRef.current));
    applyingRef.current = true;
    setFiles(next.files);
    setActiveFileName(next.activeFileName);
    bump();
    return true;
  }, [flush, setFiles, setActiveFileName, bump]);

  return {
    undo,
    redo,
    canUndo: pastRef.current.length > 0 || pendingRef.current !== null,
    canRedo: futureRef.current.length > 0,
  };
}
