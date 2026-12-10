# Deployment Guide

## Production build

```bash
bun install
bun run build
bun run preview
```

The output is written to `dist/`.

The Vite config keeps development proxies for:

- `/api/*` → Flowable REST
- `/llm/*` → server-side LLM proxy
- `/mcp`, `/flowlens/*` → MCP server

For a static-only deployment, host `dist/` behind a web server and provide
equivalent reverse proxies/API endpoints for the features you need.

## Flowable configuration

Default Flowable REST base:

```text
http://localhost:8080/flowable-ui/process-api
```

Configure with:

```bash
FLOWABLE_URL=http://flowable.example.com/flowable-ui/process-api
FLOWABLE_USER=admin
FLOWABLE_PASSWORD=test
```

The browser uses `/api/*` and sends an `x-flowable-target` header for a custom
base URL; the Vite proxy removes foreign `Origin`/`Referer` headers that Flowable
rejects.

## Deploying a project

FlowLens deploys **all project files in one deployment**:

- `.bpmn20.xml` / `.bpmn` / `.xml` BPMN resources
- `.dmn` decision resources

This is required for cross-file references:

- Call Activity → process key in another BPMN file
- DMN task → decision key in another DMN file

Use **Deploy & Run** in the RunDock, or the MCP `flowable_deploy` tool.

**Deploy & Run** opens a review dialog first:

- validates each BPMN/DMN file
- rejects duplicate process/decision keys
- warns about missing cross-file Call Activity/DMN targets
- warns about Call Activity cycles
- shows the deployed-vs-editor diff per file

Errors block deployment; warnings can be reviewed before proceeding.

Every successful deployment is stored in local **Deployment history**. You can
restore a snapshot to the editor or redeploy it. Redeploying creates a **new
Flowable version** from the old XML; it is not an in-place version rollback.

Use **File → Export project bundle (.zip)** for a portable copy of all BPMN/DMN
files, and **Import project bundle** to restore/import it.

Deployment creates a new version of each process/decision key. Delete
deployments from the Flowable panel when appropriate; cascading deletion also
removes running/historic instances of that deployment.

## LLM proxy

The LLM proxy runs in the Vite dev/preview server:

```bash
LLM_API_KEY=...
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
LLM_MODEL=gemini-2.5-flash
```

The key is server-side only. In production, run an equivalent proxy and keep the
key out of the browser bundle.

## MCP in production

The MCP server binds to loopback and is intended for local developer machines or
a trusted internal host. If remote access is required:

- put it behind an authenticated reverse proxy
- set `FLOWLENS_MCP_TOKEN` to require a bearer token
- restrict Origins and network access
- consider a dedicated `FLOWLENS_DATA_DIR`

Do not expose `/flowlens/agent/*` or `/mcp` publicly without authentication.

## Persistence and backups

`.flowlens/project.json` contains the complete multi-file project and active
file/process state. Back it up if the project is valuable; `.flowlens/` is
git-ignored by default. The active XML is mirrored to
`.flowlens/project.bpmn20.xml` for inspection.

## Runtime operations

From **Flowable instances** (RunDock → Instances or the command palette):

- search running/historic instances by process key and business key
- attach an instance to the RunDock
- suspend/activate running instances
- delete runtime or historic instances
- open child process instances from the trace

From the RunDock or MCP:

- deploy and start the active BPMN process
- complete user tasks with variables
- send messages/signals
- inspect trace, tasks, variables and jobs
- retry/fire jobs
- inspect child process instances created by Call Activities

DMN tables are executed inside BPMN through DMN tasks; they do not run as
standalone process instances.

## License

MIT. Copyright (c) 2026 Dau Ngoc Hoang (Harry Dau).
