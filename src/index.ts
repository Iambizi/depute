/**
 * AX Components — Library Entry Point
 *
 * @packageDocumentation
 */

// Styles (design tokens + animations)
import './styles/index.css';

// Shared types
export type {
  AgentStatus,
  ApprovalStatus,
  ConfidenceLevel,
  PlanStepStatus,
  RunState,
  PlanStep,
  ToolCall,
  Artifact,
} from './types/common';

export { getConfidenceLevel } from './types/common';

export type {
  ApprovalHandoff,
  HandoffContext,
  PresentedAmount,
  PresentedLineItem,
  PresentedPayload,
  PresentedPayee,
  PresentedProvenance,
  PresentedScope,
  ProvenanceTrust,
} from './types/core';

export type {
  ApprovalReceipt,
  ReceiptAppSigner,
  ReceiptDecision,
  DeclaredLimit,
  LimitCoverage,
  LimitEnforcement,
  ReceiptActor,
  CredentialMode,
  TermsShown,
  PaymentFollowUp,
  PaymentFollowUpState,
  StopOutcomeItem,
  StopReport,
  RevokeMethod,
  RevokeNotice,
  RevokeRecord,
  RevokeState,
  ApprovalRequirement,
  RequirementStatus,
  ReceiptPasskeySigner,
  ReceiptKind,
  AutonomyMode,
  MandateCriteria,
  MandateRecord,
  AuthorizedBy,
  DecidedBy,
  DecidedBySource,
  OversightAgency,
  OversightConsequence,
  OversightLevel,
  OversightProfile,
  CounterpartyPolicy,
  CounterpartyStance,
  ApprovalUseReason,
  BindingDisplay,
  ReceiptVerification,
} from './utils/receipt';
export {
  buildMandateReceipt,
  buildDecisionReceipt,
  buildPaymentFollowUp,
  buildRevokeNotice,
  buildRevokeReceipt,
  buildReceipt,
  buildSignedDecisionReceipt,
  actorWarning,
  requirementsNeedCheck,
  DEFAULT_APPROVAL_EXPIRY_MS,
  approvalDeadline,
  approvalUsable,
  describeOversight,
  counterpartyBannerCopy,
  bindingStatusText,
  executionMatches,
  coverageDeclaration,
  limitDeclaration,
  receiptCheckLabel,
  verify,
} from './utils/receipt';
export {
  createEd25519AppSigner,
  createPasskeySigner,
  createReceiptVerifier,
  generateEd25519KeyPair,
} from './utils/receiptSign';
export type {
  ApprovalPolicy,
  ApprovalTrigger,
  ChangeInitiator,
  ChangeRequest,
  ChangeRequestKind,
  PayeeGrant,
  SmallPayeeRef,
  SmallPayment,
  SmallPaymentBurst,
  SmallPaymentBurstInput,
} from './utils/triggers';
export {
  DEFAULT_MAX_SMALL_TX_COUNT,
  DEFAULT_SMALL_TX_THRESHOLD,
  DEFAULT_SMALL_TX_WINDOW_MS,
  changeKindLabel,
  justificationLength,
  requiredJustificationLength,
  requiresApproval,
  smallPaymentBurst,
} from './utils/triggers';
export type {
  AgentReachability,
  ApprovalChannel,
  ApprovalChannelKind,
  ChannelRequirement,
} from './utils/channel';
export {
  approvalSatisfiedByCode,
  channelAllows,
  channelBlocksApproval,
  requiredChannelFor,
} from './utils/channel';
export type { AgreementChoice, AgreementDecision, AgreementRate, AgreementRateInput } from './utils/agreement';
export {
  DEFAULT_AGREEMENT_THRESHOLD,
  DEFAULT_MINIMUM_AGREEMENT_DECISIONS,
  agreementRate,
} from './utils/agreement';

// A11y utilities
export { VisuallyHidden, useAnnouncer, useFocusTrap } from './utils/a11y';
export type { VisuallyHiddenProps } from './utils/a11y';

// Components
export { PlanCard } from './components/PlanCard';
export type { PlanCardProps } from './components/PlanCard';

export { ApprovalGate } from './components/ApprovalGate';
export type { ApprovalGateProps, StagedStep } from './components/ApprovalGate';

export { ConfidenceMeter } from './components/ConfidenceMeter';
export type { ConfidenceMeterProps, ConfidenceDisplay, ConfidenceMeterSize } from './components/ConfidenceMeter';

export { RunControls } from './components/RunControls';
export type { RunControlsProps } from './components/RunControls';

export { ToolTrace } from './components/ToolTrace';
export type { ToolTraceProps } from './components/ToolTrace';

export { ArtifactCard } from './components/ArtifactCard';
export type { ArtifactCardProps, ExportFormat } from './components/ArtifactCard';

export { AutomationBiasAlert } from './components/AutomationBiasAlert';
export type { AutomationBiasAlertProps, AutomationBiasThresholds, ApprovalEvent } from './components/AutomationBiasAlert';

// --- v1 Orchestration Primitives ---
export { OrchestratorView } from './components/OrchestratorView';
export type { OrchestratorViewProps, OrchestratorNode } from './components/OrchestratorView';

export { AgentRoster } from './components/AgentRoster';
export type { AgentRosterProps, AgentRosterItem } from './components/AgentRoster';

export { SubagentCard } from './components/SubagentCard';
export type { SubagentCardProps } from './components/SubagentCard';

export { TaskQueue } from './components/TaskQueue';
export type { TaskQueueProps, TaskQueueItem } from './components/TaskQueue';

export { HandoffProtocol } from './components/HandoffProtocol';
export type { HandoffProtocolProps } from './components/HandoffProtocol';

export { DelegationGate } from './components/DelegationGate';
export type { DelegationGateProps } from './components/DelegationGate';

export { SwarmMonitor } from './components/SwarmMonitor';
export type { SwarmMonitorProps } from './components/SwarmMonitor';

export { EscalationRouter } from './components/EscalationRouter';
export type { EscalationRouterProps } from './components/EscalationRouter';

export { SwarmInbox } from './components/SwarmInbox';
export type { SwarmInboxProps, SwarmInboxItem } from './components/SwarmInbox';

export { BranchControls } from './components/BranchControls';
export type { BranchControlsProps } from './components/BranchControls';

export { SharedContextLedger } from './components/SharedContextLedger';
export type { SharedContextLedgerProps, ContextLedgerEntry } from './components/SharedContextLedger';

// --- v2 Compliance & Forensics Primitives ---
export { DecisionRecord } from './components/DecisionRecord';
export type { DecisionRecordProps } from './components/DecisionRecord';

export { SessionOverview } from './components/SessionOverview';
export type { SessionOverviewProps, SurfaceTouched, KeyDecision } from './components/SessionOverview';

// Hooks
export { useAutomationBias } from './hooks';

// Mock data utilities
export {
  generateMockPlan,
  simulatePlanExecution,
  generateMockApproval,
  generateRandomConfidence,
  generateMockToolCalls,
  simulateToolStream,
  generateMockArtifact,
  buildRunMonitoringScenario,
  // v1 Orchestration generators
  generateMockOrchestratorTree,
  generateMockAgentRoster,
  generateMockSubagentCard,
  generateMockTaskQueue,
  generateMockHandoff,
  generateMockDelegationGate,
  generateMockSwarmMetrics,
  generateMockEscalation,
  generateMockSwarmInbox,
  generateMockContextLedger,
  buildMultiAgentScenario,
  MOCK_STEP_LABELS,
  MOCK_TOOL_NAMES,
  MOCK_APPROVAL_SCENARIOS,
} from './utils/mockData';
export type {
  GenerateMockPlanOptions,
  MockPlan,
} from './utils/mockData';

