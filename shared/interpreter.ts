import { z } from 'zod';
import { resolveRelativeDateHint } from './date.js';
import { makeId, normalizeName } from './ledger.js';
import {
  computeEarningsPaise,
  formatHindiSpeechRupees,
  formatINR,
  rupeesToPaise,
} from './money.js';
import {
  type BalanceQueryResult,
  type PaymentDraft,
  RateUnitSchema,
  type UnresolvedField,
  type VoiceInterpretRequest,
  type VoiceInterpretResponse,
  type WorkDraft,
} from './schemas.js';

/**
 * Schema for what the LLM extraction provider is allowed to propose.
 * Notice the LLM NEVER computes totals or balances — application code validates
 * every field and performs all arithmetic in integer paise.
 */
export const ExtractedProposalSchema = z.object({
  intent: z.enum([
    'record_work',
    'correct_draft',
    'record_payment',
    'query_balance',
    'confirm',
    'cancel',
    'unclear',
  ]),
  contractorName: z.string().trim().max(80).nullable().optional(),
  batchLabel: z.string().trim().max(120).nullable().optional(),
  dateHint: z.string().trim().max(60).nullable().optional(),
  quantity: z.number().int().nonnegative().nullable().optional(),
  rateRupees: z.number().nonnegative().nullable().optional(),
  rateUnit: RateUnitSchema.nullable().optional(),
  rateUnitExplicit: z.boolean().optional().default(false),
  receivedRupees: z.number().nonnegative().nullable().optional(),
  promisedRupees: z.number().nonnegative().nullable().optional(),
  promiseDateHint: z.string().trim().max(60).nullable().optional(),
  returnedPieces: z.number().int().nonnegative().nullable().optional(),
  returnNote: z.string().trim().max(240).nullable().optional(),
  paymentAmountRupees: z.number().nonnegative().nullable().optional(),
  targetBatchLabelHint: z.string().trim().max(120).nullable().optional(),
  unclearReasonHi: z.string().max(240).nullable().optional(),
  unclearReasonEn: z.string().max(240).nullable().optional(),
});

export type ExtractedProposal = z.infer<typeof ExtractedProposalSchema>;

type ContractorContext = VoiceInterpretRequest['contractors'][number];

function matchContractorsFromContext(
  contractors: ContractorContext[],
  query: string | null | undefined,
): { matches: ContractorContext[]; exact: boolean } {
  if (!query || !query.trim()) return { matches: [], exact: false };
  const q = normalizeName(query);

  const exact = contractors.filter(
    (c) =>
      normalizeName(c.name) === q ||
      c.aliases.some((a) => normalizeName(a) === q),
  );
  if (exact.length > 0) {
    return { matches: exact, exact: exact.length === 1 };
  }

  const partial = contractors.filter((c) => {
    const names = [c.name, ...c.aliases].map(normalizeName);
    return names.some((n) => n.includes(q) || q.includes(n));
  });
  return { matches: partial, exact: false };
}

function buildWorkReadback(draft: Omit<WorkDraft, 'readbackHi' | 'readbackEn'>): {
  readbackHi: string;
  readbackEn: string;
} {
  if (draft.unresolved.length > 0) {
    const first = draft.unresolved[0];
    const partsHi: string[] = [];
    const partsEn: string[] = [];

    if (draft.contractorName) {
      partsHi.push(`${draft.contractorName} का काम नोट किया है`);
      partsEn.push(`Noted work for ${draft.contractorName}`);
    }
    if (draft.quantity !== null) {
      partsHi.push(`${draft.quantity} पीस`);
      partsEn.push(`${draft.quantity} pieces`);
    }
    if (draft.ratePaise !== null) {
      partsHi.push(`दर ${formatHindiSpeechRupees(draft.ratePaise)}`);
      partsEn.push(`rate ${formatINR(draft.ratePaise, { decimals: 'always' })}`);
    }

    const prefixHi = partsHi.length > 0 ? `${partsHi.join(', ')}। ` : '';
    const prefixEn = partsEn.length > 0 ? `${partsEn.join(', ')}. ` : '';

    return {
      readbackHi: `${prefixHi}${first.promptHi}`,
      readbackEn: `${prefixEn}${first.promptEn}`,
    };
  }

  const unitHi = draft.rateUnit === 'dozen' ? 'दर्जन' : 'पीस';
  const unitEn = draft.rateUnit === 'dozen' ? 'dozen' : 'piece';
  const rateSpeechHi = formatHindiSpeechRupees(draft.ratePaise!);
  const earnedSpeechHi = formatHindiSpeechRupees(draft.earnedPaise!);
  const paidSpeechHi = formatHindiSpeechRupees(draft.initialPaidPaise);
  const pendingSpeechHi = formatHindiSpeechRupees(draft.pendingPaise ?? 0);

  let hi = `${draft.contractorName} के ${draft.quantity} पीस, हर ${unitHi} के ${rateSpeechHi}। कुल ${earnedSpeechHi} की कमाई।`;
  let en = `${draft.contractorName}: ${draft.quantity} pieces at ${formatINR(draft.ratePaise!, { decimals: 'always' })} per ${unitEn}. Total earnings ${formatINR(draft.earnedPaise!)}.`;

  if (draft.initialPaidPaise > 0) {
    hi += ` ${paidSpeechHi} मिले।`;
    en += ` ${formatINR(draft.initialPaidPaise)} received.`;
  }
  hi += ` ${pendingSpeechHi} बाकी हैं।`;
  en += ` ${formatINR(draft.pendingPaise ?? 0)} pending.`;

  if (draft.promise) {
    hi += ` बाकी ${formatHindiSpeechRupees(draft.promise.promisedAmountPaise)} का वादा ${draft.promise.dueDate} के लिए दर्ज है।`;
    en += ` Payment promise of ${formatINR(draft.promise.promisedAmountPaise)} noted for ${draft.promise.dueDate}.`;
  }
  if (draft.returnedPieces > 0) {
    hi += ` ${draft.returnedPieces} पीस वापसी के लिए चिह्नित हैं, पैसे अपने-आप नहीं घटाए गए।`;
    en += ` ${draft.returnedPieces} returned pieces flagged for clarification; earnings not auto-deducted.`;
  }

  hi += ' क्या इसे सेव कर दूँ?';
  en += ' Should I save this?';
  return { readbackHi: hi, readbackEn: en };
}

function buildPaymentReadback(draft: Omit<PaymentDraft, 'readbackHi' | 'readbackEn'>): {
  readbackHi: string;
  readbackEn: string;
} {
  if (draft.unresolved.length > 0) {
    const first = draft.unresolved[0];
    return {
      readbackHi: first.promptHi,
      readbackEn: first.promptEn,
    };
  }
  const amountSpeech = formatHindiSpeechRupees(draft.amountPaise!);
  return {
    readbackHi: `${draft.contractorName} से ${amountSpeech} भुगतान मिला। क्या इसे सेव कर दूँ?`,
    readbackEn: `Received ${formatINR(draft.amountPaise!)} payment from ${draft.contractorName}. Should I save this?`,
  };
}

/**
 * Deterministic application-layer resolver: validates an LLM proposal, enforces all
 * financial and ambiguity rules, preserves existing draft fields during corrections,
 * and computes totals/balances solely from application code.
 */
export function resolveProposalToTurn(
  proposal: ExtractedProposal,
  request: VoiceInterpretRequest,
  sourceTranscript: string,
): VoiceInterpretResponse {
  const { sessionDateIST, activeDraft, contractors } = request;

  // Handle confirm / cancel when a draft is active
  if (proposal.intent === 'confirm') {
    if (!activeDraft) {
      return {
        action: 'clarify',
        draft: null,
        balanceAnswer: null,
        readbackHi: 'अभी सेव करने के लिए कोई ड्राफ्ट नहीं है। कृपया पहले काम या भुगतान बोलें।',
        readbackEn: 'There is no active draft to save yet. Please speak a work or payment entry first.',
        unresolved: [
          {
            field: 'intent',
            promptHi: 'कृपया पहले काम या भुगतान की जानकारी बोलें।',
            promptEn: 'Please speak a work or payment entry first.',
          },
        ],
      };
    }
    if (activeDraft.unresolved.length > 0) {
      return {
        action: activeDraft.kind === 'work_entry' ? 'draft_work' : 'draft_payment',
        draft: activeDraft,
        balanceAnswer: null,
        readbackHi: `सेव करने से पहले यह स्पष्ट करें: ${activeDraft.unresolved[0].promptHi}`,
        readbackEn: `Please clarify before saving: ${activeDraft.unresolved[0].promptEn}`,
        unresolved: activeDraft.unresolved,
      };
    }
    return {
      action: 'confirm_active',
      draft: activeDraft,
      balanceAnswer: null,
      readbackHi: 'ठीक है, सेव कर रही हूँ।',
      readbackEn: 'Okay, saving now.',
      unresolved: [],
    };
  }

  if (proposal.intent === 'cancel') {
    return {
      action: 'cancel_active',
      draft: null,
      balanceAnswer: null,
      readbackHi: 'ठीक है, ड्राफ्ट रद्द कर दिया गया है।',
      readbackEn: 'Okay, the draft has been cancelled.',
      unresolved: [],
    };
  }

  // Handle balance queries strictly from saved contractor records
  if (proposal.intent === 'query_balance') {
    const queryName = proposal.contractorName ?? null;
    if (!queryName) {
      const totalPending = contractors.reduce((s, c) => s + c.pendingPaise, 0);
      const totalEarned = totalPending; // Fallback if overall asked
      const answer: BalanceQueryResult = {
        kind: 'balance_query',
        contractorId: null,
        contractorName: null,
        totalEarnedPaise: totalEarned,
        totalReceivedPaise: 0,
        pendingPaise: totalPending,
        pendingPromisedPaise: 0,
        supportingBatchCount: contractors.reduce((s, c) => s + c.pendingBatches.length, 0),
        sourceTranscript,
        unresolved: contractors.length > 1
          ? [
              {
                field: 'contractor',
                promptHi: 'किस ठेकेदार का बाकी हिसाब जानना है?',
                promptEn: 'Which contractor balance would you like to check?',
                options: contractors.map((c) => ({
                  id: c.id,
                  labelHi: `${c.name} (बाकी ${formatINR(c.pendingPaise)})`,
                  labelEn: `${c.name} (${formatINR(c.pendingPaise)} pending)`,
                  value: c.id,
                })),
              },
            ]
          : [],
        readbackHi:
          contractors.length === 1
            ? `${contractors[0].name} से कुल ${formatHindiSpeechRupees(contractors[0].pendingPaise)} बाकी हैं।`
            : `सभी ठेकेदारों से कुल ${formatHindiSpeechRupees(totalPending)} बाकी हैं। किस ठेकेदार का हिसाब दिखाऊँ?`,
        readbackEn:
          contractors.length === 1
            ? `${contractors[0].name} owes ${formatINR(contractors[0].pendingPaise)}.`
            : `Total pending across contractors is ${formatINR(totalPending)}. Which contractor would you like to inspect?`,
      };
      return {
        action: 'balance_answer',
        draft: null,
        balanceAnswer: answer,
        readbackHi: answer.readbackHi,
        readbackEn: answer.readbackEn,
        unresolved: answer.unresolved,
      };
    }

    const match = matchContractorsFromContext(contractors, queryName);
    if (match.matches.length === 0) {
      const answer: BalanceQueryResult = {
        kind: 'balance_query',
        contractorId: null,
        contractorName: queryName,
        totalEarnedPaise: 0,
        totalReceivedPaise: 0,
        pendingPaise: 0,
        pendingPromisedPaise: 0,
        supportingBatchCount: 0,
        sourceTranscript,
        unresolved: [
          {
            field: 'contractor',
            promptHi: `"${queryName}" नाम का कोई ठेकेदार अभी रिकॉर्ड में नहीं मिला।`,
            promptEn: `No saved contractor matched "${queryName}".`,
          },
        ],
        readbackHi: `"${queryName}" नाम का कोई ठेकेदार आपके रिकॉर्ड में नहीं मिला।`,
        readbackEn: `No saved contractor named "${queryName}" was found in your records.`,
      };
      return {
        action: 'balance_answer',
        draft: null,
        balanceAnswer: answer,
        readbackHi: answer.readbackHi,
        readbackEn: answer.readbackEn,
        unresolved: answer.unresolved,
      };
    }

    if (match.matches.length > 1) {
      const unresolved: UnresolvedField[] = [
        {
          field: 'contractor',
          promptHi: `"${queryName}" नाम से एक से ज़्यादा ठेकेदार हैं — किसका हिसाब देखें?`,
          promptEn: `Multiple contractors match "${queryName}" — which one do you mean?`,
          options: match.matches.map((c) => ({
            id: c.id,
            labelHi: `${c.name} (बाकी ${formatINR(c.pendingPaise)})`,
            labelEn: `${c.name} (${formatINR(c.pendingPaise)} pending)`,
            value: c.id,
          })),
        },
      ];
      const answer: BalanceQueryResult = {
        kind: 'balance_query',
        contractorId: null,
        contractorName: queryName,
        totalEarnedPaise: 0,
        totalReceivedPaise: 0,
        pendingPaise: 0,
        pendingPromisedPaise: 0,
        supportingBatchCount: 0,
        sourceTranscript,
        unresolved,
        readbackHi: unresolved[0].promptHi,
        readbackEn: unresolved[0].promptEn,
      };
      return {
        action: 'balance_answer',
        draft: null,
        balanceAnswer: answer,
        readbackHi: answer.readbackHi,
        readbackEn: answer.readbackEn,
        unresolved,
      };
    }

    const contractor = match.matches[0];
    const pendingSpeech = formatHindiSpeechRupees(contractor.pendingPaise);
    const answer: BalanceQueryResult = {
      kind: 'balance_query',
      contractorId: contractor.id,
      contractorName: contractor.name,
      totalEarnedPaise: contractor.pendingPaise,
      totalReceivedPaise: 0,
      pendingPaise: contractor.pendingPaise,
      pendingPromisedPaise: 0,
      supportingBatchCount: contractor.pendingBatches.length,
      sourceTranscript,
      unresolved: [],
      readbackHi:
        contractor.pendingPaise === 0
          ? `${contractor.name} का कोई पैसा बाकी नहीं है।`
          : `${contractor.name} से ${pendingSpeech} बाकी हैं (${contractor.pendingBatches.length} बैच)।`,
      readbackEn:
        contractor.pendingPaise === 0
          ? `${contractor.name} has zero pending balance.`
          : `${contractor.name} owes ${formatINR(contractor.pendingPaise)} across ${contractor.pendingBatches.length} batch(es).`,
    };
    return {
      action: 'balance_answer',
      draft: null,
      balanceAnswer: answer,
      readbackHi: answer.readbackHi,
      readbackEn: answer.readbackEn,
      unresolved: [],
    };
  }

  // Handle payment intent (or updating an active payment draft)
  if (
    proposal.intent === 'record_payment' ||
    (proposal.intent === 'correct_draft' && activeDraft?.kind === 'payment')
  ) {
    const basePayment: PaymentDraft | null =
      activeDraft?.kind === 'payment' ? activeDraft : null;

    const unresolved: UnresolvedField[] = [];
    let contractorId = basePayment?.contractorId ?? null;
    let contractorName = basePayment?.contractorName ?? null;

    if (proposal.contractorName) {
      const match = matchContractorsFromContext(contractors, proposal.contractorName);
      if (match.matches.length === 1) {
        contractorId = match.matches[0].id;
        contractorName = match.matches[0].name;
      } else if (match.matches.length > 1) {
        contractorId = null;
        contractorName = proposal.contractorName;
        unresolved.push({
          field: 'contractor',
          promptHi: `"${proposal.contractorName}" नाम से कई ठेकेदार मिले — किससे पैसे मिले?`,
          promptEn: `Multiple contractors match "${proposal.contractorName}" — which one paid?`,
          options: match.matches.map((c) => ({
            id: c.id,
            labelHi: `${c.name} (बाकी ${formatINR(c.pendingPaise)})`,
            labelEn: `${c.name} (${formatINR(c.pendingPaise)} pending)`,
            value: c.id,
          })),
        });
      } else {
        contractorId = null;
        contractorName = proposal.contractorName;
        unresolved.push({
          field: 'contractor',
          promptHi: `"${proposal.contractorName}" नाम का ठेकेदार रिकॉर्ड में नहीं मिला। पहले किस ठेकेदार का भुगतान है चुनें।`,
          promptEn: `Contractor "${proposal.contractorName}" was not found in saved records.`,
          options: contractors.map((c) => ({
            id: c.id,
            labelHi: `${c.name} (बाकी ${formatINR(c.pendingPaise)})`,
            labelEn: `${c.name} (${formatINR(c.pendingPaise)} pending)`,
            value: c.id,
          })),
        });
      }
    } else if (!contractorId) {
      unresolved.push({
        field: 'contractor',
        promptHi: 'किस ठेकेदार से भुगतान मिला है?',
        promptEn: 'Which contractor gave this payment?',
        options: contractors
          .filter((c) => c.pendingPaise > 0)
          .map((c) => ({
            id: c.id,
            labelHi: `${c.name} (बाकी ${formatINR(c.pendingPaise)})`,
            labelEn: `${c.name} (${formatINR(c.pendingPaise)} pending)`,
            value: c.id,
          })),
      });
    }

    const dateRes = proposal.dateHint
      ? resolveRelativeDateHint(proposal.dateHint, sessionDateIST, 'work_or_payment')
      : { isoDate: basePayment?.paymentDate ?? sessionDateIST, ambiguous: false };
    const paymentDate = dateRes.isoDate ?? sessionDateIST;
    if (dateRes.ambiguous) {
      unresolved.push({
        field: 'workDate',
        promptHi: dateRes.clarificationHintHi!,
        promptEn: dateRes.clarificationHintEn!,
      });
    }

    let amountPaise = basePayment?.amountPaise ?? null;
    if (typeof proposal.paymentAmountRupees === 'number') {
      amountPaise = rupeesToPaise(proposal.paymentAmountRupees);
    } else if (typeof proposal.receivedRupees === 'number') {
      amountPaise = rupeesToPaise(proposal.receivedRupees);
    }

    if (amountPaise === null || amountPaise <= 0) {
      unresolved.push({
        field: 'paymentAmount',
        promptHi: 'कितने रुपये भुगतान मिला?',
        promptEn: 'How much payment was received?',
      });
    }

    let allocations = basePayment?.allocations ?? [];
    if (contractorId && amountPaise !== null && amountPaise > 0) {
      const contractor = contractors.find((c) => c.id === contractorId);
      if (contractor) {
        if (amountPaise > contractor.pendingPaise) {
          unresolved.push({
            field: 'paymentAmount',
            promptHi: `${contractor.name} का कुल बाकी सिर्फ ${formatINR(contractor.pendingPaise)} है, लेकिन आपने ${formatINR(amountPaise)} कहा। कृपया सही राशि बताएं।`,
            promptEn: `${contractor.name} only owes ${formatINR(contractor.pendingPaise)}, but ${formatINR(amountPaise)} was entered. Please clarify the payment amount.`,
          });
        } else if (contractor.pendingBatches.length === 1) {
          allocations = [
            { batchId: contractor.pendingBatches[0].id, amountPaise },
          ];
        } else if (amountPaise === contractor.pendingPaise && contractor.pendingBatches.length > 0) {
          allocations = contractor.pendingBatches.map((b) => ({
            batchId: b.id,
            amountPaise: b.pendingPaise,
          }));
        } else if (contractor.pendingBatches.length > 1) {
          // Check if the user hinted a specific batch label
          const hintedBatch = proposal.targetBatchLabelHint
            ? contractor.pendingBatches.find((b) =>
                normalizeName(b.batchLabel).includes(
                  normalizeName(proposal.targetBatchLabelHint!),
                ),
              )
            : undefined;
          if (hintedBatch && amountPaise <= hintedBatch.pendingPaise) {
            allocations = [{ batchId: hintedBatch.id, amountPaise }];
          } else {
            allocations = [];
            unresolved.push({
              field: 'batchAllocation',
              promptHi: `${contractor.name} के कई बैच बाकी हैं — ${formatINR(amountPaise)} किस बैच में जोड़ें?`,
              promptEn: `${contractor.name} has multiple pending batches — which batch should ${formatINR(amountPaise)} apply to?`,
              options: contractor.pendingBatches.map((b) => ({
                id: b.id,
                labelHi: `${b.batchLabel} (${b.workDate}, बाकी ${formatINR(b.pendingPaise)})`,
                labelEn: `${b.batchLabel} (${b.workDate}, ${formatINR(b.pendingPaise)} pending)`,
                value: b.id,
              })),
            });
          }
        }
      }
    }

    const draftBase: Omit<PaymentDraft, 'readbackHi' | 'readbackEn'> = {
      kind: 'payment',
      draftId: basePayment?.draftId ?? makeId('pdraft'),
      idempotencyKey: basePayment?.idempotencyKey ?? makeId('idem_pay'),
      contractorId,
      contractorName,
      paymentDate,
      amountPaise,
      allocations,
      note: basePayment?.note,
      sourceTranscript: basePayment
        ? `${basePayment.sourceTranscript} → ${sourceTranscript}`
        : sourceTranscript,
      unresolved,
    };

    const readback = buildPaymentReadback(draftBase);
    const fullDraft: PaymentDraft = { ...draftBase, ...readback };

    return {
      action: 'draft_payment',
      draft: fullDraft,
      balanceAnswer: null,
      readbackHi: readback.readbackHi,
      readbackEn: readback.readbackEn,
      unresolved,
    };
  }

  // Handle record_work or correct_draft on an active work draft
  if (
    proposal.intent === 'record_work' ||
    (proposal.intent === 'correct_draft' && activeDraft?.kind === 'work_entry')
  ) {
    const baseWork: WorkDraft | null =
      activeDraft?.kind === 'work_entry' ? activeDraft : null;

    const unresolved: UnresolvedField[] = [];

    // Contractor resolution
    let contractorId = baseWork?.contractorId ?? null;
    let contractorName = baseWork?.contractorName ?? null;
    if (proposal.contractorName) {
      const match = matchContractorsFromContext(contractors, proposal.contractorName);
      if (match.matches.length === 1) {
        contractorId = match.matches[0].id;
        contractorName = match.matches[0].name;
      } else if (match.matches.length > 1) {
        contractorId = null;
        contractorName = proposal.contractorName;
        unresolved.push({
          field: 'contractor',
          promptHi: `"${proposal.contractorName}" नाम से एक से ज़्यादा ठेकेदार हैं — किसके लिए काम दर्ज करना है?`,
          promptEn: `Multiple contractors match "${proposal.contractorName}" — which contractor is this for?`,
          options: match.matches.map((c) => ({
            id: c.id,
            labelHi: c.name,
            labelEn: c.name,
            value: c.id,
          })),
        });
      } else {
        contractorId = null;
        contractorName = proposal.contractorName.trim();
      }
    } else if (!contractorName) {
      unresolved.push({
        field: 'contractor',
        promptHi: 'किस ठेकेदार के लिए काम किया है?',
        promptEn: 'Which contractor is this work for?',
      });
    }

    // Work date resolution
    const dateRes = proposal.dateHint
      ? resolveRelativeDateHint(proposal.dateHint, sessionDateIST, 'work_or_payment')
      : { isoDate: baseWork?.workDate ?? sessionDateIST, ambiguous: false };
    const workDate = dateRes.isoDate ?? baseWork?.workDate ?? sessionDateIST;
    if (dateRes.ambiguous) {
      unresolved.push({
        field: 'workDate',
        promptHi: dateRes.clarificationHintHi!,
        promptEn: dateRes.clarificationHintEn!,
      });
    }

    // Quantity
    const quantity =
      typeof proposal.quantity === 'number'
        ? proposal.quantity
        : baseWork?.quantity ?? null;
    if (quantity === null || quantity <= 0) {
      unresolved.push({
        field: 'quantity',
        promptHi: 'कितने पीस काम हुआ है?',
        promptEn: 'How many pieces were completed?',
      });
    }

    // Rate & Unit
    const ratePaise =
      typeof proposal.rateRupees === 'number'
        ? rupeesToPaise(proposal.rateRupees)
        : baseWork?.ratePaise ?? null;
    if (ratePaise === null || ratePaise <= 0) {
      unresolved.push({
        field: 'rate',
        promptHi: 'रेट कितने रुपये है?',
        promptEn: 'What is the rate in rupees?',
      });
    }

    // Require explicit rate unit when rate is given without piece/dozen specification
    let rateUnit = baseWork?.rateUnit ?? null;
    if (proposal.rateUnit && proposal.rateUnitExplicit !== false) {
      rateUnit = proposal.rateUnit;
    } else if (proposal.rateUnit && baseWork?.rateUnit) {
      rateUnit = proposal.rateUnit;
    }

    if (ratePaise !== null && rateUnit === null) {
      unresolved.push({
        field: 'rateUnit',
        promptHi: `यह ${formatINR(ratePaise, { decimals: 'always' })} दर प्रति पीस है या प्रति दर्जन?`,
        promptEn: `Is the ${formatINR(ratePaise, { decimals: 'always' })} rate per piece or per dozen?`,
        options: [
          { id: 'piece', labelHi: 'प्रति पीस', labelEn: 'Per piece', value: 'piece' },
          { id: 'dozen', labelHi: 'प्रति दर्जन (12 पीस)', labelEn: 'Per dozen (12 pieces)', value: 'dozen' },
        ],
      });
    }

    // Earnings calculation exclusively in application code
    const earnedPaise =
      quantity !== null && ratePaise !== null && rateUnit !== null
        ? computeEarningsPaise(quantity, ratePaise, rateUnit)
        : null;

    // Initial received payment
    const initialPaidPaise =
      typeof proposal.receivedRupees === 'number'
        ? rupeesToPaise(proposal.receivedRupees)
        : baseWork?.initialPaidPaise ?? 0;

    if (earnedPaise !== null && initialPaidPaise > earnedPaise) {
      unresolved.push({
        field: 'paymentAmount',
        promptHi: `मिले हुए पैसे (${formatINR(initialPaidPaise)}) कुल कमाई (${formatINR(earnedPaise)}) से ज़्यादा नहीं हो सकते — कृपया जांचें।`,
        promptEn: `Received amount (${formatINR(initialPaidPaise)}) cannot exceed earnings (${formatINR(earnedPaise)}).`,
      });
    }

    const pendingPaise =
      earnedPaise !== null ? Math.max(0, earnedPaise - initialPaidPaise) : null;

    // Promise handling: separate from payments, never added to received!
    let promise = baseWork?.promise ?? null;
    if (
      (typeof proposal.promisedRupees === 'number' && proposal.promisedRupees > 0) ||
      proposal.promiseDateHint
    ) {
      const promiseDateRes = resolveRelativeDateHint(
        proposal.promiseDateHint,
        sessionDateIST,
        'promise',
      );
      const dueDate = promiseDateRes.isoDate ?? sessionDateIST;
      const promisedAmountPaise =
        typeof proposal.promisedRupees === 'number' && proposal.promisedRupees > 0
          ? rupeesToPaise(proposal.promisedRupees)
          : pendingPaise ?? 0;
      if (promisedAmountPaise > 0) {
        promise = {
          promisedAmountPaise,
          dueDate,
          note: proposal.promiseDateHint ?? undefined,
        };
      }
    } else if (promise && pendingPaise !== null && baseWork?.pendingPaise !== pendingPaise) {
      // If quantity/earnings changed (e.g. 120 -> 110 pieces) and promise was for remaining balance,
      // update the remaining promise amount if it previously matched pendingPaise.
      if (baseWork && baseWork.pendingPaise === promise.promisedAmountPaise && pendingPaise > 0) {
        promise = { ...promise, promisedAmountPaise: pendingPaise };
      } else if (pendingPaise === 0) {
        promise = null;
      }
    }

    const returnedPieces =
      typeof proposal.returnedPieces === 'number'
        ? proposal.returnedPieces
        : baseWork?.returnedPieces ?? 0;

    const batchLabel =
      proposal.batchLabel?.trim() ||
      baseWork?.batchLabel ||
      `${workDate} सिलाई बैच`;

    const draftBase: Omit<WorkDraft, 'readbackHi' | 'readbackEn'> = {
      kind: 'work_entry',
      draftId: baseWork?.draftId ?? makeId('wdraft'),
      idempotencyKey: baseWork?.idempotencyKey ?? makeId('idem_work'),
      contractorId,
      contractorName,
      batchLabel,
      workDate,
      quantity,
      ratePaise,
      rateUnit,
      earnedPaise,
      initialPaidPaise,
      pendingPaise,
      returnedPieces,
      returnNote: proposal.returnNote ?? baseWork?.returnNote,
      promise,
      sourceTranscript: baseWork
        ? `${baseWork.sourceTranscript} → ${sourceTranscript}`
        : sourceTranscript,
      unresolved,
      targetBatchIdForCorrection: baseWork?.targetBatchIdForCorrection ?? null,
    };

    const readback = buildWorkReadback(draftBase);
    const fullDraft: WorkDraft = { ...draftBase, ...readback };

    return {
      action: 'draft_work',
      draft: fullDraft,
      balanceAnswer: null,
      readbackHi: readback.readbackHi,
      readbackEn: readback.readbackEn,
      unresolved,
    };
  }

  // Unclear speech or correction with no active draft — preserve existing draft if any!
  const preservedDraft = activeDraft ?? null;
  const promptHi =
    proposal.unclearReasonHi ||
    'बात पूरी तरह साफ नहीं हुई। कृपया साफ आवाज़ में दोहराएं या हाथ से लिखें।';
  const promptEn =
    proposal.unclearReasonEn ||
    'Could not understand clearly. Please try speaking again or use manual entry.';

  return {
    action: 'clarify',
    draft: preservedDraft,
    balanceAnswer: null,
    readbackHi: promptHi,
    readbackEn: promptEn,
    unresolved: [
      {
        field: 'intent',
        promptHi,
        promptEn,
      },
    ],
  };
}
