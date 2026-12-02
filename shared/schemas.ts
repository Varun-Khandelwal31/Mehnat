import { z } from 'zod';
import { isValidIsoPlainDate } from './date.js';

export const PlainDateSchema = z.string().refine(isValidIsoPlainDate, {
  message: 'Expected valid YYYY-MM-DD calendar date',
});

export const RateUnitSchema = z.enum(['piece', 'dozen']);
export type RateUnit = z.infer<typeof RateUnitSchema>;

export const ContractorSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  aliases: z.array(z.string().trim().min(1).max(80)).default([]),
  note: z.string().max(200).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Contractor = z.infer<typeof ContractorSchema>;

export const WorkBatchSchema = z.object({
  id: z.string().min(1),
  idempotencyKey: z.string().min(1),
  contractorId: z.string().min(1),
  batchLabel: z.string().trim().min(1).max(120),
  workDate: PlainDateSchema,
  quantity: z.number().int().nonnegative(),
  ratePaise: z.number().int().nonnegative(),
  rateUnit: RateUnitSchema,
  earnedPaise: z.number().int().nonnegative(),
  returnedPieces: z.number().int().nonnegative().default(0),
  returnNote: z.string().max(240).optional(),
  needsReturnClarification: z.boolean().default(false),
  sourceTranscript: z.string().max(1000).optional(),
  status: z.literal('confirmed'),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WorkBatch = z.infer<typeof WorkBatchSchema>;

export const PaymentAllocationSchema = z.object({
  batchId: z.string().min(1),
  amountPaise: z.number().int().positive(),
});
export type PaymentAllocation = z.infer<typeof PaymentAllocationSchema>;

export const PaymentEventSchema = z.object({
  id: z.string().min(1),
  idempotencyKey: z.string().min(1),
  contractorId: z.string().min(1),
  paymentDate: PlainDateSchema,
  amountPaise: z.number().int().positive(),
  allocations: z.array(PaymentAllocationSchema).min(1),
  note: z.string().max(240).optional(),
  sourceTranscript: z.string().max(1000).optional(),
  createdAt: z.string(),
});
export type PaymentEvent = z.infer<typeof PaymentEventSchema>;

export const PaymentPromiseSchema = z.object({
  id: z.string().min(1),
  idempotencyKey: z.string().min(1),
  contractorId: z.string().min(1),
  relatedBatchId: z.string().min(1).optional(),
  promisedAmountPaise: z.number().int().positive(),
  dueDate: PlainDateSchema,
  status: z.enum(['pending', 'fulfilled', 'superseded']),
  note: z.string().max(240).optional(),
  sourceTranscript: z.string().max(1000).optional(),
  createdAt: z.string(),
});
export type PaymentPromise = z.infer<typeof PaymentPromiseSchema>;

export const BatchSnapshotSchema = z.object({
  batchLabel: z.string(),
  workDate: PlainDateSchema,
  quantity: z.number().int().nonnegative(),
  ratePaise: z.number().int().nonnegative(),
  rateUnit: RateUnitSchema,
  earnedPaise: z.number().int().nonnegative(),
  returnedPieces: z.number().int().nonnegative(),
  needsReturnClarification: z.boolean(),
});
export type BatchSnapshot = z.infer<typeof BatchSnapshotSchema>;

export const CorrectionEventSchema = z.object({
  id: z.string().min(1),
  idempotencyKey: z.string().min(1),
  targetType: z.literal('work_batch'),
  targetId: z.string().min(1),
  reason: z.string().max(240),
  sourceTranscript: z.string().max(1000).optional(),
  previousSnapshot: BatchSnapshotSchema,
  newSnapshot: BatchSnapshotSchema,
  createdAt: z.string(),
});
export type CorrectionEvent = z.infer<typeof CorrectionEventSchema>;

export const DiaryStateSchema = z.object({
  version: z.literal(1),
  mode: z.enum(['personal', 'sample']),
  contractors: z.array(ContractorSchema),
  batches: z.array(WorkBatchSchema),
  payments: z.array(PaymentEventSchema),
  promises: z.array(PaymentPromiseSchema),
  corrections: z.array(CorrectionEventSchema),
  lastUpdatedAt: z.string(),
});
export type DiaryState = z.infer<typeof DiaryStateSchema>;

export const UnresolvedFieldSchema = z.object({
  field: z.enum([
    'contractor',
    'quantity',
    'rate',
    'rateUnit',
    'workDate',
    'paymentAmount',
    'batchAllocation',
    'returnedPieces',
    'intent',
  ]),
  promptHi: z.string(),
  promptEn: z.string(),
  options: z
    .array(
      z.object({
        id: z.string(),
        labelHi: z.string(),
        labelEn: z.string(),
        value: z.unknown(),
      }),
    )
    .optional(),
});
export type UnresolvedField = z.infer<typeof UnresolvedFieldSchema>;

export const DraftPromiseSchema = z.object({
  promisedAmountPaise: z.number().int().positive(),
  dueDate: PlainDateSchema,
  note: z.string().optional(),
});

export const WorkDraftSchema = z.object({
  kind: z.literal('work_entry'),
  draftId: z.string(),
  idempotencyKey: z.string(),
  contractorId: z.string().nullable(),
  contractorName: z.string().nullable(),
  batchLabel: z.string(),
  workDate: PlainDateSchema,
  quantity: z.number().int().nonnegative().nullable(),
  ratePaise: z.number().int().nonnegative().nullable(),
  rateUnit: RateUnitSchema.nullable(),
  earnedPaise: z.number().int().nonnegative().nullable(),
  initialPaidPaise: z.number().int().nonnegative(),
  pendingPaise: z.number().int().nonnegative().nullable(),
  returnedPieces: z.number().int().nonnegative(),
  returnNote: z.string().optional(),
  promise: DraftPromiseSchema.nullable(),
  sourceTranscript: z.string(),
  unresolved: z.array(UnresolvedFieldSchema),
  readbackHi: z.string(),
  readbackEn: z.string(),
  targetBatchIdForCorrection: z.string().nullable().optional(),
});
export type WorkDraft = z.infer<typeof WorkDraftSchema>;

export const PaymentDraftSchema = z.object({
  kind: z.literal('payment'),
  draftId: z.string(),
  idempotencyKey: z.string(),
  contractorId: z.string().nullable(),
  contractorName: z.string().nullable(),
  paymentDate: PlainDateSchema,
  amountPaise: z.number().int().nonnegative().nullable(),
  allocations: z.array(PaymentAllocationSchema),
  note: z.string().optional(),
  sourceTranscript: z.string(),
  unresolved: z.array(UnresolvedFieldSchema),
  readbackHi: z.string(),
  readbackEn: z.string(),
});
export type PaymentDraft = z.infer<typeof PaymentDraftSchema>;

export const BalanceQueryResultSchema = z.object({
  kind: z.literal('balance_query'),
  contractorId: z.string().nullable(),
  contractorName: z.string().nullable(),
  totalEarnedPaise: z.number().int().nonnegative(),
  totalReceivedPaise: z.number().int().nonnegative(),
  pendingPaise: z.number().int().nonnegative(),
  pendingPromisedPaise: z.number().int().nonnegative(),
  supportingBatchCount: z.number().int().nonnegative(),
  sourceTranscript: z.string(),
  unresolved: z.array(UnresolvedFieldSchema),
  readbackHi: z.string(),
  readbackEn: z.string(),
});
export type BalanceQueryResult = z.infer<typeof BalanceQueryResultSchema>;

export const ActiveDraftSchema = z.discriminatedUnion('kind', [
  WorkDraftSchema,
  PaymentDraftSchema,
]);
export type ActiveDraft = z.infer<typeof ActiveDraftSchema>;

export const VoiceInterpretRequestSchema = z.object({
  transcript: z.string().trim().min(1).max(1000),
  sessionDateIST: PlainDateSchema,
  activeDraft: ActiveDraftSchema.nullable().optional(),
  contractors: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        aliases: z.array(z.string()),
        pendingPaise: z.number().int().nonnegative(),
        pendingBatches: z.array(
          z.object({
            id: z.string(),
            batchLabel: z.string(),
            workDate: PlainDateSchema,
            pendingPaise: z.number().int().nonnegative(),
          }),
        ),
      }),
    )
    .max(200),
});
export type VoiceInterpretRequest = z.infer<typeof VoiceInterpretRequestSchema>;

export const VoiceInterpretResponseSchema = z.object({
  action: z.enum([
    'draft_work',
    'draft_payment',
    'balance_answer',
    'confirm_active',
    'cancel_active',
    'clarify',
  ]),
  draft: ActiveDraftSchema.nullable(),
  balanceAnswer: BalanceQueryResultSchema.nullable(),
  readbackHi: z.string(),
  readbackEn: z.string(),
  unresolved: z.array(UnresolvedFieldSchema),
});
export type VoiceInterpretResponse = z.infer<typeof VoiceInterpretResponseSchema>;
