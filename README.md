# FlowLens

**Browser-native Flowable BPMN 2.0 + DMN workspace with visual editing, AI assistance, MCP integration and runtime inspection.**

FlowLens lets you open a multi-file BPMN/DMN project, edit diagrams and decision
tables, link cross-file Call Activities and DMN tasks, deploy everything to
Flowable in one deployment, and let AI agents inspect or edit the project through
MCP.

[License: MIT](LICENSE) · [Documentation](docs/README.md)

## Highlights

- **Multi-file project**: BPMN and DMN files in one workspace with tabs, create/rename/delete.
- **Undo/Redo + command palette**: project-level history with typing coalescing, `Ctrl/⌘ Z`, `Ctrl/⌘ Shift Z`, and `Ctrl/⌘ K` to jump to any file, process, decision, node or connection.
- **BPMN editor**: pan/zoom canvas, drag-and-drop node palette, node move/resize,
  multi-select move with alignment guides, reusable node snippets, property inspector,
  Flowable attributes, scripts, listeners, fields, forms, event definitions,
  multi-instance and call-activity mappings.
- **Connection routing**: drag line segments or bend points, add/remove bends, reconnect
  source/target endpoints, auto-route.
- **Cross-file subflows**: Call Activity references a process key in another BPMN file.
- **Project dependency graph**: BPMN processes, DMN decisions, Call Activity/DMN links, missing keys and cycles.
- **DMN decision tables**: hit policy, input/output columns, rules, decision key linking, local FEEL test runner.
- **Form designer**: edit Flowable form properties and preview/validate the generated form.
- **Flowable instance explorer**: search running/historic instances, attach, suspend/activate, delete, and drill into child instances.
- **Review before apply/deploy**: XML diff for AI edits and a per-file deployment review with duplicate-key/missing-reference preflight.
- **Deploy all resources together**: BPMN + DMN in one Flowable deployment.
- **Bundle import/export**: download/import the whole project as a `.zip`.
- **Deployment history**: local snapshots of successful deployments; restore or redeploy as a new Flowable version.
- **Runtime inspection**: trace, tasks, variables, jobs, messages, child process instances.
- **AI assistant**: explain, review, diagnose and modify flows in English/Vietnamese, with one-click run from generated test variables.
- **MCP**: 34 tools for Claude Code, Codex, Cursor, Claude Desktop and other agents.
- **XML source drawer**: two-way raw XML editing for BPMN and DMN.

## Quick start

**Prerequisites:** Node.js >= 22.12 and (recommended) Bun.

```bash
# install
bun install
# or: npm install

# configure
cp .env.example .env
# set LLM_API_KEY if you want AI features
# set FLOWABLE_URL if Flowable is not on localhost:8080

# run
bun run dev
# or: npm run dev
```

Open <http://localhost:3000>.

The dev server also starts the MCP server and proxies it at
`http://localhost:3000/mcp`.

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `FLOWABLE_URL` | `http://localhost:8080/flowable-ui/process-api` | Flowable REST base |
| `FLOWABLE_USER` / `FLOWABLE_PASSWORD` | `admin` / `test` | Flowable credentials |
| `LLM_API_KEY` | empty | Server-side key for AI features |
| `LLM_BASE_URL` | Gemini OpenAI-compatible endpoint | Any OpenAI-compatible endpoint |
| `LLM_MODEL` | `gemini-2.5-flash` | Model name |
| `LLM_JSON_MODE` | `true` | Set `false` for providers that reject `response_format` |
| `FLOWLENS_MCP` | enabled | Set `false` to disable MCP in dev |
| `FLOWLENS_MCP_PORT` | `3737` | Internal MCP port |
| `FLOWLENS_MCP_TOKEN` | empty | Require a bearer token for MCP/agent APIs |
| `FLOWLENS_DATA_DIR` | `.flowlens` | Project persistence directory |

## Multi-file BPMN + DMN

The bar under the header is the project file bar:

- switch between BPMN and DMN files
- create a new BPMN flow or DMN decision table
- rename or delete the active file
- choose a process when one BPMN file contains several `<process>` definitions
- choose a decision when one DMN file contains several decisions

Call Activity and DMN references use **keys**, not file paths:

- Call Activity → `calledElement="childProcessKey"`
- DMN task → `decisionTableReferenceKey="creditDecision"`

Choose the target in the inspector or double-click the node on the canvas to jump
to the defining file. Missing keys are reported by `analyze_project` and the
inspector. `Deploy & Run` validates and deploys every BPMN/DMN file in one
deployment.

See [BPMN & DMN guide](docs/bpmn-and-dmn.md) for details and examples.

## Review, graph, bundles and rollback

- **AI changes** are shown as an XML diff before anything is applied.
- **Deploy & Run** opens a review dialog: per-file deployed-vs-editor diff, validation,
  duplicate process/decision keys, missing cross-file references and cycles. Errors
  block deployment.
- **Dependency graph** (File menu, command palette) shows all processes/decisions,
  cross-file Call Activity/DMN links and missing targets. Click a node to open it.
- **Project bundle** (File menu) exports all BPMN/DMN files to a `.zip` and imports
  a bundle back into the workspace.
- **Deployment history** stores local snapshots after successful deployments. You can
  restore a snapshot to the editor or redeploy it as a new Flowable version.

## Connection routing

In BPMN **Edit** mode:

- drag a line segment sideways to separate parallel/overlapping connections
- drag a bend point to reshape the route
- drag the midpoint `+` to add a bend
- double-click a bend to remove it
- double-click the line or click **Auto-route** to reset

Waypoints are persisted in BPMN DI and survive reloads, deployment and SVG export.

## Flowable integration

The Vite dev server proxies `/api/*` to Flowable REST:

```bash
FLOWABLE_URL=http://localhost:8080/flowable-ui/process-api bun run dev
```

- **Flowable panel**: browse definitions, load a BPMN definition into the project,
  deploy selected BPMN/DMN files.
- **RunDock**: run the active BPMN process, deploy & run all project files, complete
  user tasks, send messages, retry/fire jobs, inspect trace/tasks/variables/jobs.
- Child process instances created by Call Activities are included in the run trace.

DMN files are not started directly; they are invoked by BPMN DMN tasks.

## AI assistance

Open **Edit → Add Node** for AI node generation, or the sparkle button /
**Ask AI** for the assistant.

Set `LLM_API_KEY` on the server. Any OpenAI-compatible endpoint works. The key is
never sent to the browser. Without a key, node generation falls back to a keyword
matcher.

The assistant can explain, find issues, improve, diagnose a run, suggest test data,
document, and propose flow changes. Changes are applied only after **Apply**;
**Undo** restores the previous XML.

See [AI assistant guide](docs/ai-assistant.md) for prompts and configuration.

## MCP

`bun run dev` starts the MCP server next to the UI.

Claude Code:

```bash
claude mcp add --transport http flowlens http://localhost:3000/mcp
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.flowlens]
url = "http://localhost:3000/mcp"
```

Stdio-only clients:

```bash
npx tsx mcp/stdio.ts
# env: FLOWLENS_URL=http://localhost:3000
```

**34 tools** cover project/file read, BPMN editing, DMN decision tables, cross-file
validation, project management and Flowable deploy/run. Most tools accept a
`file` argument; the active file is used when omitted.

See [MCP server documentation](docs/mcp.md) for the full tool list, examples,
persistence and security.

## Documentation

| Document | Content |
|---|---|
| [docs/README.md](docs/README.md) | Documentation index |
| [Architecture](docs/architecture.md) | Modules, data model, edit pipeline, MCP design |
| [BPMN & DMN](docs/bpmn-and-dmn.md) | Multi-file projects, key-based references, routing, tables |
| [MCP](docs/mcp.md) | Agent setup, tool catalog, multi-file parameters |
| [AI assistant](docs/ai-assistant.md) | LLM config, generation prompts, assistant features |
| [Development](docs/development.md) | Setup, scripts, layout, conventions, testing |
| [Deployment](docs/deployment.md) | Production build, Flowable proxy, operations |

## Project structure

```text
src/                  React application, BPMN/DMN parsers and editors
mcp/                  MCP server, store, tools and stdio bridge
docs/                 project documentation
LICENSE               MIT license
vite.config.ts        Vite, Flowable proxy, LLM proxy, MCP launcher
```

## Scripts

| Command | Purpose |
|---|---|
| `bun run dev` / `npm run dev` | Dev server on port 3000 + MCP |
| `bun run build` / `npm run build` | Production build |
| `bun run preview` / `npm run preview` | Preview build |
| `bun run lint` / `npm run lint` | `tsc --noEmit` |
| `bun run test` / `npm run test` | Vitest unit/round-trip tests |
| `bun run test:e2e` / `npm run test:e2e` | Playwright smoke tests |
| `bun run mcp` / `npm run mcp` | Standalone MCP server |
| `bun run mcp:stdio` / `npm run mcp:stdio` | Stdio MCP bridge |

CI (`.github/workflows/ci.yml`) runs type check, Vitest, production build and Playwright
on pushes to `main` and pull requests.

## License

MIT License.

Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau).

See [LICENSE](LICENSE).
