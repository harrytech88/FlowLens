/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import {
  BpmnNode,
  BpmnSequenceFlow,
  ParsedBpmnDiagram,
} from '../types/bpmn';
import {
  ActiveTimerInstance,
  ExecutionLogEntry,
  ExecutionToken,
  ProcessExecutionState,
  UserTaskInstance,
} from '../types/execution';

// Helper to generate IDs
let nextTokenId = 1;
export function resetTokenCounter() {
  nextTokenId = 1;
}

// Generate smart default process variables based on diagram inspection
export function extractInitialProcessVariables(
  diagram: ParsedBpmnDiagram
): Record<string, any> {
  const vars: Record<string, any> = {};

  // Preset smart defaults for common domain patterns
  if (diagram.process.id.toLowerCase().includes('loan') || diagram.process.name.toLowerCase().includes('loan')) {
    vars.applicationId = 'APP-' + Math.floor(100000 + Math.random() * 900000);
    vars.applicantTaxId = 'TX-883921';
    vars.loanAmount = 125000;
    vars.dscr = 1.45;
    vars.fico = 735;
    vars.leadUnderwriterId = 'sarah.chen@commercial-bank.internal';
    vars.creditApiToken = 'exp_live_token_7f991c';
    vars.env = {
      creditBureauBaseUrl: 'https://api.experian.internal',
    };
    vars.bureauPayload = JSON.stringify({
      fico: 735,
      delinquencies: 0,
      tradelinesCount: 14,
      totalRevolvingCredit: 85000,
      utilizationRatio: 0.22,
    });
  } else if (
    diagram.process.id.toLowerCase().includes('order') ||
    diagram.process.name.toLowerCase().includes('order') ||
    diagram.process.id.toLowerCase().includes('saga')
  ) {
    vars.orderId = 'ORD-' + Math.floor(10000 + Math.random() * 90000);
    vars.customerId = 'CUST-4819';
    vars.orderAmount = 249.99;
    vars.currency = 'USD';
    vars.shippingAddress = {
      region: 'US-WEST',
      city: 'Seattle',
      state: 'WA',
      postalCode: '98101',
    };
    vars.parcelWeightKg = 1.8;
    vars.shippingTier = 'EXPRESS_2DAY';
    vars.reservedSkus = ['SKU-PRO-AUDIO-01', 'SKU-CABLE-USB4'];
    vars.stockReservationId = 'RES-89102';
  } else {
    vars.processInstanceId = 'PI-' + Math.floor(100000 + Math.random() * 900000);
    vars.initiatedAt = new Date().toISOString();
    vars.initiatedBy = 'system.user';
  }

  // Scan userTask form properties to prepopulate defaults
  for (const node of diagram.nodes) {
    if (node.type === 'userTask') {
      for (const fp of node.flowable.formProperties) {
        const key = fp.variable || fp.id;
        if (vars[key] === undefined) {
          if (fp.type === 'enum') {
            vars[key] = fp.id === 'decision' ? 'APPROVED' : 'CONFIRMED';
          } else if (fp.type === 'long' || fp.type === 'number') {
            vars[key] = fp.id.toLowerCase().includes('amount') || fp.id.toLowerCase().includes('limit') ? 125000 : 1;
          } else if (fp.type === 'boolean') {
            vars[key] = true;
          } else {
            vars[key] = fp.id.toLowerCase().includes('note') ? 'Standard approval conditions met.' : '';
          }
        }
      }
    }
  }

  return vars;
}

// Create initial execution state
export function createInitialExecutionState(
  diagram: ParsedBpmnDiagram,
  customVariables?: Record<string, any>
): ProcessExecutionState {
  const variables = {
    ...extractInitialProcessVariables(diagram),
    ...(customVariables || {}),
  };

  // Find root start event (start event not inside any subProcess)
  const rootStartEvent =
    diagram.nodes.find(
      (n) => n.type === 'startEvent' && (!n.parentId || n.parentId === diagram.process.id)
    ) ||
    diagram.nodes.find((n) => n.type === 'startEvent') ||
    diagram.nodes[0];

  const initialToken: ExecutionToken = {
    id: `token-${nextTokenId++}`,
    tokenId: 1,
    currentNodeId: rootStartEvent.id,
    scopeId: diagram.process.id,
    state: 'active',
    createdAt: Date.now(),
    history: [rootStartEvent.id],
  };

  const initialLog: ExecutionLogEntry = {
    id: `log-${Date.now()}-0`,
    timestamp: Date.now(),
    nodeId: rootStartEvent.id,
    nodeName: rootStartEvent.name || 'Start Event',
    nodeType: rootStartEvent.type,
    level: 'info',
    message: `Process instance initialized at start event "${rootStartEvent.name || rootStartEvent.id}"`,
    details: {
      initialVariablesCount: Object.keys(variables).length,
    },
  };

  return {
    instanceId: `inst-${Date.now().toString(36)}`,
    status: 'idle',
    variables,
    tokens: [initialToken],
    completedNodeIds: [],
    activeNodeIds: [rootStartEvent.id],
    activeFlowIds: [],
    traversedFlowIds: [],
    userTasks: [],
    activeTimers: [],
    logs: [initialLog],
    stepCount: 0,
    startedAt: Date.now(),
    speedMs: 1200,
    isAutoRunning: false,
  };
}

// Evaluate JUEL / JavaScript expression
export function evaluateConditionExpression(
  expression: string | undefined,
  variables: Record<string, any>
): boolean {
  if (!expression || !expression.trim()) return true;

  let cleaned = expression.trim();
  // Strip ${...} or #{...} wrapper if present
  if (cleaned.startsWith('${') && cleaned.endsWith('}')) {
    cleaned = cleaned.slice(2, -1).trim();
  } else if (cleaned.startsWith('#{') && cleaned.endsWith('}')) {
    cleaned = cleaned.slice(2, -1).trim();
  }

  // Handle single equals = to ==
  cleaned = cleaned.replace(/([^!=><])=([^=])/g, '$1==$2');

  try {
    const scopeKeys = Object.keys(variables);
    const scopeValues = Object.values(variables);
    // Create function that evaluates expression in scope
    const evaluator = new Function(...scopeKeys, `return Boolean(${cleaned});`);
    return Boolean(evaluator(...scopeValues));
  } catch (err) {
    console.warn(`[Condition Evaluation Error] "${expression}":`, err);
    // Heuristic string checks for common patterns like compositeRiskTier == 'AUTO_APPROVE'
    const match = cleaned.match(/([a-zA-Z0-9_]+)\s*==\s*['"]?([a-zA-Z0-9_]+)['"]?/);
    if (match) {
      const varName = match[1];
      const targetVal = match[2];
      return String(variables[varName]) === targetVal;
    }
    return false;
  }
}

// Execute JavaScript or Groovy script in scriptTask
export function executeScriptCode(
  code: string,
  language: string,
  currentVariables: Record<string, any>
): { result: any; updatedVariables: Record<string, any>; logs: string[] } {
  const updatedVariables = { ...currentVariables };
  const logs: string[] = [];

  // Execution mock object conforming to Flowable Java/Groovy/JS execution API
  const execution = {
    getVariable: (name: string) => updatedVariables[name],
    setVariable: (name: string, value: any) => {
      updatedVariables[name] = value;
      logs.push(`execution.setVariable("${name}", ${JSON.stringify(value)})`);
    },
    getVariables: () => ({ ...updatedVariables }),
    hasVariable: (name: string) => name in updatedVariables,
    removeVariable: (name: string) => {
      delete updatedVariables[name];
    },
    processInstanceId: updatedVariables.processInstanceId || 'PI-LIVE',
  };

  // Prepare script text: transpile simple Groovy constructs to JS if needed
  let jsCode = code.trim();
  const isGroovy = language.toLowerCase().includes('groovy');

  if (isGroovy) {
    // Remove imports
    jsCode = jsCode.replace(/import\s+[\w.]+;?/g, '');
    // Replace JsonSlurper parseText with JSON.parse
    jsCode = jsCode.replace(/new\s+JsonSlurper\(\)\.parseText\(([^)]+)\)/g, 'JSON.parse($1)');
    // Replace 'def ' with 'let '
    jsCode = jsCode.replace(/\bdef\s+/g, 'let ');
    // Replace 'as Integer', 'as BigDecimal', 'as Double', 'as Long'
    jsCode = jsCode.replace(/\s+as\s+(Integer|BigDecimal|Double|Long|Float)/g, '');
    // Replace Elvis operator '?:' with '||'
    jsCode = jsCode.replace(/\?:/g, '||');
    // Replace new Date().format(...) with new Date().toISOString()
    jsCode = jsCode.replace(/new\s+Date\(\)\.format\([^)]*\)/g, 'new Date().toISOString()');
  }

  try {
    const scopeKeys = ['execution', 'console', ...Object.keys(updatedVariables)];
    const mockConsole = {
      log: (...args: any[]) => logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')),
      warn: (...args: any[]) => logs.push('[WARN] ' + args.join(' ')),
      error: (...args: any[]) => logs.push('[ERROR] ' + args.join(' ')),
    };
    const scopeValues = ['execution', 'console', ...Object.keys(updatedVariables).map((k) => updatedVariables[k])];

    const scriptFn = new Function('execution', 'console', ...Object.keys(updatedVariables), `
      try {
        ${jsCode}
      } catch (e) {
        throw e;
      }
    `);

    const result = scriptFn(execution, mockConsole, ...Object.keys(updatedVariables).map((k) => updatedVariables[k]));
    return { result, updatedVariables, logs };
  } catch (err: any) {
    logs.push(`Script execution error: ${err?.message || String(err)}`);
    return { result: null, updatedVariables, logs };
  }
}

// Single step execution engine
export interface StepOptions {
  // If user completed a userTask
  completeUserTaskId?: string;
  userTaskFormData?: Record<string, any>;

  // If user triggered an SLA / timer
  triggerTimerId?: string;

  // If user simulated an exception on a task
  triggerErrorForNodeId?: string;
  errorCode?: string;
}

export function executeStep(
  state: ProcessExecutionState,
  diagram: ParsedBpmnDiagram,
  options: StepOptions = {}
): ProcessExecutionState {
  if (state.status === 'completed' || state.status === 'terminated') {
    return state;
  }

  const nodeMap = new Map<string, BpmnNode>();
  diagram.nodes.forEach((n) => nodeMap.set(n.id, n));

  const nextState: ProcessExecutionState = {
    ...state,
    variables: { ...state.variables },
    tokens: [...state.tokens.map((t) => ({ ...t, history: [...t.history] }))],
    completedNodeIds: [...state.completedNodeIds],
    activeNodeIds: [],
    activeFlowIds: [],
    traversedFlowIds: [...state.traversedFlowIds],
    userTasks: [...state.userTasks.map((u) => ({ ...u, formValues: { ...u.formValues } }))],
    activeTimers: [...state.activeTimers.map((t) => ({ ...t }))],
    logs: [...state.logs],
    stepCount: state.stepCount + 1,
    status: 'running',
  };

  const addLog = (
    level: 'info' | 'success' | 'warn' | 'error',
    message: string,
    nodeId?: string,
    details?: any
  ) => {
    const targetNode = nodeId ? nodeMap.get(nodeId) : undefined;
    nextState.logs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      nodeId,
      nodeName: targetNode?.name || nodeId,
      nodeType: targetNode?.type,
      level,
      message,
      details,
    });
  };

  // Case A: User Task Completion Action
  if (options.completeUserTaskId) {
    const taskIdx = nextState.userTasks.findIndex((u) => u.id === options.completeUserTaskId);
    if (taskIdx >= 0) {
      const task = nextState.userTasks[taskIdx];
      const formData = options.userTaskFormData || task.formValues;

      // Merge form values into variables
      Object.assign(nextState.variables, formData);

      // Find token that was waiting for this user task
      const token = nextState.tokens.find((t) => t.id === task.tokenId);
      const userNode = nodeMap.get(task.nodeId);

      addLog(
        'success',
        `User Task "${task.name}" completed by ${task.assignee || 'User'}`,
        task.nodeId,
        { submittedData: formData }
      );

      // Mark user task completed
      if (!nextState.completedNodeIds.includes(task.nodeId)) {
        nextState.completedNodeIds.push(task.nodeId);
      }

      // Remove from active user tasks
      nextState.userTasks.splice(taskIdx, 1);

      // Clean up any timers attached to this user task
      nextState.activeTimers = nextState.activeTimers.filter(
        (t) => t.attachedToNodeId !== task.nodeId
      );

      if (token && userNode) {
        token.state = 'active';
        // Advance token out of user task
        advanceTokenFromNode(token, userNode, nextState, diagram, addLog);
      }

      updateActiveNodeIds(nextState);
      return nextState;
    }
  }

  // Case B: Trigger SLA Breach / Timer
  if (options.triggerTimerId) {
    const timerIdx = nextState.activeTimers.findIndex((t) => t.id === options.triggerTimerId);
    if (timerIdx >= 0) {
      const timer = nextState.activeTimers[timerIdx];
      const boundaryNode = nodeMap.get(timer.boundaryNodeId);

      addLog(
        'warn',
        `SLA Timer Breach triggered: "${boundaryNode?.name || timer.boundaryNodeId}" (${timer.durationText})`,
        timer.boundaryNodeId,
        {
          attachedTo: timer.attachedToNodeId,
          cancelActivity: timer.cancelActivity,
        }
      );

      if (boundaryNode) {
        if (timer.cancelActivity) {
          // Interrupting timer: cancel the host task!
          nextState.userTasks = nextState.userTasks.filter((u) => u.nodeId !== timer.attachedToNodeId);
          // Redirect the token
          const token = nextState.tokens.find((t) => t.id === timer.tokenId);
          if (token) {
            token.currentNodeId = boundaryNode.id;
            token.state = 'active';
            token.history.push(boundaryNode.id);
            advanceTokenFromNode(token, boundaryNode, nextState, diagram, addLog);
          }
        } else {
          // Non-interrupting timer (SLA breach escalation):
          // Host task remains active! Spawn a parallel token along the timer's outgoing path
          const slaToken: ExecutionToken = {
            id: `token-${nextTokenId++}`,
            tokenId: nextTokenId,
            currentNodeId: boundaryNode.id,
            scopeId: nextState.variables.scopeId || diagram.process.id,
            state: 'active',
            parentTokenId: timer.tokenId,
            createdAt: Date.now(),
            history: [boundaryNode.id],
          };
          nextState.tokens.push(slaToken);
          addLog(
            'info',
            `Spawned non-interrupting SLA escalation token along boundary path`,
            boundaryNode.id
          );
          advanceTokenFromNode(slaToken, boundaryNode, nextState, diagram, addLog);
        }
      }

      // Remove triggered timer
      nextState.activeTimers.splice(timerIdx, 1);
      updateActiveNodeIds(nextState);
      return nextState;
    }
  }

  // Case C: Simulate Exception / Error on Task (e.g. PAYMENT_DECLINED)
  if (options.triggerErrorForNodeId) {
    const targetNodeId = options.triggerErrorForNodeId;
    const targetNode = nodeMap.get(targetNodeId);
    const errorCode = options.errorCode || 'PAYMENT_DECLINED';

    // Find boundary event attached to this task with errorEventDefinition
    const errorBoundaryNode = diagram.nodes.find(
      (n) =>
        n.type === 'boundaryEvent' &&
        n.attachedToRef === targetNodeId &&
        (n.eventDefinitionType === 'error' || n.name.toLowerCase().includes('error') || n.name.toLowerCase().includes('fail'))
    );

    if (errorBoundaryNode) {
      addLog(
        'error',
        `Exception occurred in "${targetNode?.name || targetNodeId}": Error ${errorCode}`,
        targetNodeId,
        { caughtByBoundaryEvent: errorBoundaryNode.id }
      );

      // Set error variable
      nextState.variables.paymentErrorCode = errorCode;
      nextState.variables.lastError = {
        nodeId: targetNodeId,
        code: errorCode,
        timestamp: new Date().toISOString(),
      };

      // Find token at this task
      const token = nextState.tokens.find((t) => t.currentNodeId === targetNodeId);
      if (token) {
        // Mark previous node
        if (!nextState.completedNodeIds.includes(targetNodeId)) {
          nextState.completedNodeIds.push(targetNodeId);
        }
        token.currentNodeId = errorBoundaryNode.id;
        token.state = 'active';
        token.history.push(errorBoundaryNode.id);
        advanceTokenFromNode(token, errorBoundaryNode, nextState, diagram, addLog);
      }

      updateActiveNodeIds(nextState);
      return nextState;
    }
  }

  // Case D: Standard Process Step Execution
  // Find first active token that is ready to execute (not waiting on user task)
  const activeToken = nextState.tokens.find((t) => t.state === 'active');

  if (!activeToken) {
    // Check if waiting on user tasks
    if (nextState.userTasks.length > 0) {
      nextState.status = 'waiting_user';
    } else if (nextState.tokens.every((t) => t.state === 'completed')) {
      nextState.status = 'completed';
      if (!nextState.endedAt) nextState.endedAt = Date.now();
      addLog('success', 'Workflow completed successfully! All execution tokens reached End Events.');
    } else {
      nextState.status = 'idle';
    }
    updateActiveNodeIds(nextState);
    return nextState;
  }

  const currentNode = nodeMap.get(activeToken.currentNodeId);
  if (!currentNode) {
    activeToken.state = 'completed';
    updateActiveNodeIds(nextState);
    return nextState;
  }

  // Execute current node behavior
  executeNodeLogic(activeToken, currentNode, nextState, diagram, addLog);

  updateActiveNodeIds(nextState);
  return nextState;
}

// Internal node logic router
function executeNodeLogic(
  token: ExecutionToken,
  node: BpmnNode,
  state: ProcessExecutionState,
  diagram: ParsedBpmnDiagram,
  addLog: (level: 'info' | 'success' | 'warn' | 'error', msg: string, nodeId?: string, details?: any) => void
) {
  // Mark current node visited
  if (!state.completedNodeIds.includes(node.id) && node.category !== 'subprocess') {
    state.completedNodeIds.push(node.id);
  }

  // 1. START EVENT
  if (node.type === 'startEvent') {
    addLog('info', `Start Event triggered: "${node.name || node.id}"`, node.id);
    advanceTokenFromNode(token, node, state, diagram, addLog);
    return;
  }

  // 2. SCRIPT TASK (JavaScript / Groovy)
  if (node.type === 'scriptTask') {
    const scriptSnippet = node.codeSnippets.find((s) => s.language === 'javascript' || s.language === 'groovy') || node.codeSnippets[0];
    const scriptCode = scriptSnippet?.code || node.flowable.scriptText || '';
    const scriptLang = node.flowable.scriptFormat || scriptSnippet?.language || 'javascript';

    addLog('info', `Executing Script Task (${scriptLang}): "${node.name}"`, node.id);

    const { result, updatedVariables, logs } = executeScriptCode(
      scriptCode,
      scriptLang,
      state.variables
    );

    // Save updated variables
    state.variables = updatedVariables;
    if (result !== undefined && node.flowable.resultVariable) {
      state.variables[node.flowable.resultVariable] = result;
    }

    addLog(
      'success',
      `Script Task completed. Result: ${result !== undefined ? JSON.stringify(result) : 'OK'}`,
      node.id,
      {
        result,
        scriptOutput: logs,
        updatedVariables: state.variables,
      }
    );

    advanceTokenFromNode(token, node, state, diagram, addLog);
    return;
  }

  // 3. SERVICE TASK (HTTP, Delegate, Expression)
  if (node.type === 'serviceTask') {
    const f = node.flowable;
    addLog('info', `Executing Service Task (${f.serviceType || 'delegate'}): "${node.name}"`, node.id);

    // Simulate HTTP Service Task
    if (f.serviceType === 'http') {
      const respVar = f.fields.find((field) => field.name === 'responseVariableName')?.stringValue || 'httpResponse';
      if (!state.variables[respVar]) {
        state.variables[respVar] = JSON.stringify({
          status: 'SUCCESS',
          statusCode: 200,
          fico: state.variables.fico || 720,
          delinquencies: 0,
          verified: true,
          timestamp: new Date().toISOString(),
        });
      }
    }

    // Simulate expression or delegate
    if (f.resultVariable) {
      state.variables[f.resultVariable] = `RES-${Date.now().toString(36).toUpperCase()}`;
    }

    addLog('success', `Service Task "${node.name}" completed successfully`, node.id);
    advanceTokenFromNode(token, node, state, diagram, addLog);
    return;
  }

  // 4. USER TASK
  if (node.type === 'userTask') {
    addLog(
      'info',
      `User Task awaiting completion: "${node.name}" (Assignee: ${node.flowable.assignee || 'Unassigned'})`,
      node.id
    );

    // Look for attached boundary timers (e.g. SLA timer)
    const attachedTimers = diagram.nodes.filter(
      (n) => n.type === 'boundaryEvent' && n.attachedToRef === node.id && n.eventDefinitionType === 'timer'
    );

    for (const timerNode of attachedTimers) {
      const durationText = timerNode.eventDefinitionDetail || 'PT4H';
      const isSla = timerNode.name.toLowerCase().includes('sla') || timerNode.cancelActivity === false;
      const durationSec = durationText.includes('H') ? 14400 : 300;

      state.activeTimers.push({
        id: `timer-${timerNode.id}`,
        boundaryNodeId: timerNode.id,
        attachedToNodeId: node.id,
        durationText,
        durationSeconds: durationSec,
        remainingSeconds: durationSec,
        cancelActivity: timerNode.cancelActivity ?? false,
        isSla,
        tokenId: token.id,
      });

      addLog(
        'info',
        `Armed SLA Timer "${timerNode.name}" (${durationText}, non-interrupting: ${!timerNode.cancelActivity})`,
        timerNode.id
      );
    }

    // Extract prefilled form property values
    const formVals: Record<string, any> = {};
    for (const fp of node.flowable.formProperties) {
      const varKey = fp.variable || fp.id;
      if (state.variables[varKey] !== undefined) {
        formVals[varKey] = state.variables[varKey];
      } else {
        formVals[varKey] = fp.type === 'enum' ? 'APPROVED' : fp.type === 'long' ? 125000 : '';
      }
    }

    state.userTasks.push({
      id: `task-${node.id}-${Date.now()}`,
      nodeId: node.id,
      name: node.name,
      documentation: node.documentation,
      assignee: node.flowable.assignee,
      candidateGroups: node.flowable.candidateGroups,
      dueDate: node.flowable.dueDate,
      priority: node.flowable.priority,
      formProperties: node.flowable.formProperties,
      formValues: formVals,
      tokenId: token.id,
      createdAt: Date.now(),
    });

    token.state = 'waiting_user';
    state.status = 'waiting_user';
    return;
  }

  // 5. PARALLEL GATEWAY (Fork / Join)
  if (node.type === 'parallelGateway') {
    const outgoingFlows = diagram.sequenceFlows.filter((f) => f.sourceRef === node.id);
    const incomingFlows = diagram.sequenceFlows.filter((f) => f.targetRef === node.id);

    // Parallel Fork (1 incoming or few, multiple outgoing)
    if (outgoingFlows.length > 1) {
      addLog(
        'info',
        `Parallel Gateway Fork: Splitting into ${outgoingFlows.length} parallel execution branches`,
        node.id
      );

      // Create new tokens for each branch
      const spawnedTokens: ExecutionToken[] = outgoingFlows.map((flow, idx) => {
        state.activeFlowIds.push(flow.id);
        if (!state.traversedFlowIds.includes(flow.id)) {
          state.traversedFlowIds.push(flow.id);
        }
        return {
          id: `token-${nextTokenId++}`,
          tokenId: nextTokenId,
          currentNodeId: flow.targetRef,
          scopeId: token.scopeId,
          state: 'active',
          parentTokenId: token.id,
          createdAt: Date.now(),
          history: [...token.history, node.id, flow.targetRef],
        };
      });

      // Mark original token as completed and replace with spawned tokens
      token.state = 'completed';
      state.tokens.push(...spawnedTokens);
      return;
    }

    // Parallel Join (multiple incoming, 1 outgoing)
    if (incomingFlows.length > 1) {
      // Find all tokens that have arrived at this join gateway
      const arrivedTokens = state.tokens.filter(
        (t) => t.currentNodeId === node.id && t.state !== 'completed'
      );

      if (arrivedTokens.length < incomingFlows.length) {
        addLog(
          'info',
          `Parallel Gateway Join waiting: ${arrivedTokens.length}/${incomingFlows.length} branches arrived`,
          node.id
        );
        token.state = 'active'; // keep waiting
        return;
      }

      // All branches arrived! Merge into single token
      addLog(
        'success',
        `Parallel Gateway Join complete! All ${incomingFlows.length} branches merged. Continuing.`,
        node.id
      );

      // Complete extra tokens
      arrivedTokens.slice(1).forEach((t) => (t.state = 'completed'));

      // Advance master token along outgoing flow
      const masterToken = arrivedTokens[0];
      advanceTokenFromNode(masterToken, node, state, diagram, addLog);
      return;
    }

    // Passthrough parallel gateway
    advanceTokenFromNode(token, node, state, diagram, addLog);
    return;
  }

  // 6. EXCLUSIVE GATEWAY (XOR Decision Routing)
  if (node.type === 'exclusiveGateway') {
    const outgoingFlows = diagram.sequenceFlows.filter((f) => f.sourceRef === node.id);
    addLog('info', `Evaluating Exclusive Gateway decision: "${node.name || node.id}"`, node.id);

    let chosenFlow: BpmnSequenceFlow | null = null;

    // Check conditional flows first
    for (const flow of outgoingFlows) {
      if (flow.conditionExpression) {
        const isMatch = evaluateConditionExpression(flow.conditionExpression, state.variables);
        addLog(
          isMatch ? 'success' : 'info',
          `Condition "${flow.name || flow.conditionExpression}": ${isMatch ? 'TRUE' : 'FALSE'}`,
          node.id
        );
        if (isMatch) {
          chosenFlow = flow;
          break;
        }
      }
    }

    // If no condition matched, check default flow
    if (!chosenFlow) {
      chosenFlow =
        outgoingFlows.find((f) => f.id === node.defaultFlowId || f.isDefault) ||
        outgoingFlows.find((f) => !f.conditionExpression) ||
        outgoingFlows[0];

      if (chosenFlow) {
        addLog('info', `Taking default/fallback branch: "${chosenFlow.name || chosenFlow.id}"`, node.id);
      }
    }

    if (chosenFlow) {
      state.activeFlowIds.push(chosenFlow.id);
      if (!state.traversedFlowIds.includes(chosenFlow.id)) {
        state.traversedFlowIds.push(chosenFlow.id);
      }
      token.currentNodeId = chosenFlow.targetRef;
      token.history.push(chosenFlow.targetRef);
    } else {
      token.state = 'completed';
    }
    return;
  }

  // 7. SUBPROCESS
  if (node.category === 'subprocess') {
    addLog('info', `Entering SubProcess: "${node.name}"`, node.id);

    // Find the internal start event inside this subProcess
    const subStartEvent = diagram.nodes.find(
      (n) => n.type === 'startEvent' && n.parentId === node.id
    );

    if (subStartEvent) {
      token.scopeId = node.id;
      token.currentNodeId = subStartEvent.id;
      token.history.push(subStartEvent.id);
      addLog('info', `Routing token to internal SubProcess Start Event: "${subStartEvent.name || subStartEvent.id}"`, subStartEvent.id);
    } else {
      // Direct pass-through if no internal start event found
      advanceTokenFromNode(token, node, state, diagram, addLog);
    }
    return;
  }

  // 8. END EVENT
  if (node.type === 'endEvent') {
    addLog('success', `Reached End Event: "${node.name || node.id}"`, node.id);

    // Check if this end event is inside a SubProcess
    const parentSubprocess = node.parentId
      ? diagram.nodes.find((n) => n.id === node.parentId)
      : null;
    if (parentSubprocess && parentSubprocess.category === 'subprocess') {
      addLog(
        'success',
        `SubProcess "${parentSubprocess.name}" finished! Resuming parent process flow.`,
        parentSubprocess.id
      );

      // Mark subprocess completed
      if (!state.completedNodeIds.includes(parentSubprocess.id)) {
        state.completedNodeIds.push(parentSubprocess.id);
      }

      // Exit subProcess scope: advance out of the subProcess node itself
      token.scopeId = diagram.process.id;
      advanceTokenFromNode(token, parentSubprocess, state, diagram, addLog);
      return;
    }

    // Root process end event
    token.state = 'completed';
    const remainingActive = state.tokens.filter((t) => t.id !== token.id && t.state !== 'completed');
    if (remainingActive.length === 0) {
      state.status = 'completed';
      state.endedAt = Date.now();
      addLog('success', `All paths finished. Workflow instance completed successfully!`);
    }
    return;
  }

  // Default passthrough for other activities (manualTask, businessRuleTask, etc.)
  addLog('info', `Executed activity "${node.name}"`, node.id);
  advanceTokenFromNode(token, node, state, diagram, addLog);
}

// Advance a token along its outgoing sequence flows
function advanceTokenFromNode(
  token: ExecutionToken,
  node: BpmnNode,
  state: ProcessExecutionState,
  diagram: ParsedBpmnDiagram,
  addLog: (level: 'info' | 'success' | 'warn' | 'error', msg: string, nodeId?: string, details?: any) => void
) {
  const outgoingFlows = diagram.sequenceFlows.filter((f) => f.sourceRef === node.id);

  if (outgoingFlows.length === 0) {
    // If inside a subprocess and no outgoing flow, check if this is inside subProcess
    if (token.scopeId && token.scopeId !== diagram.process.id) {
      const parentSub = diagram.nodes.find((n) => n.id === token.scopeId);
      if (parentSub) {
        token.scopeId = diagram.process.id;
        advanceTokenFromNode(token, parentSub, state, diagram, addLog);
        return;
      }
    }
    token.state = 'completed';
    return;
  }

  // If node is a gateway or has multiple flows, first match or fork
  let targetFlow = outgoingFlows[0];
  if (outgoingFlows.length > 1) {
    // Check condition expressions
    const matched = outgoingFlows.find(
      (f) => f.conditionExpression && evaluateConditionExpression(f.conditionExpression, state.variables)
    );
    targetFlow = matched || outgoingFlows.find((f) => f.isDefault) || outgoingFlows[0];
  }

  state.activeFlowIds.push(targetFlow.id);
  if (!state.traversedFlowIds.includes(targetFlow.id)) {
    state.traversedFlowIds.push(targetFlow.id);
  }

  token.currentNodeId = targetFlow.targetRef;
  token.history.push(targetFlow.targetRef);
}

function updateActiveNodeIds(state: ProcessExecutionState) {
  const activeIds = new Set<string>();
  for (const token of state.tokens) {
    if (token.state !== 'completed') {
      activeIds.add(token.currentNodeId);
    }
  }
  for (const ut of state.userTasks) {
    activeIds.add(ut.nodeId);
  }
  state.activeNodeIds = Array.from(activeIds);
}
