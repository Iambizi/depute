import { useState } from 'react';
import { receiptCheckLabel, verify, type ApprovalReceipt, type DecidedBySource } from '../../utils/receipt';
import { createReceiptVerifier } from '../../utils/receiptSign';
import { downloadApprovalReceipt } from '../../utils/receiptDownload';
import styles from './DecisionRecord.module.css';

function unpromptedLine(by: Exclude<DecidedBySource, 'human'>): string {
  if (by === 'standing-grant') return 'Ran without a prompt · allowed by a standing grant (declared).';
  if (by === 'automated-review') return 'Ran without a prompt · allowed by automated review (declared).';
  if (by === 'schedule') return 'Ran without a prompt · allowed by a schedule (declared).';
  return 'Ran without a prompt · allowed by policy (declared).';
}

export interface DecisionRecordProps {
  /** The final human decision. Hidden when the receipt names a non-human `decidedBy`. */
  decision: 'approved' | 'rejected' | 'modified';
  /**
   * The human who made the decision. Optional when the receipt's `decidedBy.by`
   * is not `human`. The record does not show this block in that case.
   */
  approver?: {
    name: string;
    role?: string;
    timestamp: Date | string;
  };
  /** The agent context at the time of the decision */
  agentContext: {
    intent: string;
    policyInvoked?: string;
  };
  /** Optional human reasoning for the decision */
  humanReasoning?: string;
  /**
   * Hashed approval receipt. The record displays its hash, checks it,
   * and can download the JSON. It does not sign.
   */
  approvalReceipt?: ApprovalReceipt;
  /** Optional CSS class name */
  className?: string;
}

export function DecisionRecord({
  decision,
  approver,
  agentContext,
  humanReasoning,
  approvalReceipt,
  className = '',
}: DecisionRecordProps) {
  const [hashCheck, setHashCheck] = useState<string | null>(null);
  const decidedBy = approvalReceipt?.decision.decidedBy;
  const unpromptedBy = decidedBy != null && decidedBy.by !== 'human' ? decidedBy.by : null;
  const formattedDate = approver == null
    ? null
    : typeof approver.timestamp === 'string'
      ? new Date(approver.timestamp).toLocaleString()
      : approver.timestamp.toLocaleString();

  return (
    <div className={`${styles.container} ax-card ${className}`} data-ax="" data-testid="ax-decision-record">
      <div className={styles.header}>
        <div className={styles.title}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          Decision Record
        </div>
        <div className={`${styles.badge} ${unpromptedBy ? styles.recorded : styles[decision]}`}>
          {unpromptedBy ? 'Recorded' : decision}
        </div>
      </div>

      <div className={styles.body}>
        {approver && formattedDate && !unpromptedBy && (
          <div className={styles.grid}>
            <div className={styles.section}>
              <span className={styles.label}>Approver</span>
              <span className={styles.value}>
                {approver.name} {approver.role && <span style={{ color: 'var(--ax-text-tertiary)' }}>({approver.role})</span>}
              </span>
            </div>
            <div className={styles.section}>
              <span className={styles.label}>Timestamp</span>
              <span className={styles.valueMono} suppressHydrationWarning>{formattedDate}</span>
            </div>
          </div>
        )}

        <div className={styles.section}>
          <span className={styles.label}>Agent Intent</span>
          <span className={styles.value}>{agentContext.intent}</span>
        </div>

        {agentContext.policyInvoked && (
          <div className={styles.section}>
            <span className={styles.label}>Policy Invoked</span>
            <span className={styles.valueMono}>{agentContext.policyInvoked}</span>
          </div>
        )}

        {humanReasoning && !unpromptedBy && (
          <div className={styles.section}>
            <span className={styles.label}>Stated Reasoning</span>
            <div className={styles.reasoning}>{humanReasoning}</div>
          </div>
        )}

        {unpromptedBy && decidedBy && (
          <div className={styles.section}>
            <span className={styles.label}>Allowed by</span>
            <p className={styles.value}>{unpromptedLine(unpromptedBy)}</p>
            {decidedBy.rule && <p className={styles.value}>{decidedBy.rule} Declared by the host.</p>}
          </div>
        )}

        {approvalReceipt?.authorizedBy && (
          <div className={styles.section}>
            <span className={styles.label}>Standing approval</span>
            <p className={styles.value}>
              Ran under your standing approval from {approvalReceipt.authorizedBy.checkedAt.slice(0, 10)}.
            </p>
            <p className={styles.value}>{approvalReceipt.authorizedBy.coveredBy} Declared by the host.</p>
            {approvalReceipt.authorizedBy.quote && (
              <p className={styles.value}>Declared quote: {approvalReceipt.authorizedBy.quote}</p>
            )}
          </div>
        )}

        {approvalReceipt && (
          <div className={styles.section}>
            <span className={styles.label}>Receipt hash</span>
            <code className={styles.hashFull}>{approvalReceipt.receiptHash}</code>
            <div className={styles.proofActions}>
              <button type="button" className="ax-btn ax-btn-secondary ax-btn-sm" onClick={() => downloadApprovalReceipt(approvalReceipt)}>
                Export JSON
              </button>
              <button
                type="button"
                className="ax-btn ax-btn-secondary ax-btn-sm"
                onClick={() => {
                  void verify(approvalReceipt, createReceiptVerifier()).then((result) => {
                    setHashCheck(receiptCheckLabel(result));
                  });
                }}
              >
                Verify hash
              </button>
              {hashCheck && <span role="status">{hashCheck}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
