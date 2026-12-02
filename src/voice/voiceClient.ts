import type { VoiceInterpretRequest, VoiceInterpretResponse } from '@shared/schemas';

export type VoiceState =
  | 'Idle'
  | 'Recording'
  | 'Processing'
  | 'Clarifying'
  | 'Reviewing'
  | 'Awaiting confirmation'
  | 'Saved'
  | 'Cancelled'
  | 'Error';

export interface VoiceStatusInfo {
  sttConfigured: boolean;
  llmConfigured: boolean;
  ttsConfigured: boolean;
  voiceConfigured: boolean;
  providers: {
    stt: string | null;
    llm: string | null;
    tts: string | null;
  };
  maxAudioBytes: number;
}

const API_BASE_STORAGE_KEY = 'mehnat_api_base_url';

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, '');
  }
  const envBase = import.meta.env.VITE_API_BASE_URL?.trim();
  return envBase ? envBase.replace(/\/+$/, '') : '';
}

export function setApiBaseUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const cleaned = url.trim().replace(/\/+$/, '');
  if (!cleaned) {
    window.localStorage.removeItem(API_BASE_STORAGE_KEY);
  } else {
    window.localStorage.setItem(API_BASE_STORAGE_KEY, cleaned);
  }
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  return base ? `${base}${path}` : path;
}

export async function fetchVoiceStatus(): Promise<VoiceStatusInfo> {
  const res = await fetch(apiUrl('/api/voice/status'));
  if (!res.ok) {
    throw new Error('Unable to check server voice status');
  }
  return (await res.json()) as VoiceStatusInfo;
}

export interface MicRecorderHandle {
  stop: () => Promise<Blob>;
  cancel: () => void;
  mimeType: string;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

/**
 * Requests microphone access ONLY when called (after user taps Record).
 * Enables available browser noise suppression and auto-stops after maxDurationMs.
 * Always stops all audio tracks before resolving the Blob so the mic is off
 * prior to any TTS playback.
 */
export async function startMicCapture(options?: {
  maxDurationMs?: number;
  onAutoStop?: (blob: Blob) => void;
}): Promise<MicRecorderHandle> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('MIC_UNSUPPORTED');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  const mimeType = pickSupportedAudioMime();
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType })
    : new MediaRecorder(stream);

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stopTracks = () => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  const stopPromise = (): Promise<Blob> =>
    new Promise((resolve, reject) => {
      if (stopped) {
        reject(new Error('Recorder already stopped'));
        return;
      }
      stopped = true;
      if (timer) clearTimeout(timer);

      recorder.onstop = () => {
        stopTracks();
        const blob = new Blob(chunks, {
          type: recorder.mimeType || mimeType || 'audio/webm',
        });
        resolve(blob);
      };
      recorder.onerror = () => {
        stopTracks();
        reject(new Error('MIC_RECORDING_ERROR'));
      };
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        stopTracks();
        resolve(new Blob(chunks, { type: mimeType || 'audio/webm' }));
      }
    });

  recorder.start(250);

  const maxMs = options?.maxDurationMs ?? 28000;
  timer = setTimeout(() => {
    if (!stopped && recorder.state !== 'inactive') {
      stopPromise()
        .then((blob) => options?.onAutoStop?.(blob))
        .catch(() => {});
    }
  }, maxMs);

  return {
    mimeType: recorder.mimeType || mimeType || 'audio/webm',
    stop: stopPromise,
    cancel: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      stopTracks();
    },
  };
}

export async function transcribeAudioBlob(blob: Blob): Promise<{
  transcript: string;
  detectedLanguage?: string;
}> {
  const form = new FormData();
  const ext = blob.type.includes('mp4')
    ? 'm4a'
    : blob.type.includes('ogg')
      ? 'ogg'
      : 'webm';
  form.append('audio', blob, `recording.${ext}`);

  const res = await fetch(apiUrl('/api/voice/transcribe'), {
    method: 'POST',
    body: form,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.message || 'Speech transcription failed');
  }
  return payload as { transcript: string; detectedLanguage?: string };
}

export async function interpretTranscript(
  request: VoiceInterpretRequest,
): Promise<VoiceInterpretResponse> {
  const res = await fetch(apiUrl('/api/voice/interpret'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.message || 'Transcript interpretation failed');
  }
  return payload as VoiceInterpretResponse;
}

let activeAudioEl: HTMLAudioElement | null = null;

export function stopAudioPlayback(): void {
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.src = '';
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakHindiText(
  text: string,
  options: { ttsConfigured: boolean; lang?: 'hi' | 'en' },
): Promise<'server' | 'browser' | 'none'> {
  stopAudioPlayback();
  if (!text.trim()) return 'none';

  if (options.ttsConfigured && navigator.onLine) {
    try {
      const res = await fetch(apiUrl('/api/voice/speak'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          languageCode: options.lang === 'en' ? 'en-IN' : 'hi-IN',
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { audioBase64: string; mimeType: string };
        const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
        activeAudioEl = audio;
        await audio.play();
        return 'server';
      }
    } catch {
      // Fall through to browser speechSynthesis if available
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = options.lang === 'en' ? 'en-IN' : 'hi-IN';
      utterance.rate = 0.95;
      utterance.onend = () => resolve('browser');
      utterance.onerror = () => resolve('none');
      window.speechSynthesis.speak(utterance);
    });
  }

  return 'none';
}
