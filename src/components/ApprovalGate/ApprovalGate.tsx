/**
 * ApprovalGate — Human-in-the-loop approval surface.
 *
 * The most a11y-intensive v0 primitive. Implements:
 * - Focus trap when pending (via useFocusTrap)
 * - aria-live announcements for state changes (via useAnnouncer)
 * - role="alertdialog" for screen reader urgency
 * - Countdown timer with escalating visual urgency
 * - Scoped approvals (Stripe SPT pattern)
 * - Simple and staged (preview, confirm, execute) modes
 *
 * @see docs/orchestration/06-technical-specifications.md (Component 2)
 * @see docs/orchestration/05-interface-states.md (ApprovalGate state matrix)
 */

import { useState, useEffect, useCallback, useMemo, useRef, useId } from 'react';
import type React from 'react';
import { getConfidenceLevel } from '../../types/common';
import { IconArrowLeft, IconArrowRight } from '../../utils/icons';
import { useAnnouncer, useFocusTrap, VisuallyHidden } from '../../utils/a11y';
import {
  CHANNEL_DECLARED_LABEL,
  channelBlocksApproval,
  channelKindLabel,
  channelWarningText,
  reachabilityLabel,
} from '../../utils/channel';
import { DEFAULT_APPROVAL_EXPIRY_MS, actorWarning, bindingStatusText, buildDecisionReceipt, buildMandateReceipt, buildSignedDecisionReceipt, counterpartyBannerCopy, requirementsNeedCheck, type AutonomyMode } from '../../utils/receipt';
import type { ReceiptMethod, ReceiptOutcome } from '../../utils/receipt';
import { changeKindLabel, justificationLength, requiredJustificationLength } from '../../utils/triggers';
import type { PresentedPayload } from '../../types/core';
import type { ApprovalGateProps, HandoffContext, StagedStep } from './ApprovalGate.types';
import styles from './ApprovalGate.module.css';

/** Set by the bundler. Declared here so the component build does not depend on Node types. */
declare const process: { env: { NODE_ENV?: string } };

const NOT_SHOWN = 'Not shown';

const MONEY_LINE_LABELS = [
  'Asset',
  'Chain',
  'Source account',
  'Recurring terms',
  'What an out-of-band code approves',
] as const;

interface MoneyRow {
  label: string;
  value: string | null;
  meta?: string;
}

function lineItemValue(payload: PresentedPayload | undefined, label: string): string | null {
  const value = payload?.lineItems?.find((item) => item.label === label)?.value;
  if (typeof value !== 'string' || value.trim() === '') return null;
  return value;
}

function moneyChecklistRows(payload: PresentedPayload | undefined): MoneyRow[] {
  const payee = payload?.payee;
  const amount = payload?.amount;
  const rows: MoneyRow[] = [
    {
      label: 'Payee',
      value: payee ? (payee.displayName ?? payee.identifier) : null,
      meta: payee
        ? (payee.displayName ? `${payee.rail} · ${payee.identifier}` : payee.rail)
        : undefined,
    },
    {
      label: 'Amount',
      value: amount ? `${amount.value} ${amount.currency}` : null,
    },
  ];
  for (const label of MONEY_LINE_LABELS) {
    rows.push({ label, value: lineItemValue(payload, label) });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Status helpers
// ---------------------------------------------------------------------------

const IconCheck = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12"></polyline>
  </svg>
);

const IconX = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"></line>
    <line x1="6" y1="6" x2="18" y2="18"></line>
  </svg>
);

const IconHourglass = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 22h14"></path>
    <path d="M5 2h14"></path>
    <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"></path>
    <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"></path>
  </svg>
);

const STATUS_ICONS: Record<string, React.ReactNode | null> = {
  pending: null,
  approved: <IconCheck />,
  rejected: <IconX />,
  expired: <IconHourglass />,
  handoff_pending: <IconHourglass />,
  handoff_expired: <IconHourglass />,
  handoff_denied: <IconX />,
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Approval Required',
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
  handoff_pending: 'Awaiting Async Approval',
  handoff_expired: 'Handoff Expired',
  handoff_denied: 'Remote Denied',
};

function getContainerClass(status: string): string {
  switch (status) {
    case 'pending': return styles.approvalGatePending;
    case 'approved': return styles.approvalGateApproved;
    case 'rejected': return styles.approvalGateRejected;
    case 'expired': return styles.approvalGateExpired;
    case 'handoff_pending': return `${styles.approvalGatePending} ${styles.handoffPending}`;
    case 'handoff_expired': return styles.approvalGateExpired;
    case 'handoff_denied': return styles.approvalGateRejected;
    default: return '';
  }
}

function getDotClass(status: string): string {
  switch (status) {
    case 'approved': return styles.statusDotApproved;
    case 'rejected':
    case 'handoff_denied': return styles.statusDotRejected;
    case 'expired':
    case 'handoff_expired': return styles.statusDotExpired;
    default: return '';
  }
}

function getIconClass(status: string): string {
  switch (status) {
    case 'pending': return styles.statusIconPending;
    case 'approved': return styles.statusIconApproved;
    case 'rejected': return styles.statusIconRejected;
    case 'expired': return styles.statusIconExpired;
    case 'handoff_pending': return styles.statusIconPending;
    case 'handoff_expired': return styles.statusIconExpired;
    case 'handoff_denied': return styles.statusIconRejected;
    default: return '';
  }
}

function trustLabel(trust: 'trusted' | 'untrusted' | 'unknown'): string {
  if (trust === 'untrusted') return 'Untrusted';
  if (trust === 'trusted') return 'Trusted';
  return 'Unknown';
}

function safeHttpUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}:${s.toString().padStart(2, '0')}` : `${s}s`;
}

/** Staged payments keep Confirm off this long after the payee and amount paint. */
const DEFAULT_MIN_REVIEW_MS = 1500;

function resolveMinReviewMs(value: number | undefined): number {
  if (value == null || !Number.isFinite(value) || value < 0) return DEFAULT_MIN_REVIEW_MS;
  return value;
}

// ---------------------------------------------------------------------------
// ApprovalGate Component
// ---------------------------------------------------------------------------

function AutonomyChoice({
  allowConfirmNone,
  onChoose,
}: {
  allowConfirmNone: boolean;
  onChoose: (mode: AutonomyMode) => void;
}) {
  const [selected, setSelected] = useState<AutonomyMode | ''>('');
  const group = useId();
  const options: { mode: AutonomyMode; label: string }[] = [
    { mode: 'confirm-all', label: 'Confirm every action' },
    { mode: 'confirm-some', label: 'Confirm some' },
  ];
  if (allowConfirmNone) options.push({ mode: 'confirm-none', label: 'Confirm none' });
  return (
    <fieldset className={styles.autonomy}>
      <legend className={styles.scopeTitle}>How much may this agent do without asking?</legend>
      <p className={styles.provenanceNote}>Nothing is selected.</p>
      {options.map((option) => (
        <label key={option.mode} className={styles.autonomyOption}>
          <input
            type="radio"
            name={group}
            value={option.mode}
            checked={selected === option.mode}
            onChange={() => {
              setSelected(option.mode);
              onChoose(option.mode);
            }}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

export function ApprovalGate({
  icon,
  title,
  description,
  agentReasoning,
  agentRecommendation,
  blind = false,
  status = 'pending',
  mode = 'simple',
  minReviewMs,
  confidence,
  timeoutSeconds,
  now,
  scope,
  metadata,
  onApprove,
  onReject,
  onTimeout,
  approvalHandoff,
  onHandoff,
  onHandoffResolved,
  onHandoffExpired,
  pendingApprovalId,
  handoffDeadlineMs,
  receiptId,
  instruction,
  presentedPayload,
  moneyChecklist = false,
  provenance,
  approver,
  presentedAt,
  issuedAt,
  expiresAt,
  justification,
  minJustificationLength,
  triggers,
  previousReceiptHash,
  highStakes,
  approvalChannel,
  changeRequest,
  limits,
  actor,
  requirements,
  termsShown,
  bindingStatus,
  autonomyChoice = false,
  allowConfirmNone = false,
  mandateCriteria,
  firstUse = true,
  onAutonomyChoice,
  oversight,
  counterpartyPolicy,
  onReceipt,
  appSigner,
  passkey,
  className,
}: ApprovalGateProps) {
  const isPending = status === 'pending';
  const isHandoffPending = status === 'handoff_pending';
  const isResolved = status === 'approved' || status === 'rejected' || status === 'expired' || status === 'handoff_expired' || status === 'handoff_denied';

  // Focus trap — active only when pending synchronously
  const trapRef = useFocusTrap<HTMLDivElement>(isPending);

  // Announcer — for async state changes
  const [announce, AnnouncerRegion] = useAnnouncer('assertive');

  // Staged mode state
  const [stagedStep, setStagedStep] = useState<StagedStep>('previewing');
  const [requirementsChecked, setRequirementsChecked] = useState(false);
  const needsRequirementCheck = requirementsNeedCheck(requirements);
  const requirementsReady = !needsRequirementCheck || requirementsChecked;

  // Countdown timer
  const [timeRemaining, setTimeRemaining] = useState<number | null>(
    timeoutSeconds ?? null
  );

  // Announce status changes
  useEffect(() => {
    if (isPending) {
      announce(`Approval required: ${title}`);
    } else if (isHandoffPending) {
      announce(`Handoff pending for: ${title}`);
    } else if (status === 'approved') {
      announce(`Approved: ${title}`);
    } else if (status === 'rejected' || status === 'handoff_denied') {
      announce(`Rejected: ${title}`);
    } else if (status === 'expired' || status === 'handoff_expired') {
      announce(`Approval expired: ${title}`);
    }
  }, [status, title, announce, isPending, isHandoffPending]);

  const whyMinimum = requiredJustificationLength(triggers, minJustificationLength);
  const whyId = useId();
  const reviewStatusId = useId();
  const [why, setWhy] = useState(justification ?? '');
  useEffect(() => {
    setWhy(justification ?? '');
  }, [justification]);
  const whyCount = justificationLength(why);
  const whyReady = whyMinimum === 0 || whyCount >= whyMinimum;
  const recordedWhy = whyMinimum > 0 ? (why.trim() || undefined) : justification;

  const shownAtRef = useRef(presentedAt ?? now ?? Date.now());
  const issuedAtMs = issuedAt ?? presentedAt ?? shownAtRef.current;
  const approvalDeadlineMs = expiresAt ?? issuedAtMs + DEFAULT_APPROVAL_EXPIRY_MS;
  const approvalFiredRef = useRef(false);
  const [approvalLeft, setApprovalLeft] = useState(() => Math.ceil((approvalDeadlineMs - (now ?? Date.now())) / 1000));
  const approvalExpired = approvalLeft <= 0;
  const bindingBlocked = bindingStatus === 'voided' || bindingStatus === 'used';
  const counterpartyCopy = counterpartyPolicy ? counterpartyBannerCopy(counterpartyPolicy.stance) : undefined;
  const paymentPaintedAtRef = useRef<number | null>(null);
  const [reviewClock, setReviewClock] = useState<number | null>(null);
  const paymentFields = presentedPayload?.payee != null && presentedPayload.amount != null;
  const moneyRows = moneyChecklist ? moneyChecklistRows(presentedPayload) : [];
  const missingMoneyLabels = moneyRows.filter((row) => row.value == null).map((row) => row.label).join('\n');
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || missingMoneyLabels === '') return;
    for (const label of missingMoneyLabels.split('\n')) {
      console.warn(`ApprovalGate money checklist: ${label} is not shown.`);
    }
  }, [missingMoneyLabels]);
  if (paymentFields) {
    if (paymentPaintedAtRef.current == null) {
      paymentPaintedAtRef.current = now ?? Date.now();
    }
  } else {
    paymentPaintedAtRef.current = null;
  }
  const shownProvenance = presentedPayload?.provenance ?? provenance;
  const agentChange = changeRequest?.initiator === 'agent';
  const channelRequirement = changeRequest
    ? 'limit-or-permission' as const
    : highStakes ? 'high-stakes' as const : undefined;
  const channelBlocked = channelBlocksApproval(approvalChannel, channelRequirement);
  const channelWarning = approvalChannel ? channelWarningText(approvalChannel) : undefined;
  const untrustedSource = shownProvenance?.trust === 'untrusted';
  const effectiveMode = untrustedSource ? 'staged' : mode;
  const paymentFloor = effectiveMode === 'staged' && paymentFields && isPending && !isHandoffPending;
  const reviewWait = resolveMinReviewMs(minReviewMs);
  const reviewElapsed = paymentPaintedAtRef.current == null
    ? 0
    : (now ?? reviewClock ?? paymentPaintedAtRef.current) - paymentPaintedAtRef.current;
  const reviewReady = !paymentFloor || reviewElapsed >= reviewWait;
  useEffect(() => {
    if (!paymentFloor || now != null) return;
    const painted = paymentPaintedAtRef.current;
    if (painted == null) return;
    const remaining = reviewWait - (Date.now() - painted);
    if (remaining <= 0) {
      setReviewClock(Date.now());
      return;
    }
    const timer = setTimeout(() => setReviewClock(Date.now()), remaining);
    return () => clearTimeout(timer);
  }, [paymentFloor, now, reviewWait]);
  const wasReviewReady = useRef(reviewReady);
  useEffect(() => {
    if (paymentFloor && stagedStep === 'confirming' && reviewReady && !wasReviewReady.current) {
      announce('Payee and amount have been on screen. Confirm to proceed.');
    }
    wasReviewReady.current = reviewReady;
  }, [paymentFloor, stagedStep, reviewReady, announce]);
  const emitReceiptRef = useRef<(outcome: ReceiptOutcome, method: ReceiptMethod) => void | Promise<void>>(() => {});
  const [signing, setSigning] = useState(false);
  const signingRef = useRef(false);
  const [signError, setSignError] = useState<string | null>(null);
  const [handoffInitiated, setHandoffInitiated] = useState(false);
  const handoffContextRef = useRef<HandoffContext | null>(null);
  const prevStatusRef = useRef(status);
  const countdownKeyRef = useRef('');
  const deadlineAtRef = useRef<number | null>(null);
  const expiryFiredRef = useRef(false);

  const fallbackContext = useCallback((deadline: number): HandoffContext => {
    return handoffContextRef.current ?? {
      approvalId: pendingApprovalId || 'unknown',
      action: title,
      confidence,
      deadline,
      timestamp: Date.now(),
    };
  }, [pendingApprovalId, title, confidence]);

  // Start an async handoff once. The timer is cleared on cleanup so StrictMode
  // does not dispatch twice, and the payload uses handoffDeadlineMs when set.
  useEffect(() => {
    if (!isPending || !approvalHandoff || handoffInitiated) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      const deadline = handoffDeadlineMs ?? Date.now() + 24 * 60 * 60 * 1000;
      const ctx: HandoffContext = {
        approvalId: pendingApprovalId || crypto.randomUUID(),
        action: title,
        confidence,
        deadline,
        timestamp: Date.now(),
      };
      handoffContextRef.current = ctx;
      setHandoffInitiated(true);
      onHandoff?.(ctx);
    }, approvalHandoff.timeoutMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isPending, approvalHandoff, handoffInitiated, handoffDeadlineMs, pendingApprovalId, title, confidence, onHandoff]);

  // Fire onHandoffResolved once when a waiting handoff reaches a terminal status.
  useEffect(() => {
    const previous = prevStatusRef.current;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      prevStatusRef.current = status;
      if (previous !== 'handoff_pending') return;
      const ctx = fallbackContext(handoffDeadlineMs ?? Date.now());
      if (status === 'approved') onHandoffResolved?.('approved', ctx);
      if (status === 'rejected' || status === 'handoff_denied') onHandoffResolved?.('denied', ctx);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [status, handoffDeadlineMs, onHandoffResolved, fallbackContext]);

  // One interval keyed on the deadline. A handoff counts down to the deadline
  // sent in onHandoff (handoffDeadlineMs, or 24h when that prop is omitted),
  // not to timeoutSeconds. Callbacks run from the timer, not from a state updater.
  useEffect(() => {
    const active = isPending || isHandoffPending;
    if (now != null) {
      if (active && timeoutSeconds != null) setTimeRemaining(timeoutSeconds);
      return;
    }
    if (!active) return;
    const knownHandoffDeadline = isHandoffPending
      ? (handoffDeadlineMs ?? handoffContextRef.current?.deadline ?? null)
      : null;
    if (!isHandoffPending && timeoutSeconds == null) return;

    const key = isHandoffPending
      ? `handoff:${knownHandoffDeadline ?? '24h'}`
      : `sync:${timeoutSeconds}`;
    if (countdownKeyRef.current !== key) {
      countdownKeyRef.current = key;
      deadlineAtRef.current = isHandoffPending
        ? (knownHandoffDeadline ?? Date.now() + 24 * 60 * 60 * 1000)
        : Date.now() + (timeoutSeconds ?? 0) * 1000;
      expiryFiredRef.current = false;
    }
    const deadlineAt = deadlineAtRef.current;
    if (deadlineAt == null) return;

    let cancelled = false;
    const expire = () => {
      if (cancelled || expiryFiredRef.current) return;
      expiryFiredRef.current = true;
      const finish = (outcome: ReceiptOutcome, method: ReceiptMethod, after: () => void) => {
        const pending = emitReceiptRef.current(outcome, method);
        if (!pending) {
          after();
          return;
        }
        void Promise.resolve(pending).then(after, after);
      };
      if (isHandoffPending) {
        onHandoffExpired?.(fallbackContext(deadlineAt));
        const denied = approvalHandoff?.fallbackBehavior === 'deny';
        void finish(denied ? 'denied' : 'expired', 'handoff', () => {
          if (denied) onReject?.('Handoff expired (fallback: deny)');
        });
      } else {
        void finish('expired', 'click', () => {
          onTimeout?.();
        });
      }
    };

    const tick = () => {
      const left = Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000));
      setTimeRemaining(left);
      if (left <= 0) expire();
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [
    isPending,
    isHandoffPending,
    now,
    timeoutSeconds,
    handoffDeadlineMs,
    handoffInitiated,
    onTimeout,
    onHandoffExpired,
    onReject,
    approvalHandoff,
    fallbackContext,
  ]);

  // Countdown urgency level
  const countdownClass = useMemo(() => {
    if (timeRemaining == null) return '';
    if (timeRemaining <= 10) return styles.countdownUrgent;
    if (timeRemaining <= 60) return styles.countdownWarning;
    return styles.countdownNormal;
  }, [timeRemaining]);

  const emitReceipt = useCallback((outcome: ReceiptOutcome, method: ReceiptMethod): void | Promise<void> => {
    if (!onReceipt) return undefined;
    const input = {
      id: receiptId,
      instruction,
      payload: presentedPayload,
      title,
      description,
      agentReasoning,
      agentRecommendation,
      scope,
      justification: recordedWhy,
      approver,
      outcome,
      method,
      presentedAtMs: presentedPayload?.payee != null && presentedPayload.amount != null && paymentPaintedAtRef.current != null
        ? paymentPaintedAtRef.current
        : (presentedAt ?? shownAtRef.current),
      decidedAtMs: now ?? Date.now(),
      issuedAtMs,
      expiresAtMs: approvalDeadlineMs,
      triggers: changeRequest?.initiator === 'agent'
        ? [...new Set([...(triggers ?? []), 'agent-requested-change'])]
        : triggers,
      provenance: shownProvenance,
      highStakes: Boolean(highStakes) || changeRequest?.initiator === 'agent',
      approvalChannel,
      changeRequest,
      limits,
      actor,
      requirements,
      termsShown,
      oversight,
      counterpartyPolicy,
      previousReceiptHash,
      fallbackId: pendingApprovalId || 'local',
    };
    if (!appSigner && !passkey) {
      onReceipt(buildDecisionReceipt(input));
      return undefined;
    }
    return buildSignedDecisionReceipt(input, { app: appSigner, passkey }).then(onReceipt);
  }, [
    onReceipt,
    receiptId,
    instruction,
    presentedPayload,
    shownProvenance,
    title,
    description,
    agentReasoning,
    agentRecommendation,
    scope,
    recordedWhy,
    approver,
    presentedAt,
    issuedAtMs,
    approvalDeadlineMs,
    now,
    triggers,
    highStakes,
    approvalChannel,
    changeRequest,
    limits,
    actor,
    requirements,
    termsShown,
    oversight,
    counterpartyPolicy,
    previousReceiptHash,
    pendingApprovalId,
    appSigner,
    passkey,
  ]);
  emitReceiptRef.current = emitReceipt;

  useEffect(() => {
    const clock = now ?? Date.now();
    const remain = Math.ceil((approvalDeadlineMs - clock) / 1000);
    if (now != null) {
      setApprovalLeft(remain);
      if (remain <= 0 && isPending && !approvalFiredRef.current) {
        approvalFiredRef.current = true;
        void emitReceiptRef.current('expired', 'click');
      }
      return;
    }
    if (!isPending) return;
    const tick = () => {
      const left = Math.ceil((approvalDeadlineMs - Date.now()) / 1000);
      setApprovalLeft(left);
      if (left <= 0 && !approvalFiredRef.current) {
        approvalFiredRef.current = true;
        void emitReceiptRef.current('expired', 'click');
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [approvalDeadlineMs, isPending, now]);

  const decide = useCallback(async (
    outcome: ReceiptOutcome,
    method: ReceiptMethod,
    after: () => void,
  ) => {
    if (signingRef.current) return;
    signingRef.current = true;
    setSignError(null);
    setSigning(true);
    try {
      await emitReceipt(outcome, method);
      after();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The signature could not be completed.';
      setSignError(message);
      announce(message);
    } finally {
      signingRef.current = false;
      setSigning(false);
    }
  }, [emitReceipt, announce]);

  // Handlers
  const handleApprove = useCallback(() => {
    if (effectiveMode === 'staged' && stagedStep === 'previewing') {
      setStagedStep('confirming');
      announce('Confirm to proceed with approval');
      return;
    }
    if (!whyReady || !reviewReady || channelBlocked || !requirementsReady || approvalExpired || bindingBlocked) return;
    void decide('approved', 'click', () => {
      onApprove?.();
    });
  }, [effectiveMode, stagedStep, onApprove, announce, decide, whyReady, reviewReady, channelBlocked, requirementsReady, approvalExpired, bindingBlocked]);

  const handleReject = useCallback(() => {
    void decide('rejected', isHandoffPending ? 'handoff' : 'click', () => {
      onReject?.();
    });
  }, [onReject, decide, isHandoffPending]);

  const handleBack = useCallback(() => {
    setStagedStep('previewing');
  }, []);

  // Confidence level
  const confidenceLevel = confidence != null ? getConfidenceLevel(confidence) : null;
  const confidenceClass = confidenceLevel
    ? { high: styles.confidenceHigh, medium: styles.confidenceMedium, low: styles.confidenceLow }[confidenceLevel]
    : '';

  // Aria label for the gate
  const ariaLabel = useMemo(() => {
    if (isPending) return `Approval required: ${title}`;
    return `${STATUS_LABELS[status]}: ${title}`;
  }, [isPending, status, title]);

  return (
    <div
      ref={trapRef}
      className={`${styles.approvalGate} ax-card ax-gate ${getContainerClass(status)} ${className ?? ''}`}
      data-ax=""
      role={isPending ? 'alertdialog' : 'region'}
      aria-label={ariaLabel}
      aria-modal={isPending ? true : undefined}
      aria-busy={signing || undefined}
      data-floating={isHandoffPending ? 'true' : 'false'}
    >
      {/* Header */}
      <div className={styles.header}>
        {icon && (
          <span
            className={`${styles.statusIcon} ${getIconClass(status)}`}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
        <div className={styles.headerContent}>
          <p className={`${styles.statusLabel} ax-eyebrow`}>
            <span className={`${styles.statusDot} ${getDotClass(status)}`} aria-hidden="true" />
            {STATUS_LABELS[status]}
          </p>
          <h3 className={`${styles.title} ax-title`}>{title}</h3>
        </div>

        <div className={styles.trailing}>
          {confidence != null && (
            <span
              className={`${styles.confidenceBadge} ax-badge ${confidenceClass}`}
              aria-label={`Confidence: ${confidence}%`}
            >
              {confidence}% confidence
            </span>
          )}
          {(isPending || isHandoffPending) && timeRemaining != null && timeRemaining > 0 && (
            <span
              className={`${styles.countdown} ax-numeric ${countdownClass}`}
              aria-live="polite"
            >
              {formatTime(timeRemaining)}
            </span>
          )}
        </div>
      </div>

      {/* Staged mode indicator */}
      {effectiveMode === 'staged' && isPending && !isHandoffPending && (
        <div className={styles.stageIndicator} aria-label="Approval stages">
          <span className={`${styles.stage} ${stagedStep === 'previewing' ? styles.stageActive : styles.stageCompleted}`}>
            {stagedStep === 'confirming' ? <IconCheck /> : '1.'} Preview
          </span>
          <span className={styles.stageSeparator} aria-hidden="true" />
          <span className={`${styles.stage} ${stagedStep === 'confirming' ? styles.stageActive : ''}`}>
            2. Confirm
          </span>
          <span className={styles.stageSeparator} aria-hidden="true" />
          <span className={styles.stage}>3. Execute</span>
        </div>
      )}

      {/* Body */}
      <div className={styles.body}>
        {autonomyChoice && (
          <AutonomyChoice
            allowConfirmNone={allowConfirmNone}
            onChoose={(mode) => {
              onAutonomyChoice?.(mode);
              onReceipt?.(buildMandateReceipt({
                mode,
                chosenAtMs: Date.now(),
                firstUse,
                criteria: mandateCriteria,
                previousReceiptHash,
                changeRequest,
              }));
            }}
          />
        )}
        {counterpartyCopy && (
          <p className={styles.channelWarning} role="status">
            <strong>{counterpartyCopy.label}.</strong> {counterpartyCopy.description}
          </p>
        )}
        {oversight && (
          <p className={styles.provenanceNote} role="status">
            Oversight profile: {oversight.consequence}, {oversight.agency}, {oversight.oversight}. Derived from settings. Not a compliance claim.
          </p>
        )}
        {triggers?.includes('sponsored-or-conflict') && (
          <p className={styles.channelWarning} role="status">This action needs confirmation. Declared by the integrator.</p>
        )}
        {termsShown && (
          <p className={styles.provenanceNote}>Terms version {termsShown.version}</p>
        )}
        {isPending && (
          <p className={approvalExpired ? styles.channelWarning : styles.provenanceNote} role="status">
            {approvalExpired ? 'Expired' : `Expires in ${formatTime(Math.max(approvalLeft, 0))}`}
          </p>
        )}
        {isPending && bindingBlocked && bindingStatus && (
          <p className={styles.channelWarning} role="status">{bindingStatusText(bindingStatus)}</p>
        )}
        {shownProvenance && (
          <div
            className={untrustedSource ? styles.sourceWarning : styles.provenanceNote}
            role={untrustedSource ? 'status' : undefined}
          >
            {untrustedSource && (
              <p className={styles.sourceWarningTitle}>This instruction came from an untrusted source.</p>
            )}
            <p className={styles.sourceLine}>
              <span className={styles.scopeTitle}>Source</span>
              {' '}
              {shownProvenance.source}
              {shownProvenance.url && (
                <>
                  {' · '}
                  {safeHttpUrl(shownProvenance.url)
                    ? <a className={styles.sourceLink} href={safeHttpUrl(shownProvenance.url) ?? undefined}>{shownProvenance.url}</a>
                    : shownProvenance.url}
                </>
              )}
            </p>
            <p className={styles.sourceLine}>Trust: {trustLabel(shownProvenance.trust)}</p>
          </div>
        )}

        {needsRequirementCheck && (
          <div className={styles.assumed} role="group" aria-label="The agent assumed">
            <p className={styles.channelTitle}>The agent assumed:</p>
            <ul className={styles.assumedList}>
              {requirements?.filter((item) => item.status !== 'confirmed-with-user').map((item) => (
                <li key={`${item.status}:${item.text}`}>{item.text}</li>
              ))}
            </ul>
            <label className={styles.assumedCheck}>
              <input
                type="checkbox"
                checked={requirementsChecked}
                onChange={(event) => setRequirementsChecked(event.target.checked)}
              />
              I checked these
            </label>
          </div>
        )}

        {actor && actorWarning(actor) && (
          <p className={styles.actorWarning} role="status">{actorWarning(actor)}</p>
        )}

        {agentChange && changeRequest && (
          <div className={styles.changeRequest} role="status">
            <p className={styles.channelTitle}>Requested by the agent</p>
            <p className={styles.sourceLine}>{changeKindLabel(changeRequest.kind)}</p>
            <p className={styles.sourceLine}>From {changeRequest.from}</p>
            <p className={styles.sourceLine}>To {changeRequest.to}</p>
          </div>
        )}

        {approvalChannel && (
          <div
            className={channelWarning || channelBlocked ? styles.channelWarning : styles.channelNote}
            role={channelWarning || channelBlocked ? 'status' : undefined}
          >
            <p className={styles.channelTitle}>{channelKindLabel(approvalChannel.kind)}</p>
            <p className={styles.sourceLine}>{CHANNEL_DECLARED_LABEL}</p>
            <p className={styles.sourceLine}>{reachabilityLabel(approvalChannel.agentReachable)}</p>
            {channelWarning && <p className={styles.sourceLine}>{channelWarning}</p>}
            {channelBlocked && <p className={styles.sourceLine}>This approval cannot be completed on this channel.</p>}
          </div>
        )}

        {moneyChecklist ? (
          <div className={styles.payment}>
            {moneyRows.map((row) => (
              <div key={row.label}>
                <div className={styles.scopeTitle}>{row.label}</div>
                <p className={styles.paymentValue}>{row.value ?? NOT_SHOWN}</p>
                {row.meta && <p className={styles.paymentMeta}>{row.meta}</p>}
              </div>
            ))}
          </div>
        ) : (presentedPayload?.payee || presentedPayload?.amount) && (
          <div className={styles.payment}>
            {presentedPayload.payee && (
              <div>
                <div className={styles.scopeTitle}>Payee</div>
                <p className={styles.paymentValue}>
                  {presentedPayload.payee.displayName ?? presentedPayload.payee.identifier}
                </p>
                <p className={styles.paymentMeta}>
                  {presentedPayload.payee.displayName
                    ? `${presentedPayload.payee.rail} · ${presentedPayload.payee.identifier}`
                    : presentedPayload.payee.rail}
                </p>
              </div>
            )}
            {presentedPayload.amount && (
              <div>
                <div className={styles.scopeTitle}>Amount</div>
                <p className={styles.paymentValue}>
                  {presentedPayload.amount.value} {presentedPayload.amount.currency}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Description */}
        {description && (
          <p className={styles.description}>{description}</p>
        )}

        {/* Agent reasoning */}
        {agentReasoning && (
          <div className={styles.reasoning}>
            <div className={styles.reasoningLabel}>Agent Reasoning</div>
            {agentReasoning}
          </div>
        )}

        {agentRecommendation && (!blind || (!isPending && !isHandoffPending)) && (
          <div className={styles.reasoning}>
            <div className={styles.reasoningLabel}>Agent recommends</div>
            {agentRecommendation === 'approved' ? 'Approve' : 'Reject'}
          </div>
        )}

        {/* Scope — Grant Details */}
        {scope && (scope.resourceLimit || scope.durationSeconds || scope.target) && (
          <div className={styles.scope}>
            <div className={styles.scopeTitle}>Grant Details</div>
            <div className={styles.scopeItems}>
              {scope.resourceLimit && (
                <span className={`${styles.scopeBadge} ax-badge`}>
                  Up to {scope.resourceLimit}
                </span>
              )}
              {scope.durationSeconds && (
                <span className={`${styles.scopeBadge} ax-badge ax-numeric`}>
                  Valid for {formatTime(scope.durationSeconds)}
                </span>
              )}
              {scope.target && (
                <span className={`${styles.scopeBadge} ax-badge`}>
                  {scope.target}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Metadata table */}
        {metadata && Object.keys(metadata).length > 0 && (
          <div className={styles.metadata}>
            <table className={styles.metadataTable}>
              <tbody>
                {Object.entries(metadata).map(([key, value]) => (
                  <tr key={key}>
                    <td>{key}</td>
                    <td>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {isPending && whyMinimum > 0 && (
          <div className={styles.why}>
            <label className={styles.whyLabel} htmlFor={whyId}>Why are you approving this?</label>
            <textarea
              id={whyId}
              className={styles.whyInput}
              value={why}
              onChange={(event) => setWhy(event.target.value)}
              aria-describedby={`${whyId}-count`}
              aria-invalid={whyCount > 0 && !whyReady ? true : undefined}
              required
            />
            <p id={`${whyId}-count`} className={whyReady ? `${styles.whyCount} ${styles.whyCountMet}` : styles.whyCount}>
              {whyCount} of {whyMinimum} characters
            </p>
          </div>
        )}
      </div>

      {/* Actions — only visible when pending */}
      {isPending && (
        <div className={styles.actions}>
          {paymentFloor && !reviewReady && (
            <p id={reviewStatusId} className={styles.reviewWait} role="status">
              Confirm waits until the payee and the amount have been on screen.
            </p>
          )}
          {/* Staged: back button when confirming */}
          {effectiveMode === 'staged' && stagedStep === 'confirming' && (
            <button
              className={`${styles.btn} ${styles.btnSecondary}`}
              onClick={handleBack}
              type="button"
              disabled={signing}
            >
              <IconArrowLeft /> Back
            </button>
          )}

          <button
            className={`${styles.btn} ${styles.btnReject}`}
            onClick={handleReject}
            type="button"
            disabled={signing}
          >
            Reject
          </button>

          <span className={styles.actionsSpacerRight} />

          <button
            className={`${styles.btn} ${styles.btnApprove}`}
            onClick={handleApprove}
            type="button"
            disabled={signing || approvalExpired || bindingBlocked || ((effectiveMode !== 'staged' || stagedStep === 'confirming') && !whyReady) || (paymentFloor && stagedStep === 'confirming' && !reviewReady) || (channelBlocked && !(effectiveMode === 'staged' && stagedStep === 'previewing')) || (!requirementsReady && !(effectiveMode === 'staged' && stagedStep === 'previewing'))}
            aria-describedby={[
              whyMinimum > 0 ? `${whyId}-count` : null,
              paymentFloor && !reviewReady ? reviewStatusId : null,
            ].filter((id): id is string => id != null).join(' ') || undefined}
          >
            {effectiveMode === 'staged' && stagedStep === 'previewing'
              ? <>Preview and continue <IconArrowRight /></>
              : effectiveMode === 'staged' && stagedStep === 'confirming'
                ? <>Confirm and execute <IconCheck /></>
                : 'Approve'}
            </button>
          {signing && <p className={styles.signWait} role="status">Waiting for a signature</p>}
          {signError && <p className={styles.signError} role="alert">{signError}</p>}
        </div>
      )}

      {/* Handoff Non-Blocking UI */}
      {isHandoffPending && (
        <div className={styles.actions}>
          <div className={styles.handoffMessage}>
            Request sent to mobile device
          </div>
          <span className={styles.actionsSpacerRight} />
          <button
            className={`${styles.btn} ${styles.btnSecondary}`}
            onClick={handleReject}
            type="button"
            title="Cancel request"
            disabled={signing}
          >
            Cancel
          </button>
        </div>
      )}

      {/* Resolved state banner */}
      {isResolved && (
        <div
          className={`ax-resolution ${styles.resolvedBanner} ${
            status === 'approved'
              ? styles.resolvedApproved
              : (status === 'rejected' || status === 'handoff_denied')
                ? styles.resolvedRejected
                : styles.resolvedExpired
          }`}
        >
          {(icon || STATUS_ICONS[status]) && <span>{icon || STATUS_ICONS[status]}</span>} {STATUS_LABELS[status]}
        </div>
      )}

      <VisuallyHidden>
        <AnnouncerRegion />
      </VisuallyHidden>
    </div>
  );
}
