import { describe, expect, it } from 'vitest';
import { resolveProposalToTurn } from '../shared/interpreter.js';
import {
  commitBatchCorrection,
  commitPayment,
  commitWorkEntry,
  computeBatchSummary,
  computeContractorSummary,
  computeOverallSummary,
  createEmptyDiary,
} from '../shared/ledger.js';
import { computeEarningsPaise } from '../shared/money.js';
import { validateImportedDiaryJson } from '../src/db/indexedDb.js';

describe('Mehnat Financial Ledger & Acceptance Rules', () => {
  const SESSION_DATE = '2026-11-29';

  it('acceptance scenario: 120 pieces x ₹2.50 with ₹200 received -> ₹100 pending, then correction to 110 -> ₹75, then ₹75 payment -> ₹0', () => {
    let diary = createEmptyDiary('personal');

    // Step 1: Spoken work entry proposal -> resolved by application code
    const turn1 = resolveProposalToTurn(
      {
        intent: 'record_work',
        contractorName: 'Ramesh',
        dateHint: 'aaj',
        quantity: 120,
        rateRupees: 2.5,
        rateUnit: 'piece',
        rateUnitExplicit: true,
        receivedRupees: 200,
        promiseDateHint: 'kal',
      },
      {
        transcript: 'Aaj Ramesh ko 120 piece diye, dhai rupaye per piece. Do sau rupaye mile, baaki kal denge.',
        sessionDateIST: SESSION_DATE,
        activeDraft: null,
        contractors: [],
      },
      'Aaj Ramesh ko 120 piece diye, dhai rupaye per piece. Do sau rupaye mile, baaki kal denge.',
    );

    expect(turn1.action).toBe('draft_work');
    expect(turn1.unresolved).toHaveLength(0);
    expect(turn1.draft?.kind).toBe('work_entry');
    if (turn1.draft?.kind !== 'work_entry') throw new Error('expected work draft');

    expect(turn1.draft.earnedPaise).toBe(30000); // ₹300
    expect(turn1.draft.initialPaidPaise).toBe(20000); // ₹200
    expect(turn1.draft.pendingPaise).toBe(10000); // ₹100
    expect(turn1.draft.promise?.promisedAmountPaise).toBe(10000);
    expect(turn1.draft.promise?.dueDate).toBe('2026-11-30');
    expect(turn1.readbackHi).toContain('120 पीस');
    expect(turn1.readbackHi).toContain('300 रुपये');
    expect(turn1.readbackHi).toContain('200 रुपये');
    expect(turn1.readbackHi).toContain('100 रुपये');

    // Step 2: Spoken correction before confirmation: "120 nahi, 110 piece."
    const turn2 = resolveProposalToTurn(
      {
        intent: 'correct_draft',
        quantity: 110,
        rateUnitExplicit: false,
      },
      {
        transcript: '120 nahi, 110 piece.',
        sessionDateIST: SESSION_DATE,
        activeDraft: turn1.draft,
        contractors: [],
      },
      '120 nahi, 110 piece.',
    );

    expect(turn2.action).toBe('draft_work');
    expect(turn2.draft?.kind).toBe('work_entry');
    if (turn2.draft?.kind !== 'work_entry') throw new Error('expected work draft');
    expect(turn2.draft.quantity).toBe(110);
    expect(turn2.draft.earnedPaise).toBe(27500); // ₹275
    expect(turn2.draft.initialPaidPaise).toBe(20000); // ₹200
    expect(turn2.draft.pendingPaise).toBe(7500); // ₹75
    expect(turn2.draft.promise?.promisedAmountPaise).toBe(7500);

    // Step 3: Commit entry once
    const commit1 = commitWorkEntry(diary, {
      idempotencyKey: turn2.draft.idempotencyKey,
      contractorName: turn2.draft.contractorName!,
      batchLabel: turn2.draft.batchLabel,
      workDate: turn2.draft.workDate,
      quantity: turn2.draft.quantity!,
      ratePaise: turn2.draft.ratePaise!,
      rateUnit: turn2.draft.rateUnit!,
      initialPaidPaise: turn2.draft.initialPaidPaise,
      promise: turn2.draft.promise,
      sourceTranscript: turn2.draft.sourceTranscript,
    });
    expect(commit1.ok).toBe(true);
    if (!commit1.ok) throw new Error('commit failed');
    diary = commit1.diary;

    // Duplicate save request with same idempotencyKey is a no-op
    const dupCommit = commitWorkEntry(diary, {
      idempotencyKey: turn2.draft.idempotencyKey,
      contractorName: turn2.draft.contractorName!,
      batchLabel: turn2.draft.batchLabel,
      workDate: turn2.draft.workDate,
      quantity: turn2.draft.quantity!,
      ratePaise: turn2.draft.ratePaise!,
      rateUnit: turn2.draft.rateUnit!,
      initialPaidPaise: turn2.draft.initialPaidPaise,
      promise: turn2.draft.promise,
    });
    expect(dupCommit.ok).toBe(true);
    if (dupCommit.ok) {
      expect(dupCommit.deduplicated).toBe(true);
      expect(dupCommit.diary.batches).toHaveLength(1);
    }

    // Future promise must NOT increase received totals
    const rameshSummary = computeContractorSummary(diary, commit1.contractor.id)!;
    expect(rameshSummary.totalEarnedPaise).toBe(27500);
    expect(rameshSummary.totalReceivedPaise).toBe(20000);
    expect(rameshSummary.totalPendingPaise).toBe(7500);
    expect(rameshSummary.pendingPromisedPaise).toBe(7500);

    // Step 4: Balance query "Ramesh se kitna baaki hai?"
    const balanceTurn = resolveProposalToTurn(
      {
        intent: 'query_balance',
        contractorName: 'Ramesh',
        rateUnitExplicit: false,
      },
      {
        transcript: 'Ramesh se kitna baaki hai?',
        sessionDateIST: SESSION_DATE,
        activeDraft: null,
        contractors: [
          {
            id: rameshSummary.contractor.id,
            name: rameshSummary.contractor.name,
            aliases: [],
            pendingPaise: rameshSummary.totalPendingPaise,
            pendingBatches: rameshSummary.batches
              .filter((b) => b.pendingPaise > 0)
              .map((b) => ({
                id: b.batch.id,
                batchLabel: b.batch.batchLabel,
                workDate: b.batch.workDate,
                pendingPaise: b.pendingPaise,
              })),
          },
        ],
      },
      'Ramesh se kitna baaki hai?',
    );
    expect(balanceTurn.action).toBe('balance_answer');
    expect(balanceTurn.balanceAnswer?.pendingPaise).toBe(7500);
    expect(balanceTurn.balanceAnswer?.supportingBatchCount).toBe(1);

    // Step 5: Later ₹75 payment -> zero pending
    const payTurn = resolveProposalToTurn(
      {
        intent: 'record_payment',
        contractorName: 'Ramesh',
        paymentAmountRupees: 75,
        rateUnitExplicit: false,
      },
      {
        transcript: 'Ramesh se baaki 75 rupaye mil gaye.',
        sessionDateIST: SESSION_DATE,
        activeDraft: null,
        contractors: [
          {
            id: rameshSummary.contractor.id,
            name: rameshSummary.contractor.name,
            aliases: [],
            pendingPaise: rameshSummary.totalPendingPaise,
            pendingBatches: rameshSummary.batches
              .filter((b) => b.pendingPaise > 0)
              .map((b) => ({
                id: b.batch.id,
                batchLabel: b.batch.batchLabel,
                workDate: b.batch.workDate,
                pendingPaise: b.pendingPaise,
              })),
          },
        ],
      },
      'Ramesh se baaki 75 rupaye mil gaye.',
    );

    expect(payTurn.action).toBe('draft_payment');
    expect(payTurn.unresolved).toHaveLength(0);
    if (payTurn.draft?.kind !== 'payment') throw new Error('expected payment draft');

    const payCommit = commitPayment(diary, {
      idempotencyKey: payTurn.draft.idempotencyKey,
      contractorId: payTurn.draft.contractorId!,
      paymentDate: payTurn.draft.paymentDate,
      amountPaise: payTurn.draft.amountPaise!,
      allocations: payTurn.draft.allocations,
    });
    expect(payCommit.ok).toBe(true);
    if (!payCommit.ok) throw new Error('payment commit failed');
    diary = payCommit.diary;

    const afterSummary = computeContractorSummary(diary, commit1.contractor.id)!;
    expect(afterSummary.totalEarnedPaise).toBe(27500);
    expect(afterSummary.totalReceivedPaise).toBe(27500);
    expect(afterSummary.totalPendingPaise).toBe(0);
    expect(afterSummary.pendingPromisedPaise).toBe(0);
  });

  it('computes 24 pieces at ₹30 per dozen -> ₹60 exactly', () => {
    expect(computeEarningsPaise(24, 3000, 'dozen')).toBe(6000);
    // Explicit half-up rounding rule check for non-divisible dozen quantities
    expect(computeEarningsPaise(1, 1050, 'dozen')).toBe(88); // 87.5 -> 88 paise
  });

  it('asks for clarification when rate unit is missing or ambiguous ("dhai rupaye rate")', () => {
    const turn = resolveProposalToTurn(
      {
        intent: 'record_work',
        contractorName: 'Meena',
        quantity: 50,
        rateRupees: 2.5,
        rateUnit: null,
        rateUnitExplicit: false,
      },
      {
        transcript: 'Meena ke 50 piece, dhai rupaye rate',
        sessionDateIST: SESSION_DATE,
        activeDraft: null,
        contractors: [],
      },
      'Meena ke 50 piece, dhai rupaye rate',
    );

    expect(turn.action).toBe('draft_work');
    expect(turn.unresolved.some((u) => u.field === 'rateUnit')).toBe(true);
    expect(turn.draft?.kind).toBe('work_entry');
    if (turn.draft?.kind === 'work_entry') {
      expect(turn.draft.earnedPaise).toBeNull();
    }
  });

  it('asks which contractor when "Ramesh" matches multiple contractors, and asks on ambiguous date "kal"', () => {
    const turn = resolveProposalToTurn(
      {
        intent: 'record_work',
        contractorName: 'Ramesh',
        dateHint: 'kal',
        quantity: 40,
        rateRupees: 4,
        rateUnit: 'piece',
        rateUnitExplicit: true,
      },
      {
        transcript: 'Kal Ramesh ko 40 piece diye, 4 rupaye per piece',
        sessionDateIST: SESSION_DATE,
        activeDraft: null,
        contractors: [
          {
            id: 'c1',
            name: 'Ramesh Sharma',
            aliases: ['Ramesh'],
            pendingPaise: 0,
            pendingBatches: [],
          },
          {
            id: 'c2',
            name: 'Ramesh Verma',
            aliases: ['Ramesh'],
            pendingPaise: 0,
            pendingBatches: [],
          },
        ],
      },
      'Kal Ramesh ko 40 piece diye, 4 rupaye per piece',
    );

    expect(turn.unresolved.some((u) => u.field === 'contractor')).toBe(true);
    const dateIssue = turn.unresolved.find((u) => u.field === 'workDate');
    expect(dateIssue).toBeDefined();
    expect(dateIssue?.promptHi).toContain('28'); // resolved date shown for confirmation

    // When only the date is ambiguous, readbackHi itself asks with the resolved date
    const dateOnlyTurn = resolveProposalToTurn(
      {
        intent: 'record_work',
        contractorName: 'Meena',
        dateHint: 'kal',
        quantity: 40,
        rateRupees: 4,
        rateUnit: 'piece',
        rateUnitExplicit: true,
      },
      {
        transcript: 'Kal Meena ko 40 piece diye, 4 rupaye per piece',
        sessionDateIST: SESSION_DATE,
        activeDraft: null,
        contractors: [],
      },
      'Kal Meena ko 40 piece diye, 4 rupaye per piece',
    );
    expect(dateOnlyTurn.readbackHi).toContain('28');
  });

  it('preserves correction history without rewriting earlier batches on rate change', () => {
    let diary = createEmptyDiary('personal');
    const w1 = commitWorkEntry(diary, {
      idempotencyKey: 'b1',
      contractorName: 'Geeta',
      batchLabel: 'Batch 1',
      workDate: '2026-11-20',
      quantity: 100,
      ratePaise: 250,
      rateUnit: 'piece',
    });
    if (!w1.ok) throw new Error('w1 failed');
    diary = w1.diary;

    // Rate change in a new batch does not rewrite Batch 1
    const w2 = commitWorkEntry(diary, {
      idempotencyKey: 'b2',
      contractorId: w1.contractor.id,
      contractorName: 'Geeta',
      batchLabel: 'Batch 2',
      workDate: '2026-11-25',
      quantity: 50,
      ratePaise: 300,
      rateUnit: 'piece',
    });
    if (!w2.ok) throw new Error('w2 failed');
    diary = w2.diary;

    // Correct Batch 1 quantity from 100 -> 110
    const cor = commitBatchCorrection(diary, {
      idempotencyKey: 'cor1',
      targetBatchId: w1.batch.id,
      quantity: 110,
      reason: 'Count fix',
    });
    expect(cor.ok).toBe(true);
    if (!cor.ok) throw new Error('cor failed');
    diary = cor.diary;

    const batch1Summary = computeBatchSummary(diary, w1.batch.id)!;
    const batch2Summary = computeBatchSummary(diary, w2.batch.id)!;
    expect(batch1Summary.batch.earnedPaise).toBe(27500);
    expect(batch1Summary.corrections).toHaveLength(1);
    expect(batch1Summary.corrections[0].previousSnapshot.quantity).toBe(100);
    expect(batch1Summary.corrections[0].newSnapshot.quantity).toBe(110);
    expect(batch2Summary.batch.ratePaise).toBe(300);
  });

  it('flags returned pieces without automatically deducting earnings', () => {
    let diary = createEmptyDiary('personal');
    const w = commitWorkEntry(diary, {
      idempotencyKey: 'ret1',
      contractorName: 'Sita',
      batchLabel: 'Dupatta',
      workDate: '2026-11-28',
      quantity: 50,
      ratePaise: 400,
      rateUnit: 'piece',
      returnedPieces: 5,
      returnNote: '5 pieces returned for re-stitch',
    });
    expect(w.ok).toBe(true);
    if (!w.ok) throw new Error('w failed');
    expect(w.batch.earnedPaise).toBe(20000); // full ₹200 preserved, NOT auto-deducted
    expect(w.batch.returnedPieces).toBe(5);
    expect(w.batch.needsReturnClarification).toBe(true);
  });

  it('requires allocation across multiple pending batches and rejects excess payment', () => {
    let diary = createEmptyDiary('personal');
    const w1 = commitWorkEntry(diary, {
      idempotencyKey: 'mb1',
      contractorName: 'Kamal',
      batchLabel: 'Batch A',
      workDate: '2026-11-20',
      quantity: 100,
      ratePaise: 200,
      rateUnit: 'piece',
    });
    if (!w1.ok) throw new Error('w1 failed');
    diary = w1.diary;

    const w2 = commitWorkEntry(diary, {
      idempotencyKey: 'mb2',
      contractorId: w1.contractor.id,
      contractorName: 'Kamal',
      batchLabel: 'Batch B',
      workDate: '2026-11-22',
      quantity: 50,
      ratePaise: 200,
      rateUnit: 'piece',
    });
    if (!w2.ok) throw new Error('w2 failed');
    diary = w2.diary;

    // Ambiguous partial payment without batch allocation must fail with ALLOCATION_REQUIRED
    const ambiguousPay = commitPayment(diary, {
      idempotencyKey: 'pay_ambig',
      contractorId: w1.contractor.id,
      paymentDate: '2026-11-29',
      amountPaise: 15000,
    });
    expect(ambiguousPay.ok).toBe(false);
    if (!ambiguousPay.ok) {
      expect(ambiguousPay.errorCode).toBe('ALLOCATION_REQUIRED');
    }

    // Payment exceeding outstanding balance (₹300) must fail with EXCEEDS_OUTSTANDING
    const excessPay = commitPayment(diary, {
      idempotencyKey: 'pay_excess',
      contractorId: w1.contractor.id,
      paymentDate: '2026-11-29',
      amountPaise: 35000,
    });
    expect(excessPay.ok).toBe(false);
    if (!excessPay.ok) {
      expect(excessPay.errorCode).toBe('EXCEEDS_OUTSTANDING');
    }

    // Explicit allocation succeeds
    const validPay = commitPayment(diary, {
      idempotencyKey: 'pay_alloc',
      contractorId: w1.contractor.id,
      paymentDate: '2026-11-29',
      amountPaise: 15000,
      allocations: [{ batchId: w1.batch.id, amountPaise: 15000 }],
    });
    expect(validPay.ok).toBe(true);
    if (validPay.ok) {
      const overall = computeOverallSummary(validPay.diary);
      expect(overall.totalPendingPaise).toBe(15000);
    }
  });

  it('rejects invalid imported JSON records with Zod validation', () => {
    expect(() => validateImportedDiaryJson('not json')).toThrow();
    expect(() =>
      validateImportedDiaryJson(
        JSON.stringify({
          version: 1,
          mode: 'personal',
          contractors: [],
          batches: [{ id: 'bad', quantity: -5 }],
          payments: [],
          promises: [],
          corrections: [],
          lastUpdatedAt: '2026-11-29T00:00:00Z',
        }),
      ),
    ).toThrow();
  });
});
