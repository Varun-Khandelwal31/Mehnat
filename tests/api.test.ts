import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/index.js';
import type { ExtractionProvider } from '../server/providers/types.js';

describe('Mehnat Server API & Provider Guards', () => {
  it('starts cleanly without API keys and reports unconfigured voice status', async () => {
    const app = createApp({ stt: null, llm: null, tts: null });

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');
    expect(health.body.voiceReady).toBe(false);

    const status = await request(app).get('/api/voice/status');
    expect(status.status).toBe(200);
    expect(status.body.voiceConfigured).toBe(false);

    const sttRes = await request(app).post('/api/voice/transcribe');
    expect(sttRes.status).toBe(503);
    expect(sttRes.body.error).toBe('PROVIDER_NOT_CONFIGURED');

    const llmRes = await request(app)
      .post('/api/voice/interpret')
      .send({
        transcript: 'test',
        sessionDateIST: '2026-11-29',
        contractors: [],
      });
    expect(llmRes.status).toBe(503);
    expect(llmRes.body.error).toBe('PROVIDER_NOT_CONFIGURED');
  });

  it('validates interpret payloads and calculates earnings deterministically via extraction adapter', async () => {
    const fakeLlm: ExtractionProvider = {
      name: 'mock-llm',
      isConfigured: () => true,
      extractProposal: async () => ({
        intent: 'record_work',
        contractorName: 'Ramesh',
        dateHint: 'aaj',
        quantity: 120,
        rateRupees: 2.5,
        rateUnit: 'piece',
        rateUnitExplicit: true,
        receivedRupees: 200,
        promiseDateHint: 'kal',
      }),
    };

    const app = createApp({ stt: null, llm: fakeLlm, tts: null });
    const res = await request(app)
      .post('/api/voice/interpret')
      .send({
        transcript: 'Aaj Ramesh ko 120 piece diye, dhai rupaye per piece.',
        sessionDateIST: '2026-11-29',
        contractors: [],
      });

    expect(res.status).toBe(200);
    expect(res.body.action).toBe('draft_work');
    expect(res.body.draft.earnedPaise).toBe(30000);
    expect(res.body.draft.pendingPaise).toBe(10000);
  });
});
