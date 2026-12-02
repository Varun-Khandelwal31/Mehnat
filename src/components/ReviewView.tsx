import { useState } from 'react';
import {
  AlertCircle,
  Check,
  Edit3,
  Equal,
  Mic,
  Minus,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { formatDisplayDate } from '@shared/date';
import { computeEarningsPaise, formatINR, rupeesToPaise } from '@shared/money';
import type {
  ActiveDraft,
  BalanceQueryResult,
  RateUnit,
  WorkDraft,
} from '@shared/schemas';
import { UI_STRINGS, type UiLang } from '../i18n/strings';
import type { VoiceState } from '../voice/voiceClient';

interface ReviewViewProps {
  lang: UiLang;
  activeDraft: ActiveDraft | null;
  balanceAnswer: BalanceQueryResult | null;
  voiceState: VoiceState;
  voiceConfigured: boolean;
  isOnline: boolean;
  isSpeaking: boolean;
  onPlayReadback: (text: string) => void;
  onStopReadback: () => void;
  onVoiceCorrect: () => void;
  onStopRecording: () => void;
  onUpdateDraft: (nextDraft: ActiveDraft) => void;
  onConfirmDraft: () => void;
  onCancelDraft: () => void;
}

export function ReviewView({
  lang,
  activeDraft,
  balanceAnswer,
  voiceState,
  voiceConfigured,
  isOnline,
  isSpeaking,
  onPlayReadback,
  onStopReadback,
  onVoiceCorrect,
  onStopRecording,
  onUpdateDraft,
  onConfirmDraft,
  onCancelDraft,
}: ReviewViewProps) {
  const t = UI_STRINGS[lang];
  const [editing, setEditing] = useState(false);

  if (!activeDraft && !balanceAnswer) {
    return (
      <section className="rounded-3xl border border-[#D8CEBD] bg-white p-6 text-center shadow-sm">
        <h2 className="text-xl font-extrabold text-[#172121]">{t.reviewHeading}</h2>
        <p className="mt-3 text-base text-[#485656]">{t.reviewNoDraft}</p>
        <p className="mt-2 text-sm text-[#647272]">{t.reviewUnsavedNote}</p>
      </section>
    );
  }

  if (!activeDraft && balanceAnswer) {
    const textToSpeak = lang === 'hi' ? balanceAnswer.readbackHi : balanceAnswer.readbackEn;
    return (
      <section className="space-y-4 rounded-3xl border border-[#D8CEBD] bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold text-[#0B4F4F]">
            {lang === 'hi' ? 'बकाया हिसाब की जानकारी' : 'Balance Answer'}
          </h2>
          <button
            type="button"
            onClick={() => (isSpeaking ? onStopReadback() : onPlayReadback(textToSpeak))}
            className="flex min-h-11 items-center gap-2 rounded-2xl bg-[#E3F1EF] px-4 py-2 text-sm font-bold text-[#0B4F4F]"
          >
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>{isSpeaking ? t.stopReadback : t.playReadback}</span>
          </button>
        </div>

        <div className="mehnat-hero-gradient rounded-2xl p-5 text-white">
          <p className="text-sm font-semibold text-white/90">{textToSpeak}</p>
          {balanceAnswer.contractorName && (
            <p className="mt-3 text-4xl font-black">
              {formatINR(balanceAnswer.pendingPaise)}
            </p>
          )}
          <p className="mt-2 text-xs text-white/80">
            {lang === 'hi'
              ? `सेव किए गए ${balanceAnswer.supportingBatchCount} बैच से गणना की गई।`
              : `Calculated from ${balanceAnswer.supportingBatchCount} saved batch(es).`}
          </p>
        </div>

        <button
          type="button"
          onClick={onCancelDraft}
          className="min-h-12 w-full rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] px-4 py-2 font-bold hover:bg-[#EFE8DA]"
        >
          {lang === 'hi' ? 'ठीक है, वापस जाएँ' : 'Done'}
        </button>
      </section>
    );
  }

  const draft = activeDraft!;
  const readbackText = lang === 'hi' ? draft.readbackHi : draft.readbackEn;
  const hasUnresolved = draft.unresolved.length > 0;
  const isRecording = voiceState === 'Recording';
  const isProcessing = voiceState === 'Processing';

  function resolveWorkField(patch: Partial<WorkDraft>) {
    if (draft.kind !== 'work_entry') return;
    const merged: WorkDraft = { ...draft, ...patch };
    const earnedPaise =
      merged.quantity !== null && merged.ratePaise !== null && merged.rateUnit !== null
        ? computeEarningsPaise(merged.quantity, merged.ratePaise, merged.rateUnit)
        : null;
    const pendingPaise =
      earnedPaise !== null ? Math.max(0, earnedPaise - merged.initialPaidPaise) : null;

    const remainingUnresolved = merged.unresolved.filter((u) => {
      if (u.field === 'contractor' && merged.contractorName) return false;
      if (u.field === 'quantity' && merged.quantity && merged.quantity > 0) return false;
      if (u.field === 'rate' && merged.ratePaise && merged.ratePaise > 0) return false;
      if (u.field === 'rateUnit' && merged.rateUnit) return false;
      if (u.field === 'workDate' && patch.workDate) return false;
      if (
        u.field === 'paymentAmount' &&
        earnedPaise !== null &&
        merged.initialPaidPaise <= earnedPaise
      ) {
        return false;
      }
      return true;
    });

    const nextReadbackHi =
      remainingUnresolved.length === 0 && earnedPaise !== null
        ? `${merged.contractorName} के ${merged.quantity} पीस, कुल ${formatINR(earnedPaise)} की कमाई, ${formatINR(merged.initialPaidPaise)} मिले, ${formatINR(pendingPaise ?? 0)} बाकी। क्या इसे सेव कर दूँ?`
        : merged.readbackHi;
    const nextReadbackEn =
      remainingUnresolved.length === 0 && earnedPaise !== null
        ? `${merged.contractorName}: ${merged.quantity} pieces, total ${formatINR(earnedPaise)}, received ${formatINR(merged.initialPaidPaise)}, pending ${formatINR(pendingPaise ?? 0)}. Should I save this?`
        : merged.readbackEn;

    onUpdateDraft({
      ...merged,
      earnedPaise,
      pendingPaise,
      unresolved: remainingUnresolved,
      readbackHi: nextReadbackHi,
      readbackEn: nextReadbackEn,
    });
  }

  return (
    <section className="space-y-4 rounded-3xl border border-[#D8CEBD] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DC] pb-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#0B4F4F]">{t.reviewHeading}</h2>
          <p className="text-xs font-medium text-[#485656]">{t.reviewUnsavedNote}</p>
        </div>

        <button
          type="button"
          onClick={() => (isSpeaking ? onStopReadback() : onPlayReadback(readbackText))}
          className="flex min-h-11 items-center gap-2 rounded-2xl bg-[#E3F1EF] px-4 py-2 text-sm font-bold text-[#0B4F4F] hover:bg-[#D2E8E5]"
        >
          <Volume2 className="h-4 w-4" aria-hidden="true" />
          <span>{isSpeaking ? t.stopReadback : t.playReadback}</span>
        </button>
      </div>

      {/* Spoken Readback Bubble */}
      <div className="rounded-2xl border border-[#0B4F4F]/25 bg-[#F8F4EC] p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-[#0B4F4F]">
          {lang === 'hi' ? 'मेहनत ने यह समझा' : 'What Mehnat Understood'}
        </p>
        <p className="mt-1 text-base font-bold leading-relaxed text-[#172121]">
          “{readbackText}”
        </p>
        <p className="mt-2 text-xs text-[#647272]">
          {lang === 'hi' ? 'आपने कहा: ' : 'You said: '}“{draft.sourceTranscript}”
        </p>
      </div>

      {/* Unresolved fields requiring clarification */}
      {hasUnresolved && (
        <div
          role="alert"
          className="space-y-3 rounded-2xl border border-[#D97706] bg-[#FEF3E2] p-4 text-[#7C2D12]"
        >
          <div className="flex items-center gap-2 font-extrabold">
            <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t.unresolvedWarning}</span>
          </div>

          {draft.unresolved.map((u, idx) => (
            <div key={`${u.field}-${idx}`} className="space-y-2 border-t border-[#D97706]/25 pt-2">
              <p className="text-sm font-bold">{lang === 'hi' ? u.promptHi : u.promptEn}</p>

              {u.options && u.options.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {u.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (draft.kind === 'work_entry') {
                          if (u.field === 'rateUnit') {
                            resolveWorkField({ rateUnit: opt.value as RateUnit });
                          } else if (u.field === 'contractor') {
                            resolveWorkField({
                              contractorId: String(opt.value),
                              contractorName: opt.labelEn.split(' (')[0],
                            });
                          }
                        } else if (draft.kind === 'payment') {
                          if (u.field === 'contractor') {
                            onUpdateDraft({
                              ...draft,
                              contractorId: String(opt.value),
                              contractorName: opt.labelEn.split(' (')[0],
                              unresolved: draft.unresolved.filter((x) => x.field !== 'contractor'),
                            });
                          } else if (u.field === 'batchAllocation' && draft.amountPaise) {
                            onUpdateDraft({
                              ...draft,
                              allocations: [
                                {
                                  batchId: String(opt.value),
                                  amountPaise: draft.amountPaise,
                                },
                              ],
                              unresolved: draft.unresolved.filter(
                                (x) => x.field !== 'batchAllocation',
                              ),
                            });
                          }
                        }
                      }}
                      className="min-h-12 rounded-2xl border-2 border-[#0B4F4F] bg-white px-4 py-2 text-sm font-extrabold text-[#0B4F4F] hover:bg-[#E3F1EF]"
                    >
                      {lang === 'hi' ? opt.labelHi : opt.labelEn}
                    </button>
                  ))}
                </div>
              )}

              {u.field === 'workDate' && draft.kind === 'work_entry' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => resolveWorkField({ workDate: draft.workDate })}
                    className="min-h-11 rounded-xl border border-[#0B4F4F] bg-white px-3.5 py-2 text-sm font-bold text-[#0B4F4F]"
                  >
                    {lang === 'hi' ? 'हाँ, यही तारीख सही है' : 'Yes, date is correct'}
                  </button>
                  <input
                    type="date"
                    aria-label={lang === 'hi' ? 'सही तारीख चुनें' : 'Pick correct date'}
                    value={draft.workDate}
                    onChange={(e) => resolveWorkField({ workDate: e.target.value })}
                    className="min-h-11 rounded-xl border border-[#767676] bg-white px-3 py-1.5 text-sm"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Visual Receipt & Equation Card */}
      {draft.kind === 'work_entry' ? (
        <div className="space-y-3 rounded-2xl border border-[#D8CEBD] bg-white p-4">
          {/* Equation Strip */}
          {draft.quantity !== null && draft.ratePaise !== null && draft.earnedPaise !== null && (
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl bg-[#E3F1EF] p-3 text-center text-sm font-extrabold text-[#0B4F4F]">
              <span>
                {draft.quantity} {lang === 'hi' ? 'पीस' : 'pcs'}
              </span>
              <span>×</span>
              <span>
                {formatINR(draft.ratePaise, { decimals: 'always' })}/
                {draft.rateUnit === 'dozen' ? (lang === 'hi' ? 'दर्जन' : 'doz') : lang === 'hi' ? 'पीस' : 'pc'}
              </span>
              <Equal className="h-4 w-4" aria-hidden="true" />
              <span className="rounded-lg bg-white px-2.5 py-0.5 text-base">
                {formatINR(draft.earnedPaise)}
              </span>
              {draft.initialPaidPaise > 0 && (
                <>
                  <Minus className="h-4 w-4" aria-hidden="true" />
                  <span className="text-[#166534]">{formatINR(draft.initialPaidPaise)}</span>
                  <Equal className="h-4 w-4" aria-hidden="true" />
                  <span className="rounded-lg bg-[#FEF3E2] px-2.5 py-0.5 text-base text-[#9A4A00]">
                    {formatINR(draft.pendingPaise ?? 0)} {lang === 'hi' ? 'बाकी' : 'due'}
                  </span>
                </>
              )}
            </div>
          )}

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[#F8F4EC] p-2.5">
              <dt className="text-xs font-semibold text-[#485656]">
                {lang === 'hi' ? 'ठेकेदार' : 'Contractor'}
              </dt>
              <dd className="mt-0.5 text-base font-extrabold">
                {draft.contractorName || (lang === 'hi' ? 'अस्पष्ट' : 'Missing')}
              </dd>
            </div>
            <div className="rounded-xl bg-[#F8F4EC] p-2.5">
              <dt className="text-xs font-semibold text-[#485656]">
                {lang === 'hi' ? 'बैच' : 'Batch'}
              </dt>
              <dd className="mt-0.5 text-base font-bold">{draft.batchLabel}</dd>
            </div>
            <div className="rounded-xl bg-[#F8F4EC] p-2.5">
              <dt className="text-xs font-semibold text-[#485656]">
                {lang === 'hi' ? 'तारीख' : 'Date'}
              </dt>
              <dd className="mt-0.5 text-base font-bold">
                {formatDisplayDate(draft.workDate, lang)}
              </dd>
            </div>
            <div className="rounded-xl bg-[#F8F4EC] p-2.5">
              <dt className="text-xs font-semibold text-[#485656]">
                {lang === 'hi' ? 'दर्ज कमाई' : 'Earnings'}
              </dt>
              <dd className="mt-0.5 text-lg font-black text-[#0B4F4F]">
                {draft.earnedPaise !== null ? formatINR(draft.earnedPaise) : '—'}
              </dd>
            </div>
            <div className="rounded-xl bg-[#F0FDF4] p-2.5">
              <dt className="text-xs font-semibold text-[#166534]">
                {lang === 'hi' ? 'मिले पैसे' : 'Received'}
              </dt>
              <dd className="mt-0.5 text-lg font-black text-[#166534]">
                {formatINR(draft.initialPaidPaise)}
              </dd>
            </div>
            <div className="rounded-xl bg-[#FEF3E2] p-2.5">
              <dt className="text-xs font-semibold text-[#9A4A00]">
                {lang === 'hi' ? 'बाकी राशि' : 'Pending'}
              </dt>
              <dd className="mt-0.5 text-lg font-black text-[#9A4A00]">
                {draft.pendingPaise !== null ? formatINR(draft.pendingPaise) : '—'}
              </dd>
            </div>
          </dl>

          {draft.promise && (
            <div className="rounded-xl border border-[#F59E0B]/40 bg-[#FEF3E2] px-3 py-2 text-sm font-bold text-[#7C2D12]">
              {lang === 'hi' ? 'भुगतान का वादा (अभी मिला नहीं):' : 'Payment Promise (not paid):'}{' '}
              {formatINR(draft.promise.promisedAmountPaise)} — {draft.promise.dueDate}
            </div>
          )}

          {draft.returnedPieces > 0 && (
            <div className="rounded-xl border border-[#F59E0B]/40 bg-[#FEF3E2] px-3 py-2 text-sm font-bold text-[#9A4A00]">
              {lang === 'hi'
                ? `वापस/रिजेक्ट पीस: ${draft.returnedPieces} पीस — कमाई से अपने-आप नहीं घटाए गए`
                : `Returned pieces: ${draft.returnedPieces} pcs — not auto-deducted`}
            </div>
          )}
        </div>
      ) : (
        <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-[#D8CEBD] p-4 sm:grid-cols-3">
          <div className="rounded-xl bg-[#F8F4EC] p-3">
            <dt className="text-xs font-semibold text-[#485656]">
              {lang === 'hi' ? 'ठेकेदार' : 'Contractor'}
            </dt>
            <dd className="mt-0.5 text-base font-extrabold">{draft.contractorName || '—'}</dd>
          </div>
          <div className="rounded-xl bg-[#F0FDF4] p-3">
            <dt className="text-xs font-semibold text-[#166534]">
              {lang === 'hi' ? 'भुगतान राशि' : 'Payment Amount'}
            </dt>
            <dd className="mt-0.5 text-2xl font-black text-[#166534]">
              {draft.amountPaise !== null ? formatINR(draft.amountPaise) : '—'}
            </dd>
          </div>
          <div className="rounded-xl bg-[#F8F4EC] p-3">
            <dt className="text-xs font-semibold text-[#485656]">
              {lang === 'hi' ? 'तारीख' : 'Date'}
            </dt>
            <dd className="mt-0.5 text-base font-bold">
              {formatDisplayDate(draft.paymentDate, lang)}
            </dd>
          </div>
        </dl>
      )}

      {/* Optional Inline Manual Edit */}
      {editing && draft.kind === 'work_entry' && (
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] p-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-bold">
            <span>{lang === 'hi' ? 'ठेकेदार' : 'Contractor'}</span>
            <input
              type="text"
              value={draft.contractorName ?? ''}
              onChange={(e) => resolveWorkField({ contractorName: e.target.value })}
              className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            <span>{lang === 'hi' ? 'पीस की संख्या' : 'Quantity'}</span>
            <input
              type="text"
              inputMode="numeric"
              value={draft.quantity ?? ''}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                resolveWorkField({ quantity: Number.isInteger(parsed) && parsed >= 0 ? parsed : 0 });
              }}
              className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            <span>{lang === 'hi' ? 'रेट (₹)' : 'Rate (₹)'}</span>
            <input
              type="text"
              inputMode="decimal"
              value={draft.ratePaise !== null ? (draft.ratePaise / 100).toString() : ''}
              onChange={(e) => {
                const parsed = Number.parseFloat(e.target.value);
                resolveWorkField({
                  ratePaise: Number.isFinite(parsed) && parsed >= 0 ? rupeesToPaise(parsed) : 0,
                });
              }}
              className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            <span>{lang === 'hi' ? 'मिले पैसे (₹)' : 'Received (₹)'}</span>
            <input
              type="text"
              inputMode="decimal"
              value={(draft.initialPaidPaise / 100).toString()}
              onChange={(e) => {
                const parsed = Number.parseFloat(e.target.value || '0');
                resolveWorkField({
                  initialPaidPaise:
                    Number.isFinite(parsed) && parsed >= 0 ? rupeesToPaise(parsed) : 0,
                });
              }}
              className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
            />
          </label>
        </div>
      )}

      {/* Large Primary Actions */}
      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
        <button
          type="button"
          onClick={onConfirmDraft}
          disabled={hasUnresolved || isRecording || isProcessing}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[#0B4F4F] px-4 py-3 text-base font-extrabold text-white shadow-md hover:bg-[#083D3D] disabled:cursor-not-allowed disabled:bg-[#8A9999]"
        >
          <Check className="h-5 w-5" aria-hidden="true" />
          <span>{t.confirmSave}</span>
        </button>

        {isRecording ? (
          <button
            type="button"
            onClick={onStopRecording}
            className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[#9F1D1D] px-4 py-3 text-base font-extrabold text-white"
          >
            <Square className="h-5 w-5 fill-current" aria-hidden="true" />
            <span>{t.micButtonStop}</span>
          </button>
        ) : (
          <div className="flex gap-2">
            {voiceConfigured && isOnline && (
              <button
                type="button"
                onClick={onVoiceCorrect}
                disabled={isProcessing}
                className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border border-[#0B4F4F] bg-[#E3F1EF] px-3 py-3 text-sm font-extrabold text-[#0B4F4F] hover:bg-[#D2E8E5]"
              >
                <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.correctByVoice}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] px-3 py-3 text-sm font-extrabold text-[#172121] hover:bg-[#EFE8DA]"
            >
              <Edit3 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.editManually}</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onCancelDraft}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-[#DC2626]/40 bg-white px-4 py-3 text-base font-extrabold text-[#9F1D1D] hover:bg-[#FDECEC]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
          <span>{t.cancelDraft}</span>
        </button>
      </div>
    </section>
  );
}
