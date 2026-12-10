/**
 * Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Download,
  Grid,
  Maximize2,
  Minus,
  Plus,
  StickyNote,
} from 'lucide-react';
import {
  BpmnNode,
  BpmnSequenceFlow,
  BpmnWaypoint,
  ParsedBpmnDiagram,
} from '../types/bpmn';
import { NodeRunStatus, RunOverlay } from '../hooks/useFlowableRun';
import { previewMoveMany } from '../utils/diagramMove';
import { PALETTE_MIME, SNIPPET_MIME } from './NodePalette';
import { computeAlignmentGuides, AlignmentGuides } from '../utils/alignment';
import {
  insertWaypoint,
  moveWaypoint,
  projectPointOnSegment,
  removeWaypoint,
  segmentOrientation,
  shiftSegment,
  snapToGrid,
} from '../utils/flowRouting';

interface BpmnCanvasProps {
  diagram: ParsedBpmnDiagram;
  selectedElementId: string | null;
  hoveredElementId?: string | null;
  /** additive = shift/ctrl/cmd held: toggle the element in a multi-selection */
  onSelectElement: (id: string | null, kind?: 'node' | 'flow', additive?: boolean) => void;
  /** Extra selected ids (multi-selection, used by the AI assistant) */
  selectedIds?: ReadonlySet<string>;
  onHoverElement?: (id: string | null) => void;
  showNotes: boolean;
  onToggleNotes: () => void;
  searchQuery: string;
  focusRequestNodeId: string | null;
  onClearFocusRequest: () => void;
  /** Live execution state from Flowable (node statuses + traversed flows) */
  runOverlay?: RunOverlay;
  /** Edit mode: nodes can be dragged; called with the new top-left position */
  isEditMode?: boolean;
  onMoveNode?: (id: string, x: number, y: number) => void;
  /** Edit mode multi-selection move. */
  onMoveNodes?: (ids: string[], dx: number, dy: number) => void;
  /** Edit mode: connection waypoints were dragged; called with the new route. */
  onChangeFlowWaypoints?: (flowId: string, waypoints: BpmnWaypoint[]) => void;
  /** Edit mode: rebuild the default orthogonal route for a connection. */
  onResetFlowRoute?: (flowId: string) => void;
  /** Double-click a call activity to open the process it references. */
  onOpenCallActivity?: (calledElement: string) => void;
  /** Double-click a DMN task to open the decision table it references. */
  onOpenDmnTask?: (decisionKey: string) => void;
  /** Node palette drop: catalog id + diagram position + containing sub-process. */
  onDropPaletteNode?: (
    catalogId: string,
    position: { x: number; y: number },
    parentId: string | null
  ) => void;
  /** Saved snippet drop. */
  onDropSnippet?: (
    snippetId: string,
    position: { x: number; y: number },
    parentId: string | null
  ) => void;
  /** Resize a node (task/sub-process/annotation) in edit mode. */
  onResizeNode?: (id: string, width: number, height: number) => void;
  /** Reconnect a sequence-flow endpoint to another node. */
  onReconnectFlow?: (flowId: string, endpoint: 'source' | 'target', nodeId: string) => void;
}

interface FlowEndpointDrag {
  flowId: string;
  endpoint: 'source' | 'target';
  point: BpmnWaypoint;
  anchor: BpmnWaypoint;
  candidateId: string | null;
}

interface FlowDragState {
  flowId: string;
  kind: 'bendpoint' | 'segment';
  /** Waypoint index for bendpoint drags, segment index for segment drags. */
  index: number;
  original: BpmnWaypoint[];
  /** Pointer position in diagram coordinates when the drag started. */
  sx: number;
  sy: number;
  moved: boolean;
  /** A bend point was inserted on mousedown (drag-to-add). */
  inserted: boolean;
  preview: BpmnWaypoint[] | null;
}

const RUN_COLORS = {
  completed: { stroke: '#16A34A', fill: '#16A34A' },
  active: { stroke: '#2563EB', fill: '#2563EB' },
  error: { stroke: '#DC2626', fill: '#DC2626' },
} as const;

const RunNodeOverlay: React.FC<{ node: BpmnNode; status: NodeRunStatus }> = ({ node, status }) => {
  const { x, y, width, height } = node.bounds;
  const c = RUN_COLORS[status];
  const common = {
    fill: c.fill,
    fillOpacity: status === 'completed' ? 0.1 : 0.16,
    stroke: c.stroke,
    strokeWidth: 3,
    className: status === 'active' ? 'animate-pulse' : undefined,
    pointerEvents: 'none' as const,
  };
  const pad = 3;
  return (
    <g transform={`translate(${x}, ${y})`} style={{ pointerEvents: 'none' }}>
      {node.category === 'event' ? (
        <circle cx={width / 2} cy={height / 2} r={Math.min(width, height) / 2 + pad} {...common} />
      ) : node.category === 'gateway' ? (
        <polygon
          points={`${width / 2},${-pad - 2} ${width + pad + 2},${height / 2} ${width / 2},${height + pad + 2} ${-pad - 2},${height / 2}`}
          {...common}
        />
      ) : (
        <rect x={-pad} y={-pad} width={width + pad * 2} height={height + pad * 2} rx={10} {...common} />
      )}
      <g transform={`translate(${width - 4}, -8)`}>
        <circle r={8} fill={c.fill} />
        <text textAnchor="middle" y={3.5} fontSize="10" fontWeight="700" fill="#fff">
          {status === 'completed' ? '✓' : status === 'error' ? '!' : '▶'}
        </text>
      </g>
    </g>
  );
};

function buildRoundedPathFromWaypoints(waypoints: BpmnWaypoint[], radius = 8): string {
  if (waypoints.length === 0) return '';
  if (waypoints.length === 1) return `M ${waypoints[0].x} ${waypoints[0].y}`;
  if (waypoints.length === 2) {
    return `M ${waypoints[0].x} ${waypoints[0].y} L ${waypoints[1].x} ${waypoints[1].y}`;
  }

  let d = `M ${waypoints[0].x} ${waypoints[0].y}`;
  for (let i = 1; i < waypoints.length - 1; i++) {
    const prev = waypoints[i - 1];
    const curr = waypoints[i];
    const next = waypoints[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1 || len2 < 1) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const r = Math.min(radius, len1 / 2, len2 / 2);
    const startX = curr.x - (v1x / len1) * r;
    const startY = curr.y - (v1y / len1) * r;
    const endX = curr.x + (v2x / len2) * r;
    const endY = curr.y + (v2y / len2) * r;

    d += ` L ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${curr.x} ${curr.y} ${endX.toFixed(1)} ${endY.toFixed(1)}`;
  }

  const last = waypoints[waypoints.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function computeArrowPolygonPoints(waypoints: BpmnWaypoint[]): string | null {
  if (waypoints.length < 2) return null;
  const end = waypoints[waypoints.length - 1];
  // Find previous distinct point
  let prev = waypoints[waypoints.length - 2];
  for (let i = waypoints.length - 2; i >= 0; i--) {
    if (Math.hypot(end.x - waypoints[i].x, end.y - waypoints[i].y) > 1) {
      prev = waypoints[i];
      break;
    }
  }

  const dx = end.x - prev.x;
  const dy = end.y - prev.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return null;

  const ux = dx / len;
  const uy = dy / len;
  const arrowLength = 10;
  const arrowHalfWidth = 4.8;

  const baseX = end.x - ux * arrowLength;
  const baseY = end.y - uy * arrowLength;

  const leftX = baseX - uy * arrowHalfWidth;
  const leftY = baseY + ux * arrowHalfWidth;
  const rightX = baseX + uy * arrowHalfWidth;
  const rightY = baseY - ux * arrowHalfWidth;

  return `${end.x.toFixed(1)},${end.y.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`;
}

function getFlowMidpoint(waypoints: BpmnWaypoint[]): { x: number; y: number } {
  if (waypoints.length === 0) return { x: 0, y: 0 };
  if (waypoints.length === 1) return waypoints[0];
  if (waypoints.length === 2) {
    return {
      x: (waypoints[0].x + waypoints[1].x) / 2,
      y: (waypoints[0].y + waypoints[1].y) / 2,
    };
  }
  const midIdx = Math.floor((waypoints.length - 1) / 2);
  const p1 = waypoints[midIdx];
  const p2 = waypoints[midIdx + 1];
  return {
    x: (p1.x + p2.x) / 2,
    y: (p1.y + p2.y) / 2,
  };
}

function getTaskSubtitle(node: BpmnNode): string {
  const f = node.flowable;
  switch (node.type) {
    case 'scriptTask':
      return `Script · ${(f.scriptFormat || 'groovy').toUpperCase()}`;
    case 'serviceTask':
      if (f.serviceType === 'http') return 'Service · HTTP';
      if (f.serviceType === 'external-worker') return 'Service · Worker';
      if (f.delegateExpression) return 'Service · Delegate';
      if (f.className) return 'Service · Java';
      if (f.expression) return 'Service · Expr';
      return 'Service Task';
    case 'userTask':
      return 'User Task';
    case 'businessRuleTask':
      return 'DMN Rule';
    case 'callActivity':
      return 'Call Activity';
    case 'sendTask':
      return 'Send Task';
    case 'receiveTask':
      return 'Receive Task';
    case 'manualTask':
      return 'Manual Task';
    default:
      return node.type;
  }
}

export const BpmnCanvas: React.FC<BpmnCanvasProps> = ({
  diagram: diagramProp,
  selectedElementId,
  hoveredElementId = null,
  onSelectElement,
  onHoverElement,
  showNotes,
  onToggleNotes,
  searchQuery,
  focusRequestNodeId,
  onClearFocusRequest,
  runOverlay,
  selectedIds,
  isEditMode = false,
  onMoveNode,
  onMoveNodes,
  onChangeFlowWaypoints,
  onResetFlowRoute,
  onOpenCallActivity,
  onOpenDmnTask,
  onDropPaletteNode,
  onDropSnippet,
  onResizeNode,
  onReconnectFlow,
}) => {
  // ---- node dragging (edit mode) ----
  const [nodeDrag, setNodeDrag] = useState<{ id: string; ids: string[]; dx: number; dy: number } | null>(null);
  const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuides>({ vertical: [], horizontal: [] });
  const nodeDragRef = useRef<{ id: string; ids: string[]; sx: number; sy: number; moved: boolean } | null>(null);
  const [nodeResize, setNodeResize] = useState<{ id: string; width: number; height: number } | null>(null);
  const nodeResizeRef = useRef<{
    id: string;
    sx: number;
    sy: number;
    width: number;
    height: number;
    minWidth: number;
    minHeight: number;
  } | null>(null);
  const [flowEndpointDrag, setFlowEndpointDrag] = useState<FlowEndpointDrag | null>(null);
  const flowEndpointRef = useRef<{
    flowId: string;
    endpoint: 'source' | 'target';
    anchor: BpmnWaypoint;
    otherNodeId: string;
    candidateId: string | null;
    moved: boolean;
  } | null>(null);
  // ---- connection re-routing (edit mode) ----
  const [flowDrag, setFlowDrag] = useState<{ flowId: string; waypoints: BpmnWaypoint[] } | null>(null);
  const flowDragRef = useRef<FlowDragState | null>(null);
  const diagram = useMemo(() => {
    let d = nodeDrag ? previewMoveMany(diagramProp, nodeDrag.ids, nodeDrag.dx, nodeDrag.dy) : diagramProp;
    if (nodeResize) {
      d = {
        ...d,
        nodes: d.nodes.map((n) =>
          n.id === nodeResize.id
            ? { ...n, bounds: { ...n.bounds, width: nodeResize.width, height: nodeResize.height } }
            : n
        ),
      };
    }
    if (flowDrag) {
      d = {
        ...d,
        sequenceFlows: d.sequenceFlows.map((f) =>
          f.id === flowDrag.flowId ? { ...f, waypoints: flowDrag.waypoints } : f
        ),
      };
    }
    return d;
  }, [diagramProp, nodeDrag, flowDrag, nodeResize]);
  const additiveRef = useRef(false);
  const isSel = (id: string) => selectedElementId === id || (selectedIds?.has(id) ?? false);
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [transform, setTransform] = useState<{ x: number; y: number; scale: number }>({
    x: 40,
    y: 40,
    scale: 0.88,
  });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; startX: number; startY: number }>({
    x: 0,
    y: 0,
    startX: 0,
    startY: 0,
  });
  const didMoveRef = useRef(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showMinimap, setShowMinimap] = useState(true);
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 680,
  });

  // Track container dimensions
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setViewportSize({ width: rect.width, height: rect.height });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Fit diagram to viewport
  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const { minX, minY, width: dWidth, height: dHeight } = diagram.canvasBounds;

    const scaleX = (rect.width - 64) / Math.max(400, dWidth);
    const scaleY = (rect.height - 80) / Math.max(300, dHeight);
    const nextScale = Math.min(Math.max(Math.min(scaleX, scaleY), 0.3), 1.15);

    const centeredX = (rect.width - dWidth * nextScale) / 2 - minX * nextScale;
    const centeredY = (rect.height - dHeight * nextScale) / 2 - minY * nextScale;

    setTransform({
      x: Math.round(centeredX),
      y: Math.round(centeredY),
      scale: Number(nextScale.toFixed(3)),
    });
  }, [diagram.canvasBounds]);

  // Fit whenever a new diagram is loaded
  useEffect(() => {
    const timer = requestAnimationFrame(() => {
      fitToView();
    });
    return () => cancelAnimationFrame(timer);
  }, [diagram.process.id, fitToView]);

  // Center on a specific node when requested from sidebar or search list
  useEffect(() => {
    if (!focusRequestNodeId) return;
    const targetNode = diagram.nodes.find((n) => n.id === focusRequestNodeId);
    const el = containerRef.current;
    if (targetNode && el) {
      const rect = el.getBoundingClientRect();
      const targetScale = Math.max(transform.scale, 0.92);
      const nodeCenterX = targetNode.bounds.x + targetNode.bounds.width / 2;
      const nodeCenterY = targetNode.bounds.y + targetNode.bounds.height / 2;
      setTransform({
        x: Math.round(rect.width / 2 - nodeCenterX * targetScale),
        y: Math.round(rect.height / 2 - nodeCenterY * targetScale),
        scale: targetScale,
      });
    }
    onClearFocusRequest();
  }, [focusRequestNodeId, diagram.nodes, transform.scale, onClearFocusRequest]);

  // Wheel zoom centered at pointer
  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pointerX = e.clientX - rect.left;
    const pointerY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.09 : 0.91;
    setTransform((prev) => {
      const nextScale = Math.min(Math.max(prev.scale * zoomFactor, 0.2), 2.6);
      const scaleRatio = nextScale / prev.scale;
      const nextX = pointerX - (pointerX - prev.x) * scaleRatio;
      const nextY = pointerY - (pointerY - prev.y) * scaleRatio;
      return {
        x: nextX,
        y: nextY,
        scale: Number(nextScale.toFixed(3)),
      };
    });
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    didMoveRef.current = false;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      startX: transform.x,
      startY: transform.y,
    };
  };

  const startNodeDrag = (e: React.MouseEvent, id: string) => {
    if (!isEditMode || e.button !== 0) return;
    e.stopPropagation();
    const nodeIds = new Set(diagram.nodes.map((n) => n.id));
    const multi =
      selectedIds && selectedIds.has(id)
        ? Array.from(selectedIds).filter((x) => nodeIds.has(x))
        : [];
    nodeDragRef.current = {
      id,
      ids: multi.length > 1 ? multi : [id],
      sx: e.clientX,
      sy: e.clientY,
      moved: false,
    };
  };

  const handleNodeDoubleClick = (e: React.MouseEvent, node: BpmnNode) => {
    if (node.type === 'callActivity' && onOpenCallActivity) {
      const target = node.flowable.calledElement;
      if (!target) return;
      e.stopPropagation();
      onOpenCallActivity(target);
      return;
    }
    if (node.type === 'serviceTask' && node.flowable.serviceType === 'dmn' && onOpenDmnTask) {
      const field = node.flowable.fields.find((f) => f.name === 'decisionTableReferenceKey');
      const target = field?.stringValue || field?.expression;
      if (!target) return;
      e.stopPropagation();
      onOpenDmnTask(target);
    }
  };

  const startNodeResize = (e: React.MouseEvent, node: BpmnNode) => {
    if (!isEditMode || !onResizeNode || e.button !== 0) return;
    e.stopPropagation();
    nodeDragRef.current = null;
    const min =
      node.category === 'event'
        ? { w: 36, h: 36 }
        : node.category === 'gateway'
        ? { w: 50, h: 50 }
        : node.category === 'subprocess' || node.category === 'container'
        ? { w: 160, h: 100 }
        : node.category === 'annotation'
        ? { w: 80, h: 40 }
        : { w: 80, h: 50 };
    nodeResizeRef.current = {
      id: node.id,
      sx: e.clientX,
      sy: e.clientY,
      width: node.bounds.width,
      height: node.bounds.height,
      minWidth: min.w,
      minHeight: min.h,
    };
    setNodeResize({ id: node.id, width: node.bounds.width, height: node.bounds.height });
  };

  const nodeAtPoint = (point: BpmnWaypoint, excludeId: string): BpmnNode | null => {
    const candidates = diagram.nodes
      .filter(
        (n) =>
          n.id !== excludeId &&
          n.type !== 'textAnnotation' &&
          point.x >= n.bounds.x &&
          point.x <= n.bounds.x + n.bounds.width &&
          point.y >= n.bounds.y &&
          point.y <= n.bounds.y + n.bounds.height
      )
      .sort((a, b) => a.bounds.width * a.bounds.height - b.bounds.width * b.bounds.height);
    return candidates[0] ?? null;
  };

  const startFlowEndpointDrag = (
    e: React.MouseEvent,
    flow: BpmnSequenceFlow,
    endpoint: 'source' | 'target'
  ) => {
    if (!isEditMode || !onReconnectFlow || e.button !== 0 || flow.waypoints.length < 2) return;
    e.stopPropagation();
    const point = pointerToDiagram(e.clientX, e.clientY);
    const anchor =
      endpoint === 'source'
        ? flow.waypoints[flow.waypoints.length - 1]
        : flow.waypoints[0];
    flowEndpointRef.current = {
      flowId: flow.id,
      endpoint,
      anchor,
      otherNodeId: endpoint === 'source' ? flow.targetRef : flow.sourceRef,
      candidateId: null,
      moved: false,
    };
    setFlowEndpointDrag({
      flowId: flow.id,
      endpoint,
      point,
      anchor,
      candidateId: null,
    });
  };

  const pointerToDiagram = (clientX: number, clientY: number): BpmnWaypoint => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - transform.x) / transform.scale,
      y: (clientY - rect.top - transform.y) / transform.scale,
    };
  };

  const handlePaletteDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const catalogId = e.dataTransfer.getData(PALETTE_MIME);
    const snippetId = e.dataTransfer.getData(SNIPPET_MIME);
    if ((!catalogId && !snippetId) || (!onDropPaletteNode && !onDropSnippet)) return;
    e.preventDefault();
    e.stopPropagation();
    const position = pointerToDiagram(e.clientX, e.clientY);
    const containers = diagram.nodes
      .filter(
        (n) =>
          (n.category === 'subprocess' || n.category === 'container') &&
          position.x >= n.bounds.x &&
          position.x <= n.bounds.x + n.bounds.width &&
          position.y >= n.bounds.y &&
          position.y <= n.bounds.y + n.bounds.height
      )
      .sort((a, b) => a.bounds.width * a.bounds.height - b.bounds.width * b.bounds.height);
    if (snippetId && onDropSnippet) onDropSnippet(snippetId, position, containers[0]?.id ?? null);
    else if (catalogId && onDropPaletteNode) onDropPaletteNode(catalogId, position, containers[0]?.id ?? null);
  };

  const beginFlowDrag = (
    e: React.MouseEvent,
    flowId: string,
    kind: FlowDragState['kind'],
    index: number,
    waypoints: BpmnWaypoint[],
    inserted: boolean
  ) => {
    if (!isEditMode || !onChangeFlowWaypoints || e.button !== 0) return;
    e.stopPropagation();
    setIsDragging(false);
    nodeDragRef.current = null;
    const p = pointerToDiagram(e.clientX, e.clientY);
    flowDragRef.current = {
      flowId,
      kind,
      index,
      original: waypoints.map((w) => ({ x: w.x, y: w.y })),
      sx: p.x,
      sy: p.y,
      moved: false,
      inserted,
      preview: null,
    };
  };

  const startFlowSegmentDrag = (
    e: React.MouseEvent,
    flowId: string,
    index: number,
    waypoints: BpmnWaypoint[]
  ) => {
    if (!isEditMode || !onChangeFlowWaypoints || e.button !== 0 || waypoints.length < 2) return;
    onSelectElement(flowId, 'flow', additiveRef.current);

    const a = waypoints[index];
    const b = waypoints[index + 1];
    if (!a || !b) return;

    // Segments touching an endpoint cannot translate (the endpoint is glued to a node).
    // Grabbing them adds a bend point at the cursor and immediately starts dragging it.
    if (index === 0 || index === waypoints.length - 2) {
      const at = projectPointOnSegment(pointerToDiagram(e.clientX, e.clientY), a, b);
      const inserted = insertWaypoint(waypoints, index, at);
      beginFlowDrag(e, flowId, 'bendpoint', inserted.index, inserted.waypoints, true);
      return;
    }
    beginFlowDrag(e, flowId, 'segment', index, waypoints, false);
  };

  const startFlowBendDrag = (
    e: React.MouseEvent,
    flowId: string,
    index: number,
    waypoints: BpmnWaypoint[]
  ) => {
    beginFlowDrag(e, flowId, 'bendpoint', index, waypoints, false);
  };

  const startFlowAddBend = (
    e: React.MouseEvent,
    flowId: string,
    segmentIndex: number,
    waypoints: BpmnWaypoint[],
    at: BpmnWaypoint
  ) => {
    const inserted = insertWaypoint(waypoints, segmentIndex, at);
    beginFlowDrag(e, flowId, 'bendpoint', inserted.index, inserted.waypoints, true);
  };

  const removeFlowBend = (flowId: string, index: number, waypoints: BpmnWaypoint[]) => {
    if (!onChangeFlowWaypoints) return;
    onChangeFlowWaypoints(flowId, removeWaypoint(waypoints, index));
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const nr = nodeResizeRef.current;
    if (nr) {
      const rawWidth = (e.clientX - nr.sx) / transform.scale;
      const rawHeight = (e.clientY - nr.sy) / transform.scale;
      const width = Math.max(nr.minWidth, Math.round((nr.width + rawWidth) / 10) * 10);
      const height = Math.max(nr.minHeight, Math.round((nr.height + rawHeight) / 10) * 10);
      setNodeResize({ id: nr.id, width, height });
      didMoveRef.current = true;
      return;
    }

    const ep = flowEndpointRef.current;
    if (ep) {
      const point = pointerToDiagram(e.clientX, e.clientY);
      const candidate = nodeAtPoint(point, ep.otherNodeId);
      ep.candidateId = candidate?.id ?? null;
      ep.moved = true;
      didMoveRef.current = true;
      setFlowEndpointDrag({
        flowId: ep.flowId,
        endpoint: ep.endpoint,
        point,
        anchor: ep.anchor,
        candidateId: ep.candidateId,
      });
      return;
    }

    const nd = nodeDragRef.current;
    if (nd) {
      const rawX = (e.clientX - nd.sx) / transform.scale;
      const rawY = (e.clientY - nd.sy) / transform.scale;
      if (!nd.moved && Math.hypot(rawX, rawY) * transform.scale < 4) return;
      nd.moved = true;
      didMoveRef.current = true;
      // snap to a 10px grid
      const dx = Math.round(rawX / 10) * 10;
      const dy = Math.round(rawY / 10) * 10;
      setNodeDrag({ id: nd.id, ids: nd.ids, dx, dy });
      const primary = diagramProp.nodes.find((n) => n.id === nd.id);
      if (primary) {
        const others = diagramProp.nodes.filter(
          (n) => !nd.ids.includes(n.id) && n.type !== 'textAnnotation'
        );
        setAlignmentGuides(computeAlignmentGuides(primary.bounds, dx, dy, others.map((n) => n.bounds)));
      }
      return;
    }

    const fd = flowDragRef.current;
    if (fd) {
      const p = pointerToDiagram(e.clientX, e.clientY);
      const dx = p.x - fd.sx;
      const dy = p.y - fd.sy;
      if (!fd.moved && Math.hypot(dx, dy) * transform.scale < 3) return;
      fd.moved = true;
      didMoveRef.current = true;

      let next: BpmnWaypoint[];
      if (fd.kind === 'bendpoint') {
        const origin = fd.original[fd.index];
        next = moveWaypoint(fd.original, fd.index, {
          x: origin.x + snapToGrid(dx),
          y: origin.y + snapToGrid(dy),
        });
      } else {
        next = shiftSegment(fd.original, fd.index, snapToGrid(dx), snapToGrid(dy));
      }
      fd.preview = next;
      setFlowDrag({ flowId: fd.flowId, waypoints: next });
      return;
    }

    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      didMoveRef.current = true;
    }
    setTransform((prev) => ({
      ...prev,
      x: dragStartRef.current.startX + dx,
      y: dragStartRef.current.startY + dy,
    }));
  };

  const handleMouseUp = () => {
    const ep = flowEndpointRef.current;
    if (ep) {
      flowEndpointRef.current = null;
      if (ep.candidateId) onReconnectFlow?.(ep.flowId, ep.endpoint, ep.candidateId);
      setFlowEndpointDrag(null);
      return;
    }

    const nr = nodeResizeRef.current;
    if (nr) {
      nodeResizeRef.current = null;
      if (nodeResize && (nodeResize.width !== nr.width || nodeResize.height !== nr.height)) {
        onResizeNode?.(nr.id, nodeResize.width, nodeResize.height);
      }
      setNodeResize(null);
      return;
    }

    const nd = nodeDragRef.current;
    if (nd) {
      nodeDragRef.current = null;
      if (nodeDrag && nd.moved && (nodeDrag.dx || nodeDrag.dy)) {
        if (onMoveNodes) {
          const ids = nd.ids.filter((id) => diagramProp.nodes.some((n) => n.id === id));
          if (ids.length > 1) {
            onMoveNodes(ids, nodeDrag.dx, nodeDrag.dy);
          } else {
            const orig = diagramProp.nodes.find((n) => n.id === nd.id);
            if (orig) onMoveNode?.(nd.id, orig.bounds.x + nodeDrag.dx, orig.bounds.y + nodeDrag.dy);
          }
        } else {
          const orig = diagramProp.nodes.find((n) => n.id === nd.id);
          if (orig) onMoveNode?.(nd.id, orig.bounds.x + nodeDrag.dx, orig.bounds.y + nodeDrag.dy);
        }
      }
      setNodeDrag(null);
      setAlignmentGuides({ vertical: [], horizontal: [] });
      return;
    }

    const fd = flowDragRef.current;
    if (fd) {
      flowDragRef.current = null;
      if (fd.moved && fd.preview) onChangeFlowWaypoints?.(fd.flowId, fd.preview);
      setFlowDrag(null);
      return;
    }

    setIsDragging(false);
  };

  const handleCanvasBackgroundClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (didMoveRef.current) return;
    if (
      e.target === e.currentTarget ||
      (e.target as Element).getAttribute('data-canvas-bg') === 'true'
    ) {
      onSelectElement(null);
    }
  };

  const zoomByStep = (delta: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;

    setTransform((prev) => {
      const nextScale = Math.min(Math.max(prev.scale + delta, 0.22), 2.5);
      const ratio = nextScale / prev.scale;
      return {
        x: centerX - (centerX - prev.x) * ratio,
        y: centerY - (centerY - prev.y) * ratio,
        scale: Number(nextScale.toFixed(2)),
      };
    });
  };

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const rawSvg = serializer.serializeToString(svgRef.current);
    const blob = new Blob([rawSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${diagram.process.id || 'flowable-diagram'}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Compute connected upstream/downstream elements when a node or flow is selected
  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedElementId) return set;
    set.add(selectedElementId);

    for (const f of diagram.sequenceFlows) {
      if (
        f.sourceRef === selectedElementId ||
        f.targetRef === selectedElementId ||
        f.id === selectedElementId
      ) {
        set.add(f.id);
        set.add(f.sourceRef);
        set.add(f.targetRef);
      }
    }
    for (const a of diagram.associations) {
      if (a.sourceRef === selectedElementId || a.targetRef === selectedElementId) {
        set.add(a.id);
        set.add(a.sourceRef);
        set.add(a.targetRef);
      }
    }
    return set;
  }, [selectedElementId, diagram.sequenceFlows, diagram.associations]);

  // Filter match highlighting
  const matchedNodeIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    const matches = new Set<string>();
    for (const n of diagram.nodes) {
      const hay = [
        n.id,
        n.name,
        n.type,
        n.annotationText,
        n.flowable.assignee,
        n.flowable.candidateGroups,
        n.flowable.className,
        n.flowable.delegateExpression,
        n.flowable.expression,
        n.flowable.scriptText,
        ...n.codeSnippets.map((c) => c.code),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (hay.includes(q)) {
        matches.add(n.id);
      }
    }
    return matches;
  }, [searchQuery, diagram.nodes]);

  // Layer 1: SubProcess / Container panels (sorted largest area first so nested subprocesses render above outer ones)
  const subProcessNodes = useMemo(
    () =>
      diagram.nodes
        .filter((n) => n.category === 'subprocess' || n.category === 'container')
        .sort((a, b) => b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height),
    [diagram.nodes]
  );

  // Layer 2: Flow nodes (Tasks, Gateways, Events, Notes) excluding SubProcess containers & Boundary Events
  const regularNodes = useMemo(
    () =>
      diagram.nodes.filter(
        (n) =>
          n.category !== 'subprocess' &&
          n.category !== 'container' &&
          n.type !== 'boundaryEvent' &&
          (showNotes || n.type !== 'textAnnotation')
      ),
    [diagram.nodes, showNotes]
  );

  // Layer 4: Boundary Events (drawn on borders of tasks/subprocesses)
  const boundaryNodes = useMemo(
    () => diagram.nodes.filter((n) => n.type === 'boundaryEvent'),
    [diagram.nodes]
  );

  return (
    <div
      ref={containerRef}
      onMouseDownCapture={(e) => {
        additiveRef.current = e.shiftKey || e.ctrlKey || e.metaKey;
      }}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(PALETTE_MIME) || e.dataTransfer.types.includes(SNIPPET_MIME)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={handlePaletteDrop}
      onClick={handleCanvasBackgroundClick}
      data-canvas-bg="true"
      className={`relative w-full h-full overflow-hidden select-none bg-[#F8FAFC] ${
        isDragging ? 'cursor-grabbing' : 'cursor-grab'
      }`}
    >
      {/* Interactive Vector SVG Canvas */}
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full block"
        data-canvas-bg="true"
      >
        <defs>
          {/* Subtle architectural dot/grid pattern */}
          <pattern
            id="bpmn-grid-pattern"
            width={24 * transform.scale}
            height={24 * transform.scale}
            patternUnits="userSpaceOnUse"
            x={transform.x % (24 * transform.scale)}
            y={transform.y % (24 * transform.scale)}
          >
            <circle
              cx={1.5}
              cy={1.5}
              r={1.1}
              fill="#CBD5E1"
              fillOpacity={0.75}
            />
          </pattern>
        </defs>

        {/* Grid Background */}
        {showGrid && (
          <rect
            width="100%"
            height="100%"
            fill="url(#bpmn-grid-pattern)"
            data-canvas-bg="true"
          />
        )}

        {/* Pan & Zoom Transform Group */}
        <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.scale})`}>
          {/* LAYER 1: SubProcess & Transaction Panels (Rendered at bottom so internal connections and nodes are never occluded) */}
          {subProcessNodes.map((node) => {
            const isSelected = isSel(node.id);
            const isHovered = hoveredElementId === node.id;
            const isConnected = connectedIds.has(node.id);
            const isSearchMatch = matchedNodeIds.has(node.id);
            const isDimmedBySearch = searchQuery.trim().length > 0 && !isSearchMatch;

            return (
              <g
                key={node.id}
                onMouseDown={(e) => startNodeDrag(e, node.id)}
                onDoubleClick={(e) => handleNodeDoubleClick(e, node)}
                style={isEditMode ? { cursor: 'move' } : undefined}
              >
              <BpmnNodeShape
                node={node}
                isSelected={isSelected}
                isHovered={isHovered}
                isConnected={isConnected}
                isSearchMatch={isSearchMatch}
                isDimmed={isDimmedBySearch}
                onSelect={() => onSelectElement(node.id, 'node', additiveRef.current)}
                onHover={onHoverElement}
              />
              </g>
            );
          })}

          {/* LAYER 2: Regular Flow Nodes (Tasks, Gateways, Start/End Events, Notes) */}
          {regularNodes.map((node) => {
            const isSelected = isSel(node.id);
            const isHovered = hoveredElementId === node.id;
            const isConnected = connectedIds.has(node.id);
            const isSearchMatch = matchedNodeIds.has(node.id);
            const isDimmedBySearch = searchQuery.trim().length > 0 && !isSearchMatch;

            return (
              <g
                key={node.id}
                onMouseDown={(e) => startNodeDrag(e, node.id)}
                onDoubleClick={(e) => handleNodeDoubleClick(e, node)}
                style={isEditMode ? { cursor: 'move' } : undefined}
              >
              <BpmnNodeShape
                node={node}
                isSelected={isSelected}
                isHovered={isHovered}
                isConnected={isConnected}
                isSearchMatch={isSearchMatch}
                isDimmed={isDimmedBySearch}
                onSelect={() => onSelectElement(node.id, 'node', additiveRef.current)}
                onHover={onHoverElement}
              />
              </g>
            );
          })}

          {/* LAYER 3: Associations & Sequence Flows (Rendered above panels and node edges with high-contrast halo so connections inside subProcesses and between tight nodes are always unmistakable) */}
          {showNotes &&
            diagram.associations.map((assoc) => {
              const pathData = buildRoundedPathFromWaypoints(assoc.waypoints, 4);
              const isHighlighted = connectedIds.has(assoc.id);
              return (
                <g key={assoc.id}>
                  <path
                    d={pathData}
                    fill="none"
                    stroke={isHighlighted ? '#D97706' : '#64748B'}
                    strokeWidth={isHighlighted ? 2.2 : 1.6}
                    strokeDasharray="4 4"
                  />
                </g>
              );
            })}

          {diagram.sequenceFlows.map((flow) => {
            const pathData = buildRoundedPathFromWaypoints(flow.waypoints, 8);
            const arrowPoints = computeArrowPolygonPoints(flow.waypoints);
            const isSelected = isSel(flow.id);
            const isHovered = hoveredElementId === flow.id;
            const isConnected = connectedIds.has(flow.id);
            const mid = getFlowMidpoint(flow.waypoints);

            const strokeColor = isSelected
              ? '#2563EB'
              : isHovered
              ? '#0284C7'
              : isConnected
              ? '#1D4ED8'
              : '#1E293B';

            // Calculate default slash position near source
            let slashCoords: { x1: number; y1: number; x2: number; y2: number } | null = null;
            if (flow.isDefault && flow.waypoints.length >= 2) {
              const p0 = flow.waypoints[0];
              const p1 = flow.waypoints[1];
              const dx = p1.x - p0.x;
              const dy = p1.y - p0.y;
              const len = Math.hypot(dx, dy);
              if (len > 16) {
                const cx = p0.x + (dx / len) * 14;
                const cy = p0.y + (dy / len) * 14;
                slashCoords = { x1: cx - 5, y1: cy + 5, x2: cx + 5, y2: cy - 5 };
              }
            }

            return (
              <g
                key={flow.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectElement(flow.id, 'flow', additiveRef.current);
                }}
                onMouseEnter={() => onHoverElement?.(flow.id)}
                onMouseLeave={() => onHoverElement?.(null)}
                className="cursor-pointer group"
              >
                {/* Wide transparent hit target for easy click selection */}
                <path d={pathData} fill="none" stroke="transparent" strokeWidth={14} />

                {/* Subtle light halo casing for contrast over any background or crossing line */}
                <path
                  d={pathData}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity={0.85}
                  strokeWidth={isSelected ? 5.2 : isHovered ? 5.2 : 4.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* High-contrast Visible Sequence Flow Line */}
                <path
                  d={pathData}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 2.8 : isHovered ? 2.8 : isConnected ? 2.4 : 2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="transition-colors duration-150"
                />

                {/* Explicit Vector Arrowhead at Target End */}
                {arrowPoints && (
                  <polygon
                    points={arrowPoints}
                    fill={strokeColor}
                    stroke="#FFFFFF"
                    strokeWidth={0.8}
                    strokeLinejoin="round"
                  />
                )}

                {/* Default Flow Slash Marker */}
                {slashCoords && (
                  <line
                    x1={slashCoords.x1}
                    y1={slashCoords.y1}
                    x2={slashCoords.x2}
                    y2={slashCoords.y2}
                    stroke={strokeColor}
                    strokeWidth={2.2}
                  />
                )}

                {/* Flow Name or Condition Label */}
                {(flow.name || flow.conditionExpression) && (
                  <g transform={`translate(${mid.x}, ${mid.y - 10})`}>
                    <rect
                      x={
                        -Math.min(
                          115,
                          ((flow.name || flow.conditionExpression || '').length * 6.2 + 16) / 2
                        )
                      }
                      y={-11}
                      width={Math.min(
                        230,
                        (flow.name || flow.conditionExpression || '').length * 6.2 + 16
                      )}
                      height={20}
                      rx={4}
                      fill={isSelected ? '#EFF6FF' : isHovered ? '#F0F9FF' : '#FFFFFF'}
                      stroke={isSelected ? '#2563EB' : isHovered ? '#0284C7' : '#94A3B8'}
                      strokeWidth={1.2}
                    />
                    <text
                      x={0}
                      y={2.5}
                      textAnchor="middle"
                      fill={isSelected ? '#1D4ED8' : isHovered ? '#0284C7' : '#0F172A'}
                      fontSize="10.5"
                      fontWeight="600"
                      className="font-sans"
                    >
                      {(flow.name || flow.conditionExpression || '').slice(0, 32)}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* LAYER 3.5: Interactive connection routing (edit mode) */}
          {isEditMode &&
            onChangeFlowWaypoints &&
            diagram.sequenceFlows.map((flow) => {
              const points = flow.waypoints;
              if (points.length < 2) return null;
              return (
                <g key={`flow-hit-${flow.id}`}>
                  {points.slice(0, -1).map((a, index) => {
                    const b = points[index + 1];
                    const orientation = segmentOrientation(a, b);
                    const cursor =
                      orientation === 'horizontal'
                        ? 'ns-resize'
                        : orientation === 'vertical'
                        ? 'ew-resize'
                        : 'move';
                    return (
                      <line
                        key={index}
                        data-flow-id={flow.id}
                        data-segment-index={index}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke="transparent"
                        strokeWidth={14 / transform.scale}
                        strokeLinecap="round"
                        style={{ cursor }}
                        onMouseDown={(e) => startFlowSegmentDrag(e, flow.id, index, points)}
                        onMouseEnter={() => onHoverElement?.(flow.id)}
                        onMouseLeave={() => onHoverElement?.(null)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onResetFlowRoute?.(flow.id);
                        }}
                      >
                        <title>Drag to move this segment · Double-click to auto-route</title>
                      </line>
                    );
                  })}
                </g>
              );
            })}

          {isEditMode &&
            onChangeFlowWaypoints &&
            diagram.sequenceFlows
              .filter((flow) => isSel(flow.id) && flow.waypoints.length >= 2)
              .map((flow) => {
                const points = flow.waypoints;
                const ui = 1 / transform.scale;
                return (
                  <g key={`flow-handles-${flow.id}`}>
                    {/* Midpoint "+" handles: drag to add a new bend point */}
                    {points.slice(0, -1).map((a, index) => {
                      const b = points[index + 1];
                      if (Math.hypot(b.x - a.x, b.y - a.y) < 28) return null;
                      const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                      return (
                        <g
                          key={`add-${index}`}
                          data-flow-id={flow.id}
                          data-add-bend={index}
                          transform={`translate(${at.x}, ${at.y})`}
                          style={{ cursor: 'crosshair' }}
                          onMouseDown={(e) => startFlowAddBend(e, flow.id, index, points, at)}
                        >
                          <circle
                            r={6.5 * ui}
                            fill="#FFFFFF"
                            fillOpacity={0.95}
                            stroke="#94A3B8"
                            strokeWidth={1.2 * ui}
                            strokeDasharray={`${2.4 * ui} ${2 * ui}`}
                          />
                          <path
                            d={`M ${-3 * ui} 0 L ${3 * ui} 0 M 0 ${-3 * ui} L 0 ${3 * ui}`}
                            stroke="#475569"
                            strokeWidth={1.3 * ui}
                            strokeLinecap="round"
                          />
                          <title>Drag to add a bend point</title>
                        </g>
                      );
                    })}

                    {/* Endpoint handles: drag to reconnect source/target */}
                    {([
                      { index: 0, endpoint: 'source' as const, fill: '#0D9488' },
                      { index: points.length - 1, endpoint: 'target' as const, fill: '#7C3AED' },
                    ]).map(({ index, endpoint, fill }) => {
                      const p = points[index];
                      return (
                        <g
                          key={`endpoint-${endpoint}`}
                          transform={`translate(${p.x}, ${p.y})`}
                          style={{ cursor: 'crosshair' }}
                          onMouseDown={(e) => startFlowEndpointDrag(e, flow, endpoint)}
                        >
                          <circle r={7 * ui} fill="#FFFFFF" fillOpacity={0.95} stroke={fill} strokeWidth={2 * ui} />
                          <circle r={2.5 * ui} fill={fill} />
                          <title>Drag to reconnect {endpoint}</title>
                        </g>
                      );
                    })}

                    {/* Existing bend points: drag to reshape, double-click to remove */}
                    {points.map((p, index) => {
                      if (index === 0 || index === points.length - 1) return null;
                      return (
                        <g
                          key={`bend-${index}`}
                          data-flow-id={flow.id}
                          data-bend-index={index}
                          transform={`translate(${p.x}, ${p.y})`}
                          style={{ cursor: 'grab' }}
                          onMouseDown={(e) => startFlowBendDrag(e, flow.id, index, points)}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            removeFlowBend(flow.id, index, points);
                          }}
                        >
                          <circle
                            r={5.5 * ui}
                            fill="#FFFFFF"
                            stroke="#2563EB"
                            strokeWidth={1.8 * ui}
                          />
                          <circle r={1.6 * ui} fill="#2563EB" />
                          <title>Drag to reshape · Double-click to remove bend</title>
                        </g>
                      );
                    })}
                  </g>
                );
              })}

          {/* LAYER 4: Boundary Events (Rendered above host task borders) */}
          {boundaryNodes.map((node) => {
            const isSelected = isSel(node.id);
            const isHovered = hoveredElementId === node.id;
            const isConnected = connectedIds.has(node.id);
            const isSearchMatch = matchedNodeIds.has(node.id);
            const isDimmedBySearch = searchQuery.trim().length > 0 && !isSearchMatch;

            return (
              <g
                key={node.id}
                onMouseDown={(e) => startNodeDrag(e, node.id)}
                onDoubleClick={(e) => handleNodeDoubleClick(e, node)}
                style={isEditMode ? { cursor: 'move' } : undefined}
              >
              <BpmnNodeShape
                node={node}
                isSelected={isSelected}
                isHovered={isHovered}
                isConnected={isConnected}
                isSearchMatch={isSearchMatch}
                isDimmed={isDimmedBySearch}
                onSelect={() => onSelectElement(node.id, 'node', additiveRef.current)}
                onHover={onHoverElement}
              />
              </g>
            );
          })}

          {/* Alignment guides while dragging */}
          {isEditMode && (alignmentGuides.vertical.length > 0 || alignmentGuides.horizontal.length > 0) && (
            <g style={{ pointerEvents: 'none' }}>
              {alignmentGuides.vertical.map((x) => (
                <line
                  key={`v-${x}`}
                  x1={x}
                  y1={diagram.canvasBounds.minY}
                  x2={x}
                  y2={diagram.canvasBounds.maxY}
                  stroke="#F59E0B"
                  strokeWidth={1 / transform.scale}
                  strokeDasharray={`${4 / transform.scale} ${4 / transform.scale}`}
                />
              ))}
              {alignmentGuides.horizontal.map((y) => (
                <line
                  key={`h-${y}`}
                  x1={diagram.canvasBounds.minX}
                  y1={y}
                  x2={diagram.canvasBounds.maxX}
                  y2={y}
                  stroke="#F59E0B"
                  strokeWidth={1 / transform.scale}
                  strokeDasharray={`${4 / transform.scale} ${4 / transform.scale}`}
                />
              ))}
            </g>
          )}

          {/* Endpoint reconnect preview */}
          {flowEndpointDrag && (
            <g style={{ pointerEvents: 'none' }}>
              <line
                x1={flowEndpointDrag.anchor.x}
                y1={flowEndpointDrag.anchor.y}
                x2={flowEndpointDrag.point.x}
                y2={flowEndpointDrag.point.y}
                stroke="#D97706"
                strokeWidth={1.5 / transform.scale}
                strokeDasharray={`${4 / transform.scale} ${3 / transform.scale}`}
              />
              {(() => {
                const n = diagram.nodes.find((x) => x.id === flowEndpointDrag.candidateId);
                if (!n) return null;
                return (
                  <rect
                    x={n.bounds.x - 3}
                    y={n.bounds.y - 3}
                    width={n.bounds.width + 6}
                    height={n.bounds.height + 6}
                    rx={10}
                    fill="none"
                    stroke="#16A34A"
                    strokeWidth={2.5 / transform.scale}
                  />
                );
              })()}
            </g>
          )}

          {/* LAYER 4.5: Resize handle for the selected editable node */}
          {isEditMode &&
            onResizeNode &&
            (() => {
              const n = diagram.nodes.find((node) => node.id === selectedElementId);
              if (
                !n ||
                !['task', 'subprocess', 'container', 'annotation'].includes(n.category)
              ) {
                return null;
              }
              const size = 10 / transform.scale;
              return (
                <rect
                  x={n.bounds.x + n.bounds.width - size / 2}
                  y={n.bounds.y + n.bounds.height - size / 2}
                  width={size}
                  height={size}
                  rx={1.5 / transform.scale}
                  fill="#FFFFFF"
                  stroke="#2563EB"
                  strokeWidth={1.5 / transform.scale}
                  style={{ cursor: 'nwse-resize' }}
                  onMouseDown={(e) => startNodeResize(e, n)}
                >
                  <title>Drag to resize</title>
                </rect>
              );
            })()}

          {/* LAYER 5: Live Flowable execution overlay */}
          {runOverlay &&
            diagram.sequenceFlows
              .filter((f) => runOverlay.traversedFlowIds.has(f.id))
              .map((f) => (
                <path
                  key={`run-${f.id}`}
                  d={buildRoundedPathFromWaypoints(f.waypoints, 8)}
                  fill="none"
                  stroke="#16A34A"
                  strokeWidth={3.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'none' }}
                />
              ))}
          {runOverlay &&
            diagram.nodes
              .filter((n) => runOverlay.nodeStatus[n.id])
              .map((n) => (
                <RunNodeOverlay key={`run-${n.id}`} node={n} status={runOverlay.nodeStatus[n.id]} />
              ))}
        </g>
      </svg>

      {/* Bottom-Left Floating Canvas Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute bottom-4 left-4 z-10 flex items-center gap-1.5 bg-white/95 backdrop-blur border border-slate-200 rounded-lg p-1.5 shadow-sm"
      >
        <button
          type="button"
          onClick={() => zoomByStep(-0.15)}
          title="Zoom Out"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
        >
          <Minus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setTransform((prev) => ({ ...prev, scale: 1 }))}
          title="Reset Zoom to 100%"
          className="px-2 py-1 text-xs font-mono font-medium text-slate-700 hover:bg-slate-100 rounded-md tabular-nums whitespace-nowrap"
        >
          {Math.round(transform.scale * 100)}%
        </button>

        <button
          type="button"
          onClick={() => zoomByStep(0.15)}
          title="Zoom In"
          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
        >
          <Plus className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onClick={fitToView}
          title="Fit Workflow to Viewport"
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          <span>Fit View</span>
        </button>

        <div className="w-px h-4 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onClick={onToggleNotes}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            showNotes
              ? 'bg-amber-600 text-white'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <StickyNote className="w-3.5 h-3.5" />
          <span>Notes</span>
        </button>

        <button
          type="button"
          onClick={() => setShowGrid((prev) => !prev)}
          title="Toggle Background Grid"
          className={`p-1.5 rounded-md transition-colors ${
            showGrid
              ? 'bg-slate-100 text-slate-900'
              : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Grid className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShowMinimap((prev) => !prev)}
          title="Toggle Minimap"
          className={`p-1.5 rounded-md transition-colors ${
            showMinimap
              ? 'bg-slate-100 text-slate-900'
              : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-slate-200 mx-0.5" />

        <button
          type="button"
          onClick={handleExportSvg}
          title="Download SVG Diagram"
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>SVG</span>
        </button>
      </div>

      {/* Bottom-Right Interactive Minimap */}
      {showMinimap && (
        <div
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="hidden sm:block absolute bottom-4 right-4 z-10 w-52 h-32 bg-white/95 backdrop-blur border border-slate-200 rounded-lg p-2 shadow-sm overflow-hidden"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-medium text-slate-500">Workflow Radar</span>
            <span className="text-[10px] font-mono text-slate-400 tabular-nums">
              {diagram.nodes.length} nodes · {diagram.sequenceFlows.length} flows
            </span>
          </div>
          <svg
            viewBox={`${diagram.canvasBounds.minX} ${diagram.canvasBounds.minY} ${diagram.canvasBounds.width} ${diagram.canvasBounds.height}`}
            className="w-full h-24 bg-slate-50/80 rounded border border-slate-100 cursor-pointer"
            onClick={(e) => {
              const svgEl = e.currentTarget;
              const rect = svgEl.getBoundingClientRect();
              const clickRatioX = (e.clientX - rect.left) / rect.width;
              const clickRatioY = (e.clientY - rect.top) / rect.height;
              const targetDiagramX =
                diagram.canvasBounds.minX + clickRatioX * diagram.canvasBounds.width;
              const targetDiagramY =
                diagram.canvasBounds.minY + clickRatioY * diagram.canvasBounds.height;

              setTransform((prev) => ({
                ...prev,
                x: Math.round(viewportSize.width / 2 - targetDiagramX * prev.scale),
                y: Math.round(viewportSize.height / 2 - targetDiagramY * prev.scale),
              }));
            }}
          >
            {/* Subprocess containers in minimap */}
            {subProcessNodes.map((n) => (
              <rect
                key={n.id}
                x={n.bounds.x}
                y={n.bounds.y}
                width={n.bounds.width}
                height={n.bounds.height}
                rx={10}
                fill="#E2E8F0"
                fillOpacity={0.5}
                stroke="#64748B"
                strokeWidth={8}
              />
            ))}
            {/* Regular nodes in minimap */}
            {regularNodes.map((n) => (
              <rect
                key={n.id}
                x={n.bounds.x}
                y={n.bounds.y}
                width={n.bounds.width}
                height={n.bounds.height}
                rx={8}
                fill={
                  isSel(n.id)
                    ? '#2563EB'
                    : n.category === 'annotation'
                    ? '#F59E0B'
                    : n.category === 'gateway'
                    ? '#64748B'
                    : '#0F172A'
                }
                fillOpacity={isSel(n.id) ? 0.95 : 0.7}
              />
            ))}
            {/* Sequence flows in minimap */}
            {diagram.sequenceFlows.map((f) => (
              <path
                key={f.id}
                d={buildRoundedPathFromWaypoints(f.waypoints, 2)}
                fill="none"
                stroke="#334155"
                strokeWidth={6}
              />
            ))}
            {/* Viewport indicator box */}
            <rect
              x={-transform.x / transform.scale}
              y={-transform.y / transform.scale}
              width={viewportSize.width / transform.scale}
              height={viewportSize.height / transform.scale}
              fill="#2563EB"
              fillOpacity={0.08}
              stroke="#2563EB"
              strokeWidth={12}
            />
          </svg>
        </div>
      )}
    </div>
  );
};

interface BpmnNodeShapeProps {
  node: BpmnNode;
  isSelected: boolean;
  isHovered?: boolean;
  isConnected: boolean;
  isSearchMatch: boolean;
  isDimmed: boolean;
  onSelect: () => void;
  onHover?: (id: string | null) => void;
}

const BpmnNodeShape: React.FC<BpmnNodeShapeProps> = ({
  node,
  isSelected,
  isHovered = false,
  isConnected,
  isSearchMatch,
  isDimmed,
  onSelect,
  onHover,
}) => {
  const { x, y, width, height } = node.bounds;
  const opacity = isDimmed ? 0.28 : 1;

  // 0. SubProcess / Transaction / Container Panel
  if (node.category === 'subprocess' || node.category === 'container') {
    const borderColor = isSelected
      ? '#2563EB'
      : isHovered
      ? '#0284C7'
      : isSearchMatch
      ? '#D97706'
      : isConnected
      ? '#3B82F6'
      : '#64748B';

    return (
      <g
        transform={`translate(${x}, ${y})`}
        opacity={opacity}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onMouseEnter={() => onHover?.(node.id)}
        onMouseLeave={() => onHover?.(null)}
        className="cursor-pointer"
      >
        {/* Outer Hover Ring */}
        {isHovered && !isSelected && (
          <rect
            x={-3}
            y={-3}
            width={width + 6}
            height={height + 6}
            rx={12}
            fill="none"
            stroke="#38BDF8"
            strokeWidth={2}
            strokeDasharray="5 3"
          />
        )}

        {/* Outer SubProcess Container Box */}
        <rect
          x={0}
          y={0}
          width={width}
          height={height}
          rx={10}
          fill="#FFFFFF"
          fillOpacity={0.75}
          stroke={borderColor}
          strokeWidth={node.type === 'transaction' ? 2.5 : isSelected || isHovered ? 2.4 : 1.6}
          strokeDasharray={node.type === 'adHocSubProcess' ? '6 4' : undefined}
        />

        {/* Top Header Strip for SubProcess Title */}
        <path
          d={`M 10 0 L ${width - 10} 0 Q ${width} 0 ${width} 10 L ${width} 28 L 0 28 L 0 10 Q 0 0 10 0 Z`}
          fill={isSelected ? '#EFF6FF' : isHovered ? '#F0F9FF' : '#F1F5F9'}
        />
        <line
          x1={0}
          y1={28}
          x2={width}
          y2={28}
          stroke={borderColor}
          strokeOpacity={0.35}
          strokeWidth={1}
        />

        {/* SubProcess Title & ID in Header */}
        <foreignObject x={10} y={2} width={width - 20} height={24}>
          <div className="w-full h-full flex items-center justify-between gap-2 text-xs overflow-hidden">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 shrink-0">
                {node.type}
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {node.name}
              </span>
            </div>
            <span className="font-mono text-[10px] text-slate-400 shrink-0">
              #{node.id}
            </span>
          </div>
        </foreignObject>
      </g>
    );
  }

  // 1. Text Annotation (BPMN Note)
  if (node.type === 'textAnnotation') {
    return (
      <g
        transform={`translate(${x}, ${y})`}
        opacity={opacity}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onMouseEnter={() => onHover?.(node.id)}
        onMouseLeave={() => onHover?.(null)}
        className="cursor-pointer"
      >
        <rect
          x={0}
          y={0}
          width={width}
          height={height}
          rx={4}
          fill={isSelected ? '#FEF3C7' : isHovered ? '#FEF9C3' : '#FFFBEB'}
          stroke={isSelected ? '#D97706' : isHovered ? '#0284C7' : '#FDE68A'}
          strokeWidth={isSelected || isHovered ? 2 : 1}
        />
        {/* Classic BPMN left open bracket */}
        <path
          d={`M 14 0 L 0 0 L 0 ${height} L 14 ${height}`}
          fill="none"
          stroke={isHovered && !isSelected ? '#0284C7' : '#D97706'}
          strokeWidth={2.5}
        />
        <foreignObject x={10} y={6} width={width - 16} height={height - 12}>
          <div className="w-full h-full flex flex-col justify-between overflow-hidden">
            <div className="flex items-center justify-between text-[10px] font-mono text-amber-800/80">
              <span>NOTE · {node.id}</span>
            </div>
            <p className="text-[11px] leading-snug text-amber-950 font-medium line-clamp-3 m-0">
              {node.annotationText || node.name}
            </p>
          </div>
        </foreignObject>
      </g>
    );
  }

  // 2. Events (Start, End, Intermediate, Boundary)
  if (node.category === 'event') {
    const cx = width / 2;
    const cy = height / 2;
    const r = Math.min(width, height) / 2;
    const isStart = node.type === 'startEvent';
    const isEnd = node.type === 'endEvent';
    const isBoundary = node.type === 'boundaryEvent';

    const strokeColor = isSelected
      ? '#2563EB'
      : isHovered
      ? '#0284C7'
      : isSearchMatch
      ? '#D97706'
      : isStart
      ? '#16A34A'
      : isEnd
      ? '#DC2626'
      : '#D97706';

    const fillColor = isStart
      ? '#F0FDF4'
      : isEnd
      ? '#FEF2F2'
      : '#FFFBEB';

    return (
      <g
        transform={`translate(${x}, ${y})`}
        opacity={opacity}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onMouseEnter={() => onHover?.(node.id)}
        onMouseLeave={() => onHover?.(null)}
        className="cursor-pointer"
      >
        {(isSelected || isHovered) && (
          <circle
            cx={cx}
            cy={cy}
            r={r + 5}
            fill="none"
            stroke={isSelected ? '#2563EB' : '#0284C7'}
            strokeWidth={2}
            strokeDasharray={isHovered && !isSelected ? '4 3' : undefined}
            strokeOpacity={isSelected ? 0.35 : 0.85}
          />
        )}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={fillColor}
          stroke={strokeColor}
          strokeWidth={isEnd ? 3.2 : 2}
          strokeDasharray={isBoundary && node.cancelActivity === false ? '3 2' : undefined}
        />
        {isBoundary && (
          <circle
            cx={cx}
            cy={cy}
            r={r - 3.5}
            fill="none"
            stroke={strokeColor}
            strokeWidth={1.2}
            strokeDasharray={node.cancelActivity === false ? '3 2' : undefined}
          />
        )}

        {/* Inner Event Symbol */}
        {node.eventDefinitionType === 'timer' ? (
          <g stroke={strokeColor} strokeWidth={1.5} fill="none">
            <circle cx={cx} cy={cy} r={r * 0.48} />
            <path d={`M ${cx} ${cy - r * 0.3} L ${cx} ${cy} L ${cx + r * 0.22} ${cy}`} />
          </g>
        ) : node.eventDefinitionType === 'error' ? (
          <path
            d={`M ${cx - 5} ${cy + 5} L ${cx - 1} ${cy - 4} L ${cx + 2} ${cy + 1} L ${cx + 6} ${cy - 6}`}
            fill="none"
            stroke={strokeColor}
            strokeWidth={1.8}
          />
        ) : isStart ? (
          <polygon
            points={`${cx - 3},${cy - 5} ${cx + 6},${cy} ${cx - 3},${cy + 5}`}
            fill={strokeColor}
          />
        ) : isEnd ? (
          <rect
            x={cx - 4.5}
            y={cy - 4.5}
            width={9}
            height={9}
            rx={1.5}
            fill={strokeColor}
          />
        ) : null}

        {/* Event Caption Label */}
        {node.name && (
          <text
            x={cx}
            y={height + 15}
            textAnchor="middle"
            fill={isSelected ? '#1D4ED8' : isHovered ? '#0284C7' : '#0F172A'}
            fontSize="11"
            fontWeight={isSelected || isHovered ? '600' : '500'}
            className="font-sans"
          >
            {node.name}
          </text>
        )}
      </g>
    );
  }

  // 3. Gateways (Diamond Shapes)
  if (node.category === 'gateway') {
    const halfW = width / 2;
    const halfH = height / 2;
    const points = `${halfW},0 ${width},${halfH} ${halfW},${height} 0,${halfH}`;

    const strokeColor = isSelected
      ? '#2563EB'
      : isHovered
      ? '#0284C7'
      : isSearchMatch
      ? '#D97706'
      : isConnected
      ? '#3B82F6'
      : '#334155';

    return (
      <g
        transform={`translate(${x}, ${y})`}
        opacity={opacity}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onMouseEnter={() => onHover?.(node.id)}
        onMouseLeave={() => onHover?.(null)}
        className="cursor-pointer"
      >
        {(isSelected || isHovered) && (
          <polygon
            points={`${halfW},-5 ${width + 5},${halfH} ${halfW},${height + 5} -5,${halfH}`}
            fill="none"
            stroke={isSelected ? '#2563EB' : '#0284C7'}
            strokeWidth={1.8}
            strokeDasharray={isHovered && !isSelected ? '4 3' : undefined}
            strokeOpacity={isSelected ? 0.35 : 0.85}
          />
        )}
        <polygon
          points={points}
          fill={isSelected ? '#EFF6FF' : isHovered ? '#F0F9FF' : '#FFFFFF'}
          stroke={strokeColor}
          strokeWidth={isSelected || isHovered ? 2.5 : 2}
        />

        {/* Gateway Interior Symbol */}
        {node.type === 'parallelGateway' ? (
          <path
            d={`M ${halfW} ${halfH - 9} L ${halfW} ${halfH + 9} M ${halfW - 9} ${halfH} L ${halfW + 9} ${halfH}`}
            stroke={strokeColor}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        ) : node.type === 'inclusiveGateway' ? (
          <circle
            cx={halfW}
            cy={halfH}
            r={8}
            fill="none"
            stroke={strokeColor}
            strokeWidth={2.3}
          />
        ) : (
          /* Exclusive (XOR) Marker 'X' */
          <path
            d={`M ${halfW - 6.5} ${halfH - 6.5} L ${halfW + 6.5} ${halfH + 6.5} M ${halfW + 6.5} ${halfH - 6.5} L ${halfW - 6.5} ${halfH + 6.5}`}
            stroke={strokeColor}
            strokeWidth={2.3}
            strokeLinecap="round"
          />
        )}

        {node.name && (
          <text
            x={halfW}
            y={-8}
            textAnchor="middle"
            fill={isSelected ? '#1D4ED8' : isHovered ? '#0284C7' : '#0F172A'}
            fontSize="11"
            fontWeight="600"
            className="font-sans"
          >
            {node.name}
          </text>
        )}
      </g>
    );
  }

  // 4. Tasks & Activities (UserTask, ServiceTask, ScriptTask, BusinessRuleTask, CallActivity)
  const accentColor =
    node.type === 'scriptTask'
      ? '#7C3AED'
      : node.type === 'userTask'
      ? '#0284C7'
      : node.type === 'businessRuleTask'
      ? '#D97706'
      : node.type === 'callActivity'
      ? '#0D9488'
      : '#2563EB';

  const borderColor = isSelected
    ? '#2563EB'
    : isHovered
    ? '#0284C7'
    : isSearchMatch
    ? '#D97706'
    : isConnected
    ? '#3B82F6'
    : '#94A3B8';

  return (
    <g
      transform={`translate(${x}, ${y})`}
      opacity={opacity}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onMouseEnter={() => onHover?.(node.id)}
      onMouseLeave={() => onHover?.(null)}
      className="cursor-pointer"
    >
      {/* Selection or Hover Halo */}
      {(isSelected || isHovered) && (
        <rect
          x={-4}
          y={-4}
          width={width + 8}
          height={height + 8}
          rx={11}
          fill="none"
          stroke={isSelected ? '#2563EB' : '#0284C7'}
          strokeWidth={2}
          strokeDasharray={isHovered && !isSelected ? '4 3' : undefined}
          strokeOpacity={isSelected ? 0.35 : 0.85}
        />
      )}

      {/* Main Task Card strictly matching BPMN Bounds */}
      <rect
        x={0}
        y={0}
        width={width}
        height={height}
        rx={8}
        fill="#FFFFFF"
        stroke={borderColor}
        strokeWidth={node.type === 'callActivity' ? 2.6 : isSelected ? 2.2 : 1.5}
      />

      {/* Top Accent Bar */}
      <path
        d={`M 8 0 L ${width - 8} 0 Q ${width} 0 ${width} 8 L ${width} 4.5 L 0 4.5 L 0 8 Q 0 0 8 0 Z`}
        fill={accentColor}
      />

      {/* Clean Task Content without bottom black code section */}
      <foreignObject x={1} y={4.5} width={width - 2} height={Math.max(24, height - 5.5)}>
        <div className="w-full h-full px-2.5 pt-1.5 pb-1.5 flex flex-col justify-between overflow-hidden rounded-b-[7px]">
          <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono text-slate-500 shrink-0">
            <span className="truncate font-semibold" style={{ color: accentColor }}>
              {getTaskSubtitle(node)}
            </span>
            {node.flowable.async && (
              <span className="text-[8.5px] font-mono text-slate-400 shrink-0">async</span>
            )}
          </div>

          <div
            className="text-[11.5px] font-semibold text-slate-900 leading-snug line-clamp-2 overflow-hidden"
            title={node.name}
          >
            {node.name}
          </div>

          <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 truncate shrink-0">
            <span className="truncate">#{node.id}</span>
          </div>
        </div>
      </foreignObject>
    </g>
  );
};
