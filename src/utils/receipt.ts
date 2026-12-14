/**
 * Portable approval receipt.
 *
 * This module hashes the receipt and attaches signatures a host signer
 * returns. It does not generate keys or store keys. Program hashes on
 * the approval machine stay caller-supplied. A signature, when present,
 * is checked by a verifier the host injects.
 *
 * The CLI copies this file. It imports `./presented`, `./channel`, and `./triggers`.
 */

import type { ApprovalChannel } from './channel';
import { assertApprovalChannel } from './channel';
import type { PresentedPayload, PresentedProvenance, PresentedScope } from '../types/core';
import type { ChangeRequest } from './triggers';
import { assertChangeRequest } from './triggers';

export type {
  AgentReachability,
  ApprovalChannel,
  ApprovalChannelKind,
  ChannelRequirement,
  ChannelRule,
} from './channel';
export {
  CHANNEL_DECLARED_LABEL,
  approvalSatisfiedByCode,
  assertApprovalChannel,
  channelAllows,
  channelBlocksApproval,
  channelKindLabel,
  channelWarningText,
  reachabilityLabel,
  requiredChannelFor,
} from './channel';

export type ReceiptOutcome = 'approved' | 'rejected' | 'expired' | 'denied';
export type ReceiptChoice = 'approved' | 'rejected';
export type ReceiptMethod = 'click' | 'passkey' | 'handoff' | 'chat';
export type ReceiptExecutionStatus = 'success' | 'failed' | 'pending' | 'reverted' | 'not-run';

/**
 * Present on an emergency stop or a revocation. Approval receipts omit it.
 * Older receipts that omit `kind` still verify.
 */
export type ReceiptKind = 'stop' | 'revoke' | 'mandate';

export type AutonomyMode = 'confirm-all' | 'confirm-some' | 'confirm-none';

export interface MandateCriteria {
  maxAmount?: string;
  currency?: string;
  /** ISO-8601. */
  until?: string;
  categories?: string[];
}

/**
 * An action the host says ran under a mandate, with no live gate.
 * The criteria and the quote are declared. depute does not open the mandate receipt.
 */
export interface AuthorizedBy {
  mandateReceiptHash: string;
  coveredBy: string;
  quote?: string;
  /** ISO-8601. When the host says it checked the match. */
  checkedAt: string;
}

export function assertAuthorizedBy(value: AuthorizedBy): void {
  if (!isReceiptHash(value.mandateReceiptHash)) {
    throw new Error('authorizedBy.mandateReceiptHash must be a sha256 digest.');
  }
  if (typeof value.coveredBy !== 'string' || value.coveredBy.trim() === '' || !isTime(value.checkedAt)) {
    throw new Error('authorizedBy needs the criteria and a check time.');
  }
  if (value.quote !== undefined && typeof value.quote !== 'string') {
    throw new Error('authorizedBy.quote must be text.');
  }
}

/** The standing choice. `confirm-none` is recorded only when the host offered it. */
export interface MandateRecord {
  mode: AutonomyMode;
  criteria?: MandateCriteria;
  /** ISO-8601. */
  chosenAt: string;
  chosenBy: 'user';
  firstUse: boolean;
}

const AUTONOMY_MODES = new Set<AutonomyMode>(['confirm-all', 'confirm-some', 'confirm-none']);

export function assertMandate(value: MandateRecord): void {
  if (!AUTONOMY_MODES.has(value.mode) || value.chosenBy !== 'user' || !isTime(value.chosenAt) || typeof value.firstUse !== 'boolean') {
    throw new Error('A mandate needs a mode, a time, and chosenBy user.');
  }
  const criteria = value.criteria;
  if (!criteria) return;
  if (criteria.maxAmount !== undefined && typeof criteria.maxAmount !== 'string') {
    throw new Error('Mandate maxAmount must be a decimal string.');
  }
  if (criteria.currency !== undefined && typeof criteria.currency !== 'string') {
    throw new Error('Mandate currency must be a string.');
  }
  if (criteria.until !== undefined && !isTime(criteria.until)) {
    throw new Error('Mandate until must be a time.');
  }
  if (criteria.categories !== undefined && criteria.categories.some((item) => typeof item !== 'string' || item.trim() === '')) {
    throw new Error('Mandate categories must be names.');
  }
}

export type RevokeMethod = 'provider-ui' | 'api' | 'credential-rotation' | 'other';

export type RevokeState = 'requested' | 'confirmed' | 'unknown';

/** Who the host says it told. Declared. depute does not check delivery. */
export interface RevokeNotice {
  to: string;
  /** ISO-8601. */
  at: string;
  channel: string;
}

/**
 * A request to take a grant back. `confirmed` is set only when the host says so.
 * The counterparty and the method are declared.
 */
export interface RevokeRecord {
  grantId: string;
  scope: string;
  counterparty: string;
  /** ISO-8601. */
  requestedAt: string;
  /** ISO-8601. Present only when `state` is `confirmed`. */
  confirmedAt?: string;
  method: RevokeMethod;
  state: RevokeState;
}

const REVOKE_METHODS = new Set<RevokeMethod>(['provider-ui', 'api', 'credential-rotation', 'other']);
const REVOKE_STATES = new Set<RevokeState>(['requested', 'confirmed', 'unknown']);

function isTime(value: string): boolean {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

export function assertRevokeRecord(value: RevokeRecord): void {
  if (
    typeof value.grantId !== 'string' || value.grantId.trim() === ''
    || typeof value.scope !== 'string' || value.scope.trim() === ''
    || typeof value.counterparty !== 'string' || value.counterparty.trim() === ''
    || !REVOKE_METHODS.has(value.method)
    || !REVOKE_STATES.has(value.state)
    || !isTime(value.requestedAt)
  ) {
    throw new Error('A revoke record needs a grant, a scope, a counterparty, a method, and a time.');
  }
  if (value.state === 'confirmed') {
    if (!value.confirmedAt || !isTime(value.confirmedAt)) {
      throw new Error('A confirmed revoke needs confirmedAt.');
    }
  } else if (value.confirmedAt !== undefined) {
    throw new Error('confirmedAt is only set when the host confirmed the revoke.');
  }
}

export function assertRevokeNotice(value: RevokeNotice): void {
  if (
    typeof value.to !== 'string' || value.to.trim() === ''
    || typeof value.channel !== 'string' || value.channel.trim() === ''
    || !isTime(value.at)
  ) {
    throw new Error('A revoke notice needs who was told, a channel, and a time.');
  }
}

/** A later payment state. It lives on a new receipt, never on a signed one. */
export type PaymentFollowUpState = 'held' | 'voided' | 'refunded' | 'unknown';

export interface PaymentFollowUp {
  state: PaymentFollowUpState;
  at: string;
}

const PAYMENT_FOLLOW_UPS = new Set<PaymentFollowUpState>(['held', 'voided', 'refunded', 'unknown']);

/** One action the host reports after a stop. The outcome is declared. */
export interface StopOutcomeItem {
  id: string;
  label: string;
}

/** What a stop did not undo. Every list is declared by the host. */
export interface StopReport {
  pending?: StopOutcomeItem[];
  completedFinal?: StopOutcomeItem[];
  mayHaveRun?: StopOutcomeItem[];
}

function assertStopItems(items: readonly StopOutcomeItem[] | undefined, name: string): void {
  if (items === undefined) return;
  for (const item of items) {
    if (typeof item.id !== 'string' || item.id.trim() === '' || typeof item.label !== 'string' || item.label.trim() === '') {
      throw new Error(`Each ${name} item needs an id and a label.`);
    }
  }
}

export function assertStopReport(value: StopReport): void {
  assertStopItems(value.pending, 'pending');
  assertStopItems(value.completedFinal, 'completedFinal');
  assertStopItems(value.mayHaveRun, 'mayHaveRun');
}

export function assertPaymentFollowUp(value: PaymentFollowUp): void {
  if (!PAYMENT_FOLLOW_UPS.has(value.state)) throw new Error('payment follow-up state is not recognized.');
  if (typeof value.at !== 'string' || Number.isNaN(Date.parse(value.at))) {
    throw new Error('payment follow-up needs a time.');
  }
}

/** Shown deadline when the host does not pass one. The backend still enforces it. */
export const DEFAULT_APPROVAL_EXPIRY_MS = 10 * 60 * 1000;

export function approvalDeadline(issuedAtMs: number, expiresAtMs?: number): { issuedAt: string; expiresAt: string } {
  if (!Number.isFinite(issuedAtMs)) throw new Error('issuedAt must be a time.');
  const expires = expiresAtMs ?? issuedAtMs + DEFAULT_APPROVAL_EXPIRY_MS;
  if (!Number.isFinite(expires) || expires < issuedAtMs) {
    throw new Error('expiresAt must be at or after issuedAt.');
  }
  return {
    issuedAt: new Date(issuedAtMs).toISOString(),
    expiresAt: new Date(expires).toISOString(),
  };
}

/** True when the execution payload is the exact presented payload. A difference voids the approval. */
export function executionMatches(receipt: ApprovalReceipt, executionPayload: PresentedPayload): boolean {
  try {
    return sha256(canonicalize(executionPayload)) === receipt.presented.payloadHash;
  } catch {
    return false;
  }
}

export type ApprovalUseReason = 'ok' | 'consumed' | 'expired';

/**
 * Whether the host should still run this approval.
 * `consumed` is declared by the host. depute does not store it.
 * The deadline check reads `expiresAt`. The backend still enforces it.
 */
export function approvalUsable(
  receipt: ApprovalReceipt,
  input: { nowMs: number; consumed?: boolean },
): { usable: boolean; reason: ApprovalUseReason } {
  if (input.consumed === true) return { usable: false, reason: 'consumed' };
  if (receipt.expiresAt !== undefined) {
    const expires = Date.parse(receipt.expiresAt);
    if (!Number.isFinite(expires) || input.nowMs >= expires) {
      return { usable: false, reason: 'expired' };
    }
  }
  return { usable: true, reason: 'ok' };
}

export type BindingDisplay = 'usable' | 'voided' | 'used';

export function bindingStatusText(status: Exclude<BindingDisplay, 'usable'>): string {
  return status === 'voided'
    ? 'Voided. The arguments changed. Ask again.'
    : 'Already used.';
}

export type LimitEnforcement = 'server' | 'client' | 'agent-instruction' | 'unknown';

/**
 * Action types the integrator says a limit counts, and the ones it leaves out.
 * Names are free text. depute does not check them.
 */
export interface LimitCoverage {
  counts: string[];
  doesNotCount: string[];
  scopeNote?: string;
  declaredBy: 'integrator';
}

/** A limit the integrator says someone enforces. depute does not check that claim. */
export interface DeclaredLimit {
  label: string;
  enforcement: LimitEnforcement;
  enforcedBy?: string;
  /** Absent means the integrator has not said what this limit counts. */
  coverage?: LimitCoverage;
}

const LIMIT_ENFORCEMENTS = new Set<LimitEnforcement>([
  'server',
  'client',
  'agent-instruction',
  'unknown',
]);

function assertCoverageList(items: readonly string[], seen: Set<string>): void {
  for (const item of items) {
    if (typeof item !== 'string' || item.trim() === '') {
      throw new Error('Each coverage type must be a name.');
    }
    if (seen.has(item)) {
      throw new Error('A coverage type cannot be listed twice.');
    }
    seen.add(item);
  }
}

function assertCoverage(coverage: LimitCoverage): void {
  if (coverage.declaredBy !== 'integrator' || !Array.isArray(coverage.counts) || !Array.isArray(coverage.doesNotCount)) {
    throw new Error('coverage is declared by the integrator.');
  }
  const seen = new Set<string>();
  assertCoverageList(coverage.counts, seen);
  assertCoverageList(coverage.doesNotCount, seen);
  if (coverage.scopeNote !== undefined && (typeof coverage.scopeNote !== 'string' || coverage.scopeNote.trim() === '')) {
    throw new Error('coverage scopeNote must be text.');
  }
}

export function assertDeclaredLimits(limits: readonly DeclaredLimit[]): void {
  for (const limit of limits) {
    if (typeof limit.label !== 'string' || limit.label.trim() === '' || !LIMIT_ENFORCEMENTS.has(limit.enforcement)) {
      throw new Error('Each limit needs a label and a declared enforcement.');
    }
    if (limit.enforcedBy !== undefined && typeof limit.enforcedBy !== 'string') {
      throw new Error('enforcedBy must be a name.');
    }
    if (limit.coverage) assertCoverage(limit.coverage);
  }
}

export type CredentialMode =
  | 'delegated-token'
  | 'shared-user-credentials'
  | 'own-identity'
  | 'unknown';

/** Who acted, and whether they used the person's own login. Declared by the host. */
export interface ReceiptActor {
  agentId: string;
  vendor?: string;
  model?: string;
  credentialMode: CredentialMode;
  onBehalfOf: string;
}

const CREDENTIAL_MODES = new Set<CredentialMode>([
  'delegated-token',
  'shared-user-credentials',
  'own-identity',
  'unknown',
]);

export function assertActor(actor: ReceiptActor): void {
  if (
    typeof actor.agentId !== 'string' || actor.agentId.trim() === ''
    || typeof actor.onBehalfOf !== 'string' || actor.onBehalfOf.trim() === ''
    || !CREDENTIAL_MODES.has(actor.credentialMode)
  ) {
    throw new Error('actor needs an agent id, the person they act for, and a credential mode.');
  }
}

export type RequirementStatus = 'confirmed-with-user' | 'assumed' | 'unknown';

/** Something the agent needed. `assumed` and `unknown` need the person to say they checked. */
export interface ApprovalRequirement {
  text: string;
  status: RequirementStatus;
}

/** Hash of the terms the person was shown. The integrator keeps the full text. */
export interface TermsShown {
  textHash: string;
  sourceUrl: string;
  version: string;
  shownAt: string;
}

export function assertTermsShown(value: TermsShown): void {
  if (!isReceiptHash(value.textHash)) throw new Error('termsShown.textHash must be a sha256 digest.');
  if (typeof value.sourceUrl !== 'string' || value.sourceUrl.trim() === '') {
    throw new Error('termsShown needs a source URL.');
  }
  if (typeof value.version !== 'string' || value.version.trim() === '') {
    throw new Error('termsShown needs a version.');
  }
  if (typeof value.shownAt !== 'string' || Number.isNaN(Date.parse(value.shownAt))) {
    throw new Error('termsShown.shownAt must be a time.');
  }
}

const REQUIREMENT_STATUSES = new Set<RequirementStatus>([
  'confirmed-with-user',
  'assumed',
  'unknown',
]);

export function assertRequirements(requirements: readonly ApprovalRequirement[]): void {
  for (const item of requirements) {
    if (typeof item.text !== 'string' || item.text.trim() === '' || !REQUIREMENT_STATUSES.has(item.status)) {
      throw new Error('Each requirement needs text and a status.');
    }
  }
}

export function requirementsNeedCheck(requirements: readonly ApprovalRequirement[] | undefined): boolean {
  return requirements?.some((item) => item.status !== 'confirmed-with-user') ?? false;
}

export function actorWarning(actor: ReceiptActor): string | undefined {
  if (actor.credentialMode === 'shared-user-credentials' || actor.credentialMode === 'unknown') {
    return 'Acting as you (shared login)';
  }
  return undefined;
}

export type OversightConsequence = 'high-stakes' | 'ordinary' | 'unknown';
export type OversightAgency = 'person-channel' | 'agent-readable' | 'unknown';
export type OversightLevel = 'staged' | 'simple' | 'instruction-only' | 'unknown';

/** Readings of settings this library already has. Not a compliance claim. */
export interface OversightProfile {
  consequence: OversightConsequence;
  agency: OversightAgency;
  oversight: OversightLevel;
}

const OVERSIGHT_CONSEQUENCE = new Set<OversightConsequence>(['high-stakes', 'ordinary', 'unknown']);
const OVERSIGHT_AGENCY = new Set<OversightAgency>(['person-channel', 'agent-readable', 'unknown']);
const OVERSIGHT_LEVEL = new Set<OversightLevel>(['staged', 'simple', 'instruction-only', 'unknown']);

export function assertOversightProfile(value: OversightProfile): void {
  if (!OVERSIGHT_CONSEQUENCE.has(value.consequence) || !OVERSIGHT_AGENCY.has(value.agency) || !OVERSIGHT_LEVEL.has(value.oversight)) {
    throw new Error('oversight profile uses depute labels only.');
  }
}

/**
 * Derive a profile from gate mode, whether the decision is high-stakes,
 * the integrator's channel reachability, and limit enforcement.
 */
export function describeOversight(input: {
  highStakes?: boolean;
  agentReachable?: 'no' | 'unknown' | 'yes';
  mode?: 'simple' | 'staged';
  enforcement?: LimitEnforcement;
}): OversightProfile {
  const consequence: OversightConsequence = input.highStakes === undefined
    ? 'unknown'
    : input.highStakes ? 'high-stakes' : 'ordinary';
  const agency: OversightAgency = input.agentReachable === 'no'
    ? 'person-channel'
    : input.agentReachable === 'yes' ? 'agent-readable' : 'unknown';
  let oversight: OversightLevel = 'unknown';
  if (input.enforcement === 'agent-instruction') oversight = 'instruction-only';
  else if (input.mode === 'staged') oversight = 'staged';
  else if (input.mode === 'simple') oversight = 'simple';
  return { consequence, agency, oversight };
}

export type CounterpartyStance =
  | 'prohibits-agents'
  | 'permits-at-user-risk'
  | 'requires-registration'
  | 'unknown';

/** Integrator-declared. depute does not check the merchant's rule. */
export interface CounterpartyPolicy {
  stance: CounterpartyStance;
  sourceUrl?: string;
  /** ISO-8601. */
  checkedAt?: string;
}

const COUNTERPARTY_STANCES = new Set<CounterpartyStance>([
  'prohibits-agents',
  'permits-at-user-risk',
  'requires-registration',
  'unknown',
]);

export function assertCounterpartyPolicy(value: CounterpartyPolicy): void {
  if (!COUNTERPARTY_STANCES.has(value.stance)) throw new Error('counterparty stance is not recognized.');
  if (value.sourceUrl !== undefined && (typeof value.sourceUrl !== 'string' || value.sourceUrl.trim() === '')) {
    throw new Error('counterparty sourceUrl must be a URL.');
  }
  if (value.checkedAt !== undefined && !isTime(value.checkedAt)) {
    throw new Error('counterparty checkedAt must be a time.');
  }
}

/** Copy for a merchant that declares it does not allow agents. Other stances have no banner. */
export function counterpartyBannerCopy(stance: CounterpartyStance): { label: string; description: string } | undefined {
  if (stance !== 'prohibits-agents') return undefined;
  return {
    label: 'Agents not allowed',
    description: "This merchant doesn't allow agents to act here; the booking may be cancelled. Declared by the integrator.",
  };
}

export function limitDeclaration(limit: DeclaredLimit): string {
  if (limit.enforcement === 'server') {
    return limit.enforcedBy
      ? `Enforced by ${limit.enforcedBy} (declared)`
      : 'Enforced by the server (declared)';
  }
  if (limit.enforcement === 'client') {
    return limit.enforcedBy
      ? `Enforced in the client by ${limit.enforcedBy} (declared)`
      : 'Enforced in the client (declared)';
  }
  if (limit.enforcement === 'agent-instruction') return 'Instruction only, not enforced.';
  return 'Enforcement unknown. Declared by the integrator.';
}

/** What a limit counts. Missing coverage stays unlabeled rather than looking total. */
export function coverageDeclaration(coverage: LimitCoverage | undefined): string {
  if (!coverage) return 'Coverage not declared';
  const parts: string[] = [];
  if (coverage.doesNotCount.length > 0) parts.push(`Doesn't count: ${coverage.doesNotCount.join(', ')}`);
  if (coverage.counts.length > 0) parts.push(`Counts: ${coverage.counts.join(', ')}`);
  if (coverage.scopeNote) parts.push(coverage.scopeNote.replace(/[.]+$/, ''));
  if (parts.length === 0) parts.push('Coverage declared with no types');
  return `${parts.join('. ')}. Declared by the integrator.`;
}

export interface ReceiptApprover {
  id: string;
  name?: string;
  method: ReceiptMethod;
}

export type DecidedBySource = 'human' | 'standing-grant' | 'automated-review' | 'schedule' | 'policy';

/**
 * What the host says allowed an action. Declared. depute does not check it.
 * A missing field means the source was not recorded.
 */
export interface DecidedBy {
  by: DecidedBySource;
  /** Host label. Not a mandate hash. Forbidden when `by` is `standing-grant`. */
  ref?: string;
  /** Which rule the host says allowed the action. */
  rule?: string;
}

const DECIDED_BY_SOURCES = new Set<DecidedBySource>([
  'human',
  'standing-grant',
  'automated-review',
  'schedule',
  'policy',
]);

const DECIDED_BY_RULE_REQUIRED = new Set<DecidedBySource>([
  'automated-review',
  'schedule',
  'policy',
]);

export function assertDecidedBy(decision: ReceiptDecision, authorizedBy?: AuthorizedBy): void {
  const value = decision.decidedBy;
  if (!value) return;
  if (!DECIDED_BY_SOURCES.has(value.by)) {
    throw new Error('decidedBy.by is not a known source.');
  }
  if (value.ref !== undefined && (typeof value.ref !== 'string' || value.ref.trim() === '')) {
    throw new Error('decidedBy.ref must be text.');
  }
  if (value.rule !== undefined && (typeof value.rule !== 'string' || value.rule.trim() === '')) {
    throw new Error('decidedBy.rule must be text.');
  }
  if (value.by === 'standing-grant') {
    if (value.ref !== undefined) {
      throw new Error('standing-grant uses authorizedBy, not decidedBy.ref.');
    }
    if (!authorizedBy) throw new Error('standing-grant needs authorizedBy.');
  }
  if (DECIDED_BY_RULE_REQUIRED.has(value.by) && (typeof value.rule !== 'string' || value.rule.trim() === '')) {
    throw new Error('decidedBy.rule is required for this source.');
  }
  if (value.by !== 'human' && (decision.approver !== undefined || decision.humanChoice !== undefined || decision.agreed !== undefined)) {
    throw new Error('A non-human decidedBy cannot record a person deciding.');
  }
}

export interface ReceiptDecision {
  outcome: ReceiptOutcome;
  approver?: ReceiptApprover;
  /** ISO-8601 time. */
  decidedAt: string;
  /**
   * ISO-8601. When `decidedBy` is missing or `by` is `human`, this is when the
   * payload was first shown. When `by` is not `human`, this is when the payload
   * was composed.
   */
  presentedAt: string;
  /** What the host says allowed the action. Omitted means not recorded. */
  decidedBy?: DecidedBy;
  reviewDurationMs?: number;
  justification?: string;
  acknowledgedTermIds?: string[];
  /** The choice the agent recommended, when the host supplied one. */
  agentRecommendation?: ReceiptChoice;
  /** The choice the person made. Set only for an approve or a reject. */
  humanChoice?: ReceiptChoice;
  /** True when the person's choice matched the recommendation. */
  agreed?: boolean;
}

export interface ReceiptExecution {
  status: ReceiptExecutionStatus;
  at?: string;
  detail?: string;
}

export interface ReceiptAttestation {
  type: string;
  value: string;
}

/** Present in the schema now. R1a does not create these. */
export interface ReceiptSignature {
  signerType: 'app' | 'user';
  algorithm: string;
  publicKey: string;
  signature: string;
  authenticatorData?: string;
  clientDataJSON?: string;
}

export interface ApprovalReceipt {
  version: '1';
  id: string;
  kind?: ReceiptKind;
  instruction: string;
  presented: {
    payload: PresentedPayload;
    payloadHash: string;
  };
  decision: ReceiptDecision;
  execution?: ReceiptExecution;
  triggers?: string[];
  provenance?: PresentedProvenance;
  highStakes?: boolean;
  /** Integrator-declared channel. Reachability is not verified. */
  approvalChannel?: ApprovalChannel;
  /** Limit or permission change shown to the person. */
  changeRequest?: ChangeRequest;
  /** Limits and who the integrator says enforces them, at approval time. */
  limits?: DeclaredLimit[];
  actor?: ReceiptActor;
  requirements?: ApprovalRequirement[];
  /** ISO-8601 time the approval was issued. */
  issuedAt?: string;
  /** ISO-8601 time the approval display expires. The backend enforces this. */
  expiresAt?: string;
  /** Hash of the terms shown. The full text stays with the integrator. */
  termsShown?: TermsShown;
  /** Set only on a follow-up receipt. The earlier receipt is not rewritten. */
  payment?: PaymentFollowUp;
  /** Set only when `kind` is `stop`. The lists are what the host reported. */
  stop?: StopReport;
  /** Set only when `kind` is `revoke`. Confirmation is what the host reported. */
  revoke?: RevokeRecord;
  /**
   * A later notice that the host says it sent. Requires `previousReceiptHash`.
   * Delivery is declared.
   */
  notice?: RevokeNotice;
  /** Set only when `kind` is `mandate`. */
  mandate?: MandateRecord;
  /** An action the host says was covered by a mandate. The match is declared. */
  authorizedBy?: AuthorizedBy;
  /** Derived labels. Not a supervisory determination. */
  oversight?: OversightProfile;
  /** Integrator-declared rule for agents at this counterparty. */
  counterpartyPolicy?: CounterpartyPolicy;
  attestations?: ReceiptAttestation[];
  previousReceiptHash?: string;
  signatures?: ReceiptSignature[];
  receiptHash: string;
}

export interface ReceiptDraft {
  id: string;
  kind?: ReceiptKind;
  instruction: string;
  payload: PresentedPayload;
  decision: ReceiptDecision;
  execution?: ReceiptExecution;
  triggers?: string[];
  provenance?: PresentedProvenance;
  highStakes?: boolean;
  approvalChannel?: ApprovalChannel;
  changeRequest?: ChangeRequest;
  limits?: DeclaredLimit[];
  actor?: ReceiptActor;
  requirements?: ApprovalRequirement[];
  issuedAt?: string;
  expiresAt?: string;
  termsShown?: TermsShown;
  payment?: PaymentFollowUp;
  stop?: StopReport;
  revoke?: RevokeRecord;
  notice?: RevokeNotice;
  mandate?: MandateRecord;
  authorizedBy?: AuthorizedBy;
  oversight?: OversightProfile;
  counterpartyPolicy?: CounterpartyPolicy;
  attestations?: ReceiptAttestation[];
  previousReceiptHash?: string;
  signatures?: ReceiptSignature[];
}

/** Fields a gate already has. `buildDecisionReceipt` fills the hashes. */
export interface DecisionReceiptInput {
  id?: string;
  kind?: ReceiptKind;
  instruction?: string;
  payload?: PresentedPayload;
  title: string;
  description?: string;
  agentReasoning?: string;
  scope?: PresentedScope;
  justification?: string;
  approver?: { id: string; name?: string };
  outcome: ReceiptOutcome;
  method?: ReceiptMethod;
  presentedAtMs: number;
  decidedAtMs: number;
  acknowledgedTermIds?: string[];
  /** When set on an approve or reject, the receipt records whether the person followed it. */
  agentRecommendation?: ReceiptChoice;
  /** What the host says allowed the action. Omitted means not recorded. */
  decidedBy?: DecidedBy;
  triggers?: string[];
  provenance?: PresentedProvenance;
  highStakes?: boolean;
  approvalChannel?: ApprovalChannel;
  changeRequest?: ChangeRequest;
  limits?: DeclaredLimit[];
  actor?: ReceiptActor;
  requirements?: ApprovalRequirement[];
  /** Unix milliseconds. Defaults to `presentedAtMs`. */
  issuedAtMs?: number;
  /** Unix milliseconds. Defaults to issued time plus 10 minutes. */
  expiresAtMs?: number;
  termsShown?: TermsShown;
  previousReceiptHash?: string;
  stop?: StopReport;
  authorizedBy?: AuthorizedBy;
  oversight?: OversightProfile;
  counterpartyPolicy?: CounterpartyPolicy;
  fallbackId: string;
}

export interface ReceiptVerifier {
  verify(input: {
    algorithm: string;
    publicKey: string;
    signature: string;
    hash: string;
    authenticatorData?: string;
    clientDataJSON?: string;
    signerType: 'app' | 'user';
  }): Promise<boolean> | boolean;
}

/** App key. Signs the receipt hash string, prefixed `sha256:`. */
export interface ReceiptAppSigner {
  sign(receiptHash: string): Promise<Pick<ReceiptSignature, 'publicKey' | 'signature'>>;
}

/**
 * User passkey. The challenge is the raw 32-byte digest inside `receiptHash`.
 * The relying-party id stays with the host that built this signer.
 */
export interface ReceiptPasskeySigner {
  sign(receiptHash: string): Promise<Required<Pick<ReceiptSignature,
    'algorithm' | 'publicKey' | 'signature' | 'authenticatorData' | 'clientDataJSON'>>>;
}

export interface SignatureCheck {
  signerType: 'app' | 'user';
  status: 'valid' | 'invalid' | 'unverified';
}

export interface ReceiptVerification {
  /** Hashes match, a previous hash is well-formed when present, and every signature is valid. */
  valid: boolean;
  payload: 'match' | 'mismatch';
  receipt: 'match' | 'mismatch';
  previousReceiptHash: 'absent' | 'well-formed' | 'malformed';
  signatures: SignatureCheck[];
}

const HASH_RE = /^sha256:[0-9a-f]{64}$/;

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function utf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}

/** Lowercase hex SHA-256 of a UTF-8 string, prefixed `sha256:`. */
export function sha256(text: string): string {
  const data = utf8(text);
  const bitLength = data.length * 8;
  const pad = (64 - ((data.length + 9) % 64)) % 64;
  const padded = new Uint8Array(data.length + 1 + pad + 8);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(padded.length - 4, bitLength >>> 0);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  let hex = '';
  for (const word of h) hex += word.toString(16).padStart(8, '0');
  return `sha256:${hex}`;
}

function encode(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || !Number.isSafeInteger(value)) {
      throw new Error('Canonical JSON allows only safe integers.');
    }
    return String(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => {
      if (item === undefined) throw new Error('Canonical JSON does not allow empty array slots.');
      return encode(item);
    });
    return `[${items.join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${encode(record[key])}`).join(',')}}`;
  }
  throw new Error('Canonical JSON cannot encode this value.');
}

/** Sorted-key JSON, UTF-8, no extra whitespace. Undefined fields are omitted. */
export function canonicalize(value: unknown): string {
  return encode(value);
}

export function isReceiptHash(value: string): boolean {
  return HASH_RE.test(value);
}

function hashBody(receipt: Omit<ApprovalReceipt, 'receiptHash' | 'signatures'>): string {
  return sha256(canonicalize(receipt));
}

export function buildReceipt(draft: ReceiptDraft): ApprovalReceipt {
  if (draft.previousReceiptHash !== undefined && !isReceiptHash(draft.previousReceiptHash)) {
    throw new Error('previousReceiptHash must be a sha256 digest.');
  }
  if (draft.approvalChannel) assertApprovalChannel(draft.approvalChannel);
  if (draft.changeRequest) assertChangeRequest(draft.changeRequest);
  if (draft.limits) assertDeclaredLimits(draft.limits);
  if (draft.actor) assertActor(draft.actor);
  if (draft.requirements) assertRequirements(draft.requirements);
  if (draft.termsShown) assertTermsShown(draft.termsShown);
  if (draft.kind !== undefined && draft.kind !== 'stop' && draft.kind !== 'revoke' && draft.kind !== 'mandate') {
    throw new Error('receipt kind must be stop, revoke, or mandate when set.');
  }
  if (draft.payment) {
    assertPaymentFollowUp(draft.payment);
    if (!draft.previousReceiptHash) throw new Error('A payment follow-up needs previousReceiptHash.');
  }
  if (draft.revoke) {
    if (draft.kind !== 'revoke') throw new Error('A revoke record needs kind revoke.');
    assertRevokeRecord(draft.revoke);
  }
  if (draft.notice) {
    if (draft.kind !== 'revoke') throw new Error('A revoke notice needs kind revoke.');
    if (!draft.previousReceiptHash) throw new Error('A revoke notice needs previousReceiptHash.');
    assertRevokeNotice(draft.notice);
  }
  if (draft.kind === 'revoke' && !draft.revoke && !draft.notice) {
    throw new Error('A revoke receipt needs a revoke record or a notice.');
  }
  if (draft.stop) {
    if (draft.kind !== 'stop') throw new Error('A stop report needs kind stop.');
    assertStopReport(draft.stop);
  }
  if (draft.mandate) {
    if (draft.kind !== 'mandate') throw new Error('A mandate needs kind mandate.');
    assertMandate(draft.mandate);
  }
  if (draft.kind === 'mandate' && !draft.mandate) {
    throw new Error('A mandate receipt needs a mandate.');
  }
  if (draft.authorizedBy) assertAuthorizedBy(draft.authorizedBy);
  assertDecidedBy(draft.decision, draft.authorizedBy);
  if (draft.oversight) assertOversightProfile(draft.oversight);
  if (draft.counterpartyPolicy) assertCounterpartyPolicy(draft.counterpartyPolicy);
  const payloadHash = sha256(canonicalize(draft.payload));
  const unsigned = {
    version: '1' as const,
    id: draft.id,
    kind: draft.kind,
    instruction: draft.instruction,
    presented: { payload: draft.payload, payloadHash },
    decision: draft.decision,
    execution: draft.execution,
    triggers: draft.triggers,
    provenance: draft.provenance,
    highStakes: draft.highStakes,
    approvalChannel: draft.approvalChannel,
    changeRequest: draft.changeRequest,
    limits: draft.limits,
    actor: draft.actor,
    requirements: draft.requirements,
    issuedAt: draft.issuedAt,
    expiresAt: draft.expiresAt,
    termsShown: draft.termsShown,
    payment: draft.payment,
    stop: draft.stop,
    revoke: draft.revoke,
    notice: draft.notice,
    mandate: draft.mandate,
    authorizedBy: draft.authorizedBy,
    oversight: draft.oversight,
    counterpartyPolicy: draft.counterpartyPolicy,
    attestations: draft.attestations,
    previousReceiptHash: draft.previousReceiptHash,
  };
  return {
    ...unsigned,
    signatures: draft.signatures,
    receiptHash: hashBody(unsigned),
  };
}

/** The standing autonomy choice. A later choice is a new receipt. */
export function buildMandateReceipt(input: {
  mode: AutonomyMode;
  chosenAtMs: number;
  firstUse: boolean;
  criteria?: MandateCriteria;
  previousReceiptHash?: string;
  changeRequest?: ChangeRequest;
  id?: string;
}): ApprovalReceipt {
  const chosenAt = new Date(input.chosenAtMs).toISOString();
  const title = `Autonomy choice ${input.mode}`;
  return buildReceipt({
    id: input.id ?? `mandate:${input.chosenAtMs}`,
    kind: 'mandate',
    instruction: title,
    payload: { title },
    decision: {
      outcome: 'approved',
      decidedAt: chosenAt,
      presentedAt: chosenAt,
    },
    mandate: {
      mode: input.mode,
      criteria: input.mode === 'confirm-some' ? input.criteria : undefined,
      chosenAt,
      chosenBy: 'user',
      firstUse: input.firstUse,
    },
    changeRequest: input.changeRequest,
    previousReceiptHash: input.previousReceiptHash,
  });
}

/** A revoke receipt. `confirmed` is recorded only when the caller passes that state and a time. */
export function buildRevokeReceipt(input: {
  grantId: string;
  scope: string;
  counterparty: string;
  method: RevokeMethod;
  state: RevokeState;
  requestedAtMs: number;
  confirmedAtMs?: number;
  previousReceiptHash?: string;
  id?: string;
}): ApprovalReceipt {
  const requestedAt = new Date(input.requestedAtMs).toISOString();
  const confirmedAt = input.state === 'confirmed' && input.confirmedAtMs !== undefined
    ? new Date(input.confirmedAtMs).toISOString()
    : undefined;
  const title = `Revoke ${input.scope}`;
  return buildReceipt({
    id: input.id ?? `revoke:${input.grantId}:${input.requestedAtMs}`,
    kind: 'revoke',
    instruction: title,
    payload: { title },
    decision: {
      outcome: 'approved',
      decidedAt: confirmedAt ?? requestedAt,
      presentedAt: requestedAt,
    },
    revoke: {
      grantId: input.grantId,
      scope: input.scope,
      counterparty: input.counterparty,
      requestedAt,
      confirmedAt,
      method: input.method,
      state: input.state,
    },
    previousReceiptHash: input.previousReceiptHash,
  });
}

/**
 * A later receipt that the host says notice was sent. The revoke receipt is not rewritten.
 * `to`, `channel`, and the time are declared.
 */
export function buildRevokeNotice(input: {
  previousReceiptHash: string;
  to: string;
  channel: string;
  atMs: number;
  id?: string;
}): ApprovalReceipt {
  const at = new Date(input.atMs).toISOString();
  const title = `Notice of revocation to ${input.to}`;
  return buildReceipt({
    id: input.id ?? `notice:${input.atMs}`,
    kind: 'revoke',
    instruction: title,
    payload: { title },
    decision: {
      outcome: 'approved',
      decidedAt: at,
      presentedAt: at,
    },
    notice: { to: input.to, at, channel: input.channel },
    previousReceiptHash: input.previousReceiptHash,
  });
}

/** A new receipt for a later payment state. The previous receipt is not changed. */
export function buildPaymentFollowUp(input: {
  previousReceiptHash: string;
  state: PaymentFollowUpState;
  atMs: number;
  title: string;
  id?: string;
}): ApprovalReceipt {
  return buildReceipt({
    id: input.id ?? input.previousReceiptHash,
    instruction: input.title,
    payload: { title: input.title },
    decision: {
      outcome: 'approved',
      decidedAt: new Date(input.atMs).toISOString(),
      presentedAt: new Date(input.atMs).toISOString(),
    },
    payment: { state: input.state, at: new Date(input.atMs).toISOString() },
    previousReceiptHash: input.previousReceiptHash,
  });
}

export function buildDecisionReceipt(input: DecisionReceiptInput): ApprovalReceipt {
  const payload: PresentedPayload = input.payload ?? {
    title: input.title,
    description: input.description,
    agentReasoning: input.agentReasoning,
    scope: input.scope,
    justification: input.justification,
    provenance: input.provenance,
  };
  const deadline = approvalDeadline(input.issuedAtMs ?? input.presentedAtMs, input.expiresAtMs);
  const reviewDurationMs = Math.max(0, input.decidedAtMs - input.presentedAtMs);
  const method = input.method ?? 'click';
  const decision: ReceiptDecision = {
    outcome: input.outcome,
    decidedAt: new Date(input.decidedAtMs).toISOString(),
    presentedAt: new Date(input.presentedAtMs).toISOString(),
    reviewDurationMs,
    justification: input.justification ?? payload.justification,
    acknowledgedTermIds: input.acknowledgedTermIds,
    decidedBy: input.decidedBy,
  };
  if (input.approver && input.outcome !== 'expired') {
    decision.approver = { ...input.approver, method };
  }
  if (
    input.agentRecommendation
    && (input.outcome === 'approved' || input.outcome === 'rejected')
  ) {
    decision.agentRecommendation = input.agentRecommendation;
    decision.humanChoice = input.outcome;
    decision.agreed = input.agentRecommendation === input.outcome;
  }
  return buildReceipt({
    id: input.id ?? input.fallbackId,
    kind: input.kind,
    instruction: input.instruction ?? input.title,
    payload,
    decision,
    triggers: input.triggers,
    provenance: input.provenance ?? payload.provenance,
    highStakes: input.highStakes,
    approvalChannel: input.approvalChannel,
    changeRequest: input.changeRequest,
    limits: input.limits,
    actor: input.actor,
    requirements: input.requirements,
    issuedAt: deadline.issuedAt,
    expiresAt: deadline.expiresAt,
    termsShown: input.termsShown,
    previousReceiptHash: input.previousReceiptHash,
    stop: input.stop,
    authorizedBy: input.authorizedBy,
    oversight: input.oversight,
    counterpartyPolicy: input.counterpartyPolicy,
  });
}

export async function verify(
  receipt: ApprovalReceipt,
  verifier?: ReceiptVerifier,
): Promise<ReceiptVerification> {
  const compare = (run: () => boolean): 'match' | 'mismatch' => {
    try {
      return run() ? 'match' : 'mismatch';
    } catch {
      return 'mismatch';
    }
  };
  const payload = compare(() => sha256(canonicalize(receipt.presented.payload)) === receipt.presented.payloadHash);
  const receiptStatus = compare(() => {
    const body: Record<string, unknown> = { ...receipt };
    delete body.receiptHash;
    delete body.signatures;
    return sha256(canonicalize(body)) === receipt.receiptHash;
  });

  const previousReceiptHash = receipt.previousReceiptHash === undefined
    ? 'absent'
    : isReceiptHash(receipt.previousReceiptHash) ? 'well-formed' : 'malformed';

  const signatures: SignatureCheck[] = [];
  for (const entry of receipt.signatures ?? []) {
    if (!verifier) {
      signatures.push({ signerType: entry.signerType, status: 'unverified' });
      continue;
    }
    const ok = await verifier.verify({
      algorithm: entry.algorithm,
      publicKey: entry.publicKey,
      signature: entry.signature,
      hash: receipt.receiptHash,
      authenticatorData: entry.authenticatorData,
      clientDataJSON: entry.clientDataJSON,
      signerType: entry.signerType,
    });
    signatures.push({ signerType: entry.signerType, status: ok ? 'valid' : 'invalid' });
  }

  const signaturesOk = signatures.every((entry) => entry.status === 'valid');
  const authorizedByOk = receipt.authorizedBy === undefined
    || isReceiptHash(receipt.authorizedBy.mandateReceiptHash);
  return {
    valid: payload === 'match'
      && receiptStatus === 'match'
      && previousReceiptHash !== 'malformed'
      && authorizedByOk
      && signaturesOk,
    payload,
    receipt: receiptStatus,
    previousReceiptHash,
    signatures,
  };
}

/** Short status for a verify button. Hash and signature failures stay distinct. */
export function receiptCheckLabel(result: ReceiptVerification): string {
  const hashOk = result.payload === 'match'
    && result.receipt === 'match'
    && result.previousReceiptHash !== 'malformed';
  if (!hashOk) return 'Hash does not match';
  if (result.signatures.some((entry) => entry.status === 'invalid')) {
    return 'Hash matches. Signature does not.';
  }
  if (result.signatures.some((entry) => entry.status === 'unverified')) {
    return 'Hash matches. Signature was not checked.';
  }
  return 'Hash matches';
}

/** Append signatures. They are outside the hash, so the digest stays put. */
export function withSignatures(
  receipt: ApprovalReceipt,
  signatures: ReceiptSignature[],
): ApprovalReceipt {
  if (signatures.length === 0) return receipt;
  return {
    ...receipt,
    signatures: [...(receipt.signatures ?? []), ...signatures],
  };
}

function wantsPasskey(
  outcome: ReceiptOutcome,
  highStakes: boolean | undefined,
  passkey: ReceiptPasskeySigner | undefined,
): boolean {
  const human = outcome === 'approved' || outcome === 'rejected';
  return Boolean(highStakes) && passkey !== undefined && human;
}

/**
 * Ask the host signers for signatures. The app signer runs for every
 * outcome. The passkey runs only for a high-stakes approval or rejection.
 */
export async function signApprovalReceipt(
  receipt: ApprovalReceipt,
  signers: { app?: ReceiptAppSigner; passkey?: ReceiptPasskeySigner },
): Promise<ApprovalReceipt> {
  const jobs: Promise<ReceiptSignature>[] = [];
  if (signers.app) {
    const app = signers.app;
    jobs.push(app.sign(receipt.receiptHash).then((signed) => ({
      signerType: 'app' as const,
      algorithm: 'Ed25519',
      publicKey: signed.publicKey,
      signature: signed.signature,
    })));
  }
  if (wantsPasskey(receipt.decision.outcome, receipt.highStakes, signers.passkey) && signers.passkey) {
    const passkey = signers.passkey;
    jobs.push(passkey.sign(receipt.receiptHash).then((signed) => ({
      signerType: 'user' as const,
      algorithm: signed.algorithm,
      publicKey: signed.publicKey,
      signature: signed.signature,
      authenticatorData: signed.authenticatorData,
      clientDataJSON: signed.clientDataJSON,
    })));
  }
  return withSignatures(receipt, await Promise.all(jobs));
}

/** Build the receipt, then attach host signatures when signers are set. */
export async function buildSignedDecisionReceipt(
  input: DecisionReceiptInput,
  signers: { app?: ReceiptAppSigner; passkey?: ReceiptPasskeySigner } = {},
): Promise<ApprovalReceipt> {
  const method = wantsPasskey(input.outcome, input.highStakes, signers.passkey)
    ? 'passkey'
    : input.method;
  const receipt = buildDecisionReceipt({ ...input, method });
  if (!signers.app && !signers.passkey) return receipt;
  return signApprovalReceipt(receipt, signers);
}
