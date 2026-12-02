# मेहनत (Mehnat) — Voice-First Work Diary for Home-Based Garment Workers

**Mehnat** is a mobile-first, Hindi-default (with English toggle and Hinglish speech support) piece-rate work diary for adult home-based garment workers in India. It helps workers track quantities, piece/dozen rates, payments actually received, payment promises (kept strictly separate from payments), corrections with visible history, and shareable contractor statements.

> **Important Notice:** All entries in Mehnat are **worker-reported** personal records stored locally in the browser's IndexedDB. They are not independently verified, legally certified, or guaranteed proof of payment.

## Architecture

- **Frontend (`src/`)**: React 19 + TypeScript + Vite + Tailwind CSS v4.
  - **Home**: Prominent microphone control with explicit voice states (`Idle → Recording → Processing → Clarifying/Reviewing → Awaiting confirmation → Saved/Cancelled/Error`), summary cards, quick manual entry actions, and recent entries.
  - **Review**: Structured breakdown before commit, spoken readback, voice correction, inline manual edit, unresolved-field clarification prompts, and Confirm/Cancel actions. Saved totals never change until confirmation.
  - **History**: Entries grouped by contractor and batch, `<search>` filter by contractor and date range, full calculation & source transcript details, and preserved correction history.
  - **Share**: Contractor statement preview for a chosen period, PDF download, plain text copy/download, and Web Share API sheet when supported. Never sends anything automatically.
  - **Offline Shell (`public/sw.js`)**: Caches the app shell for offline access to saved IndexedDB records; explicitly marks new voice processing unavailable offline.
- **Shared Core (`shared/`)**:
  - `money.ts`: Integer paise arithmetic and explicit half-up rounding for dozen-rate conversions (`Math.floor((quantity * ratePaise + 6) / 12)`).
  - `date.ts`: `Asia/Kolkata` plain-date resolution using `temporal-polyfill` to avoid UTC drift and detect ambiguous relative dates (like `"kal"` on work entries).
  - `ledger.ts`: Idempotent commits (`idempotencyKey`), batch-allocated payments, excess-payment guard, separate payment promises, non-auto-deducted return flags, and correction history snapshots.
  - `interpreter.ts`: Validates LLM proposals with Zod and runs all arithmetic and ambiguity checks in application code.
- **Backend (`server/`)**:
  - Node.js + Express + TypeScript serving both `/api/*` and the frontend from the same origin.
  - Provider adapters in `server/providers/` preferring **Sarvam AI** (`saaras:v4` STT in `codemix` mode, `sarvam-105b` structured JSON extraction, `bulbul:v3` Hindi TTS), with optional OpenAI (`gpt-4o-transcribe`, `gpt-4o-mini`, `gpt-4o-mini-tts`) and Gemini (`gemini-2.5-flash`) adapters.
  - Rate-limited, size-limited (`MAX_AUDIO_BYTES=5MB`), timeout-guarded endpoints without logging raw audio or transcripts on the server by default.

## Quick Start (Local)

```bash
npm install
cp .env.example .env   # Optional: add SARVAM_API_KEY for live voice; app starts without keys
npm run dev
```

Open `http://localhost:3000`.

### Without API Keys
The application starts cleanly without any API keys:
- Live voice processing clearly states that server credentials are not configured.
- Users can record work/payments manually, test the isolated **Try sample diary** mode, inspect History, export/import JSON backups, and generate PDF/text statements.

## Environment Variables (`.env.example`)

| Variable | Description | Default |
|---|---|---|
| `PORT` | Server port | `3000` |
| `STT_PROVIDER` | `sarvam` \| `openai` \| `none` | `sarvam` |
| `LLM_PROVIDER` | `sarvam` \| `openai` \| `gemini` \| `none` | `sarvam` |
| `TTS_PROVIDER` | `sarvam` \| `openai` \| `none` | `sarvam` |
| `SARVAM_API_KEY` | Sarvam AI subscription key | placeholder |
| `SARVAM_STT_MODEL` | Sarvam STT model | `saaras:v4` |
| `SARVAM_LLM_MODEL` | Sarvam Chat Completions V2 model | `sarvam-105b-conversations` |
| `SARVAM_TTS_MODEL` | Sarvam TTS model | `bulbul:v3` |
| `SARVAM_TTS_SPEAKER` | Sarvam Bulbul voice persona | `ritu` |
| `OPENAI_API_KEY` | Optional OpenAI fallback key | placeholder |
| `OPENAI_STT_MODEL` | OpenAI STT model | `gpt-4o-transcribe` |
| `OPENAI_LLM_MODEL` | OpenAI extraction model | `gpt-4o-mini` |
| `OPENAI_TTS_MODEL` | OpenAI TTS model | `gpt-4o-mini-tts` |
| `OPENAI_TTS_VOICE` | OpenAI TTS voice | `alloy` |
| `GEMINI_API_KEY` | Optional Gemini key (extraction) | placeholder |
| `GEMINI_LLM_MODEL` | Gemini extraction model | `gemini-2.5-flash` |
| `MAX_AUDIO_BYTES` | Max uploaded audio size in bytes | `5242880` |
| `VOICE_RATE_LIMIT_MAX` | Max voice requests per IP window | `30` |
| `VOICE_RATE_LIMIT_WINDOW_MS` | Rate-limit window in ms | `60000` |
| `PROVIDER_TIMEOUT_MS` | Provider HTTP timeout in ms | `25000` |

## Testing & Production Build

```bash
npm run typecheck
npm test
npm run build
npm start
```

## Docker Compose

```bash
docker compose up --build
```

Then check `http://localhost:3000/api/health`.

## Android & Google Play Store Packaging

Mehnat includes a Capacitor 9 Android project (`in.mehnat.workdiary`, `targetSdkVersion 36` / Android 16) with bundled offline assets, native share sheet integration (`@capacitor/share` + `@capacitor/filesystem`), branded adaptive icons/splash screens, runtime `RECORD_AUDIO` support, and a bundled [privacy-policy.html](public/privacy-policy.html).

```bash
# Sync web build and create debug APK + Play Store release .aab
npm run android:apk
npm run android:aab
```

See [docs/PLAY_STORE_GUIDE.md](docs/PLAY_STORE_GUIDE.md) for Play Console upload keystore signing, Data Safety declarations, and Store listing metadata.

> **HTTPS Requirement for Public Deployment:** Browsers require a secure context (`HTTPS`, or `http://localhost` during local development) for `navigator.mediaDevices.getUserMedia` microphone access. Deploy behind a TLS-terminating reverse proxy (e.g., Caddy, Nginx, Cloud Run, Fly.io, or Railway) so mobile browsers and the Android app's configurable Voice Server URL work over HTTPS.
