import { nowIsoTimestamp } from './date.js';
import { computeEarningsPaise, formatINR } from './money.js';
import type {
  BatchSnapshot,
  Contractor,
  CorrectionEvent,
  DiaryState,
  PaymentAllocation,
  PaymentEvent,
  PaymentPromise,
  RateUnit,
  WorkBatch,
} from './schemas.js';

export function makeId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function createEmptyDiary(mode: 'personal' | 'sample' = 'personal'): DiaryState {
  return {
    version: 1,
    mode,
    contractors: [],
    batches: [],
    payments: [],
    promises: [],
    corrections: [],
    lastUpdatedAt: nowIsoTimestamp(),
  };
}

export interface ContractorMatchResult {
  matches: Contractor[];
  exact: boolean;
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function findMatchingContractors(
  diary: DiaryState,
  queryName: string,
): ContractorMatchResult {
  const q = normalizeName(queryName);
  if (!q) return { matches: [], exact: false };

  const exactMatches = diary.contractors.filter((c) => {
    if (normalizeName(c.name) === q) return true;
    return c.aliases.some((a) => normalizeName(a) === q);
  });

  if (exactMatches.length > 0) {
    return { matches: exactMatches, exact: exactMatches.length === 1 };
  }

  const partialMatches = diary.contractors.filter((c) => {
    const names = [c.name, ...c.aliases].map(normalizeName);
    return names.some((n) => n.includes(q) || q.includes(n));
  });

  return { matches: partialMatches, exact: false };
}

export interface BatchSummary {
  batch: WorkBatch;
  allocatedPaidPaise: number;
  pendingPaise: number;
  corrections: CorrectionEvent[];
}

export function computeBatchSummary(diary: DiaryState, batchId: string): BatchSummary | null {
  const batch = diary.batches.find((b) => b.id === batchId);
  if (!batch) return null;

  let allocatedPaidPaise = 0;
  for (const p of diary.payments) {
    for (const alloc of p.allocations) {
      if (alloc.batchId === batchId) {
        allocatedPaidPaise += alloc.amountPaise;
      }
    }
  }

  const pendingPaise = Math.max(0, batch.earnedPaise - allocatedPaidPaise);
  const corrections = diary.corrections
    .filter((c) => c.targetId === batchId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return {
    batch,
    allocatedPaidPaise,
    pendingPaise,
    corrections,
  };
}

export interface ContractorSummary {
  contractor: Contractor;
  totalEarnedPaise: number;
  totalReceivedPaise: number;
  totalPendingPaise: number;
  pendingPromisedPaise: number;
  unclarifiedReturnsCount: number;
  batches: BatchSummary[];
  payments: PaymentEvent[];
  promises: PaymentPromise[];
}

export function computeContractorSummary(
  diary: DiaryState,
  contractorId: string,
): ContractorSummary | null {
  const contractor = diary.contractors.find((c) => c.id === contractorId);
  if (!contractor) return null;

  const batchSummaries = diary.batches
    .filter((b) => b.contractorId === contractorId)
    .map((b) => computeBatchSummary(diary, b.id)!)
    .sort((a, b) => b.batch.workDate.localeCompare(a.batch.workDate) || b.batch.createdAt.localeCompare(a.batch.createdAt));

  const payments = diary.payments
    .filter((p) => p.contractorId === contractorId)
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt));

  const promises = diary.promises
    .filter((pr) => pr.contractorId === contractorId)
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate));

  const totalEarnedPaise = batchSummaries.reduce((sum, bs) => sum + bs.batch.earnedPaise, 0);
  const totalReceivedPaise = payments.reduce((sum, p) => sum + p.amountPaise, 0);
  const totalPendingPaise = Math.max(0, totalEarnedPaise - totalReceivedPaise);
  const pendingPromisedPaise = promises
    .filter((pr) => pr.status === 'pending')
    .reduce((sum, pr) => sum + pr.promisedAmountPaise, 0);
  const unclarifiedReturnsCount = batchSummaries.filter((bs) => bs.batch.needsReturnClarification).length;

  return {
    contractor,
    totalEarnedPaise,
    totalReceivedPaise,
    totalPendingPaise,
    pendingPromisedPaise,
    unclarifiedReturnsCount,
    batches: batchSummaries,
    payments,
    promises,
  };
}

export interface OverallSummary {
  totalEarnedPaise: number;
  totalReceivedPaise: number;
  totalPendingPaise: number;
  pendingPromisedPaise: number;
  unclarifiedReturnsCount: number;
  contractorSummaries: ContractorSummary[];
}

export function computeOverallSummary(diary: DiaryState): OverallSummary {
  const contractorSummaries = diary.contractors
    .map((c) => computeContractorSummary(diary, c.id)!)
    .sort((a, b) => b.totalPendingPaise - a.totalPendingPaise || a.contractor.name.localeCompare(b.contractor.name));

  return {
    totalEarnedPaise: contractorSummaries.reduce((s, c) => s + c.totalEarnedPaise, 0),
    totalReceivedPaise: contractorSummaries.reduce((s, c) => s + c.totalReceivedPaise, 0),
    totalPendingPaise: contractorSummaries.reduce((s, c) => s + c.totalPendingPaise, 0),
    pendingPromisedPaise: contractorSummaries.reduce((s, c) => s + c.pendingPromisedPaise, 0),
    unclarifiedReturnsCount: contractorSummaries.reduce((s, c) => s + c.unclarifiedReturnsCount, 0),
    contractorSummaries,
  };
}

export interface CommitWorkInput {
  idempotencyKey: string;
  contractorId?: string | null;
  contractorName: string;
  batchLabel: string;
  workDate: string;
  quantity: number;
  ratePaise: number;
  rateUnit: RateUnit;
  initialPaidPaise?: number;
  returnedPieces?: number;
  returnNote?: string;
  promise?: {
    promisedAmountPaise: number;
    dueDate: string;
    note?: string;
  } | null;
  sourceTranscript?: string;
}

export type CommitWorkResult =
  | {
      ok: true;
      deduplicated: boolean;
      diary: DiaryState;
      contractor: Contractor;
      batch: WorkBatch;
      payment: PaymentEvent | null;
      promise: PaymentPromise | null;
    }
  | {
      ok: false;
      errorCode: 'INITIAL_PAYMENT_EXCEEDS_EARNED' | 'INVALID_INPUT' | 'AMBIGUOUS_CONTRACTOR';
      message: string;
    };

export function commitWorkEntry(diary: DiaryState, input: CommitWorkInput): CommitWorkResult {
  const existingBatch = diary.batches.find((b) => b.idempotencyKey === input.idempotencyKey);
  if (existingBatch) {
    const contractor = diary.contractors.find((c) => c.id === existingBatch.contractorId)!;
    const existingPayment =
      diary.payments.find((p) => p.idempotencyKey === `${input.idempotencyKey}:init_pay`) ?? null;
    const existingPromise =
      diary.promises.find((pr) => pr.idempotencyKey === `${input.idempotencyKey}:promise`) ?? null;
    return {
      ok: true,
      deduplicated: true,
      diary,
      contractor,
      batch: existingBatch,
      payment: existingPayment,
      promise: existingPromise,
    };
  }

  const trimmedName = input.contractorName.trim();
  if (!trimmedName || input.quantity < 0 || input.ratePaise < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Contractor name, quantity, and rate must be valid non-negative values.',
    };
  }

  // Note: Returned/rejected pieces are stored for clarification and never auto-deducted from earnings.
  const earnedPaise = computeEarningsPaise(input.quantity, input.ratePaise, input.rateUnit);
  const initialPaidPaise = Math.round(input.initialPaidPaise ?? 0);

  if (initialPaidPaise < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Initial payment cannot be negative.',
    };
  }
  if (initialPaidPaise > earnedPaise) {
    return {
      ok: false,
      errorCode: 'INITIAL_PAYMENT_EXCEEDS_EARNED',
      message: `Received payment (${formatINR(initialPaidPaise)}) exceeds batch earnings (${formatINR(earnedPaise)}).`,
    };
  }

  const now = nowIsoTimestamp();
  let contractor: Contractor | undefined;
  let nextContractors = [...diary.contractors];

  if (input.contractorId) {
    contractor = diary.contractors.find((c) => c.id === input.contractorId);
  }
  if (!contractor) {
    const match = findMatchingContractors(diary, trimmedName);
    if (match.matches.length > 1) {
      return {
        ok: false,
        errorCode: 'AMBIGUOUS_CONTRACTOR',
        message: `Multiple contractors match "${trimmedName}".`,
      };
    }
    if (match.matches.length === 1 && match.exact) {
      contractor = match.matches[0];
    }
  }

  if (!contractor) {
    contractor = {
      id: makeId('ctr'),
      name: trimmedName,
      aliases: [],
      createdAt: now,
      updatedAt: now,
    };
    nextContractors.push(contractor);
  }

  const returnedPieces = Math.max(0, Math.round(input.returnedPieces ?? 0));
  const batch: WorkBatch = {
    id: makeId('bat'),
    idempotencyKey: input.idempotencyKey,
    contractorId: contractor.id,
    batchLabel: input.batchLabel.trim() || `${input.workDate} batch`,
    workDate: input.workDate,
    quantity: input.quantity,
    ratePaise: input.ratePaise,
    rateUnit: input.rateUnit,
    earnedPaise,
    returnedPieces,
    returnNote: input.returnNote,
    needsReturnClarification: returnedPieces > 0,
    sourceTranscript: input.sourceTranscript,
    status: 'confirmed',
    createdAt: now,
    updatedAt: now,
  };

  const nextPayments = [...diary.payments];
  let createdPayment: PaymentEvent | null = null;
  if (initialPaidPaise > 0) {
    createdPayment = {
      id: makeId('pay'),
      idempotencyKey: `${input.idempotencyKey}:init_pay`,
      contractorId: contractor.id,
      paymentDate: input.workDate,
      amountPaise: initialPaidPaise,
      allocations: [{ batchId: batch.id, amountPaise: initialPaidPaise }],
      note: 'Payment received with batch entry',
      sourceTranscript: input.sourceTranscript,
      createdAt: now,
    };
    nextPayments.push(createdPayment);
  }

  const nextPromises = [...diary.promises];
  let createdPromise: PaymentPromise | null = null;
  if (input.promise && input.promise.promisedAmountPaise > 0) {
    createdPromise = {
      id: makeId('prm'),
      idempotencyKey: `${input.idempotencyKey}:promise`,
      contractorId: contractor.id,
      relatedBatchId: batch.id,
      promisedAmountPaise: input.promise.promisedAmountPaise,
      dueDate: input.promise.dueDate,
      status: 'pending',
      note: input.promise.note,
      sourceTranscript: input.sourceTranscript,
      createdAt: now,
    };
    nextPromises.push(createdPromise);
  }

  const nextDiary: DiaryState = {
    ...diary,
    contractors: nextContractors,
    batches: [...diary.batches, batch],
    payments: nextPayments,
    promises: nextPromises,
    lastUpdatedAt: now,
  };

  return {
    ok: true,
    deduplicated: false,
    diary: nextDiary,
    contractor,
    batch,
    payment: createdPayment,
    promise: createdPromise,
  };
}

export interface CorrectBatchInput {
  idempotencyKey: string;
  targetBatchId: string;
  quantity?: number;
  ratePaise?: number;
  rateUnit?: RateUnit;
  workDate?: string;
  batchLabel?: string;
  returnedPieces?: number;
  returnNote?: string;
  reason: string;
  sourceTranscript?: string;
}

export type CorrectBatchResult =
  | {
      ok: true;
      deduplicated: boolean;
      diary: DiaryState;
      batch: WorkBatch;
      correction: CorrectionEvent;
    }
  | {
      ok: false;
      errorCode: 'BATCH_NOT_FOUND' | 'EARNINGS_BELOW_ALLOCATED_PAYMENTS';
      message: string;
    };

export function commitBatchCorrection(
  diary: DiaryState,
  input: CorrectBatchInput,
): CorrectBatchResult {
  const existingCorrection = diary.corrections.find(
    (c) => c.idempotencyKey === input.idempotencyKey,
  );
  if (existingCorrection) {
    const batch = diary.batches.find((b) => b.id === existingCorrection.targetId)!;
    return {
      ok: true,
      deduplicated: true,
      diary,
      batch,
      correction: existingCorrection,
    };
  }

  const batchIndex = diary.batches.findIndex((b) => b.id === input.targetBatchId);
  if (batchIndex === -1) {
    return {
      ok: false,
      errorCode: 'BATCH_NOT_FOUND',
      message: 'Target work batch not found for correction.',
    };
  }

  const existing = diary.batches[batchIndex];
  const summary = computeBatchSummary(diary, existing.id)!;

  const nextQuantity = input.quantity ?? existing.quantity;
  const nextRatePaise = input.ratePaise ?? existing.ratePaise;
  const nextRateUnit = input.rateUnit ?? existing.rateUnit;
  const nextWorkDate = input.workDate ?? existing.workDate;
  const nextBatchLabel = input.batchLabel?.trim() || existing.batchLabel;
  const nextReturnedPieces = input.returnedPieces ?? existing.returnedPieces;
  const nextEarnedPaise = computeEarningsPaise(nextQuantity, nextRatePaise, nextRateUnit);

  if (nextEarnedPaise < summary.allocatedPaidPaise) {
    return {
      ok: false,
      errorCode: 'EARNINGS_BELOW_ALLOCATED_PAYMENTS',
      message: `Corrected earnings (${formatINR(nextEarnedPaise)}) cannot be less than already-allocated payments (${formatINR(summary.allocatedPaidPaise)}).`,
    };
  }

  const now = nowIsoTimestamp();
  const previousSnapshot: BatchSnapshot = {
    batchLabel: existing.batchLabel,
    workDate: existing.workDate,
    quantity: existing.quantity,
    ratePaise: existing.ratePaise,
    rateUnit: existing.rateUnit,
    earnedPaise: existing.earnedPaise,
    returnedPieces: existing.returnedPieces,
    needsReturnClarification: existing.needsReturnClarification,
  };

  const updatedBatch: WorkBatch = {
    ...existing,
    batchLabel: nextBatchLabel,
    workDate: nextWorkDate,
    quantity: nextQuantity,
    ratePaise: nextRatePaise,
    rateUnit: nextRateUnit,
    earnedPaise: nextEarnedPaise,
    returnedPieces: nextReturnedPieces,
    returnNote: input.returnNote ?? existing.returnNote,
    needsReturnClarification: nextReturnedPieces > 0,
    updatedAt: now,
  };

  const newSnapshot: BatchSnapshot = {
    batchLabel: updatedBatch.batchLabel,
    workDate: updatedBatch.workDate,
    quantity: updatedBatch.quantity,
    ratePaise: updatedBatch.ratePaise,
    rateUnit: updatedBatch.rateUnit,
    earnedPaise: updatedBatch.earnedPaise,
    returnedPieces: updatedBatch.returnedPieces,
    needsReturnClarification: updatedBatch.needsReturnClarification,
  };

  const correction: CorrectionEvent = {
    id: makeId('cor'),
    idempotencyKey: input.idempotencyKey,
    targetType: 'work_batch',
    targetId: existing.id,
    reason: input.reason || 'Worker correction',
    sourceTranscript: input.sourceTranscript,
    previousSnapshot,
    newSnapshot,
    createdAt: now,
  };

  const nextBatches = [...diary.batches];
  nextBatches[batchIndex] = updatedBatch;

  return {
    ok: true,
    deduplicated: false,
    diary: {
      ...diary,
      batches: nextBatches,
      corrections: [...diary.corrections, correction],
      lastUpdatedAt: now,
    },
    batch: updatedBatch,
    correction,
  };
}

export interface CommitPaymentInput {
  idempotencyKey: string;
  contractorId: string;
  paymentDate: string;
  amountPaise: number;
  allocations?: PaymentAllocation[];
  note?: string;
  sourceTranscript?: string;
}

export type CommitPaymentResult =
  | {
      ok: true;
      deduplicated: boolean;
      diary: DiaryState;
      payment: PaymentEvent;
    }
  | {
      ok: false;
      errorCode:
        | 'CONTRACTOR_NOT_FOUND'
        | 'INVALID_AMOUNT'
        | 'EXCEEDS_OUTSTANDING'
        | 'ALLOCATION_REQUIRED'
        | 'INVALID_ALLOCATION';
      message: string;
      maxAllowedPaise?: number;
      pendingBatches?: Array<{
        batchId: string;
        batchLabel: string;
        workDate: string;
        pendingPaise: number;
      }>;
    };

export function commitPayment(diary: DiaryState, input: CommitPaymentInput): CommitPaymentResult {
  const existingPayment = diary.payments.find(
    (p) => p.idempotencyKey === input.idempotencyKey,
  );
  if (existingPayment) {
    return {
      ok: true,
      deduplicated: true,
      diary,
      payment: existingPayment,
    };
  }

  const contractorSummary = computeContractorSummary(diary, input.contractorId);
  if (!contractorSummary) {
    return {
      ok: false,
      errorCode: 'CONTRACTOR_NOT_FOUND',
      message: 'Contractor not found.',
    };
  }

  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    return {
      ok: false,
      errorCode: 'INVALID_AMOUNT',
      message: 'Payment amount must be greater than zero.',
    };
  }

  if (input.amountPaise > contractorSummary.totalPendingPaise) {
    return {
      ok: false,
      errorCode: 'EXCEEDS_OUTSTANDING',
      message: `Payment (${formatINR(input.amountPaise)}) exceeds outstanding balance (${formatINR(contractorSummary.totalPendingPaise)}).`,
      maxAllowedPaise: contractorSummary.totalPendingPaise,
    };
  }

  const pendingBatches = contractorSummary.batches
    .filter((bs) => bs.pendingPaise > 0)
    .map((bs) => ({
      batchId: bs.batch.id,
      batchLabel: bs.batch.batchLabel,
      workDate: bs.batch.workDate,
      pendingPaise: bs.pendingPaise,
    }));

  let finalAllocations: PaymentAllocation[] = [];

  if (input.allocations && input.allocations.length > 0) {
    const sumAlloc = input.allocations.reduce((s, a) => s + a.amountPaise, 0);
    if (sumAlloc !== input.amountPaise) {
      return {
        ok: false,
        errorCode: 'INVALID_ALLOCATION',
        message: 'Sum of batch allocations must match the payment amount.',
      };
    }
    const seen = new Set<string>();
    for (const alloc of input.allocations) {
      if (alloc.amountPaise <= 0 || seen.has(alloc.batchId)) {
        return {
          ok: false,
          errorCode: 'INVALID_ALLOCATION',
          message: 'Invalid or duplicate batch allocation.',
        };
      }
      seen.add(alloc.batchId);
      const target = pendingBatches.find((pb) => pb.batchId === alloc.batchId);
      if (!target || alloc.amountPaise > target.pendingPaise) {
        return {
          ok: false,
          errorCode: 'INVALID_ALLOCATION',
          message: `Allocation exceeds pending balance on batch ${alloc.batchId}.`,
        };
      }
    }
    finalAllocations = input.allocations;
  } else if (pendingBatches.length === 1) {
    finalAllocations = [
      { batchId: pendingBatches[0].batchId, amountPaise: input.amountPaise },
    ];
  } else if (input.amountPaise === contractorSummary.totalPendingPaise) {
    // Paying the exact full pending balance across all batches leaves zero ambiguity.
    finalAllocations = pendingBatches.map((pb) => ({
      batchId: pb.batchId,
      amountPaise: pb.pendingPaise,
    }));
  } else {
    return {
      ok: false,
      errorCode: 'ALLOCATION_REQUIRED',
      message: 'Multiple batches have pending balances. Please choose which batch(es) this payment applies to.',
      pendingBatches,
    };
  }

  const now = nowIsoTimestamp();
  const payment: PaymentEvent = {
    id: makeId('pay'),
    idempotencyKey: input.idempotencyKey,
    contractorId: input.contractorId,
    paymentDate: input.paymentDate,
    amountPaise: input.amountPaise,
    allocations: finalAllocations,
    note: input.note,
    sourceTranscript: input.sourceTranscript,
    createdAt: now,
  };

  // Mark pending promises as fulfilled if contractor's new pending balance reaches zero
  const newTotalPending = contractorSummary.totalPendingPaise - input.amountPaise;
  const allocatedBatchIds = new Set(finalAllocations.map((a) => a.batchId));
  const nextPromises = diary.promises.map((pr) => {
    if (pr.contractorId !== input.contractorId || pr.status !== 'pending') return pr;
    if (newTotalPending === 0) {
      return { ...pr, status: 'fulfilled' as const };
    }
    if (pr.relatedBatchId && allocatedBatchIds.has(pr.relatedBatchId)) {
      const batchSum = computeBatchSummary(diary, pr.relatedBatchId);
      const paidOnBatch =
        finalAllocations.find((a) => a.batchId === pr.relatedBatchId)?.amountPaise ?? 0;
      if (batchSum && batchSum.pendingPaise - paidOnBatch <= 0) {
        return { ...pr, status: 'fulfilled' as const };
      }
    }
    return pr;
  });

  return {
    ok: true,
    deduplicated: false,
    diary: {
      ...diary,
      payments: [...diary.payments, payment],
      promises: nextPromises,
      lastUpdatedAt: now,
    },
    payment,
  };
}

export function buildContractorStatementText(
  diary: DiaryState,
  contractorId: string,
  options: { fromDate?: string; toDate?: string; lang: 'hi' | 'en' },
): string {
  const summary = computeContractorSummary(diary, contractorId);
  if (!summary) return '';

  const { fromDate, toDate, lang } = options;
  const inRange = (d: string) =>
    (!fromDate || d >= fromDate) && (!toDate || d <= toDate);

  const batches = summary.batches.filter((b) => inRange(b.batch.workDate));
  const payments = summary.payments.filter((p) => inRange(p.paymentDate));
  const promises = summary.promises.filter(
    (pr) => pr.status === 'pending' && inRange(pr.dueDate),
  );

  const periodEarned = batches.reduce((s, b) => s + b.batch.earnedPaise, 0);
  const periodPaid = payments.reduce((s, p) => s + p.amountPaise, 0);
  const periodBalance = Math.max(0, periodEarned - periodPaid);

  const lines: string[] = [];
  if (lang === 'hi') {
    lines.push(`मेहनत — काम का हिसाब (मज़दूर द्वारा दर्ज)`);
    lines.push(`ठेकेदार: ${summary.contractor.name}`);
    if (fromDate || toDate) {
      lines.push(`अवधि: ${fromDate ?? 'शुरू'} से ${toDate ?? 'आज तक'}`);
    }
    lines.push('');
    lines.push('--- काम के बैच ---');
    if (batches.length === 0) {
      lines.push('इस अवधि में कोई बैच दर्ज नहीं है।');
    } else {
      for (const b of batches) {
        const unitLabel = b.batch.rateUnit === 'dozen' ? 'दर्जन' : 'पीस';
        lines.push(
          `• ${b.batch.workDate} | ${b.batch.batchLabel}: ${b.batch.quantity} पीस @ ${formatINR(b.batch.ratePaise, { decimals: 'always' })}/${unitLabel} = ${formatINR(b.batch.earnedPaise)} (मिला: ${formatINR(b.allocatedPaidPaise)}, बाकी: ${formatINR(b.pendingPaise)})`,
        );
        if (b.batch.returnedPieces > 0) {
          lines.push(
            `  [वापसी/जांच बाकी: ${b.batch.returnedPieces} पीस — राशि अपने-आप नहीं घटाई गई]`,
          );
        }
      }
    }
    lines.push('');
    lines.push('--- मिले हुए भुगतान ---');
    if (payments.length === 0) {
      lines.push('इस अवधि में कोई भुगतान दर्ज नहीं है।');
    } else {
      for (const p of payments) {
        lines.push(`• ${p.paymentDate}: ${formatINR(p.amountPaise)}`);
      }
    }
    if (promises.length > 0) {
      lines.push('');
      lines.push('--- भुगतान के वादे (अभी मिले नहीं हैं) ---');
      for (const pr of promises) {
        lines.push(`• ${pr.dueDate} तक ${formatINR(pr.promisedAmountPaise)} का वादा`);
      }
    }
    lines.push('');
    lines.push(`इस अवधि की कुल कमाई: ${formatINR(periodEarned)}`);
    lines.push(`इस अवधि में मिले पैसे: ${formatINR(periodPaid)}`);
    lines.push(`इस अवधि का बाकी हिसाब: ${formatINR(periodBalance)}`);
    lines.push(`ठेकेदार पर कुल बाकी (सभी बैच): ${formatINR(summary.totalPendingPaise)}`);
    lines.push('');
    lines.push(
      'नोट: यह विवरण मज़दूर द्वारा अपने फ़ोन पर दर्ज किया गया व्यक्तिगत रिकॉर्ड है। यह स्वतंत्र रूप से सत्यापित या कानूनी प्रमाण नहीं है।',
    );
  } else {
    lines.push(`Mehnat — Worker-Reported Work Statement`);
    lines.push(`Contractor: ${summary.contractor.name}`);
    if (fromDate || toDate) {
      lines.push(`Period: ${fromDate ?? 'Start'} to ${toDate ?? 'Today'}`);
    }
    lines.push('');
    lines.push('--- Work Batches ---');
    if (batches.length === 0) {
      lines.push('No work batches recorded in this period.');
    } else {
      for (const b of batches) {
        lines.push(
          `• ${b.batch.workDate} | ${b.batch.batchLabel}: ${b.batch.quantity} pcs @ ${formatINR(b.batch.ratePaise, { decimals: 'always' })}/${b.batch.rateUnit} = ${formatINR(b.batch.earnedPaise)} (Received: ${formatINR(b.allocatedPaidPaise)}, Pending: ${formatINR(b.pendingPaise)})`,
        );
        if (b.batch.returnedPieces > 0) {
          lines.push(
            `  [Returned/needs clarification: ${b.batch.returnedPieces} pcs — not auto-deducted]`,
          );
        }
      }
    }
    lines.push('');
    lines.push('--- Payments Received ---');
    if (payments.length === 0) {
      lines.push('No payments recorded in this period.');
    } else {
      for (const p of payments) {
        lines.push(`• ${p.paymentDate}: ${formatINR(p.amountPaise)}`);
      }
    }
    if (promises.length > 0) {
      lines.push('');
      lines.push('--- Payment Promises (Not Yet Received) ---');
      for (const pr of promises) {
        lines.push(`• Promised ${formatINR(pr.promisedAmountPaise)} by ${pr.dueDate}`);
      }
    }
    lines.push('');
    lines.push(`Period Recorded Earnings: ${formatINR(periodEarned)}`);
    lines.push(`Period Payments Received: ${formatINR(periodPaid)}`);
    lines.push(`Period Pending Balance: ${formatINR(periodBalance)}`);
    lines.push(`Overall Pending Balance (all batches): ${formatINR(summary.totalPendingPaise)}`);
    lines.push('');
    lines.push(
      'Note: These records are worker-reported on this device and are not independently verified or legally certified proof of payment.',
    );
  }

  return lines.join('\n');
}
