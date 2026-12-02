import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { VoiceInterpretRequestSchema } from '../shared/schemas.js';
import { interpretTranscriptWithProvider } from './extraction.js';
import { GeminiExtractionProvider } from './providers/gemini.js';
import {
  OpenAiExtractionProvider,
  OpenAiSttProvider,
  OpenAiTtsProvider,
} from './providers/openai.js';
import {
  SarvamExtractionProvider,
  SarvamSttProvider,
  SarvamTtsProvider,
} from './providers/sarvam.js';
import type { ExtractionProvider, SttProvider, TtsProvider } from './providers/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ProviderRegistry {
  stt: SttProvider | null;
  llm: ExtractionProvider | null;
  tts: TtsProvider | null;
}

export function createProviderRegistry(): ProviderRegistry {
  const sttChoice = (process.env.STT_PROVIDER || 'sarvam').toLowerCase();
  const llmChoice = (process.env.LLM_PROVIDER || 'sarvam').toLowerCase();
  const ttsChoice = (process.env.TTS_PROVIDER || 'sarvam').toLowerCase();

  const sttMap: Record<string, SttProvider> = {
    sarvam: new SarvamSttProvider(),
    openai: new OpenAiSttProvider(),
  };
  const llmMap: Record<string, ExtractionProvider> = {
    sarvam: new SarvamExtractionProvider(),
    openai: new OpenAiExtractionProvider(),
    gemini: new GeminiExtractionProvider(),
  };
  const ttsMap: Record<string, TtsProvider> = {
    sarvam: new SarvamTtsProvider(),
    openai: new OpenAiTtsProvider(),
  };

  const pickStt = (): SttProvider | null => {
    if (sttChoice === 'none') return null;
    const preferred = sttMap[sttChoice];
    if (preferred?.isConfigured()) return preferred;
    return Object.values(sttMap).find((p) => p.isConfigured()) ?? null;
  };

  const pickLlm = (): ExtractionProvider | null => {
    if (llmChoice === 'none') return null;
    const preferred = llmMap[llmChoice];
    if (preferred?.isConfigured()) return preferred;
    return Object.values(llmMap).find((p) => p.isConfigured()) ?? null;
  };

  const pickTts = (): TtsProvider | null => {
    if (ttsChoice === 'none') return null;
    const preferred = ttsMap[ttsChoice];
    if (preferred?.isConfigured()) return preferred;
    return Object.values(ttsMap).find((p) => p.isConfigured()) ?? null;
  };

  return {
    stt: pickStt(),
    llm: pickLlm(),
    tts: pickTts(),
  };
}

interface RateBucket {
  timestamps: number[];
}

function createSlidingWindowRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const bucket = buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);
    if (bucket.timestamps.length >= maxRequests) {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Too many voice requests. Please wait a moment and try again.',
      });
      return;
    }
    bucket.timestamps.push(now);
    buckets.set(key, bucket);
    next();
  };
}

const SpeakRequestSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  languageCode: z.string().trim().max(16).optional(),
});

export function createApp(customRegistry?: ProviderRegistry) {
  const app = express();
  app.disable('x-powered-by');

  const maxAudioBytes = Number(process.env.MAX_AUDIO_BYTES || 5 * 1024 * 1024);
  const timeoutMs = Number(process.env.PROVIDER_TIMEOUT_MS || 25000);
  const rateLimitMax = Number(process.env.VOICE_RATE_LIMIT_MAX || 30);
  const rateLimitWindowMs = Number(process.env.VOICE_RATE_LIMIT_WINDOW_MS || 60000);

  // Security headers & CORS for Capacitor native WebView origins
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');

    const origin = req.headers.origin;
    const allowedExtra = (process.env.CORS_ALLOWED_ORIGIN || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const isAllowedOrigin =
      origin &&
      (origin === 'https://localhost' ||
        origin === 'capacitor://localhost' ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:') ||
        allowedExtra.includes(origin));

    if (isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const raw = process.env.ASSETLINKS_JSON?.trim();
    if (!raw) {
      res.json([]);
      return;
    }
    try {
      res.json(JSON.parse(raw));
    } catch {
      res.json([]);
    }
  });

  app.use(express.json({ limit: '256kb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxAudioBytes,
      files: 1,
    },
  });

  const voiceRateLimiter = createSlidingWindowRateLimiter(rateLimitMax, rateLimitWindowMs);

  app.get('/api/health', (_req, res) => {
    const liveRegistry = customRegistry ?? createProviderRegistry();
    res.json({
      status: 'ok',
      service: 'mehnat-work-diary',
      timestamp: new Date().toISOString(),
      voiceReady: Boolean(liveRegistry.stt && liveRegistry.llm),
      providers: {
        stt: liveRegistry.stt?.name ?? null,
        llm: liveRegistry.llm?.name ?? null,
        tts: liveRegistry.tts?.name ?? null,
      },
    });
  });

  app.get('/api/voice/status', (_req, res) => {
    const liveRegistry = customRegistry ?? createProviderRegistry();
    res.json({
      sttConfigured: Boolean(liveRegistry.stt),
      llmConfigured: Boolean(liveRegistry.llm),
      ttsConfigured: Boolean(liveRegistry.tts),
      voiceConfigured: Boolean(liveRegistry.stt && liveRegistry.llm),
      providers: {
        stt: liveRegistry.stt?.name ?? null,
        llm: liveRegistry.llm?.name ?? null,
        tts: liveRegistry.tts?.name ?? null,
      },
      maxAudioBytes,
    });
  });

  app.post(
    '/api/voice/transcribe',
    voiceRateLimiter,
    (req, res, next) => {
      upload.single('audio')(req, res, (err: unknown) => {
        if (err) {
          res.status(413).json({
            error: 'AUDIO_TOO_LARGE',
            message: 'Recording exceeds the maximum allowed size. Please keep clips under 30 seconds.',
          });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      const liveRegistry = customRegistry ?? createProviderRegistry();
      if (!liveRegistry.stt) {
        res.status(503).json({
          error: 'PROVIDER_NOT_CONFIGURED',
          message:
            'Speech-to-text provider is not configured on this server. Use manual entry or sample diary mode.',
        });
        return;
      }

      const file = req.file;
      if (!file || file.size === 0) {
        res.status(400).json({
          error: 'MISSING_AUDIO',
          message: 'No audio recording was received.',
        });
        return;
      }

      if (!file.mimetype.startsWith('audio/') && file.mimetype !== 'application/octet-stream') {
        res.status(400).json({
          error: 'INVALID_AUDIO_TYPE',
          message: 'Unsupported audio MIME type.',
        });
        return;
      }

      try {
        // Privacy: Do not log raw audio or transcript contents.
        const result = await liveRegistry.stt.transcribe(file.buffer, file.mimetype, {
          languageCode: 'hi-IN',
          timeoutMs,
        });
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Transcription failed';
        const isTimeout = message.toLowerCase().includes('timeout') || message.toLowerCase().includes('abort');
        res.status(isTimeout ? 504 : 502).json({
          error: isTimeout ? 'PROVIDER_TIMEOUT' : 'TRANSCRIPTION_FAILED',
          message: isTimeout
            ? 'Speech service timed out. Your draft is safe; please retry or enter manually.'
            : 'Could not transcribe audio. Please retry or use manual entry.',
        });
      }
    },
  );

  app.post('/api/voice/interpret', voiceRateLimiter, async (req, res) => {
    const liveRegistry = customRegistry ?? createProviderRegistry();
    if (!liveRegistry.llm) {
      res.status(503).json({
        error: 'PROVIDER_NOT_CONFIGURED',
        message:
          'Structured extraction provider is not configured on this server. Use manual entry or sample diary mode.',
      });
      return;
    }

    const parsed = VoiceInterpretRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'INVALID_REQUEST',
        message: 'Invalid transcript interpretation payload.',
      });
      return;
    }

    try {
      // Privacy: Do not log transcript or financial context by default.
      const response = await interpretTranscriptWithProvider(
        liveRegistry.llm,
        parsed.data,
        timeoutMs,
      );
      res.json(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Extraction failed';
      const isTimeout = message.toLowerCase().includes('timeout') || message.toLowerCase().includes('abort');
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout ? 'PROVIDER_TIMEOUT' : 'EXTRACTION_FAILED',
        message: isTimeout
          ? 'Understanding service timed out. Your draft is preserved; please retry or edit manually.'
          : 'Could not understand the entry reliably. Please repeat or edit manually.',
      });
    }
  });

  app.post('/api/voice/speak', voiceRateLimiter, async (req, res) => {
    const liveRegistry = customRegistry ?? createProviderRegistry();
    if (!liveRegistry.tts) {
      res.status(503).json({
        error: 'TTS_NOT_CONFIGURED',
        message: 'Text-to-speech provider is not configured on this server.',
      });
      return;
    }

    const parsed = SpeakRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'INVALID_REQUEST',
        message: 'Invalid speech synthesis payload.',
      });
      return;
    }

    try {
      const result = await liveRegistry.tts.synthesize(parsed.data.text, {
        languageCode: parsed.data.languageCode || 'hi-IN',
        timeoutMs,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Speech synthesis failed';
      const isTimeout = message.toLowerCase().includes('timeout') || message.toLowerCase().includes('abort');
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout ? 'PROVIDER_TIMEOUT' : 'TTS_FAILED',
        message: 'Voice readback failed. You can still review the text on screen.',
      });
    }
  });

  // Also serve built client assets in production from the same origin
  const clientDistCandidates = [
    path.resolve(__dirname, '..', 'client'),
    path.resolve(__dirname, '..', '..', 'client'),
    path.resolve(process.cwd(), 'dist', 'client'),
  ];
  const clientDist = clientDistCandidates.find((dir) =>
    fs.existsSync(path.join(dir, 'index.html')),
  );

  if (clientDist) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}

const isDirectEntry =
  process.argv[1] &&
  (process.argv[1].endsWith('server/index.ts') ||
    process.argv[1].endsWith('server/index.js'));

if (isDirectEntry) {
  const port = Number(process.env.PORT || 3000);
  const app = createApp();

  if (process.env.NODE_ENV !== 'production') {
    // Attach Vite dev middleware in development so frontend and API share one origin!
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, () => {
    const reg = createProviderRegistry();
    console.log(
      `[mehnat] listening on http://localhost:${port} (stt=${reg.stt?.name ?? 'none'}, llm=${reg.llm?.name ?? 'none'}, tts=${reg.tts?.name ?? 'none'})`,
    );
  });
}
