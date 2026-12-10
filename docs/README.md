# FlowLens Documentation

FlowLens is a browser-native Flowable **BPMN 2.0 + DMN** workspace with a visual
diagram editor, a decision-table editor, MCP integration for AI agents, and
Flowable deployment/runtime inspection.

## Documentation map

| Document | What it covers |
|---|---|
| [Architecture](architecture.md) | Frontend modules, data model, parser/editor layers, sync and MCP design |
| [BPMN & DMN](bpmn-and-dmn.md) | Multi-file projects, Call Activity, DMN tasks, decision tables, connection routing |
| [MCP server](mcp.md) | Connecting agents, the 34 MCP tools, multi-file parameters, persistence and security |
| [AI assistant](ai-assistant.md) | LLM configuration, AI node generation prompts, assistant capabilities |
| [Development](development.md) | Local setup, scripts, environment variables, project layout and contribution conventions |
| [Deployment](deployment.md) | Production build, Flowable proxy, deployment bundles and operational notes |

## Product summary

- **Multi-file project**: BPMN and DMN resources live in one workspace with file tabs.
- **BPMN editing**: drag nodes, re-route sequence flows (segments and bend points),
  edit Flowable attributes, add nodes manually or with AI, run lint checks.
- **Cross-file subflows**: a BPMN Call Activity references a process key that can be
  defined in another `.bpmn20.xml` file; all project files deploy in one deployment.
- **DMN**: create/edit decision tables (hit policy, input/output columns, rules) and
  link them to BPMN DMN tasks by decision key.
- **Flowable integration**: deploy, start, complete tasks, send messages, inspect
  trace/tasks/variables/jobs, including child process instances.
- **AI assistant**: explain, review, diagnose and modify the process in English or Vietnamese.
- **MCP**: Claude Code, Codex, Cursor and other agents can read and edit the open project
  over Streamable HTTP or stdio.

## License

MIT. See the repository [LICENSE](../LICENSE).

Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau).
