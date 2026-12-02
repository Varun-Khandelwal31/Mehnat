import { ExtractedProposalSchema, type ExtractedProposal } from '../../shared/interpreter.js';
import type { VoiceInterpretRequest } from '../../shared/schemas.js';
import type { ExtractionProvider } from './types.js';

function getGeminiKey(): string {
  return process.env.GEMINI_API_KEY?.trim() || '';
}

function isPlaceholderKey(key: string): boolean {
  return !key || key.startsWith('your_') || key === 'changeme';
}

export class GeminiExtractionProvider implements ExtractionProvider {
  readonly name = 'gemini';

  isConfigured(): boolean {
    return !isPlaceholderKey(getGeminiKey());
  }

  async extractProposal(
    request: VoiceInterpretRequest,
    systemPrompt: string,
    options?: { timeoutMs?: number },
  ): Promise<ExtractedProposal> {
    const apiKey = getGeminiKey();
    if (isPlaceholderKey(apiKey)) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const model = process.env.GEMINI_LLM_MODEL?.trim() || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: JSON.stringify({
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
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(options?.timeoutMs ?? 25000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini LLM failed (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Empty completion content from Gemini');
    }

    return ExtractedProposalSchema.parse(JSON.parse(text));
  }
}
