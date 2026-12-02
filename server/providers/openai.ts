import { ExtractedProposalSchema, type ExtractedProposal } from '../../shared/interpreter.js';
import type { VoiceInterpretRequest } from '../../shared/schemas.js';
import type { ExtractionProvider, SttProvider, SttResult, TtsProvider, TtsResult } from './types.js';

const OPENAI_BASE_URL = 'https://api.openai.com/v1';

function getOpenAiKey(): string {
  return process.env.OPENAI_API_KEY?.trim() || '';
}

function isPlaceholderKey(key: string): boolean {
  return !key || key.startsWith('your_') || key === 'changeme';
}

function extensionFromMime(mimeType: string): string {
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mp3') || mimeType.includes('mpeg')) return 'mp3';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'm4a';
  return 'webm';
}

export class OpenAiSttProvider implements SttProvider {
  readonly name = 'openai';

  isConfigured(): boolean {
    return !isPlaceholderKey(getOpenAiKey());
  }

  async transcribe(
    audioBuffer: Buffer,
    mimeType: string,
    options?: { languageCode?: string; timeoutMs?: number },
  ): Promise<SttResult> {
    const apiKey = getOpenAiKey();
    if (isPlaceholderKey(apiKey)) {
      throw new Error('OPENAI_API_KEY is not configured');
    }

    const model = process.env.OPENAI_STT_MODEL?.trim() || 'gpt-4o-transcribe';
    const form = new FormData();
    const ext = extensionFromMime(mimeType);
    const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType || 'audio/webm' });

    form.append('file', blob, `recording.${ext}`);
    form.append('model', model);
    form.append('language', (options?.languageCode || 'hi-IN').split('-')[0]);
    form.append(
      'prompt',
      'Hindi and Hinglish garment piece-rate work diary: piece, dozen, rupaye, baaki, mil gaye.',
    );

    const res = await fetch(`${OPENAI_BASE_URL}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
      signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`OpenAI STT failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as { text?: string };
    const transcript = (data.text || '').trim();
    if (!transcript) {
      throw new Error('Empty transcript returned by OpenAI STT');
    }

    return {
      transcript,
      detectedLanguage: options?.languageCode || 'hi-IN',
      provider: this.name,
    };
  }
}

export class OpenAiExtractionProvider implements ExtractionProvider {
  readonly name = 'openai';

  isConfigured(): boolean {
    return !isPlaceholderKey(getOpenAiKey());
  }

  async extractProposal(
    request: VoiceInterpretRequest,
    systemPrompt: string,
    options?: { timeoutMs?: number },
  ): Promise<ExtractedProposal> {
    const apiKey = getOpenAiKey();
    if (isPlaceholderKey(apiKey)) {
      throw new Error('OPENAI_API_KEY is not configured');
    }

    const model = process.env.OPENAI_LLM_MODEL?.trim() || 'gpt-4o-mini';
    const res = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: JSON.stringify({
              sessionDateIST: request.sessionDateIST,
              transcript: request.transcript,
              activeDraft: request.activeDraft ?? null,
              knownContractors: request.contractors.map((c) => ({
                name: c.name,
                aliases: c.aliases,
                pendingBatches: c.pendingBatches.map((b) => b.batchLabel),
              })),
            }),
          },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1,
      }),
      signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`OpenAI LLM failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Empty completion content from OpenAI LLM');
    }

    return ExtractedProposalSchema.parse(JSON.parse(content));
  }
}

export class OpenAiTtsProvider implements TtsProvider {
  readonly name = 'openai';

  isConfigured(): boolean {
    return !isPlaceholderKey(getOpenAiKey());
  }

  async synthesize(
    text: string,
    options?: { languageCode?: string; timeoutMs?: number },
  ): Promise<TtsResult> {
    const apiKey = getOpenAiKey();
    if (isPlaceholderKey(apiKey)) {
      throw new Error('OPENAI_API_KEY is not configured');
    }

    const model = process.env.OPENAI_TTS_MODEL?.trim() || 'gpt-4o-mini-tts';
    const voice = process.env.OPENAI_TTS_VOICE?.trim() || 'alloy';

    const res = await fetch(`${OPENAI_BASE_URL}/audio/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        voice,
        input: text.slice(0, 2400),
        response_format: 'mp3',
        instructions: 'Speak clearly and warmly in natural conversational Hindi.',
      }),
      signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`OpenAI TTS failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const arrayBuf = await res.arrayBuffer();
    const audioBase64 = Buffer.from(arrayBuf).toString('base64');

    return {
      audioBase64,
      mimeType: 'audio/mpeg',
      provider: this.name,
    };
  }
}
