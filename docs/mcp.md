# MCP Server & Agent Integration

FlowLens exposes the project open in the browser to MCP clients such as Claude
Code, Codex, Cursor and Claude Desktop.

## Enable and connect

`npm run dev` starts the MCP server as a child process and proxies it through the
Vite port:

```text
http://localhost:3000/mcp
```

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

```json
{
  "command": "npx",
  "args": ["tsx", "<repo>/mcp/stdio.ts"],
  "env": { "FLOWLENS_URL": "http://localhost:3000" }
}
```

Run the MCP server standalone:

```bash
npm run mcp
```

The standalone server listens on `127.0.0.1:3737` by default.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `FLOWLENS_MCP=false` | — | Disable MCP startup in `npm run dev` |
| `FLOWLENS_MCP_PORT` | `3737` | Internal MCP server port |
| `FLOWLENS_MCP_TOKEN` | empty | Require `Authorization: Bearer <token>` for `/mcp` and agent APIs |
| `FLOWLENS_DATA_DIR` | `.flowlens` | Project persistence directory |
| `FLOWABLE_URL` | `http://localhost:8080/flowable-ui/process-api` | Flowable REST base URL |
| `FLOWABLE_USER` / `FLOWABLE_PASSWORD` | `admin` / `test` | Flowable credentials |

Security:

- the server binds to `127.0.0.1`
- non-local `Origin` headers are rejected
- all edits are validated before they are stored
- agent `undo` is refused if the user edited afterwards

## Persistence

The server stores the current project in:

```text
.flowlens/project.json          # all files, active file/process, file kinds
.flowlens/project.bpmn20.xml    # mirror of the active file for inspection
```

Legacy single-file state is migrated automatically. The browser pushes its
project and selection over `/flowlens/browser/*`; agents receive changes over
Server-Sent Events (`/flowlens/events`).

## Tool catalog (34)

### Read / analyze

- `get_project` — active file, every file/process/decision, active BPMN nodes/flows or DMN decisions
- `list_files` — file names, kinds, processes and decisions
- `get_file` — XML + process/decision list of one file
- `get_xml` — raw XML of one file
- `list_elements` — BPMN nodes/flows by type/text
- `get_element` — full BPMN node/flow details
- `analyze_project` — BPMN or DMN lint plus cross-file key checks
- `get_node_catalog` — addable BPMN node types and valid attributes
- `list_decisions` — DMN decisions with key, name, hit policy, rules count
- `get_decision` — full DMN decision table

### BPMN edit

- `create_file` — new blank BPMN process file
- `add_node` — one catalog node, optionally connected
- `add_nodes` — a plan of nodes + connections
- `update_node` — name, attributes, script, fields, listeners, event definition, multi-instance, form properties, call-activity mappings
- `update_flow` — name, condition, default flag, take-listener script
- `connect_nodes` — sequence flow between nodes
- `delete_elements` — nodes/flows with cascade cleanup
- `move_node` — position/size
- `set_process` — process key, name, executable flag

### DMN edit

- `create_dmn_file` — new decision table file
- `update_decision_table` — hit policy, inputs, outputs, rules
- `update_decision_meta` — decision key/name

### Project

- `delete_file`, `rename_file`, `set_active_file`
- `set_xml` — replace/create one file
- `new_project` — new blank BPMN file
- `undo` — undo the last agent change
- `select_elements` — highlight elements in the UI

### Flowable

- `flowable_list_definitions`
- `flowable_deploy` — deploy all BPMN + DMN files in one deployment
- `flowable_start` — optionally deploy, then start the active process
- `flowable_run_status`
- `flowable_complete_task`

## Multi-file parameters

Most BPMN/DMN edit tools accept `file`:

```json
{
  "file": "credit-check.dmn",
  "decisionId": "creditDecision",
  "hitPolicy": "FIRST",
  "rules": [
    { "inputEntries": ["< 600"], "outputEntries": ["false"] }
  ]
}
```

When `file` is omitted, the active file is used. Using a BPMN node tool on a DMN
file returns a clear error directing the agent to the DMN tools.

## Example prompts

- “Call get_project and analyze_project, then fix the errors.”
- “Create a separate credit-check process file and call it from this flow with customerId in and creditScore out.”
- “Create a DMN decision `creditDecision` with input creditScore and output approved; rules: <600 false, >=600 true.”
- “Link the DMN task `Evaluate credit` to the new decision and verify the project.”
- “Move the approval task and explain what this process does.”
- “Deploy the whole project and start it with `{ "amount": 80000 }`.”

## Recommended agent flow

1. `get_project`
2. `list_files` / `get_file` if the target is not active
3. `analyze_project` for the target file
4. Make granular edits (`add_nodes`, `update_node`, `update_decision_table`, ...)
5. Re-run `analyze_project`
6. `flowable_deploy` / `flowable_start` when Flowable is available

All tool responses include validation feedback and the current project version.
