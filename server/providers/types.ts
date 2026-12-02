import type { ExtractedProposal } from '../../shared/interpreter.js';
import type { VoiceInterpretRequest } from '../../shared/schemas.js';

export interface SttResult {
  transcript: string;
  detectedLanguage?: string;
  provider: string;
}

export interface TtsResult {
  audioBase64: string;
  mimeType: string;
  provider: string;
}

export interface SttProvider {
  readonly name: string;
  isConfigured(): boolean;
  transcribe(
    audioBuffer: Buffer,
    mimeType: string,
    options?: { languageCode?: string; timeoutMs?: number },
  ): Promise<SttResult>;
}

export interface ExtractionProvider {
  readonly name: string;
  isConfigured(): boolean;
  extractProposal(
    request: VoiceInterpretRequest,
    systemPrompt: string,
    options?: { timeoutMs?: number },
  ): Promise<ExtractedProposal>;
}

export interface TtsProvider {
  readonly name: string;
  isConfigured(): boolean;
  synthesize(
    text: string,
    options?: { languageCode?: string; timeoutMs?: number },
  ): Promise<TtsResult>;
}
