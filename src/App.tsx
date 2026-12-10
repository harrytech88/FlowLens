/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Check,
  Code,
  Command,
  Download,
  Eye,
  FilePlus2,
  FileUp,
  History,
  Network,
  Package,
  PencilLine,
  PlusSquare,
  Redo2,
  Search,
  Undo2,
  Upload,
  ChevronDown,
  PanelRight,
  Plug,
  Server,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createFlowableClient,
  FlowableConfig,
  loadFlowableConfig,
  ProcessDefinition,
  saveFlowableConfig,
} from './api/flowable';
import { computeRunOverlay, useFlowableRun } from './hooks/useFlowableRun';
import { FlowablePanel } from './components/FlowablePanel';
import { RunDock } from './components/RunDock';
import { TaskQuickAction } from './components/TaskQuickAction';
import { AddNodeDialog } from './components/AddNodeDialog';
import { CatalogEntry, getCatalogEntry } from './data/flowableNodeCatalog';
import { NodePlan } from './ai/nodeAssistant';
import { applyPlanToXml } from './utils/applyPlan';
import { buildActivityRank } from './utils/activityOrder';
import { AssistantPanel } from './components/AssistantPanel';
import { AssistantEdits } from './ai/assistant';
import { applyEditsToXml } from './utils/applyEdits';
import { useProjectSync } from './sync/useProjectSync';
import { McpConnectDialog } from './components/McpConnectDialog';
import {
  AddNodeOptions,
  addNodeToXml,
  applyNodeChanges,
  createBlankProcessXml,
  createNodeSnippet,
  deleteElementFromXml,
  insertNodeSnippet,
  moveNodesInXml,
  reconnectSequenceFlow,
  resetFlowWaypointsInXml,
  setFlowWaypointsInXml,
  setNodeBoundsInXml,
  FlowChanges,
  NodeChanges,
  updateSequenceFlow,
} from './utils/bpmnEditor';
import { BpmnCanvas } from './components/BpmnCanvas';
import { PropertySidebar } from './components/PropertySidebar';
import { ProjectFilesBar } from './components/ProjectFilesBar';
import { DmnDecisionTable } from './components/DmnDecisionTable';
import { CommandPalette, PaletteItem } from './components/CommandPalette';
import { DiffDialog } from './components/DiffDialog';
import { DeployDialog } from './components/DeployDialog';
import { DeployHistoryDialog } from './components/DeployHistoryDialog';
import { ProjectGraphDialog } from './components/ProjectGraphDialog';
import { RunExplorerDialog } from './components/RunExplorerDialog';
import { NodePalette, PALETTE_MIME, SNIPPET_MIME } from './components/NodePalette';
import { useProjectHistory } from './hooks/useProjectHistory';
import { XmlSourceDrawer } from './components/XmlSourceDrawer';
import { SAMPLE_WORKFLOWS } from './data/sampleWorkflows';
import { BpmnBounds, BpmnWaypoint, DmnDecisionTable as DmnTableModel, DmnDocument, ParsedBpmnDiagram, ProjectFile } from './types/bpmn';
import type { AssistantApplyResult } from './components/AssistantPanel';

interface PendingAiReview {
  prevXml: string;
  nextXml: string;
  warnings: string[];
  newIds: string[];
  resolve: (result: AssistantApplyResult) => void;
}

interface PendingDeploy {
  vars: Record<string, unknown>;
}
import {
  NodeEditPayload,
  listProcesses,
  parseBpmnXml,
  updateBpmnNodeInXml,
} from './utils/bpmnParser';
import {
  fileKind,
  sanitizeFileName,
  uniqueFileName,
  uniqueProcessKey,
  uniqueDecisionKey,
  projectProcesses,
  projectDecisions,
} from './utils/projectFiles';
import { createBlankDmnXml, updateDmnDecisionMeta, updateDmnDecisionTable } from './utils/dmnEditor';
import { parseDmnXml } from './utils/dmnParser';
import { buildProjectGraph, ProjectGraphNode } from './utils/projectGraph';
import { exportProjectBundle, importProjectBundle } from './utils/projectBundle';
import {
  DeploySnapshot,
  loadDeployHistory,
  recordDeploySnapshot,
} from './utils/deployHistory';
import {
  StoredNodeSnippet,
  addNodeSnippet,
  loadNodeSnippets,
  removeNodeSnippet,
} from './utils/snippetStore';

export default function App() {
  // A project is a set of BPMN files; each file may contain one or more process definitions.
  const [files, setFiles] = useState<ProjectFile[]>([
    { name: 'loan-underwriting.bpmn20.xml', xml: SAMPLE_WORKFLOWS[0].xml, kind: 'bpmn' },
  ]);
  const [activeFileName, setActiveFileName] = useState<string>('loan-underwriting.bpmn20.xml');
  const [requestedProcessId, setRequestedProcessId] = useState<string | null>(null);
  const [requestedDecisionId, setRequestedDecisionId] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const activeFile = files.find((f) => f.name === activeFileName) ?? files[0];
  const fileName = activeFile?.name ?? 'project.bpmn20.xml';
  const xmlText = activeFile?.xml ?? '';
  const activeKind = activeFile?.kind ?? fileKind(fileName);
  const isDmnFile = activeKind === 'dmn';
  const processes = useMemo(() => (isDmnFile ? [] : listProcesses(xmlText)), [xmlText, isDmnFile]);
  const activeProcessId = useMemo(() => {
    if (requestedProcessId && processes.some((p) => p.id === requestedProcessId)) {
      return requestedProcessId;
    }
    return processes[0]?.id ?? null;
  }, [requestedProcessId, processes]);

  useEffect(() => {
    if (files.length && !files.some((f) => f.name === activeFileName)) {
      setActiveFileName(files[0].name);
      setRequestedProcessId(null);
      setRequestedDecisionId(null);
    }
  }, [files, activeFileName]);

  /** Update the XML of the active file (keeps the multi-file project intact). */
  const setXmlText = useCallback(
    (next: string | ((prev: string) => string)) => {
      setFiles((prev) =>
        prev.map((f) =>
          f.name === activeFileName
            ? { ...f, xml: typeof next === 'function' ? (next as (x: string) => string)(f.xml) : next }
            : f
        )
      );
    },
    [activeFileName]
  );

  // Default mode is View Mode (isEditMode = false)
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);

  const [selectedElementId, setSelectedElementId] = useState<string | null>(
    'taskComputeRiskScore'
  );
  const [selectedElementKind, setSelectedElementKind] = useState<'node' | 'flow' | null>('node');
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
  const [focusRequestNodeId, setFocusRequestNodeId] = useState<string | null>(null);

  const [showNotes, setShowNotes] = useState<boolean>(false);
  const [isXmlDrawerOpen, setIsXmlDrawerOpen] = useState<boolean>(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(true);
  const [isFileMenuOpen, setIsFileMenuOpen] = useState<boolean>(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState<boolean>(false);
  const [isNodePaletteOpen, setIsNodePaletteOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bundleInputRef = useRef<HTMLInputElement>(null);

  // ---- Flowable server integration ----
  const [flowableConfig, setFlowableConfig] = useState<FlowableConfig>(loadFlowableConfig);
  const client = useMemo(() => createFlowableClient(flowableConfig), [flowableConfig]);
  const [isFlowableOpen, setIsFlowableOpen] = useState<boolean>(false);
  const [deployedFiles, setDeployedFiles] = useState<Record<string, string> | null>(null);
  const [deployHistory, setDeployHistory] = useState<DeploySnapshot[]>(() => loadDeployHistory());
  const [nodeSnippets, setNodeSnippets] = useState<StoredNodeSnippet[]>(() => loadNodeSnippets());
  const [isDeployHistoryOpen, setIsDeployHistoryOpen] = useState(false);
  const [pendingDeploy, setPendingDeploy] = useState<PendingDeploy | null>(null);
  const [isGraphOpen, setIsGraphOpen] = useState(false);
  const [isRunExplorerOpen, setIsRunExplorerOpen] = useState(false);
  const [pendingAiReview, setPendingAiReview] = useState<PendingAiReview | null>(null);
  const [definitionsReload, setDefinitionsReload] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [isAddNodeOpen, setIsAddNodeOpen] = useState(false);
  const run = useFlowableRun(client);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 5000);
  }, []);

  const handleConfigChange = useCallback((cfg: FlowableConfig) => {
    setFlowableConfig(cfg);
    saveFlowableConfig(cfg);
  }, []);

  // Keep the last valid parsed diagram per file/process even if the user is mid-edit.
  const lastValidDiagramRef = useRef(new Map<string, ParsedBpmnDiagram>());
  const diagramKey = `${fileName}:${activeProcessId ?? ''}`;

  const diagram = useMemo<ParsedBpmnDiagram>(() => {
    if (isDmnFile) {
      // BPMN-only components are hidden for DMN; keep a harmless previous/fallback diagram.
      return lastValidDiagramRef.current.values().next().value ?? parseBpmnXml(SAMPLE_WORKFLOWS[0].xml);
    }
    try {
      const parsed = parseBpmnXml(xmlText, activeProcessId ?? undefined);
      lastValidDiagramRef.current.set(diagramKey, parsed);
      setParseError(null);
      return parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse BPMN 2.0 XML.';
      setParseError(msg);
      const cached = lastValidDiagramRef.current.get(diagramKey);
      if (cached) return cached;
      return parseBpmnXml(SAMPLE_WORKFLOWS[0].xml);
    }
  }, [xmlText, activeProcessId, diagramKey, isDmnFile]);

  const lastValidDmnRef = useRef(new Map<string, DmnDocument>());
  const dmnDocument = useMemo<DmnDocument | null>(() => {
    if (!isDmnFile) return null;
    try {
      const parsed = parseDmnXml(xmlText);
      lastValidDmnRef.current.set(fileName, parsed);
      setParseError(null);
      return parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse DMN XML.';
      setParseError(msg);
      return lastValidDmnRef.current.get(fileName) ?? null;
    }
  }, [xmlText, fileName, isDmnFile]);

  const dmnDecisions = dmnDocument?.decisions ?? [];
  const activeDecisionId = useMemo(() => {
    if (requestedDecisionId && dmnDecisions.some((d) => d.id === requestedDecisionId)) {
      return requestedDecisionId;
    }
    return dmnDecisions[0]?.id ?? null;
  }, [requestedDecisionId, dmnDecisions]);
  const activeDecision = useMemo(
    () => dmnDecisions.find((d) => d.id === activeDecisionId) ?? null,
    [dmnDecisions, activeDecisionId]
  );

  const projectTargets = useMemo(() => projectProcesses(files), [files]);
  const decisionTargets = useMemo(() => projectDecisions(files), [files]);
  const { undo, redo, canUndo, canRedo } = useProjectHistory(
    files,
    activeFileName,
    setFiles,
    setActiveFileName
  );
  const projectGraph = useMemo(() => buildProjectGraph(files), [files]);

  /** Add a new BPMN file or replace the XML of an existing one. */
  const upsertFile = useCallback(
    (rawName: string, xml: string, activate = true): string => {
      const safe = sanitizeFileName(rawName, 'flow');
      const targetName = files.some((f) => f.name === safe) ? safe : uniqueFileName(files, safe);
      setFiles((prev) =>
        prev.some((f) => f.name === targetName)
          ? prev.map((f) => (f.name === targetName ? { ...f, xml, kind: fileKind(targetName) } : f))
          : [...prev, { name: targetName, xml, kind: fileKind(targetName) }]
      );
      if (activate) {
        setActiveFileName(targetName);
        if (targetName !== activeFileName) {
          setRequestedProcessId(null);
          setRequestedDecisionId(null);
        }
      }
      return targetName;
    },
    [files, activeFileName]
  );

  const handleApplyCustomXml = useCallback(
    (nextXml: string, nextFileName?: string) => {
      try {
        const targetName = nextFileName ?? fileName;
        const kind = fileKind(targetName);
        const parsed = kind === 'dmn' ? parseDmnXml(nextXml) : parseBpmnXml(nextXml);
        const openedName = upsertFile(targetName, nextXml, true);
        setParseError(null);
        setMultiIds([]);
        if (kind === 'dmn') {
          setSelectedElementId(null);
          setSelectedElementKind(null);
          setRequestedDecisionId((parsed as DmnDocument).decisions[0]?.id ?? null);
        } else {
          const bpmn = parsed as ParsedBpmnDiagram;
          const firstTask =
            bpmn.nodes.find((n) => n.category === 'task') ||
            bpmn.nodes.find((n) => n.category !== 'subprocess') ||
            bpmn.nodes[0];
          setSelectedElementId(firstTask ? firstTask.id : null);
          setSelectedElementKind(firstTask ? 'node' : null);
        }
        return openedName;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid BPMN/DMN XML';
        setParseError(msg);
        return null;
      }
    },
    [upsertFile, fileName]
  );

  const handleSelectFile = useCallback(
    (name: string) => {
      if (!files.some((f) => f.name === name) || name === activeFileName) return;
      setActiveFileName(name);
      setRequestedProcessId(null);
      setRequestedDecisionId(null);
      setMultiIds([]);
      setSelectedElementId(null);
      setSelectedElementKind(null);
      setFocusRequestNodeId(null);
    },
    [files, activeFileName]
  );

  const handleSelectProcess = useCallback((id: string) => {
    setRequestedProcessId(id);
    setMultiIds([]);
    setSelectedElementId(null);
    setSelectedElementKind(null);
    setFocusRequestNodeId(null);
  }, []);

  const handleCreateFile = useCallback(() => {
    const key = uniqueProcessKey(files, 'process');
    const name = uniqueFileName(files, `${key}.bpmn20.xml`);
    const xml = createBlankProcessXml(key, 'New process');
    setFiles((prev) => [...prev, { name, xml, kind: 'bpmn' }]);
    setActiveFileName(name);
    setRequestedProcessId(null);
      setRequestedDecisionId(null);
    setMultiIds([]);
    setSelectedElementId(null);
    setSelectedElementKind(null);
    setIsEditMode(true);
    showNotice(`Created ${name}`);
  }, [files, showNotice]);

  const handleCreateDmnFile = useCallback(() => {
    const key = uniqueDecisionKey(files, 'decision');
    const name = uniqueFileName(files, `${key}.dmn`);
    const xml = createBlankDmnXml(key, 'New decision');
    setFiles((prev) => [...prev, { name, xml, kind: 'dmn' }]);
    setActiveFileName(name);
    setRequestedProcessId(null);
      setRequestedDecisionId(null);
    setMultiIds([]);
    setSelectedElementId(null);
    setSelectedElementKind(null);
    setIsEditMode(true);
    showNotice(`Created ${name}`);
  }, [files, showNotice]);

  const handleRenameFile = useCallback(
    (raw: string) => {
      const safe = sanitizeFileName(raw, fileName);
      if (safe === activeFileName) return;
      const others = files.filter((f) => f.name !== activeFileName);
      const name = others.some((f) => f.name === safe) ? uniqueFileName(others, safe) : safe;
      setFiles((prev) => prev.map((f) => (f.name === activeFileName ? { ...f, name } : f)));
      setActiveFileName(name);
      setDeployedFiles((prev) => {
        if (!prev || prev[activeFileName] === undefined) return prev;
        const next = { ...prev, [name]: prev[activeFileName] };
        delete next[activeFileName];
        return next;
      });
      showNotice(`Renamed ${activeFileName} → ${name}`);
    },
    [files, activeFileName, fileName, showNotice]
  );

  const handleDeleteFile = useCallback(
    (name: string) => {
      if (files.length <= 1) {
        showNotice('A project needs at least one BPMN/DMN file');
        return;
      }
      const remaining = files.filter((f) => f.name !== name);
      const wasActive = name === activeFileName;
      setFiles(remaining);
      if (wasActive) {
        setActiveFileName(remaining[0].name);
        setRequestedProcessId(null);
      setRequestedDecisionId(null);
        setMultiIds([]);
        setSelectedElementId(null);
        setSelectedElementKind(null);
      }
      setDeployedFiles((prev) => {
        if (!prev || prev[name] === undefined) return prev;
        const next = { ...prev };
        delete next[name];
        return next;
      });
      showNotice(`Deleted ${name}`);
    },
    [files, activeFileName, showNotice]
  );

  const handleOpenProcess = useCallback(
    (targetFile: string, processId: string) => {
      if (!files.some((f) => f.name === targetFile)) return;
      setActiveFileName(targetFile);
      setRequestedProcessId(processId);
      setMultiIds([]);
      setSelectedElementId(null);
      setSelectedElementKind(null);
      setFocusRequestNodeId(null);
      showNotice(`Opened ${targetFile} · ${processId}`);
    },
    [files, showNotice]
  );

  const handleOpenCallActivity = useCallback(
    (calledElement: string) => {
      const target = projectTargets.find((t) => t.processId === calledElement);
      if (target) handleOpenProcess(target.fileName, target.processId);
      else showNotice(`No process with key "${calledElement}" exists in this project`);
    },
    [projectTargets, handleOpenProcess, showNotice]
  );

  const handleSelectDecision = useCallback((id: string) => {
    setRequestedDecisionId(id);
    setMultiIds([]);
    setSelectedElementId(null);
    setSelectedElementKind(null);
  }, []);

  const handleOpenDecision = useCallback(
    (targetFile: string, decisionId: string) => {
      if (!files.some((f) => f.name === targetFile)) return;
      setActiveFileName(targetFile);
      setRequestedDecisionId(decisionId);
      setRequestedProcessId(null);
      setMultiIds([]);
      setSelectedElementId(null);
      setSelectedElementKind(null);
      showNotice(`Opened ${targetFile} · decision ${decisionId}`);
    },
    [files, showNotice]
  );

  const handleOpenDmnTask = useCallback(
    (decisionKey: string) => {
      const target = decisionTargets.find((t) => t.decisionId === decisionKey);
      if (target) handleOpenDecision(target.fileName, target.decisionId);
      else showNotice(`No decision with key "${decisionKey}" exists in this project`);
    },
    [decisionTargets, handleOpenDecision, showNotice]
  );

  const handleOpenNodeTarget = useCallback(
    (targetFile: string, processId: string, elementId: string, kind: 'node' | 'flow', focusId: string) => {
      if (!files.some((f) => f.name === targetFile)) return;
      setActiveFileName(targetFile);
      setRequestedProcessId(processId);
      setRequestedDecisionId(null);
      setMultiIds([]);
      setSelectedElementId(elementId);
      setSelectedElementKind(kind);
      setFocusRequestNodeId(focusId);
    },
    [files]
  );

  const handleOpenGraphNode = useCallback(
    (node: ProjectGraphNode) => {
      if (node.kind === 'process' && node.processId) handleOpenProcess(node.file, node.processId);
      else if (node.kind === 'decision' && node.decisionId) handleOpenDecision(node.file, node.decisionId);
      setIsGraphOpen(false);
    },
    [handleOpenProcess, handleOpenDecision]
  );

  const handleUpdateNode = useCallback((nodeId: string, updates: NodeEditPayload) => {
    setXmlText((prevXml) => updateBpmnNodeInXml(prevXml, nodeId, updates));
  }, [setXmlText]);

  const handleApplyNodeChanges = useCallback((nodeId: string, changes: NodeChanges) => {
    setXmlText((prev) => applyNodeChanges(prev, nodeId, changes));
  }, [setXmlText]);

  const handleApplyFlowChanges = useCallback((flowId: string, changes: FlowChanges) => {
    setXmlText((prev) => updateSequenceFlow(prev, flowId, changes));
  }, [setXmlText]);

  const handleUpdateDmnTable = useCallback(
    (decisionId: string, table: DmnTableModel) => {
      setXmlText((prev) => updateDmnDecisionTable(prev, decisionId, table));
    },
    [setXmlText]
  );

  const handleUpdateDmnDecisionMeta = useCallback(
    (decisionId: string, meta: { id?: string; name?: string }) => {
      setXmlText((prev) => updateDmnDecisionMeta(prev, decisionId, meta));
      if (meta.id) setRequestedDecisionId(meta.id);
    },
    [setXmlText]
  );

  const handleChangeFlowWaypoints = useCallback(
    (flowId: string, waypoints: BpmnWaypoint[]) => {
      setXmlText((prev) => setFlowWaypointsInXml(prev, flowId, waypoints));
    },
    [setXmlText]
  );

  const handleResetFlowRoute = useCallback((flowId: string) => {
    setXmlText((prev) => resetFlowWaypointsInXml(prev, flowId));
  }, [setXmlText]);

  const handleSetNodeBounds = useCallback((id: string, b: BpmnBounds, current: BpmnBounds) => {
    setXmlText((prev) => setNodeBoundsInXml(prev, id, b, current));
  }, [setXmlText]);

  const handleMoveNode = useCallback(
    (id: string, x: number, y: number) => {
      const n = diagram.nodes.find((nd) => nd.id === id);
      if (n) handleSetNodeBounds(id, { ...n.bounds, x, y }, n.bounds);
    },
    [diagram.nodes, handleSetNodeBounds]
  );

  const handleMoveNodes = useCallback(
    (ids: string[], dx: number, dy: number) => {
      setXmlText((prev) => moveNodesInXml(prev, ids, dx, dy));
    },
    [setXmlText]
  );

  const handleResizeNode = useCallback(
    (id: string, width: number, height: number) => {
      const n = diagram.nodes.find((nd) => nd.id === id);
      if (n) handleSetNodeBounds(id, { ...n.bounds, width, height }, n.bounds);
    },
    [diagram.nodes, handleSetNodeBounds]
  );

  const handleReconnectFlow = useCallback(
    (flowId: string, endpoint: 'source' | 'target', nodeId: string) => {
      setXmlText((prev) => reconnectSequenceFlow(prev, flowId, endpoint, nodeId));
      showNotice(`Reconnected ${endpoint} of ${flowId}`);
    },
    [setXmlText, showNotice]
  );

  const handleDeleteElement = useCallback((id: string) => {
    setXmlText((prev) => deleteElementFromXml(prev, id));
    setSelectedElementId(null);
    setSelectedElementKind(null);
  }, [setXmlText]);

  const handleAddNode = useCallback(
    (entry: CatalogEntry, opts: AddNodeOptions): string | null => {
      const result = addNodeToXml(xmlText, entry, { ...opts, processId: activeProcessId });
      if ('error' in result) return result.error;
      setXmlText(result.xml);
      setSelectedElementId(result.id);
      setSelectedElementKind('node');
      setFocusRequestNodeId(result.id);
      setIsAddNodeOpen(false);
      return null;
    },
    [xmlText, setXmlText, activeProcessId]
  );

  const handleDropPaletteNode = useCallback(
    (
      catalogId: string,
      position: { x: number; y: number },
      parentId: string | null
    ) => {
      const entry = getCatalogEntry(catalogId);
      if (!entry) return;
      const selectedNode =
        selectedElementKind === 'node' && selectedElementId
          ? diagram.nodes.find((n) => n.id === selectedElementId)
          : null;
      if (entry.needsHost && !selectedNode) {
        showNotice('Select a task or sub-process first, then drop the boundary event');
        return;
      }
      const sameContainer = (selectedNode?.parentId ?? null) === (parentId ?? null);
      const connectFromId =
        selectedNode && sameContainer && !entry.needsHost && entry.element !== 'textAnnotation'
          ? selectedNode.id
          : null;
      const result = addNodeToXml(xmlText, entry, {
        connectFromId,
        parentId,
        hostId: entry.needsHost ? selectedNode?.id ?? null : null,
        processId: activeProcessId,
        position,
      });
      if ('error' in result) {
        showNotice(result.error);
        return;
      }
      setXmlText(result.xml);
      setSelectedElementId(result.id);
      setSelectedElementKind('node');
      setFocusRequestNodeId(result.id);
      setMultiIds([]);
      showNotice(`Added ${entry.label}`);
    },
    [xmlText, selectedElementId, selectedElementKind, diagram.nodes, activeProcessId, setXmlText, showNotice]
  );

  const handleSaveSnippet = useCallback(() => {
    if (selectedElementKind !== 'node' || !selectedElementId) {
      showNotice('Select a task, event, gateway or annotation first');
      return;
    }
    const node = diagram.nodes.find((n) => n.id === selectedElementId);
    if (!node) return;
    const name = window.prompt('Snippet name', node.name || node.id);
    if (name === null) return;
    const snippet = createNodeSnippet(xmlText, selectedElementId, name);
    if ('error' in snippet) {
      showNotice(snippet.error);
      return;
    }
    setNodeSnippets((prev) => addNodeSnippet(prev, snippet));
    showNotice(`Saved snippet "${snippet.name}"`);
    setIsNodePaletteOpen(true);
  }, [selectedElementKind, selectedElementId, diagram.nodes, xmlText, showNotice]);

  const handleDropSnippet = useCallback(
    (snippetId: string, position: { x: number; y: number }, parentId: string | null) => {
      const snippet = nodeSnippets.find((s) => s.id === snippetId);
      if (!snippet) return;
      const result = insertNodeSnippet(xmlText, snippet, position, parentId, activeProcessId);
      if ('error' in result) {
        showNotice(result.error);
        return;
      }
      setXmlText(result.xml);
      setSelectedElementId(result.id);
      setSelectedElementKind('node');
      setFocusRequestNodeId(result.id);
      setMultiIds([]);
      showNotice(`Inserted snippet "${snippet.name}"`);
    },
    [nodeSnippets, xmlText, activeProcessId, setXmlText, showNotice]
  );

  const handleDeleteSnippet = useCallback((id: string) => {
    setNodeSnippets((prev) => removeNodeSnippet(prev, id));
  }, []);

  const handleApplyPlan = useCallback(
    (plan: NodePlan, parentId: string | null): string | null => {
      const r = applyPlanToXml(xmlText, plan, {
        selectedNodeId: selectedElementKind === 'node' ? selectedElementId : null,
        parentId,
        processId: activeProcessId,
      });
      if ('error' in r) return r.error;
      setXmlText(r.xml);
      setSelectedElementId(r.ids[0]);
      setSelectedElementKind('node');
      setFocusRequestNodeId(r.ids[0]);
      setIsAddNodeOpen(false);
      showNotice(`Added ${r.ids.length} node(s)${r.warnings.length ? ' — ' + r.warnings.join('; ') : ''}`);
      return null;
    },
    [xmlText, selectedElementId, selectedElementKind, showNotice, setXmlText, activeProcessId]
  );

  const handleNewProcess = useCallback(() => {
    handleCreateFile();
    run.clear();
  }, [handleCreateFile, run]);

  const handleLoadDefinition = useCallback(
    (def: ProcessDefinition, xml: string) => {
      const openedName = handleApplyCustomXml(xml, def.resourceName || `${def.key}.bpmn20.xml`);
      if (openedName) setDeployedFiles((prev) => ({ ...(prev ?? {}), [openedName]: xml }));
      run.clear();
    },
    [handleApplyCustomXml, run]
  );

  const deployFiles = useCallback(
    async (targetFiles: ProjectFile[], note: string) => {
      if (!targetFiles.length) throw new Error('The project has no BPMN/DMN files');
      for (const f of targetFiles) {
        try {
          if ((f.kind ?? fileKind(f.name)) === 'dmn') parseDmnXml(f.xml);
          else parseBpmnXml(f.xml);
        } catch (e) {
          throw new Error(`${f.name}: ${(e as Error).message}`);
        }
      }
      const d = await client.deploy(targetFiles.map((f) => ({ name: f.name, content: f.xml })));
      setDeployedFiles(Object.fromEntries(targetFiles.map((f) => [f.name, f.xml])));
      setDeployHistory((prev) => recordDeploySnapshot(targetFiles, prev, note));
      setDefinitionsReload((n) => n + 1);
      showNotice(`Registered ${targetFiles.length} file(s) in one deployment (${d.id})`);
    },
    [client, showNotice]
  );

  const deployCurrent = useCallback(() => deployFiles(files, 'Deploy project'), [deployFiles, files]);

  const dirtyFileNames = useMemo(
    () => new Set(files.filter((f) => !deployedFiles || deployedFiles[f.name] !== f.xml).map((f) => f.name)),
    [files, deployedFiles]
  );
  const isDirty = useMemo(
    () =>
      !deployedFiles ||
      files.some((f) => deployedFiles[f.name] !== f.xml) ||
      Object.keys(deployedFiles).some((name) => !files.some((f) => f.name === name)),
    [files, deployedFiles]
  );

  const handleRun = useCallback(
    (vars: Record<string, unknown>) => void run.start(diagram.process.id, vars),
    [run, diagram.process.id]
  );

  const handleDeployAndRun = useCallback((vars: Record<string, unknown>) => {
    setPendingDeploy({ vars });
  }, []);

  const confirmDeployAndRun = useCallback(async () => {
    if (!pendingDeploy) return;
    try {
      await deployCurrent();
      await run.start(diagram.process.id, pendingDeploy.vars);
      setPendingDeploy(null);
    } catch (e) {
      showNotice('Deploy failed: ' + (e as Error).message);
    }
  }, [pendingDeploy, deployCurrent, run, diagram.process.id, showNotice]);

  const handleRestoreSnapshot = useCallback(
    (snapshot: DeploySnapshot) => {
      if (!snapshot.files.length) return;
      setFiles(snapshot.files);
      setActiveFileName(snapshot.files[0].name);
      setRequestedProcessId(null);
      setRequestedDecisionId(null);
      setIsDeployHistoryOpen(false);
      showNotice(`Restored deployment snapshot from ${new Date(snapshot.timestamp).toLocaleString()}`);
    },
    [showNotice]
  );

  const handleRedeploySnapshot = useCallback(
    async (snapshot: DeploySnapshot) => {
      try {
        await deployFiles(snapshot.files, `Redeploy ${new Date(snapshot.timestamp).toLocaleString()}`);
        setFiles(snapshot.files);
        setActiveFileName(snapshot.files[0].name);
        setRequestedProcessId(null);
        setRequestedDecisionId(null);
        setIsDeployHistoryOpen(false);
        showNotice('Snapshot redeployed as a new Flowable version');
      } catch (e) {
        showNotice('Redeploy failed: ' + (e as Error).message);
      }
    },
    [deployFiles, showNotice]
  );

  const handleExportBundle = useCallback(() => {
    const data = exportProjectBundle(files, fileName);
    const blob = new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer], {
      type: 'application/zip',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${diagram.process.id || 'flowlens'}-project.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotice(`Exported ${files.length} file(s) as a project bundle`);
  }, [files, fileName, diagram.process.id, showNotice]);

  const handleBundleUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const buffer = event.target?.result;
      if (!(buffer instanceof ArrayBuffer)) return;
      const result = importProjectBundle(new Uint8Array(buffer));
      if ('error' in result) {
        showNotice(result.error);
        return;
      }
      if (!window.confirm(`Replace the current project with ${result.files.length} imported file(s)?`)) return;
      setFiles(result.files);
      setActiveFileName(result.activeFileName);
      setRequestedProcessId(null);
      setRequestedDecisionId(null);
      setDeployedFiles(null);
      showNotice(
        `Imported ${result.files.length} file(s)${result.warnings.length ? ` — ${result.warnings.join('; ')}` : ''}`
      );
    };
    reader.readAsArrayBuffer(file);
  };

  const activityRank = useMemo(() => buildActivityRank(diagram), [diagram]);
  const activityRankOf = useCallback((id: string) => activityRank.get(id), [activityRank]);

  const runOverlay = useMemo(() => computeRunOverlay(diagram, run.snapshot), [diagram, run.snapshot]);

  const handleSaveXml = useCallback(() => {
    const blob = new Blob([xmlText], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || `${diagram.process.id || 'workflow'}.bpmn20.xml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  }, [xmlText, fileName, diagram.process.id]);

  const handleFileUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content === 'string') {
        handleApplyCustomXml(content, file.name);
      }
    };
    reader.readAsText(file);
  };

  // Multi-selection (Shift/Ctrl/Cmd+click) used by the AI assistant; the primary selection drives the inspector.
  const [multiIds, setMultiIds] = useState<string[]>([]);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);

  const handleSelectElement = useCallback(
    (id: string | null, kind: 'node' | 'flow' = 'node', additive = false) => {
      if (additive && id) {
        setMultiIds((prev) => {
          const base = prev.length ? prev : selectedElementId ? [selectedElementId] : [];
          return base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
        });
      } else {
        setMultiIds([]);
      }
      setSelectedElementId(id);
      setSelectedElementKind(id ? kind : null);
    },
    [selectedElementId]
  );

  const assistantSelection = useMemo(() => {
    const ids = multiIds.length ? multiIds : selectedElementId ? [selectedElementId] : [];
    const nodeSet = new Set(diagram.nodes.map((n) => n.id));
    const flowSet = new Set(diagram.sequenceFlows.map((fl) => fl.id));
    return {
      nodeIds: ids.filter((i) => nodeSet.has(i)),
      flowIds: ids.filter((i) => flowSet.has(i)),
    };
  }, [multiIds, selectedElementId, diagram]);
  const multiIdSet = useMemo(() => new Set(multiIds), [multiIds]);

  const handleSelectIds = useCallback(
    (ids: string[]) => {
      const valid = ids.filter((i) => diagram.nodes.some((n) => n.id === i) || diagram.sequenceFlows.some((fl) => fl.id === i));
      if (!valid.length) return;
      setMultiIds(valid.length > 1 ? valid : []);
      setSelectedElementId(valid[0]);
      setSelectedElementKind(diagram.nodes.some((n) => n.id === valid[0]) ? 'node' : 'flow');
      if (diagram.nodes.some((n) => n.id === valid[0])) setFocusRequestNodeId(valid[0]);
    },
    [diagram]
  );

  // ---- MCP bridge: agents (Claude Code, Codex, ...) read/edit the open project ----
  const [isMcpDialogOpen, setIsMcpDialogOpen] = useState(false);
  const handleRemoteFiles = useCallback(
    (
      nextFiles: ProjectFile[],
      remoteActive: string | undefined,
      remoteProcessId: string | undefined,
      label: string | undefined
    ) => {
      if (!nextFiles.length) return;
      setFiles(nextFiles);
      setActiveFileName((current) => {
        if (remoteActive && nextFiles.some((f) => f.name === remoteActive)) return remoteActive;
        return nextFiles.some((f) => f.name === current) ? current : nextFiles[0].name;
      });
      if (remoteProcessId !== undefined) setRequestedProcessId(remoteProcessId);
      setParseError(null);
      showNotice(
        label ? `AI agent updated the project (${label})` : 'Restored the persisted project'
      );
    },
    [showNotice]
  );
  const syncStatus = useProjectSync({
    files,
    activeFileName,
    activeProcessId,
    selectionIds: [...assistantSelection.nodeIds, ...assistantSelection.flowIds],
    onRemoteFiles: handleRemoteFiles,
    onRemoteSelect: handleSelectIds,
  });

  const handleApplyAssistantEdits = useCallback(
    (edits: AssistantEdits): Promise<AssistantApplyResult> => {
      const r = applyEditsToXml(xmlText, edits, assistantSelection.nodeIds[0] ?? null, activeProcessId);
      if (r.xml === xmlText) {
        return Promise.resolve({ error: r.warnings[0] ?? 'The change had no effect on the diagram.' });
      }
      return new Promise<AssistantApplyResult>((resolve) => {
        setPendingAiReview({
          prevXml: xmlText,
          nextXml: r.xml,
          warnings: r.warnings,
          newIds: r.newIds,
          resolve,
        });
      });
    },
    [xmlText, assistantSelection, activeProcessId]
  );

  const confirmAiReview = useCallback(() => {
    if (!pendingAiReview) return;
    const review = pendingAiReview;
    setXmlText(review.nextXml);
    if (review.newIds.length) handleSelectIds(review.newIds);
    review.resolve({ prevXml: review.prevXml, warnings: review.warnings });
    setPendingAiReview(null);
  }, [pendingAiReview, setXmlText, handleSelectIds]);

  const cancelAiReview = useCallback(() => {
    if (!pendingAiReview) return;
    pendingAiReview.resolve({ cancelled: true });
    setPendingAiReview(null);
  }, [pendingAiReview]);

  const handleFocusNode = useCallback((nodeId: string) => {
    setFocusRequestNodeId(nodeId);
  }, []);

  const handleClearFocusRequest = useCallback(() => {
    setFocusRequestNodeId(null);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsPaletteOpen((open) => !open);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [undo, redo]);

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];

    items.push(
      {
        id: 'action:new-bpmn',
        kind: 'action',
        label: 'New BPMN flow',
        detail: 'Create a new process file',
        keywords: 'create add process bpmn file',
        run: handleCreateFile,
      },
      {
        id: 'action:new-dmn',
        kind: 'action',
        label: 'New DMN decision table',
        detail: 'Create a new .dmn file',
        keywords: 'create add decision dmn table file',
        run: handleCreateDmnFile,
      },
      {
        id: 'action:toggle-mode',
        kind: 'action',
        label: isEditMode ? 'Switch to View mode' : 'Switch to Edit mode',
        detail: 'Toggle BPMN editing',
        keywords: 'view edit mode toggle',
        run: () => setIsEditMode((v) => !v),
      },
      {
        id: 'action:node-palette',
        kind: 'action',
        label: 'Toggle node palette',
        detail: 'Drag BPMN elements onto the canvas',
        keywords: 'palette node drag drop add element',
        run: () => setIsNodePaletteOpen((v) => !v),
      },
      {
        id: 'action:xml',
        kind: 'action',
        label: 'Open XML source',
        detail: 'Inspect or edit the active file XML',
        keywords: 'xml source drawer raw',
        run: () => setIsXmlDrawerOpen(true),
      },
      {
        id: 'action:flowable',
        kind: 'action',
        label: 'Open Flowable panel',
        detail: 'Definitions, deployments and credentials',
        keywords: 'flowable server deploy panel',
        run: () => setIsFlowableOpen(true),
      },
      {
        id: 'action:mcp',
        kind: 'action',
        label: 'Connect AI agent (MCP)',
        detail: 'Show MCP setup snippets',
        keywords: 'mcp agent claude codex cursor',
        run: () => setIsMcpDialogOpen(true),
      },
      {
        id: 'action:graph',
        kind: 'action',
        label: 'Open dependency graph',
        detail: 'Call Activities and DMN references across files',
        keywords: 'graph dependency call activity dmn references',
        run: () => setIsGraphOpen(true),
      },
      {
        id: 'action:instances',
        kind: 'action',
        label: 'Flowable instances',
        detail: 'Running and historic instances; attach, suspend or delete',
        keywords: 'flowable instance explorer running historic attach suspend',
        run: () => setIsRunExplorerOpen(true),
      },
      {
        id: 'action:deploy-history',
        kind: 'action',
        label: 'Deployment history',
        detail: 'Restore or redeploy an earlier snapshot',
        keywords: 'deploy history rollback snapshot',
        run: () => setIsDeployHistoryOpen(true),
      },
      {
        id: 'action:export-bundle',
        kind: 'action',
        label: 'Export project bundle (.zip)',
        detail: 'Download all BPMN and DMN files',
        keywords: 'export zip bundle download project',
        run: handleExportBundle,
      },
      {
        id: 'action:import-bundle',
        kind: 'action',
        label: 'Import project bundle (.zip)…',
        detail: 'Replace the project from a bundle',
        keywords: 'import zip bundle upload project',
        run: () => bundleInputRef.current?.click(),
      }
    );

    if (canUndo) {
      items.push({
        id: 'action:undo',
        kind: 'action',
        label: 'Undo last change',
        detail: 'Ctrl/⌘ Z',
        keywords: 'undo history',
        run: undo,
      });
    }
    if (canRedo) {
      items.push({
        id: 'action:redo',
        kind: 'action',
        label: 'Redo change',
        detail: 'Ctrl/⌘ Shift Z',
        keywords: 'redo history',
        run: redo,
      });
    }
    if (selectedElementKind === 'node' && selectedElementId) {
      items.push({
        id: 'action:save-snippet',
        kind: 'action',
        label: 'Save selected node as snippet',
        detail: 'Reuse it from the node palette',
        keywords: 'snippet template save reuse node',
        run: handleSaveSnippet,
      });
    }

    for (const file of files) {
      items.push({
        id: `file:${file.name}`,
        kind: 'file',
        label: file.name,
        detail: file.kind === 'dmn' ? 'DMN file' : 'BPMN file',
        keywords: `${file.name} ${file.kind}`,
        run: () => handleSelectFile(file.name),
      });

      if (file.kind === 'dmn') {
        try {
          for (const decision of parseDmnXml(file.xml).decisions) {
            items.push({
              id: `decision:${file.name}:${decision.id}`,
              kind: 'decision',
              label: decision.name,
              detail: `${decision.id} · ${file.name}`,
              keywords: `${decision.id} decision dmn ${file.name} ${decision.table.hitPolicy}`,
              run: () => handleOpenDecision(file.name, decision.id),
            });
          }
        } catch {
          /* invalid XML is reported elsewhere */
        }
        continue;
      }

      for (const process of listProcesses(file.xml)) {
        items.push({
          id: `process:${file.name}:${process.id}`,
          kind: 'process',
          label: process.name,
          detail: `${process.id} · ${file.name}`,
          keywords: `${process.id} process bpmn ${file.name}`,
          run: () => handleOpenProcess(file.name, process.id),
        });
        try {
          const diagram = parseBpmnXml(file.xml, process.id);
          for (const node of diagram.nodes) {
            if (node.type === 'textAnnotation') continue;
            items.push({
              id: `node:${file.name}:${process.id}:${node.id}`,
              kind: 'node',
              label: node.name || node.id,
              detail: `${node.type} · ${node.id} · ${file.name}`,
              keywords: `${node.id} ${node.type} ${node.name} ${process.id} ${file.name}`,
              run: () => handleOpenNodeTarget(file.name, process.id, node.id, 'node', node.id),
            });
          }
          for (const flow of diagram.sequenceFlows) {
            const label = flow.name || `${flow.sourceRef} → ${flow.targetRef}`;
            items.push({
              id: `flow:${file.name}:${process.id}:${flow.id}`,
              kind: 'flow',
              label,
              detail: `${flow.id} · ${file.name}`,
              keywords: `${flow.id} flow connection ${flow.sourceRef} ${flow.targetRef} ${file.name}`,
              run: () =>
                handleOpenNodeTarget(
                  file.name,
                  process.id,
                  flow.id,
                  'flow',
                  flow.sourceRef || flow.targetRef
                ),
            });
          }
        } catch {
          /* invalid XML is reported elsewhere */
        }
      }
    }

    return items;
  }, [
    files,
    isEditMode,
    canUndo,
    canRedo,
    undo,
    redo,
    handleCreateFile,
    handleCreateDmnFile,
    handleSelectFile,
    handleOpenProcess,
    handleOpenDecision,
    handleOpenNodeTarget,
    handleExportBundle,
    handleSaveSnippet,
    selectedElementId,
    selectedElementKind,
  ]);

  return (
    <div
      className="w-screen h-screen flex flex-col bg-[#F8FAFC] text-slate-900 overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(PALETTE_MIME) || e.dataTransfer.types.includes(SNIPPET_MIME)) return;
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingFile(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes(PALETTE_MIME) || e.dataTransfer.types.includes(SNIPPET_MIME)) return;
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) {
          handleFileUpload(file);
        }
      }}
    >
      {/* Top Header: Brand + Process Info + View/Edit Mode Toggle + Save XML + Open BPMN XML */}
      <header className="h-14 shrink-0 flex items-center justify-between px-6 bg-white border-b border-slate-200 z-20 gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <a
            href="#top"
            onClick={(e) => e.preventDefault()}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            FlowLens
          </a>

          <div className="hidden xl:flex items-center gap-2 text-xs text-slate-500 min-w-0 truncate border-l border-slate-200 pl-4">
            {isDmnFile && (
              <span className="px-1.5 py-0.5 rounded bg-violet-100 text-violet-700 font-semibold text-[10px] uppercase tracking-wide">
                DMN
              </span>
            )}
            <span className="font-semibold text-slate-900 truncate">
              {isDmnFile ? activeDecision?.name ?? 'DMN decision' : diagram.process.name}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-500 truncate">{fileName}</span>
            {!isDmnFile && !diagram.hasExplicitDiCoordinates && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">Auto-Layout</span>
              </>
            )}
          </div>
        </div>

        {/* Right controls: search | mode | (Add Node) | panel toggles | File menu */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative w-40 lg:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search nodes..."
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-100 hover:bg-slate-200/60 focus:bg-white border border-transparent focus:border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsPaletteOpen(true)}
            title="Command palette (Ctrl/⌘ K)"
            className="hidden md:flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 border border-transparent rounded-lg transition-colors"
          >
            <Command className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Jump to…</span>
            <kbd className="hidden lg:inline px-1 py-0.5 text-[9.5px] font-mono text-slate-400 bg-white border border-slate-200 rounded">
              ⌘K
            </kbd>
          </button>

          {/* View / Edit */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80">
            <button
              type="button"
              onClick={() => setIsEditMode(false)}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !isEditMode ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>View</span>
            </button>
            <button
              type="button"
              onClick={() => setIsEditMode(true)}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                isEditMode ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PencilLine className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              title="Undo (Ctrl/⌘ Z)"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              title="Redo (Ctrl/⌘ Shift Z)"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          {isEditMode && !isDmnFile && (
            <>
              <button
                type="button"
                onClick={() => setIsNodePaletteOpen((v) => !v)}
                className={`flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  isNodePaletteOpen
                    ? 'bg-slate-800 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                title="Toggle drag-and-drop node palette"
              >
                <Boxes className="w-3.5 h-3.5" />
                <span>Palette</span>
              </button>
              <button
                type="button"
                onClick={() => setIsAddNodeOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <PlusSquare className="w-3.5 h-3.5" />
                <span>Add Node</span>
              </button>
            </>
          )}

          <div className="w-px h-6 bg-slate-200" />

          {/* Panel toggles */}
          <div className="flex items-center gap-0.5">
            {[
              { label: 'Flowable server', icon: Server, on: isFlowableOpen, toggle: () => setIsFlowableOpen((v) => !v) },
              { label: 'XML source', icon: Code, on: isXmlDrawerOpen, toggle: () => setIsXmlDrawerOpen((v) => !v) },
              { label: 'MCP agent bridge', icon: Plug, on: syncStatus === 'connected', toggle: () => setIsMcpDialogOpen(true) },
              { label: 'AI assistant', icon: Sparkles, on: isAssistantOpen, toggle: () => setIsAssistantOpen((v) => !v) },
              { label: 'Properties panel', icon: PanelRight, on: isInspectorOpen, toggle: () => setIsInspectorOpen((v) => !v) },
            ].map(({ label, icon: Icon, on, toggle }) => (
              <button
                key={label}
                type="button"
                onClick={toggle}
                title={`${on ? 'Hide' : 'Show'} ${label}`}
                aria-pressed={on}
                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                  on ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>

          {/* File menu */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xml,.bpmn,.bpmn20.xml,.dmn"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                handleFileUpload(file);
                e.target.value = '';
              }
            }}
          />
          <input
            ref={bundleInputRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                handleBundleUpload(file);
                e.target.value = '';
              }
            }}
          />
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsFileMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>File</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {isFileMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setIsFileMenuOpen(false)} />
                <div className="absolute right-0 top-full mt-1.5 z-50 w-64 bg-white border border-slate-200 rounded-lg shadow-lg py-1 text-xs">
                  {[
                    { label: 'New blank process', icon: FilePlus2, run: handleNewProcess },
                    { label: 'Open BPMN / DMN file…', icon: FileUp, run: () => fileInputRef.current?.click() },
                    { label: 'Import project bundle (.zip)…', icon: Upload, run: () => bundleInputRef.current?.click() },
                    { label: 'Export project bundle (.zip)', icon: Package, run: handleExportBundle },
                    { label: savedNotice ? 'Saved' : 'Save XML (download)', icon: savedNotice ? Check : Download, run: handleSaveXml },
                    { label: 'Dependency graph', icon: Network, run: () => setIsGraphOpen(true) },
                    { label: 'Flowable instances…', icon: Server, run: () => setIsRunExplorerOpen(true) },
                    { label: 'Deployment history…', icon: History, run: () => setIsDeployHistoryOpen(true) },
                    { label: 'Connect AI agent (MCP)…', icon: Plug, run: () => setIsMcpDialogOpen(true) },
                  ].map(({ label, icon: Icon, run }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        setIsFileMenuOpen(false);
                        run();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
                    >
                      <Icon className="w-3.5 h-3.5 text-slate-500" />
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <ProjectFilesBar
        files={files}
        activeFileName={fileName}
        processes={processes}
        activeProcessId={activeProcessId}
        decisions={dmnDecisions}
        activeDecisionId={activeDecisionId}
        dirtyFiles={dirtyFileNames}
        onSelectFile={handleSelectFile}
        onSelectProcess={handleSelectProcess}
        onSelectDecision={handleSelectDecision}
        onCreateFile={handleCreateFile}
        onCreateDmnFile={handleCreateDmnFile}
        onRenameFile={handleRenameFile}
        onDeleteFile={handleDeleteFile}
      />

      {/* Main Workspace Container */}
      <main className="flex-1 flex flex-col lg:flex-row min-h-0 relative overflow-hidden">
        {/* Flowable server: register / list / load */}
        <FlowablePanel
          isOpen={isFlowableOpen}
          client={client}
          config={flowableConfig}
          onConfigChange={handleConfigChange}
          activeDefinitionKey={isDmnFile ? '' : diagram.process.id}
          onLoadDefinition={handleLoadDefinition}
          onClose={() => setIsFlowableOpen(false)}
          reloadToken={definitionsReload}
          onDeployed={(m) => {
            showNotice(m);
          }}
        />

        {/* Live XML Source Drawer */}
        <XmlSourceDrawer
          isOpen={isXmlDrawerOpen}
          xmlText={xmlText}
          diagram={diagram}
          mode={activeKind}
          fileName={fileName}
          dmnDecisions={dmnDecisions}
          selectedElementId={selectedElementId}
          hoveredElementId={hoveredElementId}
          parseError={parseError}
          onClose={() => setIsXmlDrawerOpen(false)}
          onApplyXml={(nextXml) => handleApplyCustomXml(nextXml, fileName)}
          onSelectElement={handleSelectElement}
          onHoverElement={setHoveredElementId}
          onFocusNode={handleFocusNode}
        />

        {/* Interactive BPMN 2.0 Diagram Viewport */}
        <div className="flex-1 h-full min-w-0 flex flex-col">
        <div className="flex-1 min-h-0 relative">
          {notice && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 px-4 py-2 bg-slate-900 text-white text-xs rounded-lg shadow-lg max-w-xl break-words">
              {notice}
            </div>
          )}
          {parseError && !isXmlDrawerOpen && (
            <div className="absolute top-3 left-4 right-4 z-20 px-4 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between text-xs text-red-800 shadow-xs">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span className="font-mono">{parseError}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsXmlDrawerOpen(true)}
                className="px-2.5 py-1 bg-red-100 hover:bg-red-200 text-red-900 font-medium rounded transition-colors whitespace-nowrap"
              >
                Inspect XML
              </button>
            </div>
          )}

          {isDmnFile ? (
            <DmnDecisionTable
              decision={activeDecision}
              onChange={handleUpdateDmnTable}
              onChangeMeta={handleUpdateDmnDecisionMeta}
            />
          ) : (
            <>
              <NodePalette
                isOpen={isEditMode && isNodePaletteOpen}
                snippets={nodeSnippets}
                onDeleteSnippet={handleDeleteSnippet}
                onClose={() => setIsNodePaletteOpen(false)}
              />

              <BpmnCanvas
                diagram={diagram}
                selectedElementId={selectedElementId}
                hoveredElementId={hoveredElementId}
                onSelectElement={handleSelectElement}
                onHoverElement={setHoveredElementId}
                showNotes={showNotes}
                onToggleNotes={() => setShowNotes((prev) => !prev)}
                searchQuery={searchQuery}
                focusRequestNodeId={focusRequestNodeId}
                onClearFocusRequest={handleClearFocusRequest}
                runOverlay={runOverlay}
                selectedIds={multiIdSet}
                isEditMode={isEditMode}
                onMoveNode={handleMoveNode}
                onMoveNodes={handleMoveNodes}
                onChangeFlowWaypoints={handleChangeFlowWaypoints}
                onResetFlowRoute={handleResetFlowRoute}
                onOpenCallActivity={handleOpenCallActivity}
                onOpenDmnTask={handleOpenDmnTask}
                onDropPaletteNode={handleDropPaletteNode}
                onDropSnippet={handleDropSnippet}
                onResizeNode={handleResizeNode}
                onReconnectFlow={handleReconnectFlow}
              />

              {!isAssistantOpen && assistantSelection.nodeIds.length + assistantSelection.flowIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsAssistantOpen(true)}
                  className="absolute top-3 left-3 z-20 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-violet-600 hover:bg-violet-500 rounded-full shadow-lg"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Ask AI ({assistantSelection.nodeIds.length + assistantSelection.flowIds.length})
                </button>
              )}

              <AssistantPanel
                isOpen={isAssistantOpen}
                diagram={diagram}
                selection={assistantSelection}
                run={run.snapshot}
                onClose={() => setIsAssistantOpen(false)}
                onSelectIds={handleSelectIds}
                onApplyEdits={handleApplyAssistantEdits}
                onRestoreXml={setXmlText}
                onRunWithVariables={handleRun}
              />

              {run.snapshot && !run.snapshot.finished && (
                <TaskQuickAction
                  key={run.snapshot.instanceId}
                  tasks={run.snapshot.tasks}
                  diagram={diagram}
                  onComplete={(id, vars) => void run.completeTask(id, vars)}
                  onFocusNode={(id) => {
                    handleSelectElement(id, 'node');
                    handleFocusNode(id);
                  }}
                />
              )}
            </>
          )}
        </div>

        {!isDmnFile && (
          <RunDock
            processKey={diagram.process.id}
            snapshot={run.snapshot}
            error={run.error}
            busy={run.busy}
            isDirty={isDirty}
            onRun={handleRun}
            onDeployAndRun={handleDeployAndRun}
            onAttach={(pid) => void run.attach(pid)}
            onOpenExplorer={() => setIsRunExplorerOpen(true)}
            onClear={run.clear}
            onCompleteTask={(id, vars) => void run.completeTask(id, vars)}
            onSendMessage={(name) => void run.sendMessage(name)}
            onJobAction={(kind, id) => void run.jobAction(kind, id)}
            onFocusNode={(id) => {
              handleSelectElement(id, 'node');
              handleFocusNode(id);
            }}
            nodeName={(id) => diagram.nodes.find((n) => n.id === id)?.name}
            rankOf={activityRankOf}
          />
        )}
        </div>

        {/* Right Sidebar for Task Property Inspection & Editing */}
        {isInspectorOpen && !isDmnFile && (
        <PropertySidebar
          diagram={diagram}
          selectedElementId={selectedElementId}
          selectedElementKind={selectedElementKind}
          onSelectElement={handleSelectElement}
          onFocusNode={handleFocusNode}
          isEditMode={isEditMode}
          onUpdateNode={handleUpdateNode}
          onSaveXml={handleSaveXml}
          onApplyNodeChanges={handleApplyNodeChanges}
          onApplyFlowChanges={handleApplyFlowChanges}
          onDeleteElement={handleDeleteElement}
          onSetNodeBounds={handleSetNodeBounds}
          onResetFlowRoute={handleResetFlowRoute}
          projectProcesses={projectTargets}
          onOpenProcess={handleOpenProcess}
          projectDecisions={decisionTargets}
          onOpenDecision={handleOpenDecision}
        />
        )}

        {isMcpDialogOpen && <McpConnectDialog status={syncStatus} onClose={() => setIsMcpDialogOpen(false)} />}

        <CommandPalette
          isOpen={isPaletteOpen}
          items={paletteItems}
          onClose={() => setIsPaletteOpen(false)}
        />

        <DiffDialog
          isOpen={Boolean(pendingAiReview)}
          title="Review AI changes"
          description="The assistant has not modified the project yet. Confirm the XML diff to apply the change."
          oldText={pendingAiReview?.prevXml ?? ''}
          newText={pendingAiReview?.nextXml ?? ''}
          oldLabel="Before"
          newLabel="After"
          warnings={pendingAiReview?.warnings}
          confirmLabel="Apply changes"
          onConfirm={confirmAiReview}
          onCancel={cancelAiReview}
        />

        <DeployDialog
          isOpen={Boolean(pendingDeploy)}
          files={files}
          deployedFiles={deployedFiles}
          confirmLabel="Deploy & Run"
          onCancel={() => setPendingDeploy(null)}
          onConfirm={confirmDeployAndRun}
        />

        <DeployHistoryDialog
          isOpen={isDeployHistoryOpen}
          history={deployHistory}
          onClose={() => setIsDeployHistoryOpen(false)}
          onRestore={handleRestoreSnapshot}
          onRedeploy={handleRedeploySnapshot}
        />

        <ProjectGraphDialog
          isOpen={isGraphOpen}
          graph={projectGraph}
          onClose={() => setIsGraphOpen(false)}
          onOpenNode={handleOpenGraphNode}
        />

        <RunExplorerDialog
          isOpen={isRunExplorerOpen}
          client={client}
          defaultProcessKey={isDmnFile ? '' : diagram.process.id}
          onAttach={(id) => {
            void run.attach(id);
            showNotice(`Attached to instance ${id}`);
          }}
          onClose={() => setIsRunExplorerOpen(false)}
        />

        {isAddNodeOpen && !isDmnFile && (
          <AddNodeDialog
            diagram={diagram}
            xmlText={xmlText}
            selectedNode={
              selectedElementKind === 'node' ? diagram.nodes.find((n) => n.id === selectedElementId) ?? null : null
            }
            onAdd={handleAddNode}
            onApplyPlan={handleApplyPlan}
            onClose={() => setIsAddNodeOpen(false)}
          />
        )}

        {/* Drag-and-Drop XML Overlay */}
        {isDraggingFile && (
          <div className="absolute inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none">
            <div className="bg-white border-2 border-dashed border-blue-500 rounded-xl p-8 text-center max-w-md shadow-xl">
              <FileUp className="w-10 h-10 text-blue-600 mx-auto mb-3" />
              <div className="text-base font-semibold text-slate-900">
                Drop Flowable BPMN or DMN File
              </div>
              <p className="text-xs text-slate-500 mt-1 m-0">
                Release a .bpmn, .bpmn20.xml, .xml or .dmn file to add it to the project.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
