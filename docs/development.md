# Development Guide

## Prerequisites

- Node.js `>=22.12` (or `>=24`)
- `bun` recommended because the repository includes `bun.lock`
- Optional: a local Flowable installation for deploy/run features

## Install

```bash
bun install
# or
npm install
```

## Scripts

| Command | Purpose |
|---|---|
| `bun run dev` / `npm run dev` | Vite dev server on port 3000 + MCP server |
| `bun run build` / `npm run build` | Production build |
| `bun run preview` / `npm run preview` | Preview the production build |
| `bun run lint` / `npm run lint` | TypeScript check (`tsc --noEmit`) |
| `bun run test` / `npm run test` | Vitest unit/round-trip tests |
| `bun run test:watch` / `npm run test:watch` | Vitest watch mode |
| `bun run test:e2e` / `npm run test:e2e` | Playwright smoke tests |
| `bun run mcp` / `npm run mcp` | Standalone MCP server |
| `bun run mcp:stdio` / `npm run mcp:stdio` | Stdio MCP bridge |

Useful checks before committing:

```bash
npx tsc --noEmit
npm run test
npm run build
npx playwright install chromium   # first local E2E run
npm run test:e2e
```

CI runs the same sequence in `.github/workflows/ci.yml` on pushes to `main` and
pull requests. Install Playwright browsers on the CI runner with
`npx playwright install --with-deps chromium`.

## Environment

Copy `.env.example` to `.env` (or `.env.local`) and configure:

| Variable | Purpose |
|---|---|
| `FLOWABLE_URL` | Flowable REST base URL |
| `FLOWABLE_USER` / `FLOWABLE_PASSWORD` | Flowable credentials |
| `LLM_API_KEY` / `GEMINI_API_KEY` | Server-side LLM key |
| `LLM_BASE_URL` | OpenAI-compatible endpoint |
| `LLM_MODEL` | Model name |
| `LLM_JSON_MODE=false` | Disable response_format for some providers |
| `FLOWLENS_MCP` / `FLOWLENS_MCP_PORT` / `FLOWLENS_MCP_TOKEN` | MCP controls |
| `FLOWLENS_DATA_DIR` | MCP persistence directory |

Secrets stay on the dev server; the LLM key is never sent to the browser.

## Project layout

```text
src/
  App.tsx                  project state and layout
  components/
    BpmnCanvas.tsx         SVG diagram + interactions
    DmnDecisionTable.tsx   DMN table editor
    ProjectFilesBar.tsx    file tabs / process / decision selectors
    PropertySidebar.tsx    inspector shell
    NodePropertyEditor.tsx BPMN node form
    XmlSourceDrawer.tsx    raw XML
    RunDock.tsx            Flowable runtime
    AssistantPanel.tsx     AI assistant
  ai/                      LLM prompts/client/sanitizers
  api/                     Flowable REST client
  data/                    node catalog, attribute specs, sample workflows
  hooks/                   Flowable run state
  sync/                    browser ↔ MCP sync
  types/                   BPMN/DMN/execution types
  utils/                   parsers, editors, lint, routing, project helpers
mcp/
  server.ts                HTTP MCP + sync endpoints
  stdio.ts                 stdio bridge
  store.ts                 multi-file store, persistence, undo
  tools.ts                 34 MCP tools
  dom.ts                   jsdom DOMParser/XMLSerializer shim
docs/                      project documentation
e2e/                       Playwright smoke tests
.github/workflows/         CI pipeline
vitest.config.ts           unit test config
playwright.config.ts       E2E config
```

## Development conventions

### Copyright headers

Every first-party source file starts with:

```ts
/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */
```

CSS files use `/* ... */`; `index.html` uses an HTML comment. Do not add the
header to third-party code, generated lockfiles or dependency copies.

### XML editors

- Parsers and editors are pure `xml → xml` functions.
- Always validate the result before storing it.
- Prefer `getLocalName` / attribute-local-name helpers over namespace prefixes.
- Preserve unknown XML children when rewriting a container.
- Keep operations id-based so they work across multiple processes in one file.

### File kinds

`ProjectFile.kind` is `bpmn` or `dmn`. Infer from the extension only for legacy
data; new files should set it explicitly. Deploy/validation of a file must use
the matching parser.

### Adding a BPMN node type

1. Add an entry in `src/data/flowableNodeCatalog.ts`.
2. Add attribute specs in `src/data/attributeSpecs.ts` if needed.
3. Extend parsing in `bpmnParser.ts` if the element has special children.
4. Extend rendering in `BpmnCanvas.tsx`.
5. Extend editing in `bpmnEditor.ts` if the element has new property groups.
6. Add lint rules if the type has required configuration.

### Adding an MCP tool

1. Register it with `server.registerTool` in `mcp/tools.ts`.
2. Return `ok(data)` or `fail(message)`.
3. Validate XML with the correct parser before `store.update`.
4. Add it to `docs/mcp.md` and the README tool table.
5. Test with a small MCP client or `npm run mcp`.

### Adding a DMN feature

1. Extend `src/types/bpmn.ts` (`Dmn*` types).
2. Extend `dmnParser.ts` and `dmnEditor.ts` symmetrically.
3. Update `DmnDecisionTable.tsx` and DMN lint.
4. Add MCP schema/tool support.
5. Round-trip a sample file through parser → editor → parser.

## Testing checklist

- `npx tsc --noEmit`
- `npm run build`
- Start `npm run dev`; verify the app still loads.
- MCP smoke test: `list_files`, `get_project`, `analyze_project`.
- BPMN: add a node, move it, drag a connection segment/bend.
- DMN: create a decision, add a rule, edit an input entry, reload the page.
- Multi-file: create a child file, link a Call Activity/DMN task, verify
  `CALL_TARGET_MISSING` / `DMN_TARGET_MISSING` behavior.
- With Flowable running: deploy all files, start the parent process, inspect the
  run trace and tasks.

## License

MIT. Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau).
