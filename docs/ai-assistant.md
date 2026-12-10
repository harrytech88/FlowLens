# AI Assistant & Node Generation

FlowLens has two LLM-powered features:

1. **AI Add Node** — generate connected BPMN nodes from a description.
2. **AI Assistant** — explain, review, diagnose or modify the open flow.

Both use the dev server's LLM proxy. The API key stays server-side.

## Configuration

Set in `.env` / `.env.local` or the process environment:

```bash
LLM_API_KEY=...
# optional
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
LLM_MODEL=gemini-2.5-flash
LLM_JSON_MODE=false   # for providers that reject response_format
```

Any OpenAI-compatible chat-completions endpoint works (OpenAI, Gemini, Azure,
OpenRouter, Ollama, vLLM, ...). Without a key, AI Add Node falls back to a keyword
matcher that suggests a single node; the assistant reports that it is unavailable.

## AI Add Node

Open **Edit → Add Node**, select the start event or the node the new steps should
follow, then describe the flow. Set **Max nodes** (default 10, max 50).

The model receives the full node catalog. The result is a plan with:

- node types and names
- gateway conditions
- boundary events
- scripts / HTTP calls / listeners / forms
- connections to existing nodes

Review the plan, untick unwanted nodes, then **Add**. Nodes are created in the
active process; a new-project `start → end` placeholder is replaced automatically.

### Example prompts

**Decision and notification (6 nodes)**

> When a new order arrives, call https://httpbin.org/get to check stock. If the
> response status is 200, a manager approves the order, otherwise send a
> notification email to support@example.com and end the process.

**Script, gateway, SLA timer (10 nodes)**

> Loan approval: run a script that computes a risk score from the variable
> `amount` (score = amount / 1000). A gateway sends scores above 50 to a senior
> underwriter user task (candidate group `underwriters`) with an SLA timer of 2
> hours that escalates to a "Manager escalation" user task; low scores are
> auto-approved by a script that sets `status` to APPROVED. Both paths end.

**Parallel work, multi-instance, forms and messages (12 nodes)**

> Employee onboarding: split into parallel tasks. IT creates accounts (HTTP POST
> to https://httpbin.org/post), HR collects documents (user task with a required
> boolean form field `documentsOk`), and a manager approves the budget for each
> item in the `items` collection (multi-instance user task). Join them with a
> parallel gateway, then wait for a message `startDateReached`, and finally send a
> welcome mail.

**Error handling and listener scripts (8 nodes)**

> Call https://httpbin.org/status/404 in an HTTP task. If it fails with a BPMN
> error, catch it with an error boundary event, run a script task that sets
> `apiOk` to false, then a user task "Fix manually" for group `support`. Add an
> execution listener script on the HTTP task that records the start time.

**Timer escalation (8 nodes)**

> A user task "Review request" for group `managers`. If it is not completed
> within 30 seconds, a non-interrupting timer boundary event escalates: a script
> task sets `escalated` to true and a user task "Director review" is created for
> group `directors`. After the review task completes, wait 5 seconds with a timer
> catch event and then end.

**Event sub-process (8 nodes)**

> Inside a sub-process "Handle order" do two steps: validate the order with a
> script, then a user task "Pack order". Add an event sub-process that starts when
> `${cancelled == true}` becomes true and runs a script setting `status` to
> CANCELLED.

Tips: be explicit about variable names, URLs, group names and ISO-8601 durations
(`PT30S`, `PT2H`, `P1D`). The more concrete the prompt, the less editing is needed.

## AI Assistant

Open it with the sparkle button in the header or **Ask AI (n)** when something is
selected.

- **Selection scope**: click a node/connection; Shift/Ctrl/Cmd+click adds more.
  Switch between *Selection (n)* and *Whole flow*.
- **Ask anything**: meaning, flow explanation, API calls, risks, documentation,
  test data. The model receives nodes, attributes, scripts, fields, flows,
  conditions, selection XML and the last run (trace, failed jobs, timers,
  variables). Element ids are clickable.
- **Quick actions**: Explain, Find issues, Improve, Diagnose run, Test data,
  Document.
- **Test data → Run**: when the assistant returns start variables, use **Run** next
  to the generated JSON to start the registered process with those variables.
- **Change the flow**: propose node updates, connection conditions, deletions and
  new nodes. Nothing is applied until **Apply**; **Undo** restores the previous XML.
- **Languages**: answers in English or Vietnamese; node names follow the language,
  ids/expressions/code stay English.

Example questions:

- “Giải thích hai bước này giúp tôi”
- “What happens if the HTTP call returns 404?”
- “Which node sets the variable `status`?”
- “Tìm các lỗi tiềm ẩn trong luồng này”
- “Change the default branch so rejected requests also notify support”
- “Create a DMN decision for credit scoring and link it to this task”

## Provider integration

The browser calls `/llm/plan` on the dev server; the proxy forwards to the
configured OpenAI-compatible endpoint. To swap providers or prompts, edit:

- `vite.config.ts` (`llmPlugin`, `llmSettings`)
- `src/ai/llmClient.ts`
- `src/ai/nodeAssistant.ts` (`registerNodeAssistant`)
- `src/ai/assistant.ts`
- `src/ai/planPrompt.ts`
- `src/ai/planSanitizer.ts`

All plans/edits are sanitized before touching the XML.
