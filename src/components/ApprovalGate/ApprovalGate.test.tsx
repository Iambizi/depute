import { StrictMode } from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApprovalGate } from './ApprovalGate';

describe('ApprovalGate', () => {
  describe('money checklist', () => {
    const paymentPayload = {
      title: 'Pay a new vendor',
      payee: { rail: 'ach', identifier: '021000021:9981', displayName: 'Northwind Supplies' },
      amount: { value: '240.00', currency: 'USD' },
    };

    it('stays off unless the host opts in', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      render(<ApprovalGate title="Pay a new vendor" presentedPayload={paymentPayload} />);
      expect(screen.getByText('Northwind Supplies')).toBeInTheDocument();
      expect(screen.getByText('240.00 USD')).toBeInTheDocument();
      expect(screen.queryByText('Not shown')).not.toBeInTheDocument();
      expect(screen.queryByText('Asset')).not.toBeInTheDocument();
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('shows each missing row and warns in development', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      render(
        <ApprovalGate
          title="Pay a new vendor"
          moneyChecklist
          presentedPayload={paymentPayload}
          onApprove={onApprove}
        />,
      );
      expect(screen.getByText('Northwind Supplies')).toBeInTheDocument();
      expect(screen.getByText('240.00 USD')).toBeInTheDocument();
      expect(screen.getAllByText('Not shown')).toHaveLength(5);
      expect(screen.queryByText(/settlement destination/i)).not.toBeInTheDocument();
      for (const label of ['Asset', 'Chain', 'Source account', 'Recurring terms', 'What an out-of-band code approves']) {
        expect(warn).toHaveBeenCalledWith(`ApprovalGate money checklist: ${label} is not shown.`);
      }
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onApprove).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('shows declared line items when every row is present', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      render(
        <ApprovalGate
          title="Pay a new vendor"
          moneyChecklist
          presentedPayload={{
            ...paymentPayload,
            lineItems: [
              { label: 'Asset', value: 'USDC' },
              { label: 'Chain', value: 'Base' },
              { label: 'Source account', value: 'Agent wallet' },
              { label: 'Recurring terms', value: 'Once' },
              { label: 'What an out-of-band code approves', value: 'This merchant and 240.00 USD' },
            ],
          }}
        />,
      );
      expect(screen.getByText('USDC')).toBeInTheDocument();
      expect(screen.getByText('Base')).toBeInTheDocument();
      expect(screen.getByText('Agent wallet')).toBeInTheDocument();
      expect(screen.getByText('Once')).toBeInTheDocument();
      expect(screen.getByText('This merchant and 240.00 USD')).toBeInTheDocument();
      expect(screen.queryByText('Not shown')).not.toBeInTheDocument();
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });
  });

  describe('rendering', () => {
    it('renders with required props', () => {
      render(<ApprovalGate title="Approve Transaction" />);
      expect(screen.getByRole('heading', { name: 'Approve Transaction' })).toBeInTheDocument();
      expect(screen.getByText('Approval Required')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    });

    it('renders with all optional props', () => {
      render(
        <ApprovalGate
          title="Send Email"
          description="Send to 5 users"
          agentReasoning="They requested it"
          confidence={95}
          scope={{ resourceLimit: '5 emails', target: 'Users' }}
          metadata={{ 'IP Address': '127.0.0.1' }}
          timeoutSeconds={120}
        />
      );
      expect(screen.getByText('Send to 5 users')).toBeInTheDocument();
      expect(screen.getByText('They requested it')).toBeInTheDocument();
      expect(screen.getByText('95% confidence')).toBeInTheDocument();
      expect(screen.getByText('Up to 5 emails')).toBeInTheDocument();
      expect(screen.getByText('127.0.0.1')).toBeInTheDocument();
      expect(screen.getByText('2:00')).toBeInTheDocument();
    });

    it('renders empty metadata gracefully', () => {
      const { container } = render(<ApprovalGate title="Test" metadata={{}} />);
      expect(container.querySelector('table')).not.toBeInTheDocument();
    });
    
    it('applies custom className', () => {
      render(<ApprovalGate title="Test" className="custom-gate" />);
      expect(screen.getByRole('alertdialog')).toHaveClass('custom-gate');
    });
  });

  describe('states', () => {
    it('displays pending state correctly', () => {
      render(<ApprovalGate title="Test" status="pending" />);
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    });

    it('displays approved state correctly', () => {
      render(<ApprovalGate title="Test" status="approved" />);
      expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
      // Wait for resolved banner text
      expect(screen.getAllByText('Approved').length).toBeGreaterThan(0);
    });

    it('displays rejected state correctly', () => {
      render(<ApprovalGate title="Test" status="rejected" />);
      expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
      expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0);
    });

    it('displays expired state correctly', () => {
      render(<ApprovalGate title="Test" status="expired" />);
      expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
      expect(screen.getAllByText('Expired').length).toBeGreaterThan(0);
    });
  });

  describe('interactions', () => {
    it('emits a hashed receipt when Approve is clicked', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      render(
        <ApprovalGate
          title="Pay vendor"
          description="Invoice 104"
          now={Date.parse('2026-10-28T16:00:00.000Z')}
          presentedAt={Date.parse('2026-10-28T15:59:58.000Z')}
          approver={{ id: 'alice', name: 'Alice' }}
          receiptId="r-1"
          onReceipt={onReceipt}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onReceipt).toHaveBeenCalledTimes(1);
      const receipt = onReceipt.mock.calls[0][0];
      expect(receipt.decision.outcome).toBe('approved');
      expect(receipt.decision.approver).toEqual({ id: 'alice', name: 'Alice', method: 'click' });
      expect(receipt.decision.reviewDurationMs).toBe(2000);
      expect(receipt.receiptHash.startsWith('sha256:')).toBe(true);
      expect(receipt.presented.payload.title).toBe('Pay vendor');
    });

    it('records agreement on the receipt and hides the recommendation while blind', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      const { rerender } = render(
        <ApprovalGate
          title="Pay vendor"
          agentReasoning="The invoice matches the grant."
          agentRecommendation="approved"
          blind
          now={Date.parse('2026-10-28T16:00:00.000Z')}
          presentedAt={Date.parse('2026-10-28T16:00:00.000Z')}
          onReceipt={onReceipt}
        />,
      );
      expect(screen.getByText('The invoice matches the grant.')).toBeInTheDocument();
      expect(screen.queryByText('Agent recommends')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onReceipt.mock.calls[0][0].decision.agreed).toBe(true);
      expect(onReceipt.mock.calls[0][0].decision.humanChoice).toBe('approved');

      rerender(
        <ApprovalGate
          title="Pay vendor"
          agentRecommendation="rejected"
          status="approved"
        />,
      );
      expect(screen.getByText('Reject')).toBeInTheDocument();
    });

    it('keeps approve on one click when no payment trigger fired', () => {
      render(<ApprovalGate title="Send email" />);
      expect(screen.queryByRole('textbox', { name: 'Why are you approving this?' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });

    it('requires 100 characters before approve when a payment trigger fired', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      const onReject = vi.fn();
      const onReceipt = vi.fn();
      render(
        <ApprovalGate
          title="Pay vendor"
          triggers={['new-payee']}
          now={2_000}
          presentedAt={1_000}
          onApprove={onApprove}
          onReject={onReject}
          onReceipt={onReceipt}
        />,
      );
      const approve = screen.getByRole('button', { name: 'Approve' });
      const why = screen.getByRole('textbox', { name: 'Why are you approving this?' });
      expect(approve).toBeDisabled();
      expect(screen.getByText('0 of 100 characters')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Reject' }));
      expect(onReject).toHaveBeenCalledTimes(1);
      expect(onApprove).not.toHaveBeenCalled();

      await user.click(why);
      await user.paste('x'.repeat(99));
      expect(approve).toBeDisabled();
      await user.paste('y');
      expect(approve).toBeEnabled();
      await user.click(approve);
      expect(onApprove).toHaveBeenCalledTimes(1);
      expect(onReceipt.mock.calls[1][0].decision.justification).toHaveLength(100);
    });

    it('uses the host minimum when that prop is set', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      render(
        <ApprovalGate
          title="Pay vendor"
          minJustificationLength={4}
          onApprove={onApprove}
        />,
      );
      const approve = screen.getByRole('button', { name: 'Approve' });
      expect(approve).toBeDisabled();
      await user.click(screen.getByRole('textbox', { name: 'Why are you approving this?' }));
      await user.paste('paid');
      expect(approve).toBeEnabled();
      await user.click(approve);
      expect(onApprove).toHaveBeenCalledTimes(1);
    });

    it('signs with the app key, and with a passkey only when the approval is high-stakes', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      const onApprove = vi.fn();
      const appSigner = { sign: vi.fn(async () => ({ publicKey: 'app-key', signature: 'app-sig' })) };
      const passkey = {
        sign: vi.fn(async () => ({
          algorithm: 'ES256',
          publicKey: 'user-key',
          signature: 'user-sig',
          authenticatorData: 'auth',
          clientDataJSON: 'client',
        })),
      };
      const { rerender } = render(
        <ApprovalGate
          title="Pay vendor"
          now={1_700_000_002_000}
          presentedAt={1_700_000_000_000}
          approver={{ id: 'alice' }}
          onReceipt={onReceipt}
          onApprove={onApprove}
          appSigner={appSigner}
          passkey={passkey}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(passkey.sign).not.toHaveBeenCalled();
      expect(onReceipt.mock.calls[0][0].signatures).toEqual([
        { signerType: 'app', algorithm: 'Ed25519', publicKey: 'app-key', signature: 'app-sig' },
      ]);
      expect(onReceipt.mock.calls[0][0].decision.approver.method).toBe('click');
      expect(onApprove).toHaveBeenCalledTimes(1);

      rerender(
        <ApprovalGate
          title="Pay vendor"
          now={1_700_000_002_000}
          presentedAt={1_700_000_000_000}
          approver={{ id: 'alice' }}
          onReceipt={onReceipt}
          onApprove={onApprove}
          appSigner={appSigner}
          passkey={passkey}
          highStakes
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(passkey.sign).toHaveBeenCalledTimes(1);
      expect(onReceipt.mock.calls[1][0].decision.approver.method).toBe('passkey');
      expect(onReceipt.mock.calls[1][0].signatures.map((entry: { signerType: string }) => entry.signerType)).toEqual(['app', 'user']);
    });

    it('does not approve when the app signer fails', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      render(
        <ApprovalGate
          title="Pay vendor"
          onReceipt={vi.fn()}
          onApprove={onApprove}
          appSigner={{ sign: async () => { throw new Error('App key refused the receipt.'); } }}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onApprove).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('App key refused the receipt.');
    });

    it('calls onApprove when Approve is clicked in simple mode', async () => {
      const user = userEvent.setup();
      const handleApprove = vi.fn();
      render(<ApprovalGate title="Test" onApprove={handleApprove} />);
      
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(handleApprove).toHaveBeenCalledTimes(1);
    });

    it('calls onReject when Reject is clicked', async () => {
      const user = userEvent.setup();
      const handleReject = vi.fn();
      render(<ApprovalGate title="Test" onReject={handleReject} />);
      
      await user.click(screen.getByRole('button', { name: 'Reject' }));
      expect(handleReject).toHaveBeenCalledTimes(1);
    });

    it('handles staged mode preview -> confirm -> execute flow', async () => {
      const user = userEvent.setup();
      const handleApprove = vi.fn();
      render(<ApprovalGate title="Test" mode="staged" onApprove={handleApprove} />);
      
      const continueBtn = screen.getByRole('button', { name: 'Preview and continue' });
      await user.click(continueBtn);
      
      // Now should show Confirm & Execute and Back buttons
      const confirmBtn = screen.getByRole('button', { name: 'Confirm and execute' });
      expect(confirmBtn).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Back' }));
      expect(screen.getByRole('button', { name: 'Preview and continue' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Preview and continue' }));
      await user.click(screen.getByRole('button', { name: 'Confirm and execute' }));
      
      expect(handleApprove).toHaveBeenCalledTimes(1);
    });

    const paymentPayload = {
      title: 'Pay a new vendor',
      payee: { rail: 'ach', identifier: '021000021:9981', displayName: 'Northwind Supplies' },
      amount: { value: '240.00', currency: 'USD' },
    };

    it('approves a simple payment immediately and records review time from paint', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      const onReceipt = vi.fn();
      render(
        <ApprovalGate
          title="Pay a new vendor"
          now={5_000}
          presentedAt={0}
          presentedPayload={paymentPayload}
          onApprove={onApprove}
          onReceipt={onReceipt}
        />,
      );
      expect(screen.getByText('Northwind Supplies')).toBeInTheDocument();
      expect(screen.getByText('ach · 021000021:9981')).toBeInTheDocument();
      expect(screen.getByText('240.00 USD')).toBeInTheDocument();
      expect(screen.queryByText(/Confirm waits until the payee/)).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onApprove).toHaveBeenCalledTimes(1);
      expect(onReceipt.mock.calls[0][0].decision.reviewDurationMs).toBe(0);
    });

    it('keeps confirm off until a staged payment has shown the payee and the amount', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      const onReject = vi.fn();
      const onReceipt = vi.fn();
      const start = 1_700_000_000_000;
      const gate = (now: number) => (
        <ApprovalGate
          title="Pay a new vendor"
          mode="staged"
          now={now}
          presentedAt={start - 60_000}
          presentedPayload={paymentPayload}
          onApprove={onApprove}
          onReject={onReject}
          onReceipt={onReceipt}
        />
      );
      const { rerender } = render(gate(start));
      expect(screen.getByText('Northwind Supplies')).toBeInTheDocument();
      expect(screen.getByText('240.00 USD')).toBeInTheDocument();
      expect(screen.getByText('Confirm waits until the payee and the amount have been on screen.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Preview and continue' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();

      await user.click(screen.getByRole('button', { name: 'Preview and continue' }));
      const confirm = screen.getByRole('button', { name: 'Confirm and execute' });
      expect(confirm).toBeDisabled();
      fireEvent.click(confirm);
      expect(onApprove).not.toHaveBeenCalled();

      rerender(gate(start + 1499));
      expect(screen.getByRole('button', { name: 'Confirm and execute' })).toBeDisabled();

      rerender(gate(start + 1500));
      const ready = screen.getByRole('button', { name: 'Confirm and execute' });
      expect(ready).toBeEnabled();
      expect(screen.queryByText('Confirm waits until the payee and the amount have been on screen.')).not.toBeInTheDocument();
      await user.click(ready);
      expect(onApprove).toHaveBeenCalledTimes(1);
      expect(onReceipt.mock.calls[0][0].decision.reviewDurationMs).toBe(1500);
    });

    it('lets confirm proceed once a staged payment has painted when minReviewMs is 0', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      render(
        <ApprovalGate
          title="Pay a new vendor"
          mode="staged"
          minReviewMs={0}
          now={1_700_000_000_000}
          presentedPayload={paymentPayload}
          onApprove={onApprove}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Preview and continue' }));
      const confirm = screen.getByRole('button', { name: 'Confirm and execute' });
      expect(confirm).toBeEnabled();
      await user.click(confirm);
      expect(onApprove).toHaveBeenCalledTimes(1);
    });

    it('does not ask for a passkey before the staged payment review floor', async () => {
      const user = userEvent.setup();
      const passkey = {
        sign: vi.fn(async () => ({
          algorithm: 'ES256',
          publicKey: 'user-key',
          signature: 'user-sig',
          authenticatorData: 'auth',
          clientDataJSON: 'client',
        })),
      };
      const start = 1_700_000_000_000;
      const gate = (now: number) => (
        <ApprovalGate
          title="Pay a new vendor"
          mode="staged"
          highStakes
          now={now}
          presentedPayload={paymentPayload}
          onReceipt={vi.fn()}
          appSigner={{ sign: async () => ({ publicKey: 'app-key', signature: 'app-sig' }) }}
          passkey={passkey}
        />
      );
      const { rerender } = render(gate(start));
      await user.click(screen.getByRole('button', { name: 'Preview and continue' }));
      fireEvent.click(screen.getByRole('button', { name: 'Confirm and execute' }));
      expect(passkey.sign).not.toHaveBeenCalled();
      rerender(gate(start + 1500));
      await user.click(screen.getByRole('button', { name: 'Confirm and execute' }));
      expect(passkey.sign).toHaveBeenCalledTimes(1);
    });

    it('enables confirm after the review floor when the host does not pass now', async () => {
      vi.useFakeTimers();
      const onApprove = vi.fn();
      try {
        render(
          <ApprovalGate
            title="Pay a new vendor"
            mode="staged"
            presentedPayload={paymentPayload}
            onApprove={onApprove}
          />,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Preview and continue' }));
        expect(screen.getByRole('button', { name: 'Confirm and execute' })).toBeDisabled();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1499);
        });
        expect(screen.getByRole('button', { name: 'Confirm and execute' })).toBeDisabled();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1);
        });
        const confirm = screen.getByRole('button', { name: 'Confirm and execute' });
        expect(confirm).toBeEnabled();
        fireEvent.click(confirm);
        await act(async () => {
          await Promise.resolve();
        });
        expect(onApprove).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('shows an untrusted source, forces staged mode, and stores provenance on the receipt', async () => {
      const user = userEvent.setup();
      const onApprove = vi.fn();
      const onReceipt = vi.fn();
      const provenance = { source: 'forwarded email', url: 'https://example.com/invoice', trust: 'untrusted' as const };
      render(
        <ApprovalGate
          title="Pay a forwarded invoice"
          mode="simple"
          provenance={provenance}
          now={1_700_000_000_000}
          onApprove={onApprove}
          onReceipt={onReceipt}
        />,
      );
      expect(screen.getByText('This instruction came from an untrusted source.')).toBeInTheDocument();
      expect(screen.getByText('forwarded email', { exact: false })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'https://example.com/invoice' })).toHaveAttribute('href', 'https://example.com/invoice');
      expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Preview and continue' }));
      expect(onApprove).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Confirm and execute' }));
      expect(onApprove).toHaveBeenCalledTimes(1);
      expect(onReceipt.mock.calls[0][0].provenance).toEqual(provenance);
    });

    it('keeps a trusted source on one click and lets the presented payload win', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      const payloadProvenance = { source: 'customer session', trust: 'trusted' as const };
      render(
        <ApprovalGate
          title="Pay vendor"
          mode="simple"
          now={1_700_000_000_000}
          presentedPayload={{ title: 'Pay vendor', provenance: payloadProvenance }}
          provenance={{ source: 'forwarded email', url: 'javascript:alert(1)', trust: 'untrusted' }}
          onReceipt={onReceipt}
        />,
      );
      expect(screen.getByText('customer session', { exact: false })).toBeInTheDocument();
      expect(screen.getByText('Trust: Trusted')).toBeInTheDocument();
      expect(screen.queryByText('This instruction came from an untrusted source.')).not.toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onReceipt.mock.calls[0][0].provenance).toEqual(payloadProvenance);
    });

    it('shows an unsafe source url as text', () => {
      render(
        <ApprovalGate
          title="Pay vendor"
          provenance={{ source: 'pasted note', url: 'javascript:alert(1)', trust: 'unknown' }}
        />,
      );
      expect(screen.getByText('javascript:alert(1)', { exact: false })).toBeInTheDocument();
      expect(screen.getByText('Trust: Unknown')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });
  });

  describe('timer behavior', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('counts down and triggers onTimeout', () => {
      const handleTimeout = vi.fn();
      render(<ApprovalGate title="Test" timeoutSeconds={2} onTimeout={handleTimeout} />);
      
      expect(screen.getByText('2s')).toBeInTheDocument();
      
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByText('1s')).toBeInTheDocument();
      
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      
      expect(handleTimeout).toHaveBeenCalledTimes(1);
    });

    it('fires onTimeout once inside StrictMode', () => {
      const handleTimeout = vi.fn();
      render(
        <StrictMode>
          <ApprovalGate title="Test" timeoutSeconds={1} onTimeout={handleTimeout} />
        </StrictMode>,
      );

      act(() => {
        vi.advanceTimersByTime(1000);
      });

      expect(handleTimeout).toHaveBeenCalledTimes(1);
    });

    it('puts handoffDeadlineMs on the onHandoff payload', () => {
      const onHandoff = vi.fn();
      const deadline = Date.now() + 60_000;
      render(
        <StrictMode>
          <ApprovalGate
            title="Send"
            approvalHandoff={{ timeoutMs: 1000, fallbackBehavior: 'block' }}
            handoffDeadlineMs={deadline}
            pendingApprovalId="appr-1"
            onHandoff={onHandoff}
          />
        </StrictMode>,
      );

      act(() => {
        vi.advanceTimersByTime(1000);
      });

      expect(onHandoff).toHaveBeenCalledTimes(1);
      expect(onHandoff.mock.calls[0][0]).toMatchObject({
        approvalId: 'appr-1',
        action: 'Send',
        deadline,
      });
    });

    it('expires a handoff at the 24h payload deadline when handoffDeadlineMs is omitted', () => {
      const onHandoff = vi.fn();
      const onHandoffExpired = vi.fn();
      const { rerender } = render(
        <ApprovalGate
          title="Send"
          timeoutSeconds={30}
          approvalHandoff={{ timeoutMs: 1000, fallbackBehavior: 'block' }}
          onHandoff={onHandoff}
          onHandoffExpired={onHandoffExpired}
        />,
      );

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(onHandoff).toHaveBeenCalledTimes(1);
      const deadline = onHandoff.mock.calls[0][0].deadline as number;
      expect(deadline - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);

      rerender(
        <ApprovalGate
          title="Send"
          status="handoff_pending"
          timeoutSeconds={30}
          approvalHandoff={{ timeoutMs: 1000, fallbackBehavior: 'block' }}
          onHandoff={onHandoff}
          onHandoffExpired={onHandoffExpired}
        />,
      );

      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(onHandoffExpired).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(deadline - Date.now());
      });
      expect(onHandoffExpired).toHaveBeenCalledTimes(1);
    });
  });

  describe('handoff resolution', () => {
    it('fires onHandoffResolved once when a handoff is approved', async () => {
      const onHandoffResolved = vi.fn();
      const deadline = Date.now() + 60_000;
      const { rerender } = render(
        <StrictMode>
          <ApprovalGate
            title="Send"
            status="handoff_pending"
            pendingApprovalId="appr-1"
            handoffDeadlineMs={deadline}
            onHandoffResolved={onHandoffResolved}
          />
        </StrictMode>,
      );

      rerender(
        <StrictMode>
          <ApprovalGate
            title="Send"
            status="approved"
            pendingApprovalId="appr-1"
            handoffDeadlineMs={deadline}
            onHandoffResolved={onHandoffResolved}
          />
        </StrictMode>,
      );

      await waitFor(() => {
        expect(onHandoffResolved).toHaveBeenCalledTimes(1);
      });
      expect(onHandoffResolved.mock.calls[0][0]).toBe('approved');
      expect(onHandoffResolved.mock.calls[0][1]).toMatchObject({
        approvalId: 'appr-1',
        deadline,
      });
    });
  });

  describe('accessibility', () => {
    it('has correct ARIA roles for pending vs resolved', () => {
      const { rerender } = render(<ApprovalGate title="Test" status="pending" />);
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      
      rerender(<ApprovalGate title="Test" status="approved" />);
      // Should change to region when not pending
      expect(screen.getByRole('region')).toBeInTheDocument();
    });

    it('announces status changes via aria-live', async () => {
      const { rerender } = render(<ApprovalGate title="Test" status="pending" />);
      
      // pending announce
      await waitFor(() => {
        const regions = screen.queryAllByRole('status');
        expect(regions[regions.length - 1]).toHaveTextContent('Approval required: Test');
      });

      // change to approved
      rerender(<ApprovalGate title="Test" status="approved" />);
      await waitFor(() => {
        const regions = screen.queryAllByRole('status');
        expect(regions[regions.length - 1]).toHaveTextContent('Approved: Test');
      });
    });

    it('has aria-modal when pending', () => {
      render(<ApprovalGate title="Test" status="pending" />);
      expect(screen.getByRole('alertdialog')).toHaveAttribute('aria-modal', 'true');
    });
  });

  describe('approval channel', () => {
    it('keeps a high-stakes approve off when the integrator says the agent can read the channel', () => {
      const onApprove = vi.fn();
      const onReceipt = vi.fn();
      render(
        <ApprovalGate
          title="Raise the cap"
          highStakes
          approvalChannel={{ kind: 'chat', agentReachable: 'unknown', declaredBy: 'integrator' }}
          onApprove={onApprove}
          onReceipt={onReceipt}
        />,
      );
      expect(screen.getByText('This approval code could be read by the agent.')).toBeInTheDocument();
      expect(screen.getByText('Declared by integrator.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
      expect(onApprove).not.toHaveBeenCalled();
      expect(onReceipt).not.toHaveBeenCalled();
    });

    it('shows an agent-requested limit change and stores the old and new values', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      render(
        <ApprovalGate
          title="Raise the cap"
          changeRequest={{ kind: 'raise_limit', initiator: 'agent', from: '100 USD', to: '500 USD' }}
          onReceipt={onReceipt}
        />,
      );
      expect(screen.getByText('Requested by the agent')).toBeInTheDocument();
      expect(screen.getByText('From 100 USD')).toBeInTheDocument();
      expect(screen.getByText('To 500 USD')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      const receipt = onReceipt.mock.calls[0][0];
      expect(receipt.changeRequest).toEqual({
        kind: 'raise_limit',
        initiator: 'agent',
        from: '100 USD',
        to: '500 USD',
      });
      expect(receipt.highStakes).toBe(true);
      expect(receipt.triggers).toContain('agent-requested-change');
    });

    it('does not complete an agent-requested raise on an emailed code', () => {
      render(
        <ApprovalGate
          title="Raise the cap"
          changeRequest={{ kind: 'raise_limit', initiator: 'agent', from: '100 USD', to: '500 USD' }}
          approvalChannel={{ kind: 'otp-email', agentReachable: 'yes', declaredBy: 'integrator' }}
        />,
      );
      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    });

    it('warns when the agent uses the person\'s own login and stores the actor', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      const actor = {
        agentId: 'claude',
        credentialMode: 'shared-user-credentials' as const,
        onBehalfOf: 'ada',
      };
      render(<ApprovalGate title="Pay salaries" actor={actor} onReceipt={onReceipt} />);
      expect(screen.getByText('Acting as you (shared login)')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onReceipt.mock.calls[0][0].actor).toEqual(actor);
    });

    it('stays quiet when the agent has its own delegated token', () => {
      render(
        <ApprovalGate
          title="Pay salaries"
          actor={{ agentId: 'pay-bot', credentialMode: 'delegated-token', onBehalfOf: 'ada' }}
        />,
      );
      expect(screen.queryByText('Acting as you (shared login)')).not.toBeInTheDocument();
    });

    it('blocks approve until the person checks what the agent assumed', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      const requirements = [
        { text: 'Size large', status: 'assumed' as const },
        { text: 'Color navy', status: 'confirmed-with-user' as const },
        { text: 'Gift wrap', status: 'unknown' as const },
      ];
      render(<ApprovalGate title="Buy a shirt" requirements={requirements} onReceipt={onReceipt} />);
      expect(screen.getByText('The agent assumed:')).toBeInTheDocument();
      expect(screen.getByText('Size large')).toBeInTheDocument();
      expect(screen.getByText('Gift wrap')).toBeInTheDocument();
      expect(screen.queryByText('Color navy')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
      await user.click(screen.getByRole('checkbox', { name: 'I checked these' }));
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onReceipt.mock.calls[0][0].requirements).toEqual(requirements);
      expect(onReceipt.mock.calls[0][0].decision.justification).toBeUndefined();
    });
  });

  describe('counterparty policy', () => {
    it('shows the prohibition banner and stores the declared stance', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      const { rerender } = render(
        <ApprovalGate
          title="Book a flight"
          onReceipt={onReceipt}
          counterpartyPolicy={{ stance: 'prohibits-agents', checkedAt: '2026-11-16T12:00:00.000Z' }}
        />,
      );
      expect(screen.getByText(/doesn't allow agents to act here/)).toBeInTheDocument();
      expect(screen.getByText(/Declared by the integrator/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onReceipt.mock.calls[0][0].counterpartyPolicy.stance).toBe('prohibits-agents');
      rerender(<ApprovalGate title="Book a flight" counterpartyPolicy={{ stance: 'permits-at-user-risk' }} />);
      expect(screen.queryByText(/doesn't allow agents to act here/)).not.toBeInTheDocument();
    });
  });

  describe('oversight profile', () => {
    it('shows depute labels and stores them on the receipt', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      render(
        <ApprovalGate
          title="Pay"
          onReceipt={onReceipt}
          oversight={{ consequence: 'high-stakes', agency: 'person-channel', oversight: 'staged' }}
        />,
      );
      expect(screen.getByText(/Oversight profile: high-stakes, person-channel, staged/)).toBeInTheDocument();
      expect(screen.getByText(/Not a compliance claim/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      expect(onReceipt.mock.calls[0][0].oversight.agency).toBe('person-channel');
    });
  });

  describe('autonomy choice', () => {
    it('offers no preselected mode and hides confirm-none until the host opts in', async () => {
      const user = userEvent.setup();
      const onReceipt = vi.fn();
      const { rerender } = render(<ApprovalGate title="Choose" autonomyChoice onReceipt={onReceipt} />);
      expect(screen.getByRole('radio', { name: 'Confirm every action' })).not.toBeChecked();
      expect(screen.getByRole('radio', { name: 'Confirm some' })).not.toBeChecked();
      expect(screen.queryByRole('radio', { name: 'Confirm none' })).not.toBeInTheDocument();
      await user.click(screen.getByRole('radio', { name: 'Confirm every action' }));
      expect(onReceipt.mock.calls[0][0].kind).toBe('mandate');
      expect(onReceipt.mock.calls[0][0].mandate).toMatchObject({
        mode: 'confirm-all',
        chosenBy: 'user',
        firstUse: true,
      });
      rerender(<ApprovalGate title="Choose" autonomyChoice allowConfirmNone />);
      expect(screen.getByRole('radio', { name: 'Confirm none' })).not.toBeChecked();
    });

    it('still asks for confirmation when the host declares a sponsored or conflicted action', () => {
      render(<ApprovalGate title="Sponsored offer" triggers={['sponsored-or-conflict']} />);
      expect(screen.getByText('This action needs confirmation. Declared by the integrator.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });
  });

  describe('payload binding', () => {
    it('disables approve when the host says the arguments changed or the approval was used', () => {
      const { rerender } = render(<ApprovalGate title="Pay" bindingStatus="voided" />);
      expect(screen.getByText('Voided. The arguments changed. Ask again.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
      rerender(<ApprovalGate title="Pay" bindingStatus="used" />);
      expect(screen.getByText('Already used.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
      rerender(<ApprovalGate title="Pay" />);
      expect(screen.queryByText('Already used.')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    });
  });

  describe('approval expiry', () => {
    const issued = Date.parse('2026-11-09T12:00:00.000Z');

    it('shows a 10 minute countdown and does not trip the signing timeout', () => {
      const onTimeout = vi.fn();
      render(<ApprovalGate title="Pay" now={issued} issuedAt={issued} timeoutSeconds={30} onTimeout={onTimeout} />);
      expect(screen.getByText('Expires in 10:00')).toBeInTheDocument();
      expect(onTimeout).not.toHaveBeenCalled();
    });

    it('shows expired when the host deadline has passed and records it', () => {
      const onTimeout = vi.fn();
      const onReceipt = vi.fn();
      render(
        <ApprovalGate
          title="Pay"
          now={issued + 1000}
          issuedAt={issued}
          expiresAt={issued}
          onTimeout={onTimeout}
          onReceipt={onReceipt}
        />,
      );
      expect(screen.getByText('Expired')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
      expect(onTimeout).not.toHaveBeenCalled();
      expect(onReceipt.mock.calls[0][0].decision.outcome).toBe('expired');
      expect(onReceipt.mock.calls[0][0].expiresAt).toBe('2026-11-09T12:00:00.000Z');
    });
  });
});
