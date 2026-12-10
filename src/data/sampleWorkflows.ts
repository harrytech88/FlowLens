/**
 * Copyright (c) 2026 (2) Dau Ngoc Hoang (Harry Dau)
 * SPDX-License-Identifier: MIT
 */

import { SampleWorkflowPreset } from '../types/bpmn';

export const SAMPLE_WORKFLOWS: SampleWorkflowPreset[] = [
  {
    id: 'loan-underwriting',
    title: 'Enterprise Loan Underwriting & Risk Pipeline',
    domain: 'FinTech · Credit Risk',
    description:
      'Multi-stage commercial loan origination workflow with HTTP credit bureau enrichment, Groovy risk scoring script, conditional JUEL routing, manual underwriter escalation with SLA timer, and automated disbursement.',
    highlights: [
      'HTTP Service Task',
      'Groovy Risk Script',
      'UserTask + SLA Timer',
      '3 Architecture Notes',
    ],
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
             xmlns:flowable="http://flowable.org/bpmn"
             xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
             xmlns:omgdc="http://www.omg.org/spec/DD/20100524/DC"
             xmlns:omgdi="http://www.omg.org/spec/DD/20100524/DI"
             targetNamespace="http://flowable.org/processdef/loan-underwriting">

  <process id="commercialLoanUnderwriting" name="Enterprise Loan Underwriting &amp; Risk Pipeline" isExecutable="true" flowable:versionTag="v3.4.0" flowable:candidateStarterGroups="loan-officers,commercial-banking">
    <documentation>Automated commercial credit underwriting pipeline with Experian/Equifax bureau enrichment, composite Groovy risk scoring engine, tiered JUEL routing, and SLA-bound senior underwriter review.</documentation>

    <startEvent id="startLoanApp" name="Loan Application Submitted" flowable:formKey="form-commercial-loan-intake">
      <documentation>Triggered when borrower submits commercial credit application via portal or API.</documentation>
    </startEvent>

    <subProcess id="subCreditRiskEngine" name="Automated Credit Bureau &amp; Risk Scoring SubProcess">
      <documentation>Expanded embedded subProcess that fetches commercial bureau tradelines and runs the Groovy composite risk scoring model.</documentation>

      <startEvent id="subStartRisk" name="Start Risk Eval" />

      <serviceTask id="taskFetchCreditBureau" name="Fetch Credit Bureau Profile" flowable:type="http" flowable:async="true" flowable:exclusive="true">
        <documentation>Calls external Credit Bureau Aggregation API to retrieve FICO score, tradelines, and delinquency history.</documentation>
        <extensionElements>
          <flowable:field name="requestMethod">
            <flowable:string><![CDATA[POST]]></flowable:string>
          </flowable:field>
          <flowable:field name="requestUrl">
            <flowable:expression><![CDATA[\${env.creditBureauBaseUrl}/v2/commercial/reports]]></flowable:expression>
          </flowable:field>
          <flowable:field name="requestHeaders">
            <flowable:string><![CDATA[Content-Type: application/json
Authorization: Bearer \${creditApiToken}
X-Idempotency-Key: \${applicationId}]]></flowable:string>
          </flowable:field>
          <flowable:field name="requestBody">
            <flowable:expression><![CDATA[{"taxId": "\${applicantTaxId}", "requestedAmount": \${loanAmount}, "currency": "USD"}]]></flowable:expression>
          </flowable:field>
          <flowable:field name="responseVariableName">
            <flowable:string><![CDATA[bureauPayload]]></flowable:string>
          </flowable:field>
          <flowable:field name="saveResponseParameters">
            <flowable:string><![CDATA[true]]></flowable:string>
          </flowable:field>
        </extensionElements>
      </serviceTask>

      <scriptTask id="taskComputeRiskScore" name="Compute Composite Risk Score" scriptFormat="groovy" flowable:resultVariable="compositeRiskTier" flowable:autoStoreVariables="true">
        <documentation>Evaluates debt-service coverage ratio (DSCR), bureau FICO, and requested exposure to compute riskScore and compositeRiskTier.</documentation>
        <script><![CDATA[import groovy.json.JsonSlurper

def json = new JsonSlurper().parseText(execution.getVariable("bureauPayload") ?: '{"fico": 715, "delinquencies": 0}')
def fico = json.fico as Integer
def amount = (execution.getVariable("loanAmount") ?: 125000) as BigDecimal
def dscr = (execution.getVariable("dscr") ?: 1.42) as BigDecimal

def baseScore = (fico - 500) * 0.45 + (dscr * 110)
if (amount > 250000) {
    baseScore -= 28.5
}

def tier = "MANUAL_REVIEW"
if (baseScore >= 210 && fico >= 720 && amount <= 150000) {
    tier = "AUTO_APPROVE"
} else if (baseScore < 130 || fico < 580) {
    tier = "AUTO_DECLINE"
}

execution.setVariable("computedRiskScore", Math.round(baseScore * 10) / 10.0)
execution.setVariable("underwritingTimestamp", new Date().format("yyyy-MM-dd'T'HH:mm:ss'Z'"))
return tier]]></script>
      </scriptTask>

      <endEvent id="subEndRisk" name="Risk Evaluated" />

      <sequenceFlow id="flowSubStartToBureau" sourceRef="subStartRisk" targetRef="taskFetchCreditBureau" />
      <sequenceFlow id="flowBureauToScore" sourceRef="taskFetchCreditBureau" targetRef="taskComputeRiskScore" />
      <sequenceFlow id="flowScoreToSubEnd" sourceRef="taskComputeRiskScore" targetRef="subEndRisk" />
    </subProcess>

    <exclusiveGateway id="gwRiskRouting" name="Risk Tier Decision" default="flowToManualReview">
      <documentation>Routes application based on compositeRiskTier output from Groovy scoring script.</documentation>
    </exclusiveGateway>

    <userTask id="taskSeniorUnderwriterReview" name="Senior Underwriter Review"
              flowable:assignee="\${leadUnderwriterId}"
              flowable:candidateGroups="senior-underwriters,credit-committee"
              flowable:formKey="underwriter-decision-workspace"
              flowable:dueDate="PT4H"
              flowable:priority="85">
      <documentation>Manual credit committee inspection for mid-to-high exposure loans or borderline DSCR metrics.</documentation>
      <extensionElements>
        <flowable:formProperty id="decision" name="Underwriter Decision" type="enum" required="true" readable="true" writable="true" />
        <flowable:formProperty id="approvedFacilityLimit" name="Approved Facility Limit (USD)" type="long" required="true" variable="approvedAmount" />
        <flowable:formProperty id="covenantNotes" name="Risk Covenants &amp; Conditions" type="string" required="false" />
        <flowable:taskListener event="create" delegateExpression="\${underwriterSlackNotifier}">
          <flowable:field name="channel">
            <flowable:string><![CDATA[#credit-desk-escalations]]></flowable:string>
          </flowable:field>
        </flowable:taskListener>
      </extensionElements>
    </userTask>

    <boundaryEvent id="timerUnderwriterSla" name="4h SLA Breach" attachedToRef="taskSeniorUnderwriterReview" cancelActivity="false">
      <documentation>Non-interrupting SLA reminder timer triggered if manual review exceeds 4 hours.</documentation>
      <timerEventDefinition>
        <timeDuration>PT4H</timeDuration>
      </timerEventDefinition>
    </boundaryEvent>

    <serviceTask id="taskEscalateToDirector" name="Notify Credit Director"
                 flowable:expression="\${escalationService.notifyCreditDirector(execution.processInstanceId, loanAmount)}"
                 flowable:resultVariableName="escalationTicketId">
      <documentation>Sends high-priority PagerDuty/Slack escalation when 4-hour underwriting SLA is breached.</documentation>
    </serviceTask>

    <endEvent id="endSlaEscalation" name="Escalation Logged" />

    <exclusiveGateway id="gwUnderwriterDecision" name="Approved by Underwriter?" default="flowManualDecline" />

    <serviceTask id="taskDisburseLoan" name="Execute Core Banking Disbursement"
                 flowable:class="com.flowable.fintech.delegates.CoreBankingDisbursementDelegate"
                 flowable:async="true"
                 flowable:exclusive="true">
      <documentation>Idempotent Java delegate that books loan facility in core ledger and initiates ACH/Fedwire transfer.</documentation>
      <extensionElements>
        <flowable:field name="ledgerAccountPrefix">
          <flowable:string><![CDATA[GL-COMM-4400]]></flowable:string>
        </flowable:field>
        <flowable:field name="settlementRail">
          <flowable:expression><![CDATA[\${loanAmount > 100000 ? 'FEDWIRE' : 'SAME_DAY_ACH'}]]></flowable:expression>
        </flowable:field>
        <flowable:executionListener event="end" expression="\${auditService.recordDisbursement(execution.processInstanceId, approvedAmount)}" />
      </extensionElements>
    </serviceTask>

    <serviceTask id="taskSendRejectionNotice" name="Generate Adverse Action Notice"
                 flowable:delegateExpression="\${adverseActionDocumentDelegate}">
      <documentation>Generates ECOA-compliant adverse action PDF notice with specific bureau reason codes.</documentation>
    </serviceTask>

    <endEvent id="endLoanDisbursed" name="Loan Disbursed" />
    <endEvent id="endLoanDeclined" name="Application Declined" />

    <!-- Text Annotations (Notes) -->
    <textAnnotation id="noteBureauRetry">
      <text>Async Exclusive Job: Retries 3x (R3/PT30S) on HTTP 502/503 from Experian gateway.</text>
    </textAnnotation>
    <association id="assocNote1" sourceRef="noteBureauRetry" targetRef="taskFetchCreditBureau" />

    <textAnnotation id="noteGroovyFormula">
      <text>Groovy Risk Engine: Auto-approves when Score >= 210, FICO >= 720, and Exposure &lt;= $150k.</text>
    </textAnnotation>
    <association id="assocNote2" sourceRef="noteGroovyFormula" targetRef="taskComputeRiskScore" />

    <textAnnotation id="noteSlaPolicy">
      <text>Non-interrupting timer (PT4H): Escalates to Credit Director without cancelling active review.</text>
    </textAnnotation>
    <association id="assocNote3" sourceRef="noteSlaPolicy" targetRef="timerUnderwriterSla" />

    <!-- Sequence Flows -->
    <sequenceFlow id="flowStartToBureau" sourceRef="startLoanApp" targetRef="subCreditRiskEngine" />
    <sequenceFlow id="flowScoreToGateway" sourceRef="subCreditRiskEngine" targetRef="gwRiskRouting" />

    <sequenceFlow id="flowAutoApprove" name="Auto-Approve" sourceRef="gwRiskRouting" targetRef="taskDisburseLoan">
      <conditionExpression xsi:type="tFormalExpression"><![CDATA[\${compositeRiskTier == 'AUTO_APPROVE'}]]></conditionExpression>
    </sequenceFlow>

    <sequenceFlow id="flowToManualReview" name="Manual Review" sourceRef="gwRiskRouting" targetRef="taskSeniorUnderwriterReview" />

    <sequenceFlow id="flowAutoDecline" name="Auto-Decline" sourceRef="gwRiskRouting" targetRef="taskSendRejectionNotice">
      <conditionExpression xsi:type="tFormalExpression"><![CDATA[\${compositeRiskTier == 'AUTO_DECLINE'}]]></conditionExpression>
    </sequenceFlow>

    <sequenceFlow id="flowReviewToDecisionGw" sourceRef="taskSeniorUnderwriterReview" targetRef="gwUnderwriterDecision" />

    <sequenceFlow id="flowManualApprove" name="Approved" sourceRef="gwUnderwriterDecision" targetRef="taskDisburseLoan">
      <conditionExpression xsi:type="tFormalExpression"><![CDATA[\${decision == 'APPROVED'}]]></conditionExpression>
    </sequenceFlow>

    <sequenceFlow id="flowManualDecline" name="Rejected" sourceRef="gwUnderwriterDecision" targetRef="taskSendRejectionNotice" />

    <sequenceFlow id="flowTimerToEscalate" sourceRef="timerUnderwriterSla" targetRef="taskEscalateToDirector" />
    <sequenceFlow id="flowEscalateToEnd" sourceRef="taskEscalateToDirector" targetRef="endSlaEscalation" />

    <sequenceFlow id="flowDisburseToEnd" sourceRef="taskDisburseLoan" targetRef="endLoanDisbursed" />
    <sequenceFlow id="flowRejectToEnd" sourceRef="taskSendRejectionNotice" targetRef="endLoanDeclined" />
  </process>

  <bpmndi:BPMNDiagram id="BPMNDiagram_commercialLoanUnderwriting">
    <bpmndi:BPMNPlane id="BPMNPlane_commercialLoanUnderwriting" bpmnElement="commercialLoanUnderwriting">
      <bpmndi:BPMNShape id="shape_startLoanApp" bpmnElement="startLoanApp">
        <omgdc:Bounds x="40" y="262" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_subCreditRiskEngine" bpmnElement="subCreditRiskEngine" isExpanded="true">
        <omgdc:Bounds x="120" y="190" width="505" height="175" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_subStartRisk" bpmnElement="subStartRisk">
        <omgdc:Bounds x="142" y="262" width="32" height="32" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskFetchCreditBureau" bpmnElement="taskFetchCreditBureau">
        <omgdc:Bounds x="208" y="236" width="155" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskComputeRiskScore" bpmnElement="taskComputeRiskScore">
        <omgdc:Bounds x="398" y="236" width="155" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_subEndRisk" bpmnElement="subEndRisk">
        <omgdc:Bounds x="578" y="262" width="32" height="32" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_gwRiskRouting" bpmnElement="gwRiskRouting" isMarkerVisible="true">
        <omgdc:Bounds x="670" y="255" width="50" height="50" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskSeniorUnderwriterReview" bpmnElement="taskSeniorUnderwriterReview">
        <omgdc:Bounds x="780" y="236" width="175" height="88" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_timerUnderwriterSla" bpmnElement="timerUnderwriterSla">
        <omgdc:Bounds x="895" y="306" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskEscalateToDirector" bpmnElement="taskEscalateToDirector">
        <omgdc:Bounds x="980" y="370" width="160" height="76" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_endSlaEscalation" bpmnElement="endSlaEscalation">
        <omgdc:Bounds x="1195" y="390" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_gwUnderwriterDecision" bpmnElement="gwUnderwriterDecision" isMarkerVisible="true">
        <omgdc:Bounds x="1035" y="255" width="50" height="50" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskDisburseLoan" bpmnElement="taskDisburseLoan">
        <omgdc:Bounds x="1165" y="100" width="180" height="88" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskSendRejectionNotice" bpmnElement="taskSendRejectionNotice">
        <omgdc:Bounds x="1165" y="490" width="180" height="84" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_endLoanDisbursed" bpmnElement="endLoanDisbursed">
        <omgdc:Bounds x="1415" y="126" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_endLoanDeclined" bpmnElement="endLoanDeclined">
        <omgdc:Bounds x="1415" y="514" width="36" height="36" />
      </bpmndi:BPMNShape>

      <!-- Notes Shapes -->
      <bpmndi:BPMNShape id="shape_noteBureauRetry" bpmnElement="noteBureauRetry">
        <omgdc:Bounds x="165" y="85" width="205" height="68" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_noteGroovyFormula" bpmnElement="noteGroovyFormula">
        <omgdc:Bounds x="405" y="85" width="215" height="68" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_noteSlaPolicy" bpmnElement="noteSlaPolicy">
        <omgdc:Bounds x="735" y="405" width="205" height="68" />
      </bpmndi:BPMNShape>

      <!-- Sequence Flow Edges -->
      <bpmndi:BPMNEdge id="edge_flowStartToBureau" bpmnElement="flowStartToBureau">
        <omgdi:waypoint x="76" y="280" />
        <omgdi:waypoint x="120" y="280" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowSubStartToBureau" bpmnElement="flowSubStartToBureau">
        <omgdi:waypoint x="174" y="278" />
        <omgdi:waypoint x="208" y="278" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowBureauToScore" bpmnElement="flowBureauToScore">
        <omgdi:waypoint x="363" y="278" />
        <omgdi:waypoint x="398" y="278" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowScoreToSubEnd" bpmnElement="flowScoreToSubEnd">
        <omgdi:waypoint x="553" y="278" />
        <omgdi:waypoint x="578" y="278" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowScoreToGateway" bpmnElement="flowScoreToGateway">
        <omgdi:waypoint x="625" y="280" />
        <omgdi:waypoint x="670" y="280" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowAutoApprove" bpmnElement="flowAutoApprove">
        <omgdi:waypoint x="695" y="255" />
        <omgdi:waypoint x="695" y="144" />
        <omgdi:waypoint x="1165" y="144" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowToManualReview" bpmnElement="flowToManualReview">
        <omgdi:waypoint x="720" y="280" />
        <omgdi:waypoint x="780" y="280" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowAutoDecline" bpmnElement="flowAutoDecline">
        <omgdi:waypoint x="695" y="305" />
        <omgdi:waypoint x="695" y="532" />
        <omgdi:waypoint x="1165" y="532" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowReviewToDecisionGw" bpmnElement="flowReviewToDecisionGw">
        <omgdi:waypoint x="955" y="280" />
        <omgdi:waypoint x="1035" y="280" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowManualApprove" bpmnElement="flowManualApprove">
        <omgdi:waypoint x="1060" y="255" />
        <omgdi:waypoint x="1060" y="144" />
        <omgdi:waypoint x="1165" y="144" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowManualDecline" bpmnElement="flowManualDecline">
        <omgdi:waypoint x="1060" y="305" />
        <omgdi:waypoint x="1060" y="532" />
        <omgdi:waypoint x="1165" y="532" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowTimerToEscalate" bpmnElement="flowTimerToEscalate">
        <omgdi:waypoint x="913" y="342" />
        <omgdi:waypoint x="913" y="408" />
        <omgdi:waypoint x="980" y="408" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowEscalateToEnd" bpmnElement="flowEscalateToEnd">
        <omgdi:waypoint x="1140" y="408" />
        <omgdi:waypoint x="1195" y="408" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowDisburseToEnd" bpmnElement="flowDisburseToEnd">
        <omgdi:waypoint x="1345" y="144" />
        <omgdi:waypoint x="1415" y="144" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowRejectToEnd" bpmnElement="flowRejectToEnd">
        <omgdi:waypoint x="1345" y="532" />
        <omgdi:waypoint x="1415" y="532" />
      </bpmndi:BPMNEdge>

      <!-- Associations -->
      <bpmndi:BPMNEdge id="edge_assocNote1" bpmnElement="assocNote1">
        <omgdi:waypoint x="267" y="163" />
        <omgdi:waypoint x="264" y="236" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_assocNote2" bpmnElement="assocNote2">
        <omgdi:waypoint x="512" y="163" />
        <omgdi:waypoint x="502" y="236" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_assocNote3" bpmnElement="assocNote3">
        <omgdi:waypoint x="855" y="405" />
        <omgdi:waypoint x="905" y="340" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</definitions>`,
  },
  {
    id: 'order-fulfillment-saga',
    title: 'E-Commerce Order Fulfillment & Payment Saga',
    domain: 'Commerce · Distributed Saga',
    description:
      'Parallel fulfillment orchestration splitting into Inventory Reservation and Stripe Payment Capture, with Boundary Error Event triggering automated stock rollback script upon payment failure.',
    highlights: [
      'Parallel Gateway Fork/Join',
      'Boundary Error Handler',
      'JavaScript Rollback Script',
      'Spring Delegate Expressions',
    ],
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
             xmlns:flowable="http://flowable.org/bpmn"
             xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
             xmlns:omgdc="http://www.omg.org/spec/DD/20100524/DC"
             xmlns:omgdi="http://www.omg.org/spec/DD/20100524/DI"
             targetNamespace="http://flowable.org/processdef/order-saga">

  <process id="orderFulfillmentSaga" name="E-Commerce Order Fulfillment &amp; Payment Saga" isExecutable="true" flowable:versionTag="v2.1.4">
    <documentation>Distributed order saga coordinating warehouse stock lock, Stripe payment intent capture, error compensation, and carrier label dispatch.</documentation>

    <startEvent id="startOrder" name="Order Placed" flowable:formKey="order-checkout-payload" />

    <parallelGateway id="gwForkFulfillment" name="Fork Parallel Checks" />

    <serviceTask id="taskReserveStock" name="Reserve Warehouse Inventory"
                 flowable:delegateExpression="\${inventoryReservationDelegate}"
                 flowable:async="true">
      <documentation>Atomically decrements available SKU count in Redis/Postgres inventory ledger with 15-minute TTL lock.</documentation>
      <extensionElements>
        <flowable:field name="reservationTtlSeconds">
          <flowable:string><![CDATA[900]]></flowable:string>
        </flowable:field>
        <flowable:field name="warehouseZone">
          <flowable:expression><![CDATA[\${shippingAddress.region}]]></flowable:expression>
        </flowable:field>
      </extensionElements>
    </serviceTask>

    <serviceTask id="taskChargePayment" name="Capture Stripe PaymentIntent"
                 flowable:class="com.flowable.commerce.payment.StripeCaptureService"
                 flowable:resultVariableName="stripeChargeReceipt">
      <documentation>Captures authorized Stripe PaymentIntent. Throws BPMN Error PAYMENT_DECLINED on card failure or 3DS timeout.</documentation>
      <extensionElements>
        <flowable:field name="idempotencyHeader">
          <flowable:expression><![CDATA[order-\${orderId}-capture]]></flowable:expression>
        </flowable:field>
      </extensionElements>
    </serviceTask>

    <boundaryEvent id="errPaymentFailed" name="Payment Declined" attachedToRef="taskChargePayment" cancelActivity="true">
      <errorEventDefinition errorRef="PAYMENT_DECLINED" flowable:errorVariableName="paymentErrorCode" />
    </boundaryEvent>

    <scriptTask id="taskCompensateInventory" name="Release Reserved Inventory Lock" scriptFormat="javascript" flowable:autoStoreVariables="true">
      <documentation>Compensating action executed when payment fails: releases soft inventory lock and marks order status as PAYMENT_FAILED.</documentation>
      <script><![CDATA[var orderId = execution.getVariable("orderId");
var errCode = execution.getVariable("paymentErrorCode") || "CARD_DECLINED";
var skuList = execution.getVariable("reservedSkus") || [];

var rollbackPayload = {
  orderId: orderId,
  reason: errCode,
  releasedAt: new Date().toISOString(),
  restoredSkuCount: skuList.length
};

execution.setVariable("sagaCompensationLog", JSON.stringify(rollbackPayload));
execution.setVariable("orderState", "CANCELLED_PAYMENT_ERROR");]]></script>
    </scriptTask>

    <endEvent id="endPaymentAborted" name="Order Cancelled (Compensated)" />

    <parallelGateway id="gwJoinFulfillment" name="Join Stock &amp; Payment" />

    <userTask id="taskWarehousePickPack" name="Warehouse Pick &amp; Pack Verification"
              flowable:candidateGroups="warehouse-associates,fulfillment-ops"
              flowable:formKey="wms-pick-pack-scanner"
              flowable:dueDate="PT2H">
      <documentation>Handheld barcode scan verification at fulfillment center before sealing parcel and printing carrier manifest.</documentation>
    </userTask>

    <serviceTask id="taskDispatchShipment" name="Generate Carrier Label &amp; Webhook"
                 flowable:expression="\${shippingCarrierClient.bookParcel(orderId, parcelWeightKg, shippingTier)}"
                 flowable:resultVariableName="trackingNumber">
      <documentation>Books shipment with FedEx/DHL API and publishes OrderShipped domain event to Kafka.</documentation>
    </serviceTask>

    <endEvent id="endOrderShipped" name="Order Shipped" />

    <!-- Notes -->
    <textAnnotation id="noteSagaPattern">
      <text>Saga Compensation: Boundary Error catches PAYMENT_DECLINED and runs JS stock release script.</text>
    </textAnnotation>
    <association id="assocSaga1" sourceRef="noteSagaPattern" targetRef="taskCompensateInventory" />

    <textAnnotation id="noteParallelSync">
      <text>Parallel AND Join waits for both inventory lock token and Stripe capture receipt before WMS pick.</text>
    </textAnnotation>
    <association id="assocSaga2" sourceRef="noteParallelSync" targetRef="gwJoinFulfillment" />

    <!-- Flows -->
    <sequenceFlow id="flowOrderToFork" sourceRef="startOrder" targetRef="gwForkFulfillment" />
    <sequenceFlow id="flowForkToStock" sourceRef="gwForkFulfillment" targetRef="taskReserveStock" />
    <sequenceFlow id="flowForkToPayment" sourceRef="gwForkFulfillment" targetRef="taskChargePayment" />
    <sequenceFlow id="flowStockToJoin" sourceRef="taskReserveStock" targetRef="gwJoinFulfillment" />
    <sequenceFlow id="flowPaymentToJoin" sourceRef="taskChargePayment" targetRef="gwJoinFulfillment" />
    <sequenceFlow id="flowErrorToCompensate" sourceRef="errPaymentFailed" targetRef="taskCompensateInventory" />
    <sequenceFlow id="flowCompensateToEnd" sourceRef="taskCompensateInventory" targetRef="endPaymentAborted" />
    <sequenceFlow id="flowJoinToPickPack" sourceRef="gwJoinFulfillment" targetRef="taskWarehousePickPack" />
    <sequenceFlow id="flowPickPackToDispatch" sourceRef="taskWarehousePickPack" targetRef="taskDispatchShipment" />
    <sequenceFlow id="flowDispatchToEnd" sourceRef="taskDispatchShipment" targetRef="endOrderShipped" />
  </process>

  <bpmndi:BPMNDiagram id="BPMNDiagram_orderFulfillmentSaga">
    <bpmndi:BPMNPlane id="BPMNPlane_orderFulfillmentSaga" bpmnElement="orderFulfillmentSaga">
      <bpmndi:BPMNShape id="shape_startOrder" bpmnElement="startOrder">
        <omgdc:Bounds x="80" y="242" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_gwForkFulfillment" bpmnElement="gwForkFulfillment">
        <omgdc:Bounds x="180" y="235" width="50" height="50" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskReserveStock" bpmnElement="taskReserveStock">
        <omgdc:Bounds x="310" y="105" width="180" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskChargePayment" bpmnElement="taskChargePayment">
        <omgdc:Bounds x="310" y="315" width="180" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_errPaymentFailed" bpmnElement="errPaymentFailed">
        <omgdc:Bounds x="415" y="383" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskCompensateInventory" bpmnElement="taskCompensateInventory">
        <omgdc:Bounds x="525" y="455" width="185" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_endPaymentAborted" bpmnElement="endPaymentAborted">
        <omgdc:Bounds x="780" y="480" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_gwJoinFulfillment" bpmnElement="gwJoinFulfillment">
        <omgdc:Bounds x="580" y="235" width="50" height="50" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskWarehousePickPack" bpmnElement="taskWarehousePickPack">
        <omgdc:Bounds x="705" y="217" width="175" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskDispatchShipment" bpmnElement="taskDispatchShipment">
        <omgdc:Bounds x="955" y="217" width="180" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_endOrderShipped" bpmnElement="endOrderShipped">
        <omgdc:Bounds x="1205" y="242" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_noteSagaPattern" bpmnElement="noteSagaPattern">
        <omgdc:Bounds x="260" y="470" width="210" height="66" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_noteParallelSync" bpmnElement="noteParallelSync">
        <omgdc:Bounds x="545" y="95" width="205" height="66" />
      </bpmndi:BPMNShape>

      <bpmndi:BPMNEdge id="edge_flowOrderToFork" bpmnElement="flowOrderToFork">
        <omgdi:waypoint x="116" y="260" />
        <omgdi:waypoint x="180" y="260" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowForkToStock" bpmnElement="flowForkToStock">
        <omgdi:waypoint x="205" y="235" />
        <omgdi:waypoint x="205" y="148" />
        <omgdi:waypoint x="310" y="148" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowForkToPayment" bpmnElement="flowForkToPayment">
        <omgdi:waypoint x="205" y="285" />
        <omgdi:waypoint x="205" y="358" />
        <omgdi:waypoint x="310" y="358" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowStockToJoin" bpmnElement="flowStockToJoin">
        <omgdi:waypoint x="490" y="148" />
        <omgdi:waypoint x="605" y="148" />
        <omgdi:waypoint x="605" y="235" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowPaymentToJoin" bpmnElement="flowPaymentToJoin">
        <omgdi:waypoint x="490" y="358" />
        <omgdi:waypoint x="605" y="358" />
        <omgdi:waypoint x="605" y="285" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowErrorToCompensate" bpmnElement="flowErrorToCompensate">
        <omgdi:waypoint x="433" y="419" />
        <omgdi:waypoint x="433" y="498" />
        <omgdi:waypoint x="525" y="498" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowCompensateToEnd" bpmnElement="flowCompensateToEnd">
        <omgdi:waypoint x="710" y="498" />
        <omgdi:waypoint x="780" y="498" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowJoinToPickPack" bpmnElement="flowJoinToPickPack">
        <omgdi:waypoint x="630" y="260" />
        <omgdi:waypoint x="705" y="260" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowPickPackToDispatch" bpmnElement="flowPickPackToDispatch">
        <omgdi:waypoint x="880" y="260" />
        <omgdi:waypoint x="955" y="260" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowDispatchToEnd" bpmnElement="flowDispatchToEnd">
        <omgdi:waypoint x="1135" y="260" />
        <omgdi:waypoint x="1205" y="260" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_assocSaga1" bpmnElement="assocSaga1">
        <omgdi:waypoint x="470" y="500" />
        <omgdi:waypoint x="525" y="500" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_assocSaga2" bpmnElement="assocSaga2">
        <omgdi:waypoint x="625" y="161" />
        <omgdi:waypoint x="605" y="235" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</definitions>`,
  },
  {
    id: 'cloud-infra-provisioning',
    title: 'Cloud Infrastructure Provisioning & FinOps Gate',
    domain: 'DevSecOps · Platform Engineering',
    description:
      'Automated Terraform plan synthesis, DMN FinOps monthly budget evaluation, CallActivity IAM sub-workflow invocation, and production cluster deployment.',
    highlights: [
      'DMN Business Rule Task',
      'CallActivity Subprocess',
      'Python Plan Validator',
      'FinOps Approval Gate',
    ],
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
             xmlns:flowable="http://flowable.org/bpmn"
             xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
             xmlns:omgdc="http://www.omg.org/spec/DD/20100524/DC"
             xmlns:omgdi="http://www.omg.org/spec/DD/20100524/DI"
             targetNamespace="http://flowable.org/processdef/cloud-provisioning">

  <process id="cloudInfraProvisioning" name="Cloud Infrastructure Provisioning &amp; FinOps Gate" isExecutable="true" flowable:versionTag="v4.0.2">
    <documentation>Self-service platform engineering workflow that validates Terraform plans, evaluates FinOps monthly cloud spend rules via DMN, provisions least-privilege IAM roles, and executes Terraform apply.</documentation>

    <startEvent id="startTfRequest" name="Workspace PR Merged" />

    <scriptTask id="taskValidateTfPlan" name="Parse Terraform Plan &amp; Blast Radius" scriptFormat="python" flowable:resultVariable="blastRadiusScore">
      <documentation>Inspects Terraform JSON plan output for destructive resource replacements and computes monthly cost delta.</documentation>
      <script><![CDATA[import json

plan_raw = execution.getVariable("tfPlanJson") or '{"deletions": 0, "additions": 6, "monthlyDeltaUsd": 1420}'
plan = json.loads(plan_raw)

deletions = int(plan.get("deletions", 0))
monthly_delta = float(plan.get("monthlyDeltaUsd", 0.0))

blast_score = (deletions * 35) + (monthly_delta / 50.0)
execution.setVariable("estimatedMonthlyCostUsd", monthly_delta)
execution.setVariable("hasDestructiveChanges", deletions > 0)
execution.setVariable("blastRadiusScore", round(blast_score, 1))]]></script>
    </scriptTask>

    <businessRuleTask id="taskFinOpsDmn" name="Evaluate FinOps Budget Policy"
                      flowable:type="dmn"
                      flowable:resultVariable="finopsPolicyResult">
      <documentation>Executes DMN decision table finops-cloud-budget-gate to determine if VP Engineering sign-off is required.</documentation>
      <extensionElements>
        <flowable:field name="decisionTableReferenceKey">
          <flowable:string><![CDATA[dmn_finops_cloud_budget_gate_v2]]></flowable:string>
        </flowable:field>
        <flowable:field name="fallbackToDefaultTenant">
          <flowable:string><![CDATA[true]]></flowable:string>
        </flowable:field>
      </extensionElements>
    </businessRuleTask>

    <exclusiveGateway id="gwBudgetCheck" name="Requires FinOps Approval?" default="flowSkipApproval" />

    <userTask id="taskFinOpsApproval" name="VP Platform &amp; FinOps Sign-Off"
              flowable:candidateGroups="finops-approvers,vp-engineering"
              flowable:formKey="finops-cost-review-form"
              flowable:dueDate="P1D">
      <documentation>Requires manual budget approval when monthly cloud delta exceeds $1,000 or destructive stateful replacements are detected.</documentation>
    </userTask>

    <callActivity id="callIamProvisioning" name="Provision Ephemeral IAM Roles"
                  calledElement="iamLeastPrivilegeSubProcess"
                  flowable:inheritVariables="false">
      <documentation>Invokes shared security subprocess to mint short-lived AWS STS / GCP Workload Identity credentials.</documentation>
      <extensionElements>
        <flowable:in source="targetCloudAccount" target="accountId" />
        <flowable:in sourceExpression="\${execution.processInstanceId}" target="correlationId" />
        <flowable:out source="mintedRoleArn" target="terraformExecutionRoleArn" />
      </extensionElements>
    </callActivity>

    <serviceTask id="taskTerraformApply" name="Execute Terraform Apply Runner"
                 flowable:type="external-worker"
                 flowable:exclusive="true">
      <documentation>Dispatches job to Kubernetes External Worker topic terraform-apply-runner with minted IAM role ARN.</documentation>
      <extensionElements>
        <flowable:field name="topic">
          <flowable:string><![CDATA[k8s-terraform-apply-runner]]></flowable:string>
        </flowable:field>
        <flowable:field name="lockDuration">
          <flowable:string><![CDATA[PT15M]]></flowable:string>
        </flowable:field>
      </extensionElements>
    </serviceTask>

    <endEvent id="endInfraReady" name="Infrastructure Active" />

    <!-- Notes -->
    <textAnnotation id="noteDmnTable">
      <text>DMN Decision Table: Flags plans with monthlyDeltaUsd &gt; $1,000 or destructive RDS/EKS replacements.</text>
    </textAnnotation>
    <association id="assocInfra1" sourceRef="noteDmnTable" targetRef="taskFinOpsDmn" />

    <textAnnotation id="noteCallActivity">
      <text>Reusable CallActivity: Maps targetCloudAccount -&gt; accountId and outputs mintedRoleArn.</text>
    </textAnnotation>
    <association id="assocInfra2" sourceRef="noteCallActivity" targetRef="callIamProvisioning" />

    <!-- Sequence Flows -->
    <sequenceFlow id="flowStartToPlan" sourceRef="startTfRequest" targetRef="taskValidateTfPlan" />
    <sequenceFlow id="flowPlanToDmn" sourceRef="taskValidateTfPlan" targetRef="taskFinOpsDmn" />
    <sequenceFlow id="flowDmnToGw" sourceRef="taskFinOpsDmn" targetRef="gwBudgetCheck" />

    <sequenceFlow id="flowNeedsApproval" name="Delta &gt; $1k / High Risk" sourceRef="gwBudgetCheck" targetRef="taskFinOpsApproval">
      <conditionExpression xsi:type="tFormalExpression"><![CDATA[\${estimatedMonthlyCostUsd > 1000 || hasDestructiveChanges == true}]]></conditionExpression>
    </sequenceFlow>

    <sequenceFlow id="flowSkipApproval" name="Within Budget Quota" sourceRef="gwBudgetCheck" targetRef="callIamProvisioning" />
    <sequenceFlow id="flowApprovalToIam" sourceRef="taskFinOpsApproval" targetRef="callIamProvisioning" />
    <sequenceFlow id="flowIamToApply" sourceRef="callIamProvisioning" targetRef="taskTerraformApply" />
    <sequenceFlow id="flowApplyToEnd" sourceRef="taskTerraformApply" targetRef="endInfraReady" />
  </process>

  <bpmndi:BPMNDiagram id="BPMNDiagram_cloudInfraProvisioning">
    <bpmndi:BPMNPlane id="BPMNPlane_cloudInfraProvisioning" bpmnElement="cloudInfraProvisioning">
      <bpmndi:BPMNShape id="shape_startTfRequest" bpmnElement="startTfRequest">
        <omgdc:Bounds x="75" y="252" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskValidateTfPlan" bpmnElement="taskValidateTfPlan">
        <omgdc:Bounds x="170" y="226" width="180" height="88" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskFinOpsDmn" bpmnElement="taskFinOpsDmn">
        <omgdc:Bounds x="410" y="226" width="175" height="88" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_gwBudgetCheck" bpmnElement="gwBudgetCheck" isMarkerVisible="true">
        <omgdc:Bounds x="650" y="245" width="50" height="50" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskFinOpsApproval" bpmnElement="taskFinOpsApproval">
        <omgdc:Bounds x="755" y="95" width="180" height="86" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_callIamProvisioning" bpmnElement="callIamProvisioning">
        <omgdc:Bounds x="985" y="226" width="180" height="88" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_taskTerraformApply" bpmnElement="taskTerraformApply">
        <omgdc:Bounds x="1230" y="226" width="180" height="88" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_endInfraReady" bpmnElement="endInfraReady">
        <omgdc:Bounds x="1475" y="252" width="36" height="36" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_noteDmnTable" bpmnElement="noteDmnTable">
        <omgdc:Bounds x="395" y="95" width="210" height="68" />
      </bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="shape_noteCallActivity" bpmnElement="noteCallActivity">
        <omgdc:Bounds x="975" y="380" width="210" height="66" />
      </bpmndi:BPMNShape>

      <bpmndi:BPMNEdge id="edge_flowStartToPlan" bpmnElement="flowStartToPlan">
        <omgdi:waypoint x="111" y="270" />
        <omgdi:waypoint x="170" y="270" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowPlanToDmn" bpmnElement="flowPlanToDmn">
        <omgdi:waypoint x="350" y="270" />
        <omgdi:waypoint x="410" y="270" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowDmnToGw" bpmnElement="flowDmnToGw">
        <omgdi:waypoint x="585" y="270" />
        <omgdi:waypoint x="650" y="270" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowNeedsApproval" bpmnElement="flowNeedsApproval">
        <omgdi:waypoint x="675" y="245" />
        <omgdi:waypoint x="675" y="138" />
        <omgdi:waypoint x="755" y="138" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowSkipApproval" bpmnElement="flowSkipApproval">
        <omgdi:waypoint x="700" y="270" />
        <omgdi:waypoint x="985" y="270" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowApprovalToIam" bpmnElement="flowApprovalToIam">
        <omgdi:waypoint x="935" y="138" />
        <omgdi:waypoint x="1075" y="138" />
        <omgdi:waypoint x="1075" y="226" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowIamToApply" bpmnElement="flowIamToApply">
        <omgdi:waypoint x="1165" y="270" />
        <omgdi:waypoint x="1230" y="270" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_flowApplyToEnd" bpmnElement="flowApplyToEnd">
        <omgdi:waypoint x="1410" y="270" />
        <omgdi:waypoint x="1475" y="270" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_assocInfra1" bpmnElement="assocInfra1">
        <omgdi:waypoint x="498" y="163" />
        <omgdi:waypoint x="498" y="226" />
      </bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="edge_assocInfra2" bpmnElement="assocInfra2">
        <omgdi:waypoint x="1075" y="380" />
        <omgdi:waypoint x="1075" y="314" />
      </bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</definitions>`,
  },
];
