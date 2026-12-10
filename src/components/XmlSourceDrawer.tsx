/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Code2,
  Copy,
  Crosshair,
  Download,
  FileCode,
  GitBranch,
  Layers,
  Play,
  Search,
  Sliders,
  Sparkles,
  StickyNote,
  X,
} from 'lucide-react';
import {
  BpmnNode,
  BpmnSequenceFlow,
  ParsedBpmnDiagram,
} from '../types/bpmn';
import { prettyPrintXml } from '../utils/xmlFormatter';
import { CodeHighlight } from './CodeHighlight';

interface XmlSourceDrawerProps {
  isOpen: boolean;
  xmlText: string;
  diagram: ParsedBpmnDiagram;
  /** DMN files have no BPMN node list; only the raw XML editor is shown. */
  mode?: 'bpmn' | 'dmn';
  fileName?: string;
  dmnDecisions?: Array<{ id: string; name: string }>;
  selectedElementId: string | null;
  hoveredElementId: string | null;
  parseError: string | null;
  onClose: () => void;
  onApplyXml: (nextXml: string) => void;
  onSelectElement: (id: string | null, kind?: 'node' | 'flow') => void;
  onHoverElement: (id: string | null) => void;
  onFocusNode: (nodeId: string) => void;
}

type XmlViewMode = 'nodes' | 'raw';
type NodeFilter = 'all' | 'tasks' | 'gateways' | 'events' | 'notes' | 'flows';

const HEADLESS_XML_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
             xmlns:flowable="http://flowable.org/bpmn"
             targetNamespace="http://flowable.org/processdef/kyc-headless">

  <process id="headlessKycScreening" name="KYC Sanctions &amp; AML Pipeline (Auto-Layout)" isExecutable="true">
    <documentation>This XML has NO bpmndi:BPMNDiagram coordinates — FlowLens automatically computes topological node bounds and flow waypoints.</documentation>

    <startEvent id="startKyc" name="Customer Signup" />

    <serviceTask id="taskOcrPassport" name="Extract Passport MRZ via OCR"
                 flowable:delegateExpression="\${passportOcrDelegate}"
                 flowable:async="true" />

    <scriptTask id="taskNormalizeIdentity" name="Normalize Sanctions Payload" scriptFormat="groovy" flowable:resultVariable="sanctionsQuery">
      <script><![CDATA[def country = (execution.getVariable("nationality") ?: "US").toUpperCase()
def fullName = (execution.getVariable("fullName") ?: "JANE DOE").trim()
execution.setVariable("amlRiskRegion", country in ["IR", "KP", "SY"] ? "HIGH" : "STANDARD")
return [name: fullName, isoCountry: country]]]></script>
    </scriptTask>

    <exclusiveGateway id="gwAmlRisk" name="High-Risk Jurisdiction?" default="flowStandardClearance" />

    <userTask id="taskComplianceOfficer" name="Compliance Officer EDD Review"
              flowable:candidateGroups="aml-compliance-officers"
              flowable:formKey="edd-investigation-form"
              flowable:dueDate="PT12H" />

    <serviceTask id="taskActivateAccount" name="Provision Core Ledger Account"
                 flowable:expression="\${accountProvisioner.openActiveAccount(customerId)}"
                 flowable:resultVariableName="ledgerAccountId" />

    <endEvent id="endKycComplete" name="Account Activated" />

    <textAnnotation id="noteAutoLayout">
      <text>Auto-Layout Demo: No BPMNDI coordinates in XML — positioned automatically by DAG rank.</text>
    </textAnnotation>
    <association id="assocAuto1" sourceRef="noteAutoLayout" targetRef="taskNormalizeIdentity" />

    <sequenceFlow id="f1" sourceRef="startKyc" targetRef="taskOcrPassport" />
    <sequenceFlow id="f2" sourceRef="taskOcrPassport" targetRef="taskNormalizeIdentity" />
    <sequenceFlow id="f3" sourceRef="taskNormalizeIdentity" targetRef="gwAmlRisk" />
    <sequenceFlow id="f4" name="High Risk" sourceRef="gwAmlRisk" targetRef="taskComplianceOfficer">
      <conditionExpression xsi:type="tFormalExpression"><![CDATA[\${amlRiskRegion == 'HIGH'}]]></conditionExpression>
    </sequenceFlow>
    <sequenceFlow id="f5" name="Standard" sourceRef="gwAmlRisk" targetRef="taskActivateAccount" />
    <sequenceFlow id="f6" sourceRef="taskComplianceOfficer" targetRef="taskActivateAccount" />
    <sequenceFlow id="f7" sourceRef="taskActivateAccount" targetRef="endKycComplete" />
  </process>
</definitions>`;

export const XmlSourceDrawer: React.FC<XmlSourceDrawerProps> = ({
  isOpen,
  xmlText,
  diagram,
  mode = 'bpmn',
  fileName,
  dmnDecisions = [],
  selectedElementId,
  hoveredElementId,
  parseError,
  onClose,
  onApplyXml,
  onSelectElement,
  onHoverElement,
  onFocusNode,
}) => {
  const isDmn = mode === 'dmn';
  const [viewMode, setViewMode] = useState<XmlViewMode>('nodes');
  const [draftXml, setDraftXml] = useState<string>(xmlText);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<NodeFilter>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftXml(xmlText);
  }, [xmlText]);

  useEffect(() => {
    if (isDmn) setViewMode('raw');
  }, [isDmn]);

  // Synchronize scrolling in the XML drawer when a node is hovered or selected on the canvas
  useEffect(() => {
    if (!isOpen || isDmn || viewMode !== 'nodes') return;
    const targetId = hoveredElementId || selectedElementId;
    if (!targetId) return;

    const targetEl = document.getElementById(`xml-node-${targetId}`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isOpen, isDmn, viewMode, hoveredElementId, selectedElementId]);

  if (!isOpen) return null;

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleDownloadXml = () => {
    const blob = new Blob([draftXml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || (isDmn ? 'decision.dmn' : `${diagram.process.id || 'workflow'}.bpmn20.xml`);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Filtered nodes
  const filteredNodes = diagram.nodes.filter((node) => {
    // Category filter
    if (activeFilter === 'tasks' && node.category !== 'task') return false;
    if (activeFilter === 'gateways' && node.category !== 'gateway') return false;
    if (activeFilter === 'events' && node.category !== 'event') return false;
    if (activeFilter === 'notes' && node.category !== 'annotation') return false;
    if (activeFilter === 'flows') return false; // Handled separately

    // Search query filter
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      node.name.toLowerCase().includes(q) ||
      node.id.toLowerCase().includes(q) ||
      node.type.toLowerCase().includes(q) ||
      node.rawXml.toLowerCase().includes(q)
    );
  });

  // Filtered sequence flows
  const filteredFlows = diagram.sequenceFlows.filter((flow) => {
    if (activeFilter !== 'all' && activeFilter !== 'flows') return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      (flow.name || '').toLowerCase().includes(q) ||
      flow.id.toLowerCase().includes(q) ||
      flow.sourceRef.toLowerCase().includes(q) ||
      flow.targetRef.toLowerCase().includes(q) ||
      flow.rawXml.toLowerCase().includes(q)
    );
  });

  const getNodeIcon = (node: BpmnNode) => {
    switch (node.type) {
      case 'scriptTask':
        return <Code2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />;
      case 'userTask':
        return <Sliders className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
      case 'serviceTask':
      case 'businessRuleTask':
      case 'callActivity':
      case 'task':
        return <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />;
      case 'exclusiveGateway':
      case 'parallelGateway':
      case 'inclusiveGateway':
      case 'complexGateway':
      case 'eventBasedGateway':
        return <GitBranch className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
      case 'startEvent':
      case 'endEvent':
      case 'intermediateCatchEvent':
      case 'intermediateThrowEvent':
      case 'boundaryEvent':
        return <Play className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
      case 'textAnnotation':
        return <StickyNote className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
      case 'subProcess':
      case 'adHocSubProcess':
      case 'transaction':
        return <Layers className="w-3.5 h-3.5 text-indigo-400 shrink-0" />;
      default:
        return <FileCode className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
    }
  };

  return (
    <aside className="w-full lg:w-[500px] xl:w-[540px] shrink-0 h-full bg-[#080D1A] border-r border-slate-800 flex flex-col overflow-hidden text-slate-100 z-10">
      {/* Top Header */}
      <div className="px-4 py-3 border-b border-slate-800 bg-[#0B1120] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white tracking-wide">
              {isDmn ? 'DMN XML Source' : 'BPMN 2.0 XML Source'}
            </span>
            <span
              className={`text-[10px] px-1.5 py-0.5 rounded border font-mono ${
                isDmn
                  ? 'bg-violet-950 text-violet-300 border-violet-800/60'
                  : 'bg-blue-950 text-blue-300 border-blue-800/60'
              }`}
            >
              {isDmn ? `${dmnDecisions.length} Decisions` : `${diagram.nodes.length} Nodes`}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">
            {isDmn ? 'DMN decision table XML' : 'Two-way interactive XML inspector & node explorer'}
          </div>
        </div>

        {/* View Mode Toggle: By Nodes vs Full Document */}
        <div className="flex items-center gap-2">
          {!isDmn && (
            <div className="flex items-center gap-1 p-0.5 bg-slate-900 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('nodes')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  viewMode === 'nodes'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                By Nodes
              </button>
              <button
                type="button"
                onClick={() => setViewMode('raw')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  viewMode === 'raw'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Full XML
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            title="Close XML Viewer"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode 1: Node-by-Node XML Cards View */}
      {!isDmn && viewMode === 'nodes' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Subheader & Search Bar */}
          <div className="px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 shrink-0 space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter nodes by name, #id, or XML tag..."
                  className="w-full pl-8 pr-7 py-1 text-xs bg-[#0B1120] text-slate-200 placeholder:text-slate-500 border border-slate-800 rounded-md focus:border-blue-500 focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleCopy(xmlText, 'full-copy')}
                title="Copy entire diagram XML"
                className="flex items-center gap-1 px-2.5 py-1 text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 hover:text-white rounded-md border border-slate-700 transition-colors whitespace-nowrap cursor-pointer shrink-0"
              >
                {copiedKey === 'full-copy' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy All</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadXml}
                title="Download .bpmn20.xml"
                className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md border border-slate-700 transition-colors cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', label: `All (${diagram.nodes.length})` },
                  {
                    id: 'tasks',
                    label: `Tasks (${diagram.nodes.filter((n) => n.category === 'task').length})`,
                  },
                  {
                    id: 'gateways',
                    label: `Gateways (${diagram.nodes.filter((n) => n.category === 'gateway').length})`,
                  },
                  {
                    id: 'events',
                    label: `Events (${diagram.nodes.filter((n) => n.category === 'event').length})`,
                  },
                  {
                    id: 'notes',
                    label: `Notes (${diagram.nodes.filter((n) => n.category === 'annotation').length})`,
                  },
                  {
                    id: 'flows',
                    label: `Flows (${diagram.sequenceFlows.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                    activeFilter === tab.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 bg-slate-800/80 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Hint Banner */}
          <div className="px-4 py-1.5 bg-blue-950/40 border-b border-blue-900/30 flex items-center justify-between text-[11px] text-blue-300">
            <span>Hover a node or XML card to inspect · Click to focus</span>
            <span className="text-slate-400 font-mono text-[10px]">
              {filteredNodes.length} nodes · {filteredFlows.length} flows
            </span>
          </div>

          {/* Scrollable Node XML Cards */}
          <div ref={containerRef} className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* Process Header Definition Card */}
            {activeFilter === 'all' && !searchQuery && (
              <div className="rounded-lg border border-slate-800 bg-[#0B1120] overflow-hidden text-xs">
                <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-300">
                    <Layers className="w-3.5 h-3.5 text-blue-400" />
                    <span>Process Definition #{diagram.process.id}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        `<process id="${diagram.process.id}" name="${diagram.process.name}" isExecutable="${diagram.process.isExecutable}">`,
                        'proc-def'
                      )
                    }
                    className="flex items-center gap-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {copiedKey === 'proc-def' ? (
                      <span className="text-emerald-400">Copied</span>
                    ) : (
                      <span>Copy</span>
                    )}
                  </button>
                </div>
                <div className="p-2.5 font-mono text-[11px] text-slate-300 space-y-1">
                  <div>
                    <span className="text-pink-400">&lt;process</span>{' '}
                    <span className="text-emerald-300">id</span>=
                    <span className="text-amber-300">&quot;{diagram.process.id}&quot;</span>{' '}
                    <span className="text-emerald-300">name</span>=
                    <span className="text-amber-300">&quot;{diagram.process.name}&quot;</span>{' '}
                    <span className="text-emerald-300">isExecutable</span>=
                    <span className="text-amber-300">&quot;{String(diagram.process.isExecutable)}&quot;</span>
                    <span className="text-pink-400">&gt;</span>
                  </div>
                  {diagram.process.documentation && (
                    <div className="pl-4 text-slate-400">
                      <span className="text-pink-400">&lt;documentation&gt;</span>
                      {diagram.process.documentation}
                      <span className="text-pink-400">&lt;/documentation&gt;</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Individual Node XML Cards */}
            {filteredNodes.map((node) => {
              const isSelected = selectedElementId === node.id;
              const isHovered = hoveredElementId === node.id;
              const formattedXml = prettyPrintXml(node.rawXml);

              return (
                <div
                  key={node.id}
                  id={`xml-node-${node.id}`}
                  onClick={() => {
                    onSelectElement(node.id, 'node');
                    onFocusNode(node.id);
                  }}
                  onMouseEnter={() => onHoverElement(node.id)}
                  onMouseLeave={() => onHoverElement(null)}
                  className={`rounded-lg border transition-all duration-150 overflow-hidden cursor-pointer ${
                    isSelected
                      ? 'border-blue-500 ring-2 ring-blue-500/50 bg-[#0F172A] shadow-md'
                      : isHovered
                      ? 'border-sky-400 ring-2 ring-sky-400/40 bg-[#0F172A]'
                      : 'border-slate-800/90 bg-[#0B1120] hover:border-slate-700'
                  }`}
                >
                  {/* Node Card Header */}
                  <div
                    className={`px-3 py-2 border-b flex items-center justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-blue-950/70 border-blue-800/80 text-white'
                        : isHovered
                        ? 'bg-sky-950/50 border-sky-800/60 text-white'
                        : 'bg-slate-900/90 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {getNodeIcon(node)}
                      <span className="font-semibold text-xs text-white truncate">
                        {node.name || node.id}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800/90 text-slate-400 border border-slate-700/60 shrink-0">
                        {node.type}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSelected && (
                        <span className="text-[9.5px] font-semibold uppercase tracking-wider text-blue-300 bg-blue-900/80 px-1.5 py-0.5 rounded">
                          Selected
                        </span>
                      )}
                      {isHovered && !isSelected && (
                        <span className="text-[9.5px] font-semibold uppercase tracking-wider text-sky-300 bg-sky-900/80 px-1.5 py-0.5 rounded animate-pulse">
                          Active
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectElement(node.id, 'node');
                          onFocusNode(node.id);
                        }}
                        title="Center &amp; zoom node on canvas"
                        className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopy(formattedXml, `node-${node.id}`);
                        }}
                        title="Copy node XML snippet"
                        className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors cursor-pointer"
                      >
                        {copiedKey === `node-${node.id}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Node XML Code Block with Syntax Highlighting */}
                  <div className="relative">
                    <CodeHighlight
                      code={formattedXml}
                      language="markup"
                      maxHeightClass="max-h-64"
                      className="border-none"
                    />
                  </div>
                </div>
              );
            })}

            {/* Sequence Flows Section */}
            {(activeFilter === 'all' || activeFilter === 'flows') && filteredFlows.length > 0 && (
              <div className="pt-2 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-400 px-1">
                  <span>Sequence Flow Connections ({filteredFlows.length})</span>
                  <span className="text-[10px] font-normal text-slate-500">
                    Click flow to select
                  </span>
                </div>

                {filteredFlows.map((flow) => {
                  const isSelected = selectedElementId === flow.id;
                  const isHovered = hoveredElementId === flow.id;
                  const formattedXml = prettyPrintXml(flow.rawXml);

                  return (
                    <div
                      key={flow.id}
                      id={`xml-node-${flow.id}`}
                      onClick={() => onSelectElement(flow.id, 'flow')}
                      onMouseEnter={() => onHoverElement(flow.id)}
                      onMouseLeave={() => onHoverElement(null)}
                      className={`rounded-lg border transition-all duration-150 overflow-hidden cursor-pointer ${
                        isSelected
                          ? 'border-blue-500 ring-2 ring-blue-500/50 bg-[#0F172A]'
                          : isHovered
                          ? 'border-sky-400 ring-2 ring-sky-400/40 bg-[#0F172A]'
                          : 'border-slate-800/80 bg-[#0B1120] hover:border-slate-700'
                      }`}
                    >
                      <div
                        className={`px-3 py-1.5 border-b flex items-center justify-between gap-2 text-xs ${
                          isSelected
                            ? 'bg-blue-950/70 border-blue-800/80 text-white'
                            : isHovered
                            ? 'bg-sky-950/50 border-sky-800/60 text-white'
                            : 'bg-slate-900 border-slate-800 text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 font-mono text-[11px]">
                          <ArrowRight className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                          <span className="font-semibold text-slate-200 truncate">
                            #{flow.id}
                          </span>
                          <span className="text-slate-500 truncate">
                            ({flow.sourceRef} → {flow.targetRef})
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopy(formattedXml, `flow-${flow.id}`);
                          }}
                          className="p-1 text-slate-400 hover:text-white cursor-pointer"
                        >
                          {copiedKey === `flow-${flow.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <CodeHighlight
                        code={formattedXml}
                        language="markup"
                        maxHeightClass="max-h-44"
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {filteredNodes.length === 0 && filteredFlows.length === 0 && (
              <div className="p-8 text-center text-slate-500 text-xs bg-slate-900/40 border border-slate-800 rounded-lg">
                No matching workflow elements found for &quot;{searchQuery}&quot;
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mode 2: Full Document Raw XML Editor */}
      {(isDmn || viewMode === 'raw') && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onApplyXml(draftXml)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Parse &amp; Render</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDraftXml(HEADLESS_XML_SAMPLE);
                  onApplyXml(HEADLESS_XML_SAMPLE);
                }}
                title="Load a BPMN XML without coordinates to test Auto-Layout"
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span>Test Auto-Layout XML</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleCopy(draftXml, 'raw-full')}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedKey === 'raw-full' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadXml}
                title="Download .bpmn20.xml"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {parseError && (
            <div className="px-4 py-2.5 bg-red-950/90 border-b border-red-800 flex items-start gap-2 text-xs text-red-200 shrink-0">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="font-mono break-all">{parseError}</div>
            </div>
          )}

          <textarea
            value={draftXml}
            onChange={(e) => setDraftXml(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full p-4 bg-slate-950 text-slate-200 font-mono text-xs leading-relaxed resize-none focus:outline-none"
            placeholder="Paste Flowable BPMN 2.0 XML here..."
          />
        </div>
      )}
    </aside>
  );
};
