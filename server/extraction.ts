import {
  ExtractedProposalSchema,
  resolveProposalToTurn,
  type ExtractedProposal,
} from '../shared/interpreter.js';
import type { VoiceInterpretRequest, VoiceInterpretResponse } from '../shared/schemas.js';
import type { ExtractionProvider } from './providers/types.js';

export const EXTRACTION_SYSTEM_PROMPT = `You extract structured fields from Hindi, Hinglish, or English voice transcripts spoken by a home-based piece-rate garment worker in India.
Return ONLY a single JSON object matching this schema. Do NOT perform arithmetic or calculate totals — only extract raw spoken values.

Schema fields:
{
  "intent": "record_work" | "correct_draft" | "record_payment" | "query_balance" | "confirm" | "cancel" | "unclear",
  "contractorName": string | null,
  "batchLabel": string | null,
  "dateHint": string | null,           // e.g. "aaj", "kal", "parso", or YYYY-MM-DD if stated
  "quantity": integer | null,          // number of pieces
  "rateRupees": number | null,         // e.g. "dhai rupaye" -> 2.5, "teen rupaye" -> 3, "tees rupaye" -> 30
  "rateUnit": "piece" | "dozen" | null,
  "rateUnitExplicit": boolean,         // TRUE only if speaker explicitly said piece/nag/darjan/dozen; FALSE if unit was NOT stated!
  "receivedRupees": number | null,     // money ACTUALLY received right now (e.g. "do sau rupaye mile" -> 200)
  "promisedRupees": number | null,     // money ONLY promised for later (e.g. "baaki kal denge" -> null or promised amount; NEVER put promised money in receivedRupees!)
  "promiseDateHint": string | null,    // e.g. "kal", "agla somvar" when speaker mentions a future payment promise
  "returnedPieces": integer | null,    // pieces returned or rejected
  "returnNote": string | null,
  "paymentAmountRupees": number | null,// for "record_payment" (e.g. "Ramesh se baaki 75 rupaye mil gaye" -> 75)
  "targetBatchLabelHint": string | null,
  "unclearReasonHi": string | null,
  "unclearReasonEn": string | null
}

Critical Rules:
1. NEVER invent numbers, contractors, rates, or units that were not spoken.
2. If speaker says "dhai rupaye rate" without "per piece" or "per dozen", set "rateRupees": 2.5, "rateUnit": null, "rateUnitExplicit": false.
3. If activeDraft is present and speaker modifies a field (e.g. "120 nahi, 110 piece"), set "intent": "correct_draft" and ONLY fill the changed field(s) ("quantity": 110).
4. If speaker says "Haan, save karo", "theek hai save kar do", "yes confirm", set "intent": "confirm".
5. If speaker says "Nahi, cancel karo", "mat save karo", "cancel", set "intent": "cancel".
6. If speaker asks "Ramesh se kitna baaki hai?", set "intent": "query_balance", "contractorName": "Ramesh".
7. If speaker records a payment like "Ramesh se baaki 75 rupaye mil gaye", set "intent": "record_payment", "contractorName": "Ramesh", "paymentAmountRupees": 75.
8. Promises like "baaki kal denge" MUST go in "promiseDateHint": "kal" (and NEVER in "receivedRupees").
9. Hindi number words: ek=1, do=2, dedh=1.5, dhai=2.5, sadhe teen=3.5, sau=100, do sau=200, paanch sau=500, hazar=1000.`;

export async function interpretTranscriptWithProvider(
  provider: ExtractionProvider,
  request: VoiceInterpretRequest,
  timeoutMs: number,
): Promise<VoiceInterpretResponse> {
  const rawProposal = await provider.extractProposal(request, EXTRACTION_SYSTEM_PROMPT, {
    timeoutMs,
  });
  const validatedProposal: ExtractedProposal = ExtractedProposalSchema.parse(rawProposal);
  return resolveProposalToTurn(validatedProposal, request, request.transcript);
}
