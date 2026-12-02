import { ExtractedProposalSchema, type ExtractedProposal } from '../../shared/interpreter.js';
import type { VoiceInterpretRequest } from '../../shared/schemas.js';
import type { ExtractionProvider, SttProvider, SttResult, TtsProvider, TtsResult } from './types.js';

const SARVAM_BASE_URL = 'https://api.sarvam.ai';

function getSarvamKey(): string {
  return process.env.SARVAM_API_KEY?.trim() || '';
}

function isPlaceholderKey(key: string): boolean {
  return !key || key.startsWith('your_') || key === 'changeme';
}

function stripReasoningTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function extractJsonObject(raw: string): unknown {
  const cleaned = stripReasoningTags(raw)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('Model response did not contain a JSON object');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

function extensionFromMime(mimeType: string): string {
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mp3') || mimeType.includes('mpeg')) return 'mp3';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  return 'webm';
}

export class SarvamSttProvider implements SttProvider {
  readonly name = 'sarvam';

  isConfigured(): boolean {
    return !isPlaceholderKey(getSarvamKey());
  }

  async transcribe(
    audioBuffer: Buffer,
    mimeType: string,
    options?: { languageCode?: string; timeoutMs?: number },
  ): Promise<SttResult> {
    const apiKey = getSarvamKey();
    if (isPlaceholderKey(apiKey)) {
      throw new Error('SARVAM_API_KEY is not configured');
    }

    const model = process.env.SARVAM_STT_MODEL?.trim() || 'saaras:v4';
    const form = new FormData();
    const ext = extensionFromMime(mimeType);
    const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType || 'audio/webm' });

    form.append('file', blob, `recording.${ext}`);
    form.append('model', model);
    form.append('language_code', options?.languageCode || 'hi-IN');
    if (model.startsWith('saaras')) {
      form.append('mode', 'codemix');
    }

    const res = await fetch(`${SARVAM_BASE_URL}/speech-to-text`, {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
      },
      body: form,
      signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Sarvam STT failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as { transcript?: string; language_code?: string };
    const transcript = (data.transcript || '').trim();
    if (!transcript) {
      throw new Error('Empty transcript returned by speech provider');
    }

    return {
      transcript,
      detectedLanguage: data.language_code,
      provider: this.name,
    };
  }
}

export class SarvamExtractionProvider implements ExtractionProvider {
  readonly name = 'sarvam';

  isConfigured(): boolean {
    return !isPlaceholderKey(getSarvamKey());
  }

  async extractProposal(
    request: VoiceInterpretRequest,
    systemPrompt: string,
    options?: { timeoutMs?: number },
  ): Promise<ExtractedProposal> {
    const apiKey = getSarvamKey();
    if (isPlaceholderKey(apiKey)) {
      throw new Error('SARVAM_API_KEY is not configured');
    }

    const model = process.env.SARVAM_LLM_MODEL?.trim() || 'sarvam-105b-conversations';

    const contractorListText =
      request.contractors.length > 0
        ? request.contractors
            .map((c) => {
              const aliases = c.aliases.length > 0 ? ` (aliases: ${c.aliases.join(', ')})` : '';
              const batches =
                c.pendingBatches.length > 0
                  ? ` [pending batches: ${c.pendingBatches.map((b) => b.batchLabel).join(', ')}]`
                  : '';
              return `- ${c.name}${aliases}${batches}`;
            })
            .join('\n')
        : 'none';

    const activeDraftText = request.activeDraft
      ? request.activeDraft.kind === 'work_entry'
        ? `Work Draft -> contractor=${request.activeDraft.contractorName ?? 'unknown'}, date=${request.activeDraft.workDate}, quantity=${request.activeDraft.quantity ?? 'unknown'}, rateRupees=${request.activeDraft.ratePaise !== null ? request.activeDraft.ratePaise / 100 : 'unknown'}, rateUnit=${request.activeDraft.rateUnit ?? 'unknown'}, receivedRupees=${request.activeDraft.initialPaidPaise / 100}`
        : `Payment Draft -> contractor=${request.activeDraft.contractorName ?? 'unknown'}, date=${request.activeDraft.paymentDate}, amountRupees=${request.activeDraft.amountPaise !== null ? request.activeDraft.amountPaise / 100 : 'unknown'}`
      : 'none';

    const userPrompt = [
      `Session Date (IST): ${request.sessionDateIST}`,
      `Known contractors:\n${contractorListText}`,
      `Active draft: ${activeDraftText}`,
      `Spoken transcript: ${JSON.stringify(request.transcript)}`,
      '',
      'Extract the structured JSON object for this transcript.',
    ].join('\n');

    const requestBody: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'extracted_proposal',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              intent: {
                type: 'string',
                enum: [
                  'record_work',
                  'correct_draft',
                  'record_payment',
                  'query_balance',
                  'confirm',
                  'cancel',
                  'unclear',
                ],
              },
              contractorName: { type: ['string', 'null'] },
              batchLabel: { type: ['string', 'null'] },
              dateHint: { type: ['string', 'null'] },
              quantity: { type: ['integer', 'null'] },
              rateRupees: { type: ['number', 'null'] },
              rateUnit: { type: ['string', 'null'], enum: ['piece', 'dozen', null] },
              rateUnitExplicit: { type: 'boolean' },
              receivedRupees: { type: ['number', 'null'] },
              promisedRupees: { type: ['number', 'null'] },
              promiseDateHint: { type: ['string', 'null'] },
              returnedPieces: { type: ['integer', 'null'] },
              returnNote: { type: ['string', 'null'] },
              paymentAmountRupees: { type: ['number', 'null'] },
              targetBatchLabelHint: { type: ['string', 'null'] },
              unclearReasonHi: { type: ['string', 'null'] },
              unclearReasonEn: { type: ['string', 'null'] },
            },
            required: ['intent', 'rateUnitExplicit'],
            additionalProperties: false,
          },
        },
      },
      temperature: 0.1,
      max_tokens: 1600,
    };
    if (model === 'sarvam-105b') {
      requestBody.reasoning_effort = 'medium';
    }

    const res = await fetch(`${SARVAM_BASE_URL}/v2/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Sarvam LLM failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null; reasoning_content?: string | null } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Empty completion content from Sarvam LLM');
    }

    const parsed = extractJsonObject(content);
    return ExtractedProposalSchema.parse(parsed);
  }
}

export class SarvamTtsProvider implements TtsProvider {
  readonly name = 'sarvam';

  isConfigured(): boolean {
    return !isPlaceholderKey(getSarvamKey());
  }

  async synthesize(
    text: string,
    options?: { languageCode?: string; timeoutMs?: number },
  ): Promise<TtsResult> {
    const apiKey = getSarvamKey();
    if (isPlaceholderKey(apiKey)) {
      throw new Error('SARVAM_API_KEY is not configured');
    }

    const model = process.env.SARVAM_TTS_MODEL?.trim() || 'bulbul:v3';
    const speaker = process.env.SARVAM_TTS_SPEAKER?.trim() || 'ritu';
    const codec = 'mp3';

    const res = await fetch(`${SARVAM_BASE_URL}/text-to-speech`, {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: text.slice(0, 2400),
        target_language_code: options?.languageCode || 'hi-IN',
        model,
        speaker,
        pace: 0.95,
        output_audio_codec: codec,
        enable_preprocessing: true,
      }),
      signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Sarvam TTS failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as { audios?: string[] };
    const audioBase64 = data.audios?.[0];
    if (!audioBase64) {
      throw new Error('No audio data returned by Sarvam TTS');
    }

    return {
      audioBase64,
      mimeType: 'audio/mpeg',
      provider: this.name,
    };
  }
}
