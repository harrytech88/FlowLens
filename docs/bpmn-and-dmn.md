# BPMN & DMN Guide

## Multi-file projects

A FlowLens project is a set of BPMN and DMN files:

- `.bpmn20.xml`, `.bpmn`, `.xml` → BPMN
- `.dmn` → DMN

Use the file bar under the header to:

- switch files
- create a new BPMN flow
- create a new DMN decision table
- rename or delete the active file

Selecting another file clears the current node/flow selection. The active file
and active process are mirrored to MCP agents.

## Multiple processes in one BPMN file

A BPMN resource may contain several `<process>` definitions. FlowLens shows a
process selector in the file bar; each process is parsed and rendered using its
own `BPMNPlane`. Nodes and DI from other processes are not mixed into the canvas.

Adding nodes, applying AI plans and changing process metadata target the active
process. Element-level tools (rename, move, delete, update flow) use element ids
and work across processes.

## Call Activity: cross-file subflow

A Call Activity references a **process definition key**, not a file path:

```xml
<callActivity id="callCreditCheck"
              name="Credit check"
              calledElement="creditCheckProcess"
              flowable:inheritVariables="true">
  <extensionElements>
    <flowable:in source="customerId" target="customerId" />
    <flowable:out source="creditScore" target="creditScore" />
  </extensionElements>
</callActivity>
```

The process `creditCheckProcess` may live in:

- another `.bpmn20.xml` file in the same project
- another deployment of the same Flowable tenant

FlowLens behavior:

- the inspector lists every process in the project as a target
- **Open** or double-click the Call Activity to jump to the target file/process
- a missing process key is highlighted
- `analyze_project` reports `CALL_TARGET_MISSING`
- **Deploy & Run** deploys all project files in one deployment

Keep process keys unique across a deployment. Version pinning/tenant attributes
are supported through the XML inspector (`flowable:calledElementVersion`,
`flowable:calledElementVersionTag`, `flowable:calledElementTenantId`).

## DMN decision tables

Flowable executes DMN decision tables from BPMN DMN tasks. The BPMN side is a
service task with type `dmn`:

```xml
<serviceTask id="evaluateCredit" name="Evaluate credit"
             flowable:type="dmn">
  <extensionElements>
    <flowable:field name="decisionTableReferenceKey">
      <flowable:string>creditDecision</flowable:string>
    </flowable:field>
  </extensionElements>
</serviceTask>
```

The DMN side:

```xml
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/">
  <decision id="creditDecision" name="Credit decision">
    <decisionTable id="creditDecision_table" hitPolicy="FIRST">
      <input id="input_1" label="Score">
        <inputExpression id="inputExpression_1" typeRef="number">
          <text>creditScore</text>
        </inputExpression>
      </input>
      <output id="output_1" name="approved" label="Approved" typeRef="boolean" />
      <rule id="rule_1">
        <inputEntry><text>&lt; 600</text></inputEntry>
        <outputEntry><text>false</text></outputEntry>
      </rule>
      <rule id="rule_2">
        <inputEntry><text>&gt;= 600</text></inputEntry>
        <outputEntry><text>true</text></outputEntry>
      </rule>
    </decisionTable>
  </decision>
</definitions>
```

### Decision table editor

The DMN view supports:

- decision name and key
- hit policy (`UNIQUE`, `FIRST`, `ANY`, `COLLECT`, `RULE ORDER`, `OUTPUT ORDER`, `PRIORITY`)
- adding/removing input columns
- input label, expression and type
- adding/removing output columns
- output variable name, label and type
- adding/removing rules
- input/output entries per rule

Changing the decision key can break BPMN links; the inspector and
`analyze_project` flag `DMN_TARGET_MISSING`.

### Test runner

The DMN table header has a **Test** action. It evaluates the table locally with a FEEL
engine (`feelin`) using JSON input variables. The result shows:

- matched rule numbers
- output variables / result value
- hit-policy warnings (for example, multiple matches under `UNIQUE`)
- missing input variables and FEEL warnings

This is a modeling preview, not the Flowable runtime; Flowable remains the source of
truth for execution.

### Default DMN task fields

| Field | Meaning |
|---|---|
| `decisionTableReferenceKey` | Decision key in a DMN file |
| `decisionTaskThrowErrorOnNoHits` | Throw when no rule matches |
| `fallbackToDefaultTenant` | Fall back to the default tenant |

Decision outputs are written back as process variables. Input expressions
reference process variables available at execution time.

## Form designer and preview

For user tasks and start events, the inspector's **Form properties** section includes a
**Designer** action. It edits the same Flowable form properties as the inline editor:

- field id, label, type (`string`, `long`, `double`, `boolean`, `date`, `enum`)
- variable and default expression
- required / readable / writable
- reordering and deletion

The **Preview** tab renders the writable fields, validates required values and shows the
resulting JSON payload. It is a local preview; it does not complete a Flowable task.

## Deployment semantics

Flowable deployments can contain multiple resources. FlowLens deploys every
BPMN and DMN file in one deployment so:

- Call Activities resolve process keys defined in other files
- DMN tasks resolve decision keys defined in `.dmn` files
- versioning is consistent across the bundle

A `.dmn` file cannot be started directly as a process; it is invoked by a BPMN
DMN task (or a CMMN decision task).

## Review, dependency graph and bundles

- **AI edit review**: proposed assistant changes are rendered as a line diff and
  applied only after confirmation.
- **Deploy review**: before deployment, every file is validated, duplicate process/
  decision keys and missing cross-file targets are reported, and the deployed-vs-
  editor XML diff is shown per file. Errors block the deploy.
- **Dependency graph**: all processes and decisions are grouped by file; Call
  Activity and DMN-task links are drawn as edges. Missing targets, cycles and
  duplicate keys are highlighted. Click a node to open its file/process/decision.
- **Project bundle**: export the full project as a `.zip` and import it back.
- **Deployment history**: successful deployments are stored locally. A snapshot
  can be restored to the editor or redeployed, which creates a new Flowable version
  from the old XML (Flowable does not provide an in-place version rollback).

## Canvas editing

In BPMN edit mode:

- open the **Node palette** and drag any Flowable element onto the canvas; if a
  node is selected and the drop is in the same container, the new node is connected
  from it
- shift/ctrl/cmd-click selects multiple nodes; dragging one selected node moves
  the whole selection, with alignment guides against nearby nodes
- drag a single node to move it; nodes and sub-processes can be resized from the
  bottom-right handle
- save selected tasks/events/gateways/annotations as snippets (command palette →
  **Save selected node as snippet**); drag saved snippets from the palette like
  catalog nodes
- select a connection to show source/target endpoint handles; drag an endpoint
  onto another node to reconnect the sequence flow
- sequence-flow routes can be rearranged without changing process semantics:
  - drag a segment to separate parallel/overlapping lines
  - drag a bend point to reshape the route
  - drag the midpoint `+` to add a bend
  - double-click a bend to remove it
  - double-click the line or use **Auto-route** to reset

Waypoints are written to `BPMNEdge` and survive reloads, deployment and SVG
export. Moving/resizing a connected node re-routes its edges.

## Cross-file validation

`analyze_project` combines structural BPMN/DMN lint with project-wide checks:

| Code | Meaning |
|---|---|
| `CALL_TARGET_MISSING` | Call Activity process key is not defined in any project file |
| `DMN_TARGET_MISSING` | DMN task decision key is not defined in any project DMN file |

External deployment targets are allowed; the warnings are advisory when the
referenced process/decision is deployed from another application.
