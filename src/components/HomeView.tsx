import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardEdit,
  Clock,
  Keyboard,
  Mic,
  Send,
  Sparkles,
  Square,
  Volume2,
  Wallet,
} from 'lucide-react';
import { formatDisplayDate } from '@shared/date';
import type { OverallSummary } from '@shared/ledger';
import { formatINR } from '@shared/money';
import type { DiaryState } from '@shared/schemas';
import { UI_STRINGS, type UiLang } from '../i18n/strings';
import type { VoiceState, VoiceStatusInfo } from '../voice/voiceClient';

interface HomeViewProps {
  lang: UiLang;
  diary: DiaryState;
  summary: OverallSummary;
  voiceState: VoiceState;
  recordingSeconds: number;
  voiceStatus: VoiceStatusInfo | null;
  isOnline: boolean;
  lastTranscript: string | null;
  voiceError: string | null;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onInterpretText: (transcript: string) => void;
  onOpenManualWork: (contractorId?: string) => void;
  onOpenManualPayment: (contractorId?: string) => void;
  onCheckBalance: (contractorId?: string) => void;
  onOpenHistory: () => void;
  onOpenShareForContractor: (contractorId: string) => void;
  onTrySampleMode: () => void;
}

export function HomeView({
  lang,
  diary,
  summary,
  voiceState,
  recordingSeconds,
  voiceStatus,
  isOnline,
  lastTranscript,
  voiceError,
  onStartVoice,
  onStopVoice,
  onInterpretText,
  onOpenManualWork,
  onOpenManualPayment,
  onCheckBalance,
  onOpenHistory,
  onOpenShareForContractor,
  onTrySampleMode,
}: HomeViewProps) {
  const t = UI_STRINGS[lang];
  const [showTypeBox, setShowTypeBox] = useState(false);
  const [typedInput, setTypedInput] = useState('');

  const isRecording = voiceState === 'Recording';
  const isProcessing = voiceState === 'Processing';
  const voiceReady = Boolean(isOnline && voiceStatus?.voiceConfigured);
  const llmReady = Boolean(isOnline && voiceStatus?.llmConfigured);

  const collectedPercent =
    summary.totalEarnedPaise > 0
      ? Math.min(
          100,
          Math.round((summary.totalReceivedPaise / summary.totalEarnedPaise) * 100),
        )
      : 0;

  const samplePrompts =
    lang === 'hi'
      ? [
          'आज रमेश को 120 पीस दिए, ढाई रुपये प्रति पीस। दो सौ रुपये मिले, बाकी कल देंगे।',
          'रमेश से कितना बाकी है?',
          'रमेश से बाकी 75 रुपये मिल गए।',
        ]
      : [
          'Aaj Ramesh ko 120 piece diye, dhai rupaye per piece. Do sau rupaye mile, baaki kal denge.',
          'Ramesh se kitna baaki hai?',
          'Ramesh se baaki 75 rupaye mil gaye.',
        ];

  const recentItems = [
    ...diary.batches.map((b) => ({
      id: b.id,
      kind: 'work' as const,
      date: b.workDate,
      createdAt: b.createdAt,
      contractorName:
        diary.contractors.find((c) => c.id === b.contractorId)?.name ?? '—',
      title: b.batchLabel,
      subtitle: `${b.quantity} ${lang === 'hi' ? 'पीस' : 'pcs'} × ${formatINR(b.ratePaise, { decimals: 'always' })}/${
        b.rateUnit === 'dozen'
          ? lang === 'hi'
            ? 'दर्जन'
            : 'doz'
          : lang === 'hi'
            ? 'पीस'
            : 'pc'
      }`,
      amountPaise: b.earnedPaise,
      needsReturnClarification: b.needsReturnClarification,
    })),
    ...diary.payments.map((p) => ({
      id: p.id,
      kind: 'payment' as const,
      date: p.paymentDate,
      createdAt: p.createdAt,
      contractorName:
        diary.contractors.find((c) => c.id === p.contractorId)?.name ?? '—',
      title: lang === 'hi' ? 'भुगतान मिला' : 'Payment received',
      subtitle: p.note || (lang === 'hi' ? 'दर्ज भुगतान' : 'Recorded payment'),
      amountPaise: p.amountPaise,
      needsReturnClarification: false,
    })),
  ]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 6);

  function submitTypedHinglish(e: React.FormEvent) {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text || !llmReady || isProcessing) return;
    setTypedInput('');
    onInterpretText(text);
  }

  return (
    <div className="space-y-5">
      {/* Status / Configuration alerts */}
      {!isOnline && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#D97706] bg-[#FEF3E2] p-3.5 text-sm font-medium text-[#7C2D12]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>{t.offlineNotice}</p>
        </div>
      )}

      {isOnline && voiceStatus && !voiceStatus.voiceConfigured && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#D97706] bg-[#FEF3E2] p-3.5 text-sm font-medium text-[#7C2D12]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>{t.keysMissingNotice}</p>
        </div>
      )}

      {/* Bahi-Khata Ledger Hero Card */}
      <section
        aria-label={lang === 'hi' ? 'कुल हिसाब सारांश' : 'Ledger overview'}
        className="mehnat-hero-gradient rounded-3xl p-5 text-white shadow-lg"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-white/80">
              {t.statPending}
            </p>
            <p className="mt-1 text-4xl font-black tracking-tight">
              {formatINR(summary.totalPendingPaise)}
            </p>
            <p className="mt-1 text-xs font-medium text-white/85">
              {t.workerReportedBadge}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onCheckBalance()}
            className="flex min-h-11 items-center gap-2 rounded-2xl border border-white/25 bg-white/15 px-3.5 py-2 text-sm font-bold text-white backdrop-blur hover:bg-white/25"
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>{t.actionCheckBalance}</span>
          </button>
        </div>

        {/* Earned vs Received Breakdown & Progress Bar */}
        <div className="mt-5 rounded-2xl bg-black/20 p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs font-bold">
            <span>
              {t.statReceived}: {formatINR(summary.totalReceivedPaise)}
            </span>
            <span>
              {t.statEarned}: {formatINR(summary.totalEarnedPaise)}
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={collectedPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={lang === 'hi' ? 'वसूली प्रतिशत' : 'Payment collected percentage'}
            className="h-2.5 w-full overflow-hidden rounded-full bg-white/20"
          >
            <div
              className="h-full rounded-full bg-[#F5C26B] transition-all"
              style={{ width: `${collectedPercent}%` }}
            />
          </div>
          {summary.pendingPromisedPaise > 0 && (
            <p className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#FDE68A]">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {t.statPromised}: {formatINR(summary.pendingPromisedPaise)}{' '}
                {lang === 'hi' ? '(अभी मिले नहीं)' : '(promised, not received)'}
              </span>
            </p>
          )}
        </div>
      </section>

      {/* Tactile Voice Studio Card */}
      <section className="rounded-3xl border border-[#D8CEBD] bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#0B4F4F]/20 bg-[#E3F1EF] px-3 py-1 text-xs font-bold text-[#0B4F4F]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.stateLabels[voiceState]}</span>
          </span>
          <span className="text-xs font-medium text-[#485656]">
            {lang === 'hi' ? 'हिंदी / Hinglish बोलें' : 'Hindi & Hinglish ready'}
          </span>
        </div>

        <div className="flex flex-col items-center py-2 text-center">
          <div className="relative flex items-center justify-center">
            {isRecording && (
              <span
                aria-hidden="true"
                className="mehnat-pulse-ring absolute h-28 w-28 rounded-full bg-[#9F1D1D]/35"
              />
            )}
            {isRecording ? (
              <button
                type="button"
                onClick={onStopVoice}
                className="relative flex min-h-24 min-w-52 flex-col items-center justify-center gap-1.5 rounded-full bg-[#9F1D1D] px-8 py-4 text-white shadow-xl transition hover:bg-[#7F1D1D]"
              >
                <span className="flex items-center gap-2 text-lg font-extrabold">
                  <Square className="h-5 w-5 fill-current" aria-hidden="true" />
                  <span>{t.micButtonStop}</span>
                </span>
                <span className="text-xs font-bold tracking-wide text-white/90">
                  {recordingSeconds}s / 28s
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartVoice}
                disabled={!voiceReady || isProcessing}
                aria-disabled={!voiceReady || isProcessing}
                className="relative flex min-h-24 min-w-56 flex-col items-center justify-center gap-1.5 rounded-full bg-[#0B4F4F] px-8 py-4 text-white shadow-xl transition hover:bg-[#083D3D] disabled:cursor-not-allowed disabled:bg-[#7A8888]"
              >
                <Mic className="h-8 w-8" aria-hidden="true" />
                <span className="text-lg font-extrabold">
                  {isProcessing ? t.micProcessing : t.micButtonStart}
                </span>
              </button>
            )}
          </div>

          <p className="mt-4 max-w-md text-sm font-medium text-[#485656]">
            {isRecording
              ? t.micRecording
              : isProcessing
                ? t.micProcessing
                : lang === 'hi'
                  ? 'बोलें: काम, रेट, मिले पैसे या बाकी हिसाब — सब एक साथ या अलग-अलग।'
                  : 'Speak naturally: piece count, rate, payments received, or ask a contractor balance.'}
          </p>
          <p className="mt-1 text-xs text-[#647272]">{t.micNoiseNote}</p>
        </div>

        {/* Quick-try / Type-in-Hinglish helper when LLM is live */}
        {llmReady && (
          <div className="mt-3 border-t border-[#EFE8DC] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowTypeBox((v) => !v)}
                aria-expanded={showTypeBox}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-[#0B4F4F] hover:bg-[#E3F1EF]"
              >
                <Keyboard className="h-4 w-4" aria-hidden="true" />
                <span>
                  {showTypeBox
                    ? lang === 'hi'
                      ? 'टाइप बॉक्स बंद करें'
                      : 'Hide Hinglish text box'
                    : lang === 'hi'
                      ? 'शोर है? हिंदी/Hinglish में टाइप करके बोलें'
                      : 'Noisy room? Type Hindi/Hinglish instead'}
                </span>
              </button>
            </div>

            {showTypeBox && (
              <div className="mt-2.5 space-y-2.5 rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] p-3">
                <form onSubmit={submitTypedHinglish} className="flex flex-col gap-2 sm:flex-row">
                  <label htmlFor="hinglish-text-input" className="visually-hidden">
                    {lang === 'hi' ? 'हिंदी या Hinglish लिखें' : 'Type Hindi or Hinglish'}
                  </label>
                  <input
                    id="hinglish-text-input"
                    type="text"
                    value={typedInput}
                    onChange={(e) => setTypedInput(e.target.value)}
                    placeholder={
                      lang === 'hi'
                        ? 'जैसे: आज रमेश को 120 पीस दिए, ढाई रुपये पीस...'
                        : 'e.g. Aaj Ramesh ko 120 piece diye, dhai rupaye per piece...'
                    }
                    className="min-h-11 flex-1 rounded-xl border border-[#767676] bg-white px-3 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={!typedInput.trim() || isProcessing}
                    className="min-h-11 rounded-xl bg-[#0B4F4F] px-4 text-sm font-bold text-white disabled:bg-[#8A9999]"
                  >
                    {lang === 'hi' ? 'समझें' : 'Interpret'}
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {samplePrompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setTypedInput(p)}
                      className="rounded-lg border border-[#D8CEBD] bg-white px-2.5 py-1 text-left text-xs font-medium text-[#172121] hover:bg-[#E3F1EF]"
                    >
                      “{p}”
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {lastTranscript && (
          <div className="mt-3 rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] p-3 text-sm">
            <span className="font-bold text-[#0B4F4F]">
              {lang === 'hi' ? 'सुनी गई बात: ' : 'Heard: '}
            </span>
            <span>“{lastTranscript}”</span>
          </div>
        )}

        {voiceError && (
          <div
            role="alert"
            className="mt-3 rounded-2xl border border-[#DC2626] bg-[#FDECEC] p-3 text-sm font-semibold text-[#9F1D1D]"
          >
            {voiceError}
          </div>
        )}

        {/* Primary Manual Actions */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onOpenManualWork()}
            className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0B4F4F] bg-[#E3F1EF] px-4 py-2.5 text-sm font-extrabold text-[#0B4F4F] hover:bg-[#D2E8E5]"
          >
            <ClipboardEdit className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.actionRecordWork}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenManualPayment()}
            className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0B4F4F] bg-white px-4 py-2.5 text-sm font-extrabold text-[#0B4F4F] hover:bg-[#F8F4EC]"
          >
            <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.actionRecordPayment}</span>
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[#485656]">{t.privacyNoticeShort}</p>
      </section>

      {/* Contractor Quick Cards OR Guided Onboarding */}
      {summary.contractorSummaries.length > 0 ? (
        <section aria-label={lang === 'hi' ? 'मेरे ठेकेदार' : 'My Contractors'} className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-base font-extrabold text-[#172121]">
              {lang === 'hi' ? 'मेरे ठेकेदार (हिसाब एक नज़र में)' : 'My Contractors'}
            </h2>
            <button
              type="button"
              onClick={onOpenHistory}
              className="min-h-10 rounded-xl px-2.5 text-xs font-bold text-[#0B4F4F] hover:bg-[#E3F1EF]"
            >
              {lang === 'hi' ? 'सब देखें →' : 'View all →'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {summary.contractorSummaries.map((cs) => (
              <article
                key={cs.contractor.id}
                className="flex flex-col justify-between rounded-2xl border border-[#D8CEBD] bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E3F1EF] text-sm font-black text-[#0B4F4F]"
                    >
                      {cs.contractor.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <h3 className="font-extrabold text-[#172121]">{cs.contractor.name}</h3>
                      <p className="text-xs text-[#485656]">
                        {cs.batches.length} {lang === 'hi' ? 'बैच' : 'batches'} ·{' '}
                        {lang === 'hi' ? 'मिला' : 'Paid'} {formatINR(cs.totalReceivedPaise)}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${
                      cs.totalPendingPaise > 0
                        ? 'bg-[#FEF3E2] text-[#9A4A00]'
                        : 'bg-[#DCFCE7] text-[#166534]'
                    }`}
                  >
                    {cs.totalPendingPaise > 0
                      ? `${lang === 'hi' ? 'बाकी' : 'Due'} ${formatINR(cs.totalPendingPaise)}`
                      : lang === 'hi'
                        ? 'हिसाब साफ़ ✓'
                        : 'Settled ✓'}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-[#EFE8DC] pt-3">
                  {cs.totalPendingPaise > 0 && (
                    <button
                      type="button"
                      aria-label={
                        lang === 'hi'
                          ? `${cs.contractor.name} का भुगतान लिखें`
                          : `Record payment for ${cs.contractor.name}`
                      }
                      onClick={() => onOpenManualPayment(cs.contractor.id)}
                      className="min-h-10 flex-1 rounded-xl bg-[#0B4F4F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#083D3D]"
                    >
                      {lang === 'hi' ? '+ भुगतान लिखें' : '+ Record Pay'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={
                      lang === 'hi'
                        ? `${cs.contractor.name} का बकाया सुनें`
                        : `Hear balance for ${cs.contractor.name}`
                    }
                    onClick={() => onCheckBalance(cs.contractor.id)}
                    className="flex min-h-10 items-center justify-center gap-1 rounded-xl border border-[#D8CEBD] bg-[#F8F4EC] px-3 py-1.5 text-xs font-bold text-[#172121] hover:bg-[#EFE8DA]"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{lang === 'hi' ? 'सुनें' : 'Hear'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={
                      lang === 'hi'
                        ? `${cs.contractor.name} की पर्ची देखें`
                        : `Open statement for ${cs.contractor.name}`
                    }
                    onClick={() => onOpenShareForContractor(cs.contractor.id)}
                    className="flex min-h-10 items-center justify-center gap-1 rounded-xl border border-[#0B4F4F]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#0B4F4F] hover:bg-[#E3F1EF]"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{lang === 'hi' ? 'पर्ची' : 'Slip'}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-dashed border-[#0B4F4F]/40 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 h-6 w-6 shrink-0 text-[#0B4F4F]" aria-hidden="true" />
            <div className="space-y-3">
              <div>
                <h2 className="text-lg font-extrabold text-[#172121]">
                  {lang === 'hi' ? 'अपनी काम की डायरी ऐसे शुरू करें' : 'How Mehnat Works in 3 Easy Steps'}
                </h2>
                <p className="mt-1 text-sm text-[#485656]">{t.noEntriesYet}</p>
              </div>
              <ol className="grid grid-cols-1 gap-2 text-xs font-semibold text-[#172121] sm:grid-cols-3">
                <li className="rounded-2xl bg-[#F8F4EC] p-3">
                  1. {lang === 'hi' ? 'ठेकेदार, पीस और रेट बोलें या लिखें' : 'Speak or type contractor, pieces & rate'}
                </li>
                <li className="rounded-2xl bg-[#F8F4EC] p-3">
                  2. {lang === 'hi' ? 'कमाई सुनकर जाँचें और सुधारें' : 'Hear readback & fix any detail'}
                </li>
                <li className="rounded-2xl bg-[#F8F4EC] p-3">
                  3. {lang === 'hi' ? 'सेव करें और पक्की पर्ची भेजें' : 'Save locally & share PDF statement'}
                </li>
              </ol>
              {diary.mode === 'personal' && (
                <button
                  type="button"
                  onClick={onTrySampleMode}
                  className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-[#0B4F4F] bg-[#E3F1EF] px-4 py-2 text-sm font-bold text-[#0B4F4F] hover:bg-[#D2E8E5]"
                >
                  <span>{t.trySample}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Recent Entries */}
      {recentItems.length > 0 && (
        <section className="rounded-3xl border border-[#D8CEBD] bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-[#172121]">{t.recentEntries}</h2>
            <button
              type="button"
              onClick={onOpenHistory}
              className="min-h-10 rounded-xl px-3 text-sm font-bold text-[#0B4F4F] hover:bg-[#E3F1EF]"
            >
              {lang === 'hi' ? 'पूरा इतिहास →' : 'Full history →'}
            </button>
          </div>

          <ul className="divide-y divide-[#EFE8DC]">
            {recentItems.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        item.kind === 'work'
                          ? 'bg-[#E3F1EF] text-[#0B4F4F]'
                          : 'bg-[#DCFCE7] text-[#166534]'
                      }`}
                    >
                      {item.kind === 'work' ? t.workBadge : t.paymentBadge}
                    </span>
                    <span className="font-bold text-[#172121]">{item.contractorName}</span>
                    {item.needsReturnClarification && (
                      <span className="rounded-full bg-[#FEF3E2] px-2 py-0.5 text-xs font-bold text-[#9A4A00]">
                        {t.returnBadge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-[#485656]">
                    {item.title} · {item.subtitle}
                  </p>
                  <p className="text-xs text-[#647272]">{formatDisplayDate(item.date, lang)}</p>
                </div>

                <span
                  className={`shrink-0 text-base font-extrabold ${
                    item.kind === 'payment' ? 'text-[#166534]' : 'text-[#172121]'
                  }`}
                >
                  {item.kind === 'payment' ? '+' : ''}
                  {formatINR(item.amountPaise)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
