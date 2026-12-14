import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPROVAL_EXPIRY_MS,
  approvalDeadline,
  approvalUsable,
  executionMatches,
  describeOversight,
  counterpartyBannerCopy,
  coverageDeclaration,
  buildPaymentFollowUp,
  buildRevokeNotice,
  buildRevokeReceipt,
  buildMandateReceipt,
  buildDecisionReceipt,
  buildReceipt,
  buildSignedDecisionReceipt,
  canonicalize,
  receiptCheckLabel,
  sha256,
  signApprovalReceipt,
  verify,
  type ApprovalReceipt,
} from '../src/receipt';

const payload = {
  title: 'Pay vendor',
  amount: { value: '3.00', currency: 'USD' },
  payee: { rail: 'usdc', identifier: '0xabc', displayName: 'Vendor' },
};

function draft() {
  return buildReceipt({
    id: 'r-1',
    instruction: 'Pay the invoice',
    payload,
    decision: {
      outcome: 'approved',
      approver: { id: 'alice', name: 'Alice', method: 'click' },
      decidedAt: '2026-10-28T16:00:00.000Z',
      presentedAt: '2026-10-28T15:59:58.000Z',
      reviewDurationMs: 2000,
      justification: 'Invoice 104 matches the purchase order.',
    },
    highStakes: true,
    previousReceiptHash: sha256('previous'),
  });
}

describe('sha256', () => {
  it('matches the empty-string and abc test vectors', () => {
    expect(sha256('')).toBe('sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abc')).toBe('sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('canonicalize', () => {
  it('sorts keys and omits undefined fields', () => {
    expect(canonicalize({ b: 1, a: 'x', c: undefined })).toBe('{"a":"x","b":1}');
  });

  it('keeps array order', () => {
    expect(canonicalize(['b', 'a'])).toBe('["b","a"]');
  });
});

describe('approval receipt', () => {
  it('round-trips a hash and rejects a changed field', async () => {
    const receipt = draft();
    expect(receipt.presented.payloadHash.startsWith('sha256:')).toBe(true);
    expect(receipt.signatures).toBeUndefined();
    await expect(verify(receipt)).resolves.toMatchObject({
      valid: true,
      payload: 'match',
      receipt: 'match',
      previousReceiptHash: 'well-formed',
      signatures: [],
    });

    const tampered: ApprovalReceipt = {
      ...receipt,
      instruction: 'Pay a different invoice',
    };
    await expect(verify(tampered)).resolves.toMatchObject({ valid: false, receipt: 'mismatch' });
  });

  it('hashes the same bytes when object key order changes', () => {
    const first = buildReceipt({
      id: 'r-1',
      instruction: 'Pay',
      payload: { title: 'Pay', payee: { identifier: 'a', rail: 'usdc' } },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-10-28T16:00:00.000Z',
        presentedAt: '2026-10-28T16:00:00.000Z',
        reviewDurationMs: 0,
      },
    });
    const second = buildReceipt({
      instruction: 'Pay',
      id: 'r-1',
      decision: {
        reviewDurationMs: 0,
        presentedAt: '2026-10-28T16:00:00.000Z',
        decidedAt: '2026-10-28T16:00:00.000Z',
        outcome: 'approved',
      },
      payload: { payee: { rail: 'usdc', identifier: 'a' }, title: 'Pay' },
    });
    expect(second.receiptHash).toBe(first.receiptHash);
    expect(second.presented.payloadHash).toBe(first.presented.payloadHash);
  });

  it('leaves an injected signature unverified until a verifier is supplied', async () => {
    const receipt = buildReceipt({
      id: 'r-2',
      instruction: 'Pay',
      payload: { title: 'Pay' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-10-28T16:00:00.000Z',
        presentedAt: '2026-10-28T16:00:00.000Z',
        reviewDurationMs: 0,
      },
      signatures: [{
        signerType: 'app',
        algorithm: 'Ed25519',
        publicKey: 'pub',
        signature: 'sig',
      }],
    });
    const open = await verify(receipt);
    expect(open.valid).toBe(false);
    expect(open.signatures).toEqual([{ signerType: 'app', status: 'unverified' }]);

    const checked = await verify(receipt, { verify: async () => true });
    expect(checked.signatures[0]?.status).toBe('valid');
    expect(checked.valid).toBe(true);
  });

  it('rejects a malformed previous hash', () => {
    expect(() => buildReceipt({
      id: 'r-3',
      instruction: 'Pay',
      payload: { title: 'Pay' },
      decision: {
        outcome: 'rejected',
        decidedAt: '2026-10-28T16:00:00.000Z',
        presentedAt: '2026-10-28T16:00:00.000Z',
        reviewDurationMs: 0,
      },
      previousReceiptHash: 'not-a-hash',
    })).toThrow(/previousReceiptHash/);
  });

  it('builds a gate receipt from the fields the human saw', () => {
    const receipt = buildDecisionReceipt({
      title: 'Pay vendor',
      description: 'Invoice 104',
      outcome: 'approved',
      approver: { id: 'alice', name: 'Alice' },
      presentedAtMs: Date.parse('2026-10-28T15:59:58.000Z'),
      decidedAtMs: Date.parse('2026-10-28T16:00:00.000Z'),
      fallbackId: 'local',
      acknowledgedTermIds: ['wire'],
    });
    expect(receipt.instruction).toBe('Pay vendor');
    expect(receipt.presented.payload.description).toBe('Invoice 104');
    expect(receipt.decision.reviewDurationMs).toBe(2000);
    expect(receipt.decision.approver).toEqual({ id: 'alice', name: 'Alice', method: 'click' });
    expect(receipt.decision.acknowledgedTermIds).toEqual(['wire']);
    expect(receipt.decision.agreed).toBeUndefined();
  });

  it('records whether the person followed the recommendation', () => {
    const followed = buildDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'approved',
      agentRecommendation: 'approved',
      presentedAtMs: Date.parse('2026-10-28T16:00:00.000Z'),
      decidedAtMs: Date.parse('2026-10-28T16:00:00.000Z'),
      fallbackId: 'local',
    });
    expect(followed.decision.agentRecommendation).toBe('approved');
    expect(followed.decision.humanChoice).toBe('approved');
    expect(followed.decision.agreed).toBe(true);

    const diverged = buildDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'rejected',
      agentRecommendation: 'approved',
      presentedAtMs: Date.parse('2026-10-28T16:00:00.000Z'),
      decidedAtMs: Date.parse('2026-10-28T16:00:00.000Z'),
      fallbackId: 'local',
    });
    expect(diverged.decision.agreed).toBe(false);

    const expired = buildDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'expired',
      agentRecommendation: 'approved',
      presentedAtMs: Date.parse('2026-10-28T16:00:00.000Z'),
      decidedAtMs: Date.parse('2026-10-28T16:00:00.000Z'),
      fallbackId: 'local',
    });
    expect(expired.decision.agentRecommendation).toBeUndefined();
    expect(expired.decision.humanChoice).toBeUndefined();
  });
});

describe('signers', () => {
  const app = {
    sign: async () => ({ publicKey: 'app-key', signature: 'app-sig' }),
  };
  const passkey = {
    sign: async () => ({
      algorithm: 'ES256',
      publicKey: 'user-key',
      signature: 'user-sig',
      authenticatorData: 'auth',
      clientDataJSON: 'client',
    }),
  };

  it('keeps the hash when signatures are attached', async () => {
    const unsigned = draft();
    const signed = await signApprovalReceipt(unsigned, { app, passkey });
    expect(signed.receiptHash).toBe(unsigned.receiptHash);
    expect(signed.signatures).toEqual([
      { signerType: 'app', algorithm: 'Ed25519', publicKey: 'app-key', signature: 'app-sig' },
      {
        signerType: 'user',
        algorithm: 'ES256',
        publicKey: 'user-key',
        signature: 'user-sig',
        authenticatorData: 'auth',
        clientDataJSON: 'client',
      },
    ]);
  });

  it('asks for a passkey only on a high-stakes human decision', async () => {
    const calls: string[] = [];
    const watching = {
      app: { sign: async (hash: string) => { calls.push(`app:${hash.slice(0, 12)}`); return { publicKey: 'k', signature: 's' }; } },
      passkey: { sign: async () => { calls.push('user'); return passkey.sign(); } },
    };
    const ordinary = await buildSignedDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'approved',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'local',
    }, watching);
    expect(ordinary.signatures?.map((entry) => entry.signerType)).toEqual(['app']);
    expect(ordinary.decision.approver?.method).toBeUndefined();

    const stakes = await buildSignedDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'approved',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'local',
      highStakes: true,
      approver: { id: 'alice' },
    }, watching);
    expect(stakes.decision.approver?.method).toBe('passkey');
    expect(stakes.signatures?.map((entry) => entry.signerType)).toEqual(['app', 'user']);

    await buildSignedDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'expired',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'local',
      highStakes: true,
    }, watching);
    expect(calls.filter((entry) => entry === 'user')).toHaveLength(1);
  });

  it('names a hash failure separately from an unchecked signature', async () => {
    const signed = await signApprovalReceipt(draft(), { app });
    const unchecked = await verify(signed);
    expect(receiptCheckLabel(unchecked)).toBe('Hash matches. Signature was not checked.');
    const tampered = { ...signed, instruction: 'changed' };
    expect(receiptCheckLabel(await verify(tampered))).toBe('Hash does not match');
  });

  it('covers a declared limit in the receipt hash', async () => {
    const receipt = buildReceipt({
      id: 'r-limit',
      instruction: 'Stay inside the cap',
      payload: { title: 'Stay inside the cap' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-11-06T12:00:00.000Z',
        presentedAt: '2026-11-06T12:00:00.000Z',
      },
      limits: [{ label: 'Session', enforcement: 'agent-instruction' }],
    });
    expect((await verify(receipt)).valid).toBe(true);
    const edited = {
      ...receipt,
      limits: [{ label: 'Session', enforcement: 'server' as const }],
    };
    expect((await verify(edited)).receipt).toBe('mismatch');
  });
});

describe('buildPaymentFollowUp', () => {
  it('builds a new receipt and leaves the earlier one unchanged', async () => {
    const original = buildDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'approved',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'local',
    });
    const snapshot = JSON.stringify(original);
    const followUp = buildPaymentFollowUp({
      previousReceiptHash: original.receiptHash,
      state: 'refunded',
      atMs: Date.parse('2026-11-09T12:10:00.000Z'),
      title: 'Refund',
    });
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(followUp.previousReceiptHash).toBe(original.receiptHash);
    expect(followUp.payment).toEqual({ state: 'refunded', at: '2026-11-09T12:10:00.000Z' });
    expect(followUp.receiptHash).not.toBe(original.receiptHash);
    expect((await verify(followUp)).valid).toBe(true);
  });
});

describe('counterparty policy', () => {
  it('hashes a declared prohibition and banners only that stance', async () => {
    expect(counterpartyBannerCopy('prohibits-agents')?.description).toMatch(/doesn't allow agents/);
    expect(counterpartyBannerCopy('permits-at-user-risk')).toBeUndefined();
    const receipt = buildDecisionReceipt({
      title: 'Book a flight',
      outcome: 'approved',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'local',
      counterpartyPolicy: {
        stance: 'prohibits-agents',
        sourceUrl: 'https://example.invalid/policy',
        checkedAt: '2026-11-16T12:00:00.000Z',
      },
    });
    expect((await verify(receipt)).valid).toBe(true);
    const edited = {
      ...receipt,
      counterpartyPolicy: { ...receipt.counterpartyPolicy!, stance: 'unknown' as const },
    };
    expect((await verify(edited)).receipt).toBe('mismatch');
  });
});

describe('describeOversight', () => {
  it('uses depute labels and covers them in the receipt hash', async () => {
    const profile = describeOversight({
      highStakes: true,
      agentReachable: 'no',
      mode: 'staged',
      enforcement: 'server',
    });
    expect(profile).toEqual({
      consequence: 'high-stakes',
      agency: 'person-channel',
      oversight: 'staged',
    });
    expect(describeOversight({ enforcement: 'agent-instruction', mode: 'staged' }).oversight).toBe('instruction-only');
    expect(describeOversight({}).consequence).toBe('unknown');
    const receipt = buildDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'approved',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'local',
      oversight: profile,
    });
    expect((await verify(receipt)).valid).toBe(true);
    const edited = { ...receipt, oversight: { ...profile, agency: 'agent-readable' as const } };
    expect((await verify(edited)).receipt).toBe('mismatch');
  });
});

describe('authorizedBy', () => {
  it('verifies only when the mandate hash is present and well formed', async () => {
    const mandateHash = sha256('mandate');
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
        mandateReceiptHash: mandateHash,
        coveredBy: 'under max 100 USD, before Dec 1',
        checkedAt: '2026-11-16T12:00:00.000Z',
      },
    });
    expect((await verify(receipt)).valid).toBe(true);
    expect(() => buildReceipt({
      id: 'covered',
      instruction: 'Buy 40 USD of ETH',
      payload: { title: 'Buy 40 USD of ETH' },
      decision: {
        outcome: 'approved',
        decidedAt: '2026-11-16T12:00:00.000Z',
        presentedAt: '2026-11-16T12:00:00.000Z',
      },
      authorizedBy: {
        mandateReceiptHash: 'not-a-hash',
        coveredBy: 'under max 100 USD, before Dec 1',
        checkedAt: '2026-11-16T12:00:00.000Z',
      },
    })).toThrow(/mandateReceiptHash/);

    const tampered = {
      ...receipt,
      authorizedBy: { ...receipt.authorizedBy!, mandateReceiptHash: 'nope' },
    };
    const body: Record<string, unknown> = { ...tampered };
    delete body.receiptHash;
    delete body.signatures;
    tampered.receiptHash = sha256(canonicalize(body));
    expect((await verify(tampered)).valid).toBe(false);
    expect((await verify(tampered)).receipt).toBe('match');
  });
});

describe('mandate receipts', () => {
  it('hashes a first choice and a later choice linked to it', async () => {
    const first = buildMandateReceipt({
      mode: 'confirm-all',
      chosenAtMs: Date.parse('2026-11-16T16:00:00.000Z'),
      firstUse: true,
    });
    expect(first.kind).toBe('mandate');
    expect(first.mandate?.chosenBy).toBe('user');
    expect((await verify(first)).valid).toBe(true);
    const next = buildMandateReceipt({
      mode: 'confirm-some',
      chosenAtMs: Date.parse('2026-11-16T17:00:00.000Z'),
      firstUse: false,
      criteria: { maxAmount: '100.00', currency: 'USD', until: '2026-12-01T00:00:00.000Z' },
      previousReceiptHash: first.receiptHash,
      changeRequest: { kind: 'widen_scope', initiator: 'user', from: 'confirm-all', to: 'confirm-some' },
    });
    expect(next.previousReceiptHash).toBe(first.receiptHash);
    expect(next.mandate?.criteria?.maxAmount).toBe('100.00');
    expect((await verify(next)).valid).toBe(true);
  });
});

describe('stop reports and unknown payments', () => {
  it('hashes stop lists and an unknown payment follow-up', async () => {
    const stop = buildDecisionReceipt({
      title: 'Stop pay-bot',
      outcome: 'approved',
      kind: 'stop',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'pay-bot',
      stop: {
        pending: [{ id: 'p1', label: 'Open order' }],
        completedFinal: [{ id: 'c1', label: 'Settled transfer' }],
        mayHaveRun: [{ id: 'm1', label: 'Card charge' }],
      },
    });
    expect((await verify(stop)).valid).toBe(true);
    const edited = { ...stop, stop: { ...stop.stop, mayHaveRun: [{ id: 'm1', label: 'Cancelled' }] } };
    expect((await verify(edited)).receipt).toBe('mismatch');
    const followUp = buildPaymentFollowUp({
      previousReceiptHash: stop.receiptHash,
      state: 'unknown',
      atMs: Date.parse('2026-11-16T16:00:00.000Z'),
      title: 'May have run',
    });
    expect(followUp.payment?.state).toBe('unknown');
    expect((await verify(followUp)).valid).toBe(true);
  });
});

describe('payload binding', () => {
  it('matches only the exact presented payload and treats a second use as declared', async () => {
    const receipt = buildDecisionReceipt({
      title: 'Pay vendor',
      payload,
      presentedAtMs: Date.parse('2026-11-09T12:00:00.000Z'),
      decidedAtMs: Date.parse('2026-11-09T12:00:01.000Z'),
      fallbackId: 'local',
      outcome: 'approved',
    });
    expect(executionMatches(receipt, payload)).toBe(true);
    expect(executionMatches(receipt, { ...payload, amount: { value: '4.00', currency: 'USD' } })).toBe(false);
    expect(executionMatches(receipt, { ...payload, description: 'extra' })).toBe(false);
    const now = Date.parse('2026-11-09T12:05:00.000Z');
    expect(approvalUsable(receipt, { nowMs: now }).usable).toBe(true);
    expect(approvalUsable(receipt, { nowMs: now, consumed: true })).toEqual({ usable: false, reason: 'consumed' });
    expect(approvalUsable(receipt, { nowMs: Date.parse(receipt.expiresAt ?? '') }).reason).toBe('expired');
    expect((await verify(receipt)).valid).toBe(true);
    expect(receipt.presented.payload).toEqual(payload);
  });
});

describe('limit coverage', () => {
  const shown = {
    title: 'Pay',
    outcome: 'approved' as const,
    presentedAtMs: Date.parse('2026-11-20T15:00:00.000Z'),
    decidedAtMs: Date.parse('2026-11-20T15:00:01.000Z'),
    approver: { id: 'ada' },
    fallbackId: 'cov',
  };

  it('keeps a limit without coverage valid, and a declared gap changes the hash', async () => {
    const older = buildDecisionReceipt({
      ...shown,
      limits: [{ label: 'One-cent cap', enforcement: 'server', enforcedBy: 'the wallet' }],
    });
    expect(older.limits?.[0].coverage).toBeUndefined();
    expect(coverageDeclaration(undefined)).toBe('Coverage not declared');
    expect((await verify(older)).valid).toBe(true);

    const coverage = {
      counts: ['transfer'],
      doesNotCount: ['swap', 'bridge', 'token-approval'],
      scopeNote: 'The cap counts transfers.',
      declaredBy: 'integrator' as const,
    };
    const covered = buildDecisionReceipt({
      ...shown,
      limits: [{ label: 'One-cent cap', enforcement: 'server', enforcedBy: 'the wallet', coverage }],
    });
    expect(covered.receiptHash).not.toBe(older.receiptHash);
    expect(coverageDeclaration(covered.limits?.[0].coverage)).toBe(
      "Doesn't count: swap, bridge, token-approval. Counts: transfer. The cap counts transfers. Declared by the integrator.",
    );
    expect(coverageDeclaration(covered.limits?.[0].coverage).includes('enforced')).toBe(false);
    expect((await verify(covered)).valid).toBe(true);

    const edited = {
      ...covered,
      limits: [{
        ...covered.limits![0],
        coverage: { ...covered.limits![0].coverage!, doesNotCount: ['swap'] },
      }],
    };
    expect((await verify(edited)).receipt).toBe('mismatch');
  });

  it('rejects a type listed as both counted and not counted', () => {
    expect(() => buildDecisionReceipt({
      ...shown,
      limits: [{
        label: 'Cap',
        enforcement: 'client',
        coverage: { counts: ['swap'], doesNotCount: ['swap'], declaredBy: 'integrator' },
      }],
    })).toThrow(/listed twice/);
  });

  it('rejects a coverage the integrator did not declare', () => {
    expect(() => buildDecisionReceipt({
      ...shown,
      limits: [{
        label: 'Cap',
        enforcement: 'unknown',
        coverage: { counts: ['transfer'], doesNotCount: [], declaredBy: 'host' as 'integrator' },
      }],
    })).toThrow(/integrator/);
  });
});

describe('revoke receipts', () => {
  it('hashes a confirmed revoke and leaves an older receipt without kind valid', async () => {
    const approvalHash = sha256('grant');
    const revoke = buildRevokeReceipt({
      grantId: 'g1',
      scope: 'usdc transfers',
      counterparty: 'Example Bank',
      method: 'provider-ui',
      state: 'confirmed',
      requestedAtMs: Date.parse('2026-11-16T15:00:00.000Z'),
      confirmedAtMs: Date.parse('2026-11-16T15:01:00.000Z'),
      previousReceiptHash: approvalHash,
    });
    expect(revoke.kind).toBe('revoke');
    expect(revoke.revoke?.state).toBe('confirmed');
    expect((await verify(revoke)).valid).toBe(true);
    const edited = {
      ...revoke,
      revoke: { ...revoke.revoke!, state: 'unknown' as const, confirmedAt: undefined },
    };
    expect((await verify(edited)).receipt).toBe('mismatch');

    const notice = buildRevokeNotice({
      previousReceiptHash: revoke.receiptHash,
      to: 'Example Bank',
      channel: 'secure-message',
      atMs: Date.parse('2026-11-16T15:02:00.000Z'),
    });
    expect(notice.notice).toEqual({
      to: 'Example Bank',
      channel: 'secure-message',
      at: '2026-11-16T15:02:00.000Z',
    });
    expect((await verify(notice)).valid).toBe(true);
    expect(() => buildRevokeNotice({
      previousReceiptHash: 'not-a-hash',
      to: 'Example Bank',
      channel: 'secure-message',
      atMs: Date.parse('2026-11-16T15:02:00.000Z'),
    })).toThrow(/previousReceiptHash/);

    const older = buildDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'approved',
      presentedAtMs: 1,
      decidedAtMs: 2,
      fallbackId: 'local',
    });
    expect(older.kind).toBeUndefined();
    expect((await verify(older)).valid).toBe(true);
  });
});

describe('approvalDeadline', () => {
  it('defaults to 10 minutes and keeps a host override', () => {
    const issuedAtMs = Date.parse('2026-11-09T12:00:00.000Z');
    expect(approvalDeadline(issuedAtMs)).toEqual({
      issuedAt: '2026-11-09T12:00:00.000Z',
      expiresAt: new Date(issuedAtMs + DEFAULT_APPROVAL_EXPIRY_MS).toISOString(),
    });
    expect(DEFAULT_APPROVAL_EXPIRY_MS).toBe(10 * 60 * 1000);
    const receipt = buildDecisionReceipt({
      title: 'Pay vendor',
      outcome: 'approved',
      presentedAtMs: issuedAtMs,
      decidedAtMs: issuedAtMs + 1000,
      expiresAtMs: issuedAtMs + 60_000,
      fallbackId: 'local',
    });
    expect(receipt.expiresAt).toBe('2026-11-09T12:01:00.000Z');
    expect(receipt.issuedAt).toBe('2026-11-09T12:00:00.000Z');
  });
});

describe('decidedBy', () => {
  const shown = {
    outcome: 'approved' as const,
    decidedAt: '2026-12-14T08:00:00.000Z',
    presentedAt: '2026-12-14T08:00:00.000Z',
  };
  const mandate = {
    mandateReceiptHash: sha256('mandate'),
    coveredBy: 'under max 100 USD, before Dec 1',
    checkedAt: '2026-11-01T12:00:00.000Z',
  };

  function scheduled(rule = 'Monthly invoice routine') {
    return buildReceipt({
      id: 'routine-pay',
      instruction: 'Pay Northwind Supplies 240.00 USD',
      payload: { title: 'Pay Northwind Supplies' },
      decision: { ...shown, decidedBy: { by: 'schedule' as const, rule } },
    });
  }

  it('records a person only when the host sets by to human', async () => {
    const receipt = buildReceipt({
      id: 'person',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: {
        ...shown,
        approver: { id: 'ada', method: 'click' },
        decidedBy: { by: 'human' },
      },
    });
    expect(receipt.decision.decidedBy?.by).toBe('human');
    expect((await verify(receipt)).valid).toBe(true);
  });

  it('verifies an older receipt that does not record who decided', async () => {
    const older = buildReceipt({
      id: 'older',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: shown,
    });
    expect(older.decision.decidedBy).toBeUndefined();
    expect((await verify(older)).valid).toBe(true);
    expect(canonicalize(older.decision).includes('decidedBy')).toBe(false);
  });

  it('fails verify when decidedBy is edited', async () => {
    const receipt = scheduled();
    expect((await verify(receipt)).valid).toBe(true);
    const edited = {
      ...receipt,
      decision: { ...receipt.decision, decidedBy: { by: 'schedule' as const, rule: 'A different routine' } },
    };
    expect((await verify(edited)).receipt).toBe('mismatch');
  });

  it('rejects an unknown source, a blank rule, and a person on a non-human decision', () => {
    expect(() => buildReceipt({
      id: 'bad-by',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: { ...shown, decidedBy: { by: 'oracle' as 'schedule' } },
    })).toThrow(/known source/);
    expect(() => scheduled('   ')).toThrow(/rule must be text/);
    expect(() => buildReceipt({
      id: 'no-rule',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: { ...shown, decidedBy: { by: 'policy' } },
    })).toThrow(/rule is required/);
    expect(() => buildReceipt({
      id: 'person',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: {
        ...shown,
        approver: { id: 'ada', method: 'click' },
        decidedBy: { by: 'schedule', rule: 'Monthly invoice routine' },
      },
    })).toThrow(/person deciding/);
  });

  it('requires authorizedBy for a standing grant and rejects a second link', () => {
    expect(() => buildReceipt({
      id: 'grant',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: { ...shown, decidedBy: { by: 'standing-grant' } },
    })).toThrow(/needs authorizedBy/);
    expect(() => buildReceipt({
      id: 'grant',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: { ...shown, decidedBy: { by: 'standing-grant', ref: sha256('mandate') } },
      authorizedBy: mandate,
    })).toThrow(/not decidedBy.ref/);
    const receipt = buildReceipt({
      id: 'grant',
      instruction: 'Pay vendor',
      payload: { title: 'Pay vendor' },
      decision: { ...shown, decidedBy: { by: 'standing-grant' } },
      authorizedBy: mandate,
    });
    expect(receipt.decision.decidedBy?.by).toBe('standing-grant');
    expect(receipt.authorizedBy?.mandateReceiptHash).toBe(mandate.mandateReceiptHash);
  });
});
