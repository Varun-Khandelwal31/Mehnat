import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Database,
  FileSpreadsheet,
  History,
  Home,
  Languages,
  Send,
} from 'lucide-react';
import { todayIST } from '@shared/date';
import {
  commitBatchCorrection,
  commitPayment,
  commitWorkEntry,
  computeOverallSummary,
  createEmptyDiary,
  makeId,
} from '@shared/ledger';
import { formatHindiSpeechRupees, formatINR } from '@shared/money';
import type {
  ActiveDraft,
  BalanceQueryResult,
  DiaryState,
  VoiceInterpretRequest,
} from '@shared/schemas';
import { DataSettingsDialog } from './components/DataSettingsDialog';
import { HistoryView } from './components/HistoryView';
import { HomeView } from './components/HomeView';
import { ManualEntryModal } from './components/ManualEntryModal';
import { ReviewView } from './components/ReviewView';
import { ShareView } from './components/ShareView';
import {
  loadDiary,
  resetDiary,
  saveDiary,
  validateImportedDiaryJson,
} from './db/indexedDb';
import { UI_STRINGS, type UiLang } from './i18n/strings';
import {
  fetchVoiceStatus,
  interpretTranscript,
  speakHindiText,
  startMicCapture,
  stopAudioPlayback,
  transcribeAudioBlob,
  type MicRecorderHandle,
  type VoiceState,
  type VoiceStatusInfo,
} from './voice/voiceClient';

type AppTab = 'home' | 'review' | 'history' | 'share';

export function App() {
  const [lang, setLang] = useState<UiLang>('hi');
  const [tab, setTab] = useState<AppTab>('home');
  const [mode, setMode] = useState<'personal' | 'sample'>('personal');
  const [diary, setDiary] = useState<DiaryState>(() => createEmptyDiary('personal'));

  const [voiceState, setVoiceState] = useState<VoiceState>('Idle');
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusInfo | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [lastTranscript, setLastTranscript] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [activeDraft, setActiveDraft] = useState<ActiveDraft | null>(null);
  const [balanceAnswer, setBalanceAnswer] = useState<BalanceQueryResult | null>(null);

  const [manualModal, setManualModal] = useState<'work' | 'payment' | null>(null);
  const [preselectedContractorId, setPreselectedContractorId] = useState<string | null>(null);
  const [shareContractorId, setShareContractorId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const recorderRef = useRef<MicRecorderHandle | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const processingLockRef = useRef(false);
  const dirtyInModeRef = useRef(false);

  const t = UI_STRINGS[lang];
  const summary = useMemo(() => computeOverallSummary(diary), [diary]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    let active = true;
    dirtyInModeRef.current = false;
    loadDiary(mode).then((loadedDiary) => {
      if (active && !dirtyInModeRef.current) {
        setDiary(loadedDiary);
      }
    });
    return () => {
      active = false;
    };
  }, [mode]);

  function updateDiary(nextDiary: DiaryState) {
    dirtyInModeRef.current = true;
    setDiary(nextDiary);
    saveDiary(nextDiary).catch(() => {});
  }

  function switchMode(nextMode: 'personal' | 'sample') {
    if (nextMode === mode) return;
    setActiveDraft(null);
    setBalanceAnswer(null);
    dirtyInModeRef.current = false;
    setDiary(createEmptyDiary(nextMode));
    setMode(nextMode);
  }

  useEffect(() => {
    fetchVoiceStatus()
      .then(setVoiceStatus)
      .catch(() => setVoiceStatus(null));

    const handleOnline = () => {
      setIsOnline(true);
      fetchVoiceStatus().then(setVoiceStatus).catch(() => {});
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      recorderRef.current?.cancel();
      stopAudioPlayback();
    };
  }, []);

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  }

  function buildInterpretContext(): VoiceInterpretRequest['contractors'] {
    return summary.contractorSummaries.map((cs) => ({
      id: cs.contractor.id,
      name: cs.contractor.name,
      aliases: cs.contractor.aliases,
      pendingPaise: cs.totalPendingPaise,
      pendingBatches: cs.batches
        .filter((b) => b.pendingPaise > 0)
        .map((b) => ({
          id: b.batch.id,
          batchLabel: b.batch.batchLabel,
          workDate: b.batch.workDate,
          pendingPaise: b.pendingPaise,
        })),
    }));
  }

  async function playReadback(text: string) {
    if (recorderRef.current) {
      recorderRef.current.cancel();
      recorderRef.current = null;
    }
    setIsSpeaking(true);
    try {
      await speakHindiText(text, {
        ttsConfigured: Boolean(voiceStatus?.ttsConfigured),
        lang,
      });
    } finally {
      setIsSpeaking(false);
    }
  }

  function handleStopReadback() {
    stopAudioPlayback();
    setIsSpeaking(false);
  }

  async function runInterpretFlow(transcript: string) {
    setLastTranscript(transcript);
    const response = await interpretTranscript({
      transcript,
      sessionDateIST: todayIST(),
      activeDraft,
      contractors: buildInterpretContext(),
    });

    if (response.action === 'confirm_active' && activeDraft) {
      const ok = commitActiveDraft(activeDraft);
      if (ok) {
        await playReadback(lang === 'hi' ? 'रिकॉर्ड सेव हो गया।' : 'Entry saved successfully.');
      }
      return;
    }

    if (response.action === 'cancel_active') {
      setActiveDraft(null);
      setBalanceAnswer(null);
      setVoiceState('Cancelled');
      await playReadback(lang === 'hi' ? response.readbackHi : response.readbackEn);
      return;
    }

    if (response.action === 'balance_answer' && response.balanceAnswer) {
      setBalanceAnswer(response.balanceAnswer);
      setVoiceState(response.unresolved.length > 0 ? 'Clarifying' : 'Reviewing');
      setTab('review');
      await playReadback(lang === 'hi' ? response.readbackHi : response.readbackEn);
      return;
    }

    if (response.draft) {
      setActiveDraft(response.draft);
      setBalanceAnswer(null);
      setVoiceState(response.unresolved.length > 0 ? 'Clarifying' : 'Awaiting confirmation');
      setTab('review');
      await playReadback(lang === 'hi' ? response.readbackHi : response.readbackEn);
      return;
    }

    setVoiceState('Clarifying');
    setVoiceError(lang === 'hi' ? response.readbackHi : response.readbackEn);
    await playReadback(lang === 'hi' ? response.readbackHi : response.readbackEn);
  }

  async function handleInterpretTypedText(transcript: string) {
    if (processingLockRef.current) return;
    processingLockRef.current = true;
    setVoiceState('Processing');
    setVoiceError(null);
    try {
      await runInterpretFlow(transcript);
    } catch (err) {
      setVoiceState('Error');
      const rawMsg = err instanceof Error ? err.message : 'Interpretation failed';
      setVoiceError(rawMsg);
    } finally {
      processingLockRef.current = false;
    }
  }

  async function processRecordedBlob(blob: Blob) {
    if (processingLockRef.current) return;
    processingLockRef.current = true;
    setVoiceState('Processing');
    setVoiceError(null);

    try {
      if (blob.size < 300) {
        throw new Error(
          lang === 'hi'
            ? 'कोई आवाज़ रिकॉर्ड नहीं हुई। कृपया फिर से बोलें।'
            : 'No speech was captured. Please try speaking again.',
        );
      }

      const stt = await transcribeAudioBlob(blob);
      await runInterpretFlow(stt.transcript);
    } catch (err) {
      setVoiceState('Error');
      const rawMsg = err instanceof Error ? err.message : 'Voice processing failed';
      setVoiceError(
        `${rawMsg} ${
          lang === 'hi'
            ? '(आपका मौजूदा ड्राफ्ट सुरक्षित है — दोबारा बोलें या हाथ से लिखें।)'
            : '(Your draft is preserved — retry or enter manually.)'
        }`,
      );
    } finally {
      processingLockRef.current = false;
    }
  }

  async function handleStartVoice() {
    if (processingLockRef.current || voiceState === 'Recording') return;
    if (!isOnline) {
      setVoiceState('Error');
      setVoiceError(t.offlineNotice);
      return;
    }
    if (!voiceStatus?.voiceConfigured) {
      setVoiceState('Error');
      setVoiceError(t.keysMissingNotice);
      return;
    }

    stopAudioPlayback();
    setIsSpeaking(false);
    setVoiceError(null);
    setRecordingSeconds(0);

    try {
      const handle = await startMicCapture({
        maxDurationMs: 28000,
        onAutoStop: (blob) => {
          if (timerRef.current) clearInterval(timerRef.current);
          recorderRef.current = null;
          processRecordedBlob(blob);
        },
      });
      recorderRef.current = handle;
      setVoiceState('Recording');
      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setVoiceState('Error');
      const code = err instanceof Error ? err.message : '';
      if (code === 'MIC_UNSUPPORTED') {
        setVoiceError(
          lang === 'hi'
            ? 'इस ब्राउज़र में माइक्रोफ़ोन उपलब्ध नहीं है। कृपया हाथ से दर्ज करें।'
            : 'Microphone recording is unsupported in this browser. Use manual entry.',
        );
      } else {
        setVoiceError(
          lang === 'hi'
            ? 'माइक्रोफ़ोन की अनुमति नहीं मिली। ब्राउज़र सेटिंग से अनुमति दें या हाथ से दर्ज करें।'
            : 'Microphone permission was denied. Allow mic access or use manual entry.',
        );
      }
    }
  }

  async function handleStopVoice() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const handle = recorderRef.current;
    if (!handle) return;
    recorderRef.current = null;
    try {
      const blob = await handle.stop();
      await processRecordedBlob(blob);
    } catch {
      setVoiceState('Error');
      setVoiceError(
        lang === 'hi'
          ? 'रिकॉर्डिंग बंद करने में त्रुटि हुई। कृपया दोबारा कोशिश करें।'
          : 'Failed to stop recording. Please retry.',
      );
    }
  }

  function commitActiveDraft(draftToCommit: ActiveDraft): boolean {
    if (draftToCommit.unresolved.length > 0) {
      setVoiceState('Clarifying');
      return false;
    }

    if (draftToCommit.kind === 'work_entry') {
      if (
        !draftToCommit.contractorName ||
        draftToCommit.quantity === null ||
        draftToCommit.ratePaise === null ||
        draftToCommit.rateUnit === null
      ) {
        return false;
      }
      const result = commitWorkEntry(diary, {
        idempotencyKey: draftToCommit.idempotencyKey,
        contractorId: draftToCommit.contractorId,
        contractorName: draftToCommit.contractorName,
        batchLabel: draftToCommit.batchLabel,
        workDate: draftToCommit.workDate,
        quantity: draftToCommit.quantity,
        ratePaise: draftToCommit.ratePaise,
        rateUnit: draftToCommit.rateUnit,
        initialPaidPaise: draftToCommit.initialPaidPaise,
        returnedPieces: draftToCommit.returnedPieces,
        returnNote: draftToCommit.returnNote,
        promise: draftToCommit.promise,
        sourceTranscript: draftToCommit.sourceTranscript,
      });

      if (!result.ok) {
        setVoiceState('Error');
        setVoiceError(result.message);
        return false;
      }

      updateDiary(result.diary);
      setActiveDraft(null);
      setVoiceState('Saved');
      setTab('home');
      showToast(t.micSaved);
      return true;
    }

    if (!draftToCommit.contractorId || !draftToCommit.amountPaise) {
      return false;
    }
    const payRes = commitPayment(diary, {
      idempotencyKey: draftToCommit.idempotencyKey,
      contractorId: draftToCommit.contractorId,
      paymentDate: draftToCommit.paymentDate,
      amountPaise: draftToCommit.amountPaise,
      allocations: draftToCommit.allocations,
      note: draftToCommit.note,
      sourceTranscript: draftToCommit.sourceTranscript,
    });
    if (!payRes.ok) {
      setVoiceState('Error');
      setVoiceError(payRes.message);
      return false;
    }

    updateDiary(payRes.diary);
    setActiveDraft(null);
    setVoiceState('Saved');
    setTab('home');
    showToast(t.micSaved);
    return true;
  }

  function handleCheckBalanceQuick(contractorId?: string) {
    if (summary.contractorSummaries.length === 0) {
      showToast(t.noEntriesYet);
      return;
    }
    const target =
      (contractorId &&
        summary.contractorSummaries.find((c) => c.contractor.id === contractorId)) ||
      summary.contractorSummaries[0];

    const hiText = contractorId
      ? `${target.contractor.name} से ${formatHindiSpeechRupees(target.totalPendingPaise)} बाकी हैं।`
      : `कुल बाकी ${formatHindiSpeechRupees(summary.totalPendingPaise)} है। सबसे ज़्यादा ${target.contractor.name} से ${formatHindiSpeechRupees(target.totalPendingPaise)} बाकी हैं।`;
    const enText = contractorId
      ? `${target.contractor.name} owes ${formatINR(target.totalPendingPaise)}.`
      : `Total pending is ${formatINR(summary.totalPendingPaise)}. ${target.contractor.name} owes ${formatINR(target.totalPendingPaise)}.`;

    setBalanceAnswer({
      kind: 'balance_query',
      contractorId: target.contractor.id,
      contractorName: target.contractor.name,
      totalEarnedPaise: contractorId ? target.totalEarnedPaise : summary.totalEarnedPaise,
      totalReceivedPaise: contractorId
        ? target.totalReceivedPaise
        : summary.totalReceivedPaise,
      pendingPaise: contractorId ? target.totalPendingPaise : summary.totalPendingPaise,
      pendingPromisedPaise: contractorId
        ? target.pendingPromisedPaise
        : summary.pendingPromisedPaise,
      supportingBatchCount: target.batches.filter((b) => b.pendingPaise > 0).length,
      sourceTranscript: lang === 'hi' ? 'बकाया जाँच' : 'Balance lookup',
      unresolved: [],
      readbackHi: hiText,
      readbackEn: enText,
    });
    setActiveDraft(null);
    setTab('review');
    playReadback(lang === 'hi' ? hiText : enText);
  }

  return (
    <div className="min-h-dvh bg-[#F8F4EC] pb-24 text-[#172121] md:pb-8">
      <a
        href="#main-content"
        className="visually-hidden fixed left-3 top-3 z-50 rounded-xl bg-[#0B4F4F] px-4 py-2 font-bold text-white shadow-lg"
      >
        {t.skipToMain}
      </a>

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[#D8CEBD] bg-[#F8F4EC]/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/icons/icon-192.png"
              alt=""
              width={36}
              height={36}
              className="h-9 w-9 shrink-0 rounded-xl border border-[#D8CEBD]"
            />
            <div className="min-w-0">
              <h1 className="text-xl font-black tracking-tight text-[#0B4F4F]">
                {t.appTitle}
              </h1>
              <p className="truncate text-xs font-medium text-[#485656]">{t.appSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'hi' ? 'en' : 'hi'))}
              className="flex min-h-11 items-center gap-1.5 rounded-xl border border-[#D8CEBD] bg-white px-3 text-sm font-bold text-[#172121] hover:bg-[#EFE8DA]"
            >
              <Languages className="h-4 w-4 text-[#0B4F4F]" aria-hidden="true" />
              <span>{t.langToggle}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={t.dataToolsTitle}
              className="flex min-h-11 items-center gap-1.5 rounded-xl border border-[#D8CEBD] bg-white px-3 text-sm font-bold text-[#172121] hover:bg-[#EFE8DA]"
            >
              <Database className="h-4 w-4 text-[#0B4F4F]" aria-hidden="true" />
              <span className="hidden sm:inline">
                {lang === 'hi' ? 'डेटा/नमूना' : 'Data/Sample'}
              </span>
            </button>
          </div>
        </div>

        {/* Desktop top tabs */}
        <nav
          aria-label={lang === 'hi' ? 'मुख्य नेविगेशन' : 'Primary'}
          className="mx-auto hidden max-w-4xl gap-2 px-4 pb-2.5 md:flex"
        >
          {(
            [
              { id: 'home', label: t.navHome, icon: Home },
              {
                id: 'review',
                label: activeDraft ? `${t.navReview} •` : t.navReview,
                icon: CheckSquare,
              },
              { id: 'history', label: t.navHistory, icon: History },
              { id: 'share', label: t.navShare, icon: Send },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                tab === id
                  ? 'bg-[#0B4F4F] text-white shadow-sm'
                  : 'border border-[#D8CEBD] bg-white text-[#172121] hover:bg-[#E3F1EF]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </header>

      {/* Sample Mode Banner */}
      {mode === 'sample' && (
        <div
          role="status"
          className="border-b border-[#D97706]/40 bg-[#FEF3E2] px-4 py-2.5 text-sm font-semibold text-[#7C2D12]"
        >
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.sampleModeBanner}</span>
            </span>
            <button
              type="button"
              onClick={() => switchMode('personal')}
              className="min-h-9 rounded-lg border border-[#7C2D12]/40 bg-white px-3 py-1 text-xs font-bold text-[#7C2D12]"
            >
              {t.backToPersonal}
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-4xl px-4 py-5">
        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 rounded-2xl border border-[#166534] bg-[#DCFCE7] px-4 py-3 text-sm font-extrabold text-[#166534]"
          >
            {toastMsg}
          </div>
        )}

        {tab === 'home' && (
          <HomeView
            lang={lang}
            diary={diary}
            summary={summary}
            voiceState={voiceState}
            recordingSeconds={recordingSeconds}
            voiceStatus={voiceStatus}
            isOnline={isOnline}
            lastTranscript={lastTranscript}
            voiceError={voiceError}
            onStartVoice={handleStartVoice}
            onStopVoice={handleStopVoice}
            onInterpretText={handleInterpretTypedText}
            onOpenManualWork={(contractorId) => {
              setPreselectedContractorId(contractorId ?? null);
              setManualModal('work');
            }}
            onOpenManualPayment={(contractorId) => {
              setPreselectedContractorId(contractorId ?? null);
              setManualModal('payment');
            }}
            onCheckBalance={handleCheckBalanceQuick}
            onOpenHistory={() => setTab('history')}
            onOpenShareForContractor={(contractorId) => {
              setShareContractorId(contractorId);
              setTab('share');
            }}
            onTrySampleMode={() => switchMode('sample')}
          />
        )}

        {tab === 'review' && (
          <ReviewView
            lang={lang}
            activeDraft={activeDraft}
            balanceAnswer={balanceAnswer}
            voiceState={voiceState}
            voiceConfigured={Boolean(voiceStatus?.voiceConfigured)}
            isOnline={isOnline}
            isSpeaking={isSpeaking}
            onPlayReadback={playReadback}
            onStopReadback={handleStopReadback}
            onVoiceCorrect={handleStartVoice}
            onStopRecording={handleStopVoice}
            onUpdateDraft={(next) => {
              setActiveDraft(next);
              setVoiceState(
                next.unresolved.length > 0 ? 'Clarifying' : 'Awaiting confirmation',
              );
            }}
            onConfirmDraft={() => {
              if (activeDraft) commitActiveDraft(activeDraft);
            }}
            onCancelDraft={() => {
              stopAudioPlayback();
              setIsSpeaking(false);
              setActiveDraft(null);
              setBalanceAnswer(null);
              setVoiceState('Cancelled');
              setTab('home');
            }}
          />
        )}

        {tab === 'history' && (
          <HistoryView
            lang={lang}
            diary={diary}
            onApplyBatchCorrection={(payload) => {
              const res = commitBatchCorrection(diary, {
                idempotencyKey: makeId('cor_manual'),
                targetBatchId: payload.targetBatchId,
                quantity: payload.quantity,
                ratePaise: payload.ratePaise,
                rateUnit: payload.rateUnit,
                returnedPieces: payload.returnedPieces,
                reason: payload.reason,
              });
              if (!res.ok) return res.message;
              updateDiary(res.diary);
              showToast(lang === 'hi' ? 'सुधार सेव हो गया!' : 'Correction saved!');
              return null;
            }}
            onRecordPaymentForContractor={(contractorId) => {
              setPreselectedContractorId(contractorId);
              setManualModal('payment');
            }}
            onShareForContractor={(contractorId) => {
              setShareContractorId(contractorId);
              setTab('share');
            }}
          />
        )}

        {tab === 'share' && (
          <ShareView
            lang={lang}
            diary={diary}
            preselectedContractorId={shareContractorId}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label={lang === 'hi' ? 'मोबाइल नेविगेशन' : 'Mobile'}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#D8CEBD] bg-white/95 backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4">
          {(
            [
              { id: 'home', label: t.navHome, icon: Home },
              {
                id: 'review',
                label: activeDraft ? `${t.navReview} •` : t.navReview,
                icon: CheckSquare,
              },
              { id: 'history', label: t.navHistory, icon: History },
              { id: 'share', label: t.navShare, icon: Send },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? 'page' : undefined}
              className={`flex min-h-16 flex-col items-center justify-center gap-1 px-2 text-xs font-bold ${
                tab === id ? 'bg-[#E3F1EF] text-[#0B4F4F]' : 'text-[#485656]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* Manual Work / Payment Dialog */}
      <ManualEntryModal
        open={manualModal !== null}
        mode={manualModal ?? 'work'}
        preselectedContractorId={preselectedContractorId}
        lang={lang}
        contractors={diary.contractors}
        contractorSummaries={summary.contractorSummaries}
        onClose={() => {
          setManualModal(null);
          setPreselectedContractorId(null);
        }}
        onSubmitWork={(payload) => {
          const res = commitWorkEntry(diary, {
            idempotencyKey: makeId('manual_work'),
            ...payload,
          });
          if (!res.ok) return res.message;
          updateDiary(res.diary);
          setVoiceState('Saved');
          showToast(t.micSaved);
          return null;
        }}
        onSubmitPayment={(payload) => {
          const res = commitPayment(diary, {
            idempotencyKey: makeId('manual_pay'),
            ...payload,
          });
          if (!res.ok) return res.message;
          updateDiary(res.diary);
          setVoiceState('Saved');
          showToast(t.micSaved);
          return null;
        }}
      />

      {/* Data, Privacy & Sample Diary Dialog */}
      <DataSettingsDialog
        open={settingsOpen}
        lang={lang}
        mode={mode}
        diary={diary}
        onClose={() => setSettingsOpen(false)}
        onToggleMode={(nextMode) => {
          switchMode(nextMode);
        }}
        onResetSample={() => {
          resetDiary('sample').then((fresh) => {
            if (mode === 'sample') updateDiary(fresh);
          });
        }}
        onImportJson={(jsonText) => {
          try {
            const validated = validateImportedDiaryJson(jsonText);
            saveDiary(validated).catch(() => {});
            dirtyInModeRef.current = true;
            setMode('personal');
            setDiary(validated);
            return null;
          } catch (err) {
            return err instanceof Error ? err.message : 'Invalid JSON backup';
          }
        }}
        onDeleteAllPersonal={() => {
          resetDiary('personal').then((fresh) => {
            if (mode === 'personal') updateDiary(fresh);
          });
        }}
      />
    </div>
  );
}

export default App;
