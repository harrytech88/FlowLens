# Architecture

## Overview

FlowLens is a Vite + React single-page application. The dev server also hosts an
MCP/sync server and a small LLM proxy.

```text
┌──────────────────────────── Browser (React) ────────────────────────────┐
│ App.tsx                                                                  │
│  ├─ ProjectFilesBar        file tabs, process/decision selection         │
│  ├─ BpmnCanvas             diagram, node dragging, flow routing          │
│  ├─ DmnDecisionTable       DMN table editor                              │
│  ├─ PropertySidebar        BPMN node/flow inspector                      │
│  ├─ XmlSourceDrawer        raw XML editor for BPMN and DMN               │
│  ├─ RunDock                Flowable run/trace/tasks                      │
│  └─ AssistantPanel         LLM assistant                                 │
│                                                                          │
│ sync/useProjectSync  ◀──── SSE ────┐                                      │
│        │ POST files/selection      │                                      │
└────────┼───────────────────────────┼──────────────────────────────────────┘
         │                           │
     Vite proxy /flowlens/*          │
         ▼                           │
┌──────────────── MCP server (mcp/server.ts) ──────────────────────────────┐
│ MemoryStore / RemoteStore    project files, active file, history, undo    │
│ MCP tools (mcp/tools.ts)     34 tools for BPMN, DMN, files, Flowable      │
│ Streamable HTTP /mcp          Claude Code, Codex, Cursor, ...             │
│ stdio bridge (mcp/stdio.ts)   clients that only support stdio             │
└──────────────────────────────────────────────────────────────────────────┘
```

The browser is the source of truth while it is open. The MCP server mirrors the
project and lets agents edit it; changes are pushed back to the browser over SSE.

## Main modules

| Area | Files | Responsibility |
|---|---|---|
| Application shell | `src/App.tsx`, `src/main.tsx` | Project state, active file/process/decision, handlers, layout |
| BPMN parsing | `src/utils/bpmnParser.ts` | Parse BPMN XML and DI, list processes, choose a process/plane, auto-layout |
| BPMN editing | `src/utils/bpmnEditor.ts` | Pure XML→XML edits: nodes, flows, bounds, fields, listeners, waypoints |
| BPMN routing | `src/utils/flowRouting.ts`, `src/utils/diagramMove.ts` | Orthogonal routing, bend/segment dragging, move previews |
| Plan application | `src/utils/applyPlan.ts`, `src/utils/applyEdits.ts` | Apply AI/assistant node plans and edits |
| Lint | `src/utils/lint.ts` | Rule-based BPMN checks |
| DMN parsing | `src/utils/dmnParser.ts` | Parse decision tables, list decisions, DMN lint |
| DMN editing | `src/utils/dmnEditor.ts` | Create DMN, update decision tables, rename decisions |
| Project helpers | `src/utils/projectFiles.ts` | File names/kinds, process/decision catalogs, unique keys |
| BPMN canvas | `src/components/BpmnCanvas.tsx` | SVG rendering, selection, pan/zoom, node drag/resize, connection routing/reconnect |
| Node palette | `src/components/NodePalette.tsx` | Drag-and-drop catalog of BPMN elements and saved snippets |
| Alignment | `src/utils/alignment.ts` | Alignment guides during multi-node drag |
| Snippets | `src/utils/bpmnEditor.ts`, `snippetStore.ts` | Save/insert reusable single-node snippets |
| DMN view | `src/components/DmnDecisionTable.tsx` | Decision-table grid editor |
| Inspector | `src/components/PropertySidebar.tsx`, `NodePropertyEditor.tsx` | BPMN node/flow properties, Call Activity and DMN task resolvers |
| Files bar | `src/components/ProjectFilesBar.tsx` | Multi-file tabs, create/rename/delete, process/decision selectors |
| Command palette | `src/components/CommandPalette.tsx` | Global search and quick actions (`Ctrl/⌘ K`) |
| Undo/redo | `src/hooks/useProjectHistory.ts` | Project snapshots, typing coalescing, keyboard history |
| Diff/review | `src/utils/xmlDiff.ts`, `DiffView.tsx`, `DiffDialog.tsx` | Line diff for AI edits and review dialogs |
| Dependency graph | `src/utils/projectGraph.ts`, `ProjectGraphDialog.tsx` | Cross-file process/decision references, cycles, duplicates |
| Project bundle | `src/utils/projectBundle.ts` | ZIP import/export of BPMN + DMN files |
| Deploy review | `src/utils/deployPreflight.ts`, `DeployDialog.tsx` | Validation, duplicate/missing-ref checks, per-file diff |
| Deployment history | `src/utils/deployHistory.ts`, `DeployHistoryDialog.tsx` | Local snapshots, restore and redeploy |
| Instance explorer | `src/components/RunExplorerDialog.tsx` | Running/historic instances, attach, suspend, delete |
| DMN test runner | `src/utils/dmnEvaluate.ts`, `DmnTestDialog.tsx` | Local FEEL evaluation, hit policies, outputs |
| Form designer | `src/components/FormDesignerDialog.tsx` | Form property editing and preview/validation |
| Sync | `src/sync/useProjectSync.ts` | Browser ↔ MCP project and selection sync |
| MCP | `mcp/server.ts`, `mcp/store.ts`, `mcp/tools.ts`, `mcp/stdio.ts` | MCP tools, HTTP/stdio transports, persistence |
| MCP browser shim | `mcp/dom.ts` | DOMParser/XMLSerializer via jsdom in Node |

## Data model

### Project files

```ts
export type ProjectFileKind = 'bpmn' | 'dmn';

export interface ProjectFile {
  name: string;
  xml: string;
  kind: ProjectFileKind;
}
```

The browser state is `files: ProjectFile[]` plus `activeFileName`. The active
process (`activeProcessId`) and active decision (`requestedDecisionId`) are UI
selection state; `activeProcessId` is mirrored to the MCP server.

### BPMN

`parseBpmnXml(xml, processId?)` returns `ParsedBpmnDiagram`:

- `process` and `processes` metadata
- nodes (tasks, events, gateways, sub-processes, annotations)
- sequence flows and associations with waypoints
- canvas bounds and lint/warning information

Only the selected process contributes nodes and DI. If a file has multiple
`<process>` definitions, each process is rendered independently using its own
`BPMNPlane`.

### DMN

`parseDmnXml(xml)` returns `DmnDocument`:

```ts
DmnDocument
  └─ decisions: DmnDecision[]
       └─ table: DmnDecisionTable
            ├─ hitPolicy
            ├─ inputs: DmnInput[]
            ├─ outputs: DmnOutput[]
            └─ rules: DmnRule[]
```

The DMN editor uses DOM-based updates and preserves unknown XML children such as
annotations where possible.

## Edit pipeline

1. A UI handler receives a change.
2. A pure helper (`bpmnEditor`, `dmnEditor`, `applyPlan`, ...) returns new XML.
3. The active file XML is replaced in browser state.
4. Derived parsing re-renders the canvas/table/inspector.
5. `useProjectSync` debounces a browser state push to the MCP server.
6. The MCP server validates the XML and emits an SSE state event for other agents.

Invalid XML is never kept as the live project: parsing errors show an overlay and
the last valid diagram/table remains visible while the XML drawer is edited.

AI edits add one more step: `applyEditsToXml` computes the proposed XML, the UI
opens a diff review, and only **Apply changes** writes to project state. Cancelling
resolves the pending apply without touching the project.

Deployments use a similar review step. `computeDeployPreflight` validates every
file, checks duplicate keys and cross-file references, and the dialog shows the
deployed-vs-editor diff per file before calling Flowable.

## BPMN canvas layers

The SVG canvas renders in this order:

1. expanded sub-process/container panels
2. regular flow nodes
3. associations and sequence flows
4. edit-mode connection routing hit areas/handles
5. boundary events
6. Flowable execution overlay (completed/active/error)

The canvas supports pan, zoom-to-pointer, fit-to-view, grid, minimap and SVG export.

## Connection routing

Connection routes are stored as `BPMNEdge` waypoints. In edit mode:

- drag a segment perpendicular to itself
- drag a bend point
- drag a `+` midpoint handle to add a bend
- double-click a bend to remove it
- double-click a line or use **Auto-route** to rebuild an orthogonal route

Endpoints remain attached to nodes; when a node moves, connected edges are re-routed.

## MCP architecture

- `MemoryStore` keeps the multi-file project, active file/process, selection and
  an undo history of agent changes.
- Persistence lives in `.flowlens/project.json`; the active XML is mirrored to
  `.flowlens/project.bpmn20.xml`.
- `mcp/server.ts` exposes:
  - `/mcp` — Streamable HTTP MCP
  - `/flowlens/state` — current snapshot
  - `/flowlens/events` — SSE to the browser
  - `/flowlens/browser/*` — browser pushes
  - `/flowlens/agent/*` — stdio bridge and agent endpoints
- `mcp/stdio.ts` provides a stdio bridge to a running dev server.

## Design constraints

- BPMN/DMN parsers must be tolerant of namespace prefixes and use local names.
- XML editors are pure functions and should validate the result before persisting.
- The browser and MCP server must stay compatible with the legacy single-file
  state shape during migration.
- The MCP server only listens on localhost and rejects non-local Origins.
