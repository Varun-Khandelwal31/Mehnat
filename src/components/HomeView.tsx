import {
  AlertTriangle,
  CheckCircle2,
  ClipboardEdit,
  Clock,
  IndianRupee,
  Mic,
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
  onOpenManualWork: () => void;
  onOpenManualPayment: () => void;
  onCheckBalance: () => void;
  onOpenHistory: () => void;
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
  onOpenManualWork,
  onOpenManualPayment,
  onCheckBalance,
  onOpenHistory,
}: HomeViewProps) {
  const t = UI_STRINGS[lang];
  const isRecording = voiceState === 'Recording';
  const isProcessing = voiceState === 'Processing';
  const voiceReady = Boolean(isOnline && voiceStatus?.voiceConfigured);

  // Merge recent batches and payments for the Recent Entries feed
  const recentItems = [
    ...diary.batches.map((b) => ({
      id: b.id,
      kind: 'work' as const,
      date: b.workDate,
      createdAt: b.createdAt,
      contractorName:
        diary.contractors.find((c) => c.id === b.contractorId)?.name ?? '—',
      title: b.batchLabel,
      subtitle: `${b.quantity} ${lang === 'hi' ? 'पीस' : 'pcs'} × ${formatINR(b.ratePaise, { decimals: 'always' })}/${b.rateUnit === 'dozen' ? (lang === 'hi' ? 'दर्जन' : 'doz') : lang === 'hi' ? 'पीस' : 'pc'}`,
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

  return (
    <div className="space-y-5">
      {/* Status / Configuration alerts */}
      {!isOnline && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#D97706] bg-[#FEF3E2] p-3.5 text-sm text-[#7C2D12]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>{t.offlineNotice}</p>
        </div>
      )}

      {isOnline && voiceStatus && !voiceStatus.voiceConfigured && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#D97706] bg-[#FEF3E2] p-3.5 text-sm text-[#7C2D12]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>{t.keysMissingNotice}</p>
        </div>
      )}

      {/* Prominent Voice Card */}
      <section className="rounded-3xl border border-[#DCD3C4] bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F2F1] px-3 py-1 text-xs font-bold text-[#0F5C5C]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t.stateLabels[voiceState]}
          </span>
          <span className="text-xs font-medium text-[#4A5757]">
            {t.workerReportedBadge}
          </span>
        </div>

        <div className="flex flex-col items-center py-2 text-center">
          {isRecording ? (
            <button
              type="button"
              onClick={onStopVoice}
              className="flex min-h-24 w-full max-w-xs flex-col items-center justify-center gap-2 rounded-3xl bg-[#9F1D1D] px-6 py-4 text-white shadow-lg transition hover:bg-[#7F1D1D]"
            >
              <span className="flex items-center gap-2 text-lg font-bold">
                <Square className="h-6 w-6 fill-current" aria-hidden="true" />
                {t.micButtonStop}
              </span>
              <span className="text-sm font-medium opacity-95">
                {recordingSeconds}s / 28s
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartVoice}
              disabled={!voiceReady || isProcessing}
              aria-disabled={!voiceReady || isProcessing}
              className="flex min-h-24 w-full max-w-xs flex-col items-center justify-center gap-2 rounded-3xl bg-[#0F5C5C] px-6 py-4 text-white shadow-lg transition hover:bg-[#0B4747] disabled:cursor-not-allowed disabled:bg-[#7C8B8B]"
            >
              <Mic className="h-8 w-8" aria-hidden="true" />
              <span className="text-lg font-bold">
                {isProcessing ? t.micProcessing : t.micButtonStart}
              </span>
            </button>
          )}

          <p className="mt-3 max-w-md text-sm text-[#4A5757]">
            {isRecording
              ? t.micRecording
              : isProcessing
                ? t.micProcessing
                : lang === 'hi'
                  ? 'उदाहरण: "आज रमेश को 120 पीस दिए, ढाई रुपये प्रति पीस। दो सौ रुपये मिले।"'
                  : 'Example: "Aaj Ramesh ko 120 piece diye, dhai rupaye per piece."'}
          </p>

          <p className="mt-1.5 text-xs text-[#5E6B6B]">{t.micNoiseNote}</p>
        </div>

        {lastTranscript && (
          <div className="mt-3 rounded-xl border border-[#DCD3C4] bg-[#FAF6F0] p-3 text-sm">
            <span className="font-semibold text-[#0F5C5C]">
              {lang === 'hi' ? 'सुनी गई बात: ' : 'Heard: '}
            </span>
            <span>“{lastTranscript}”</span>
          </div>
        )}

        {voiceError && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-[#DC2626] bg-[#FDECEC] p-3 text-sm font-medium text-[#9F1D1D]"
          >
            {voiceError}
          </div>
        )}

        {/* Quick Actions */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={onOpenManualWork}
            className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0F5C5C] bg-[#E6F2F1] px-4 py-2.5 text-sm font-bold text-[#0F5C5C] hover:bg-[#D5E9E7]"
          >
            <ClipboardEdit className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.actionRecordWork}</span>
          </button>

          <button
            type="button"
            onClick={onOpenManualPayment}
            className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0F5C5C] bg-white px-4 py-2.5 text-sm font-bold text-[#0F5C5C] hover:bg-[#FAF6F0]"
          >
            <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.actionRecordPayment}</span>
          </button>

          <button
            type="button"
            onClick={onCheckBalance}
            className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#DCD3C4] bg-[#FAF6F0] px-4 py-2.5 text-sm font-bold text-[#1A2424] hover:bg-[#EFE8DC]"
          >
            <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.actionCheckBalance}</span>
          </button>
        </div>

        <p className="mt-3 text-xs text-[#4A5757]">{t.privacyNoticeShort}</p>
      </section>

      {/* Summary Totals */}
      <section aria-label={lang === 'hi' ? 'कुल हिसाब' : 'Summary totals'}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-[#DCD3C4] bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#4A5757]">
              <IndianRupee className="h-4 w-4 text-[#0F5C5C]" aria-hidden="true" />
              <span>{t.statEarned}</span>
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-[#1A2424]">
              {formatINR(summary.totalEarnedPaise)}
            </p>
          </div>

          <div className="rounded-2xl border border-[#DCD3C4] bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#4A5757]">
              <CheckCircle2 className="h-4 w-4 text-[#166534]" aria-hidden="true" />
              <span>{t.statReceived}</span>
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-[#166534]">
              {formatINR(summary.totalReceivedPaise)}
            </p>
          </div>

          <div className="rounded-2xl border border-[#0F5C5C]/30 bg-[#E6F2F1] p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#0F5C5C]">
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>{t.statPending}</span>
            </div>
            <p className="mt-1.5 text-2xl font-extrabold text-[#0F5C5C]">
              {formatINR(summary.totalPendingPaise)}
            </p>
          </div>
        </div>

        {summary.pendingPromisedPaise > 0 && (
          <div className="mt-3 flex items-center gap-2 rounded-2xl border border-[#D97706]/40 bg-[#FEF3E2] px-4 py-2.5 text-sm font-medium text-[#7C2D12]">
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {t.statPromised}: {formatINR(summary.pendingPromisedPaise)}{' '}
              {lang === 'hi'
                ? '(यह राशि अभी मिली नहीं है)'
                : '(promise only — not counted as received)'}
            </span>
          </div>
        )}
      </section>

      {/* Recent Entries */}
      <section className="rounded-3xl border border-[#DCD3C4] bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[#1A2424]">{t.recentEntries}</h2>
          {recentItems.length > 0 && (
            <button
              type="button"
              onClick={onOpenHistory}
              className="min-h-10 rounded-xl px-3 text-sm font-bold text-[#0F5C5C] hover:bg-[#E6F2F1]"
            >
              {lang === 'hi' ? 'पूरा इतिहास देखें →' : 'See full history →'}
            </button>
          )}
        </div>

        {recentItems.length === 0 ? (
          <p className="rounded-2xl bg-[#FAF6F0] p-4 text-sm text-[#4A5757]">
            {t.noEntriesYet}
          </p>
        ) : (
          <ul className="divide-y divide-[#EFE8DC]">
            {recentItems.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        item.kind === 'work'
                          ? 'bg-[#E6F2F1] text-[#0F5C5C]'
                          : 'bg-[#DCFCE7] text-[#166534]'
                      }`}
                    >
                      {item.kind === 'work' ? t.workBadge : t.paymentBadge}
                    </span>
                    <span className="font-bold text-[#1A2424]">{item.contractorName}</span>
                    {item.needsReturnClarification && (
                      <span className="rounded-full bg-[#FEF3E2] px-2 py-0.5 text-xs font-bold text-[#9A4A00]">
                        {t.returnBadge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-[#4A5757]">
                    {item.title} · {item.subtitle}
                  </p>
                  <p className="text-xs text-[#6B7777]">
                    {formatDisplayDate(item.date, lang)}
                  </p>
                </div>

                <span className="shrink-0 text-base font-extrabold text-[#1A2424]">
                  {formatINR(item.amountPaise)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
