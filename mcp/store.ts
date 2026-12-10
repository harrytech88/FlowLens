/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import fs from 'node:fs';
import path from 'node:path';
import type { ServerResponse } from 'node:http';
import type { ProjectFile } from '../src/types/bpmn';
import { createBlankProcessXml } from '../src/utils/bpmnEditor';
import { fileKind } from '../src/utils/projectFiles';

export type Writer = 'browser' | 'agent' | 'disk' | 'init';

export interface ProjectState {
  files: ProjectFile[];
  activeFileName: string;
  activeProcessId?: string;
  /** XML of the active file (kept for compatibility with single-file clients/tools). */
  xml: string;
  /** Name of the active file (kept for compatibility). */
  fileName: string;
  /** increments on every change */
  version: number;
  updatedBy: Writer;
  label?: string;
  /** ids currently selected by the user in the UI */
  selection: string[];
}

export interface ProjectStore {
  get(): Promise<ProjectState>;
  /** Change one file's XML (active file when fileName is omitted); creates the file if new. */
  update(xml: string, meta: { fileName?: string; label: string }): Promise<ProjectState>;
  /** Replace the whole file set (browser sync / agent bulk update). */
  setFiles(files: ProjectFile[], activeFileName: string, meta: { label: string; activeProcessId?: string }): Promise<ProjectState>;
  deleteFile(fileName: string, meta: { label: string }): Promise<ProjectState>;
  renameFile(fileName: string, newName: string, meta: { label: string }): Promise<ProjectState>;
  setActiveFile(fileName: string, activeProcessId?: string): Promise<ProjectState>;
  undo(): Promise<ProjectState | null>;
  /** Ask the UI to highlight elements. */
  select(ids: string[]): Promise<void>;
}

const MAX_HISTORY = 30;

const cloneFiles = (files: ProjectFile[]): ProjectFile[] =>
  files.map((f) => ({ name: f.name, xml: f.xml, kind: f.kind ?? fileKind(f.name) }));

function blankFile(name = 'project.bpmn20.xml', key = 'myProcess'): ProjectFile {
  return { name, xml: createBlankProcessXml(key, 'My process'), kind: 'bpmn' };
}

function normalizeFile(f: any): ProjectFile | null {
  if (!f || typeof f.name !== 'string' || typeof f.xml !== 'string') return null;
  return {
    name: f.name,
    xml: f.xml,
    kind: f.kind === 'dmn' || fileKind(f.name) === 'dmn' ? 'dmn' : 'bpmn',
  };
}

/** Holds the open project in the MCP server process and keeps it in sync with the browser (SSE). */
export class MemoryStore implements ProjectStore {
  private state: ProjectState;
  /** One entry per AGENT change: the state before it, and the version right after. */
  private history: Array<{ files: ProjectFile[]; activeFileName: string; activeProcessId?: string; after: number }> = [];
  private clients = new Set<ServerResponse>();
  private jsonFile: string;
  private legacyFile: string;

  constructor(private dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.jsonFile = path.join(dataDir, 'project.json');
    this.legacyFile = path.join(dataDir, 'project.bpmn20.xml');

    let files: ProjectFile[] = [];
    let activeFileName = 'project.bpmn20.xml';
    let activeProcessId: string | undefined;
    let loadedFromDisk = false;

    // New format: { files: [{ name, xml }], activeFileName }
    try {
      const meta = JSON.parse(fs.readFileSync(this.jsonFile, 'utf8'));
      if (Array.isArray(meta.files)) {
        files = meta.files.map(normalizeFile).filter((f: ProjectFile | null): f is ProjectFile => Boolean(f));
        if (typeof meta.activeFileName === 'string') activeFileName = meta.activeFileName;
        if (typeof meta.activeProcessId === 'string') activeProcessId = meta.activeProcessId;
        loadedFromDisk = files.length > 0;
      }
    } catch {
      /* first start or legacy format */
    }

    // Legacy single-file layout: project.bpmn20.xml + project.json { fileName }
    if (!files.length) {
      try {
        const xml = fs.readFileSync(this.legacyFile, 'utf8');
        try {
          activeFileName = JSON.parse(fs.readFileSync(this.jsonFile, 'utf8')).fileName || activeFileName;
        } catch {
          /* keep default name */
        }
        files = [{ name: activeFileName, xml, kind: fileKind(activeFileName) }];
        loadedFromDisk = true;
      } catch {
        /* first start */
      }
    }

    if (!files.length) {
      files = [blankFile(activeFileName)];
      activeFileName = files[0].name;
    }
    if (!files.some((f) => f.name === activeFileName)) activeFileName = files[0].name;

    const active = files.find((f) => f.name === activeFileName) ?? files[0];
    this.state = {
      files,
      activeFileName,
      activeProcessId,
      xml: active.xml,
      fileName: active.name,
      version: 1,
      updatedBy: loadedFromDisk ? 'disk' : 'init',
      selection: [],
    };
  }

  async get() {
    return this.state;
  }

  private persist() {
    try {
      fs.writeFileSync(
        this.jsonFile,
        JSON.stringify({
          activeFileName: this.state.activeFileName,
          activeProcessId: this.state.activeProcessId,
          files: this.state.files,
        })
      );
      // Keep the legacy single-file path useful for humans/agents inspecting the data dir.
      fs.writeFileSync(this.legacyFile, this.state.xml);
    } catch {
      /* persistence is best effort */
    }
  }

  private commit(
    files: ProjectFile[],
    activeFileName: string,
    by: Writer,
    label?: string,
    activeProcessId?: string
  ) {
    const before = {
      files: cloneFiles(this.state.files),
      activeFileName: this.state.activeFileName,
      activeProcessId: this.state.activeProcessId,
    };
    const safeActive = files.some((f) => f.name === activeFileName) ? activeFileName : files[0].name;
    const active = files.find((f) => f.name === safeActive) ?? files[0];
    this.state = {
      files: cloneFiles(files),
      activeFileName: safeActive,
      activeProcessId,
      xml: active.xml,
      fileName: active.name,
      version: this.state.version + 1,
      updatedBy: by,
      label,
      selection: this.state.selection,
    };
    if (by === 'agent' && label !== 'undo') {
      const changed =
        JSON.stringify(before.files) !== JSON.stringify(this.state.files) ||
        before.activeFileName !== this.state.activeFileName ||
        before.activeProcessId !== this.state.activeProcessId;
      if (changed) {
        this.history.push({ ...before, after: this.state.version });
        if (this.history.length > MAX_HISTORY) this.history.shift();
      }
    }
    this.persist();
    this.emit({
      type: 'state',
      version: this.state.version,
      files: this.state.files,
      activeFileName: this.state.activeFileName,
      activeProcessId: this.state.activeProcessId,
      xml: this.state.xml,
      fileName: this.state.fileName,
      by,
      label,
    });
    return this.state;
  }

  async update(xml: string, meta: { fileName?: string; label: string }) {
    const target = meta.fileName || this.state.activeFileName;
    const exists = this.state.files.some((f) => f.name === target);
    const files = exists
      ? this.state.files.map((f) => (f.name === target ? { ...f, xml } : f))
      : [...this.state.files, { name: target, xml, kind: fileKind(target) }];
    const activeProcessId = target === this.state.activeFileName ? this.state.activeProcessId : undefined;
    return this.commit(files, target, 'agent', meta.label, activeProcessId);
  }

  async setFiles(files: ProjectFile[], activeFileName: string, meta: { label: string; activeProcessId?: string }) {
    const safe = files.length ? cloneFiles(files) : [blankFile()];
    return this.commit(safe, activeFileName, 'agent', meta.label, meta.activeProcessId);
  }

  /** The browser pushes the project that is open in the UI. */
  browserPush(files: ProjectFile[], activeFileName: string, activeProcessId?: string) {
    if (
      JSON.stringify(files) === JSON.stringify(this.state.files) &&
      activeFileName === this.state.activeFileName &&
      activeProcessId === this.state.activeProcessId
    ) {
      return this.state;
    }
    return this.commit(cloneFiles(files), activeFileName, 'browser', undefined, activeProcessId);
  }

  async deleteFile(fileName: string, meta: { label: string }) {
    if (this.state.files.length <= 1) throw new Error('A project needs at least one BPMN file');
    const files = this.state.files.filter((f) => f.name !== fileName);
    if (files.length === this.state.files.length) throw new Error(`No file "${fileName}"`);
    const active = this.state.activeFileName === fileName ? files[0].name : this.state.activeFileName;
    const activeProcessId = active === this.state.activeFileName ? this.state.activeProcessId : undefined;
    return this.commit(files, active, 'agent', meta.label, activeProcessId);
  }

  async renameFile(fileName: string, newName: string, meta: { label: string }) {
    if (fileName === newName) return this.state;
    if (!this.state.files.some((f) => f.name === fileName)) throw new Error(`No file "${fileName}"`);
    if (this.state.files.some((f) => f.name === newName)) throw new Error(`File "${newName}" already exists`);
    const files = this.state.files.map((f) => (f.name === fileName ? { ...f, name: newName } : f));
    const active = this.state.activeFileName === fileName ? newName : this.state.activeFileName;
    return this.commit(files, active, 'agent', meta.label, this.state.activeProcessId);
  }

  async setActiveFile(fileName: string, activeProcessId?: string) {
    if (!this.state.files.some((f) => f.name === fileName)) throw new Error(`No file "${fileName}"`);
    return this.commit(this.state.files, fileName, 'agent', 'set_active_file', activeProcessId);
  }

  browserSelection(ids: string[]) {
    this.state = { ...this.state, selection: ids };
  }

  async undo() {
    const prev = this.history[this.history.length - 1];
    if (!prev) return null;
    if (prev.after !== this.state.version)
      throw new Error('The user edited the project after the last agent change, so undo is refused to avoid losing their work. Fix it with the edit tools instead.');
    this.history.pop();
    return this.commit(prev.files, prev.activeFileName, 'agent', 'undo', prev.activeProcessId);
  }

  async select(ids: string[]) {
    this.emit({ type: 'select', ids });
  }

  // ---- Server-Sent Events to the browser ----
  addClient(res: ServerResponse) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    this.clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    res.on('close', () => {
      clearInterval(ping);
      this.clients.delete(res);
    });
  }

  get clientCount() {
    return this.clients.size;
  }

  private emit(event: unknown) {
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const c of this.clients) c.write(data);
  }
}

/** Used by the stdio entry: talks to a running FlowLens dev server over HTTP. */
export class RemoteStore implements ProjectStore {
  constructor(private base: string, private token?: string) {}

  private async call(method: string, p: string, body?: unknown) {
    const res = await fetch(this.base.replace(/\/$/, '') + p, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch((e) => {
      throw new Error(`Cannot reach FlowLens at ${this.base}. Is "npm run dev" running? (${e.message})`);
    });
    if (!res.ok) throw new Error(`FlowLens ${p} -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  }

  get(): Promise<ProjectState> {
    return this.call('GET', '/flowlens/state');
  }
  update(xml: string, meta: { fileName?: string; label: string }): Promise<ProjectState> {
    return this.call('POST', '/flowlens/agent/update', { xml, ...meta });
  }
  setFiles(files: ProjectFile[], activeFileName: string, meta: { label: string; activeProcessId?: string }): Promise<ProjectState> {
    return this.call('POST', '/flowlens/agent/files', { files, activeFileName, ...meta });
  }
  deleteFile(fileName: string, meta: { label: string }): Promise<ProjectState> {
    return this.call('POST', '/flowlens/agent/delete-file', { fileName, ...meta });
  }
  renameFile(fileName: string, newName: string, meta: { label: string }): Promise<ProjectState> {
    return this.call('POST', '/flowlens/agent/rename-file', { fileName, newName, ...meta });
  }
  setActiveFile(fileName: string, activeProcessId?: string): Promise<ProjectState> {
    return this.call('POST', '/flowlens/agent/select-file', { fileName, activeProcessId });
  }
  async undo(): Promise<ProjectState | null> {
    const r = await this.call('POST', '/flowlens/agent/undo');
    return r.state ?? null;
  }
  async select(ids: string[]) {
    await this.call('POST', '/flowlens/agent/select', { ids });
  }
}
