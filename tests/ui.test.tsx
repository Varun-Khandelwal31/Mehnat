// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

describe('Mehnat Mobile & Desktop UI', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        if (String(url).includes('/api/voice/status')) {
          return new Response(
            JSON.stringify({
              sttConfigured: false,
              llmConfigured: false,
              ttsConfigured: false,
              voiceConfigured: false,
              providers: { stt: null, llm: null, tts: null },
              maxAudioBytes: 5242880,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    // jsdom lacks HTMLDialogElement.showModal / close by default
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders Hindi default Home screen without API keys, toggles to English, and navigates all 4 views', async () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'मेहनत' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/लाइव वॉइस सेवा/i)).toBeInTheDocument();
    });

    // Toggle to English
    fireEvent.click(screen.getByRole('button', { name: /English/i }));
    expect(screen.getByRole('heading', { name: 'Mehnat' })).toBeInTheDocument();
    expect(
      screen.getByText(/Live voice processing is not configured/i),
    ).toBeInTheDocument();

    // Navigate to Review, History, Share
    fireEvent.click(screen.getAllByRole('button', { name: /Review/i })[0]);
    expect(screen.getByRole('heading', { name: /Review Before Saving/i })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /History/i })[0]);
    expect(screen.getByRole('heading', { name: /Work & Payment History/i })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Share/i })[0]);
    expect(screen.getByRole('heading', { name: /Preview & Share Statement/i })).toBeInTheDocument();
  });

  it('isolates sample diary from personal records and supports manual work entry', async () => {
    render(<App />);

    // Open manual work entry
    fireEvent.click(screen.getByRole('button', { name: /काम लिखें/i }));
    fireEvent.change(screen.getByLabelText(/ठेकेदार का नाम/i), {
      target: { value: 'अनिता टेलर्स' },
    });
    fireEvent.change(screen.getByLabelText(/पीस की संख्या/i), {
      target: { value: '120' },
    });
    fireEvent.change(screen.getByLabelText(/रेट \(₹ में\)/i), {
      target: { value: '2.50' },
    });
    fireEvent.change(screen.getByLabelText(/अभी मिले पैसे/i), {
      target: { value: '200' },
    });
    const saveWorkBtn = screen.getByRole('button', { name: /काम सेव करें/i });
    fireEvent.submit(saveWorkBtn.closest('form')!);

    await waitFor(() => {
      expect(screen.getAllByText('अनिता टेलर्स').length).toBeGreaterThan(0);
    });

    // Switch to Sample Diary mode -> personal entry should not appear in sample mode
    fireEvent.click(screen.getByRole('button', { name: /बैकअप और डेटा नियंत्रण/i }));
    fireEvent.click(screen.getByRole('button', { name: /नमूना डायरी आज़माएँ/i }));
    fireEvent.click(screen.getByRole('button', { name: /बंद करें/i }));

    await waitFor(() => {
      expect(screen.getByText(/नमूना डायरी सक्रिय है/i)).toBeInTheDocument();
      expect(screen.getAllByText(/सुनीता गारमेंट्स \(नमूना\)/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryAllByText('अनिता टेलर्स')).toHaveLength(0);

    // Return to personal diary -> personal entry is preserved
    fireEvent.click(screen.getByRole('button', { name: /मेरी असली डायरी पर लौटें/i }));
    await waitFor(() => {
      expect(screen.getAllByText('अनिता टेलर्स').length).toBeGreaterThan(0);
    });
  });
});
