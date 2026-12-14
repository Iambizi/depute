import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect } from 'vitest';
import { DecisionRecord } from './DecisionRecord';
import { buildReceipt } from '../../utils/receipt';

describe('DecisionRecord', () => {
  const defaultProps = {
    decision: 'approved' as const,
    approver: {
      name: 'Alice System',
      role: 'Compliance Officer',
      timestamp: new Date('2026-03-20T10:00:00Z'),
    },
    agentContext: {
      intent: 'Transfer $10,000 to Vendor X',
    },
  };

  it('says a mandate-covered action ran under a standing approval', () => {
    const receipt = buildReceipt({
      id: 'covered',
      instruction: 'Buy 40 USD of ETH',
      payload: { title: 'Buy 40 USD of ETH' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-11-16T12:00:00.000Z',
        presentedAt: '2026-11-16T12:00:00.000Z',
      },
      authorizedBy: {
        mandateReceiptHash: 'sha256:' + 'cd'.repeat(32),
        coveredBy: 'under max 100 USD, before Dec 1',
        checkedAt: '2026-11-01T12:00:00.000Z',
      },
    });
    render(<DecisionRecord {...defaultProps} approvalReceipt={receipt} />);
    expect(screen.getByText('Ran under your standing approval from 2026-11-01.')).toBeInTheDocument();
    expect(screen.getByText(/under max 100 USD, before Dec 1/)).toBeInTheDocument();
    expect(screen.queryByText(/approved by you/i)).not.toBeInTheDocument();
  });

  it('renders the core decision data correctly', () => {
    render(<DecisionRecord {...defaultProps} />);
    
    // Header & Status
    expect(screen.getByText('Decision Record')).toBeInTheDocument();
    expect(screen.getByText('approved')).toBeInTheDocument();
    
    // Approver details
    expect(screen.getByText(/Alice System/)).toBeInTheDocument();
    expect(screen.getByText(/\(Compliance Officer\)/)).toBeInTheDocument();
    
    // Agent context
    expect(screen.getByText('Transfer $10,000 to Vendor X')).toBeInTheDocument();
  });

  it('formats string timestamps correctly', () => {
    render(
      <DecisionRecord
        {...defaultProps}
        approver={{
          ...defaultProps.approver,
          timestamp: '2026-03-20T12:00:00Z',
        }}
      />
    );
    // Since timestamp formatting is localized, we just check that standard text renders
    // without throwing an error
    expect(screen.getByText(/2026/)).toBeInTheDocument();
  });

  it('renders optional policy and reasoning when provided', () => {
    render(
      <DecisionRecord
        {...defaultProps}
        agentContext={{
          intent: 'Elevate privileges',
          policyInvoked: 'SEC-004: Strict Access',
        }}
        humanReasoning="Reviewed access logs, looks legitimate."
      />
    );
    
    expect(screen.getByText('SEC-004: Strict Access')).toBeInTheDocument();
    expect(screen.getByText('Reviewed access logs, looks legitimate.')).toBeInTheDocument();
  });

  it('applies decision-specific styling classes', () => {
    render(<DecisionRecord {...defaultProps} decision="rejected" />);
    const rejectedBadge = screen.getByText('rejected');
    expect(rejectedBadge.className).toMatch(/rejected/);

    render(<DecisionRecord {...defaultProps} decision="modified" />);
    const modifiedBadge = screen.getByText('modified');
    expect(modifiedBadge.className).toMatch(/modified/);
  });

  it('renders a scheduled payment as recorded, not as a person approving', () => {
    const receipt = buildReceipt({
      id: 'routine-pay',
      instruction: 'Pay Northwind Supplies 240.00 USD',
      payload: { title: 'Pay Northwind Supplies' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-12-14T08:00:00.000Z',
        presentedAt: '2026-12-14T08:00:00.000Z',
        decidedBy: { by: 'schedule', rule: 'Monthly invoice routine' },
      },
    });
    render(
      <DecisionRecord
        decision="approved"
        approver={defaultProps.approver}
        agentContext={{ intent: 'Pay Northwind Supplies 240.00 USD' }}
        humanReasoning="I looked at this."
        approvalReceipt={receipt}
      />,
    );
    expect(screen.getByText('Ran without a prompt · allowed by a schedule (declared).')).toBeInTheDocument();
    expect(screen.getByText(/Monthly invoice routine/)).toBeInTheDocument();
    expect(screen.getByText('Recorded')).toBeInTheDocument();
    expect(screen.queryByText('approved')).not.toBeInTheDocument();
    expect(screen.queryByText('Approver')).not.toBeInTheDocument();
    expect(screen.queryByText('Alice System')).not.toBeInTheDocument();
    expect(screen.queryByText('I looked at this.')).not.toBeInTheDocument();
    expect(screen.queryByText(/shown/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('shows the standing-grant link and does not stamp a missing decidedBy as human', () => {
    const mandate = {
      mandateReceiptHash: 'sha256:' + 'ab'.repeat(32),
      coveredBy: 'under max 100 USD, before Dec 1',
      checkedAt: '2026-11-01T12:00:00.000Z',
    };
    const standing = buildReceipt({
      id: 'grant',
      instruction: 'Buy 40 USD of ETH',
      payload: { title: 'Buy 40 USD of ETH' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-12-14T08:00:00.000Z',
        presentedAt: '2026-12-14T08:00:00.000Z',
        decidedBy: { by: 'standing-grant' },
      },
      authorizedBy: mandate,
    });
    const { unmount } = render(
      <DecisionRecord
        decision="approved"
        agentContext={{ intent: 'Buy 40 USD of ETH' }}
        approvalReceipt={standing}
      />,
    );
    expect(screen.getByText('Ran without a prompt · allowed by a standing grant (declared).')).toBeInTheDocument();
    expect(screen.getByText('Ran under your standing approval from 2026-11-01.')).toBeInTheDocument();
    expect(screen.getByText(/under max 100 USD, before Dec 1/)).toBeInTheDocument();
    expect(screen.queryByText('Approver')).not.toBeInTheDocument();
    expect(screen.queryByText(/approved by you/i)).not.toBeInTheDocument();
    unmount();

    const unrecorded = buildReceipt({
      id: 'older',
      instruction: 'Buy 40 USD of ETH',
      payload: { title: 'Buy 40 USD of ETH' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-12-14T08:00:00.000Z',
        presentedAt: '2026-12-14T08:00:00.000Z',
      },
      authorizedBy: mandate,
    });
    render(<DecisionRecord {...defaultProps} approvalReceipt={unrecorded} />);
    expect(screen.queryByText(/Ran without a prompt/)).not.toBeInTheDocument();
    expect(screen.getByText('Ran under your standing approval from 2026-11-01.')).toBeInTheDocument();
  });

  it('shows the approval receipt hash and reports a mismatch', async () => {
    const user = userEvent.setup();
    const receipt = buildReceipt({
      id: 'r-9',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-10-28T16:00:00.000Z',
        presentedAt: '2026-10-28T16:00:00.000Z',
        reviewDurationMs: 0,
      },
    });
    render(<DecisionRecord {...defaultProps} approvalReceipt={{ ...receipt, instruction: 'Changed' }} />);
    expect(screen.getByText(receipt.receiptHash)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Verify hash' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Hash does not match');
  });
});
