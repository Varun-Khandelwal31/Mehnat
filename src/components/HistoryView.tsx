import { useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  History as HistoryIcon,
  Pencil,
  Send,
  Wallet,
} from 'lucide-react';
import { formatDisplayDate } from '@shared/date';
import { computeOverallSummary, type BatchSummary } from '@shared/ledger';
import { computeEarningsPaise, formatINR, rupeesToPaise } from '@shared/money';
import type { DiaryState, RateUnit } from '@shared/schemas';
import { UI_STRINGS, type UiLang } from '../i18n/strings';

interface HistoryViewProps {
  lang: UiLang;
  diary: DiaryState;
  onApplyBatchCorrection: (payload: {
    targetBatchId: string;
    quantity: number;
    ratePaise: number;
    rateUnit: RateUnit;
    returnedPieces: number;
    reason: string;
  }) => string | null;
  onRecordPaymentForContractor: (contractorId: string) => void;
  onShareForContractor: (contractorId: string) => void;
}

export function HistoryView({
  lang,
  diary,
  onApplyBatchCorrection,
  onRecordPaymentForContractor,
  onShareForContractor,
}: HistoryViewProps) {
  const t = UI_STRINGS[lang];
  const [searchText, setSearchText] = useState('');
  const [contractorFilter, setContractorFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [editingCorrection, setEditingCorrection] = useState(false);
  const [editQty, setEditQty] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editUnit, setEditUnit] = useState<RateUnit>('piece');
  const [editReturned, setEditReturned] = useState('0');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const detailDialogRef = useRef<HTMLDialogElement>(null);
  const detailTitleId = useId();

  const overall = useMemo(() => computeOverallSummary(diary), [diary]);

  const filteredSummaries = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return overall.contractorSummaries
      .filter((cs) => {
        if (contractorFilter !== 'all' && cs.contractor.id !== contractorFilter) {
          return false;
        }
        if (q) {
          const hay = [cs.contractor.name, ...cs.contractor.aliases].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((cs) => {
        const batches = cs.batches.filter(
          (bs) =>
            (!fromDate || bs.batch.workDate >= fromDate) &&
            (!toDate || bs.batch.workDate <= toDate),
        );
        const payments = cs.payments.filter(
          (p) =>
            (!fromDate || p.paymentDate >= fromDate) &&
            (!toDate || p.paymentDate <= toDate),
        );
        return { ...cs, batches, payments };
      })
      .filter((cs) => cs.batches.length > 0 || cs.payments.length > 0 || (!fromDate && !toDate));
  }, [overall, searchText, contractorFilter, fromDate, toDate]);

  const selectedBatchDetail: { contractorName: string; summary: BatchSummary } | null =
    useMemo(() => {
      if (!selectedBatchId) return null;
      for (const cs of overall.contractorSummaries) {
        const found = cs.batches.find((b) => b.batch.id === selectedBatchId);
        if (found) {
          return { contractorName: cs.contractor.name, summary: found };
        }
      }
      return null;
    }, [overall, selectedBatchId]);

  function openDetail(bs: BatchSummary) {
    setSelectedBatchId(bs.batch.id);
    setEditingCorrection(false);
    setEditError(null);
    setEditQty(String(bs.batch.quantity));
    setEditRate((bs.batch.ratePaise / 100).toString());
    setEditUnit(bs.batch.rateUnit);
    setEditReturned(String(bs.batch.returnedPieces));
    setEditReason('');
    detailDialogRef.current?.showModal();
  }

  function closeDetail() {
    if (detailDialogRef.current) {
      detailDialogRef.current.returnValue = '';
      if (detailDialogRef.current.open) detailDialogRef.current.close();
    }
    setSelectedBatchId(null);
    setEditingCorrection(false);
  }

  function submitCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBatchDetail) return;
    setEditError(null);

    const qty = Number.parseInt(editQty, 10);
    const rate = Number.parseFloat(editRate);
    const returned = Number.parseInt(editReturned || '0', 10);
    if (!Number.isInteger(qty) || qty < 0) {
      setEditError(lang === 'hi' ? 'सही पीस संख्या भरें।' : 'Enter a valid quantity.');
      return;
    }
    if (!Number.isFinite(rate) || rate < 0) {
      setEditError(lang === 'hi' ? 'सही रेट भरें।' : 'Enter a valid rate.');
      return;
    }

    const err = onApplyBatchCorrection({
      targetBatchId: selectedBatchDetail.summary.batch.id,
      quantity: qty,
      ratePaise: rupeesToPaise(rate),
      rateUnit: editUnit,
      returnedPieces: Number.isInteger(returned) && returned >= 0 ? returned : 0,
      reason:
        editReason.trim() ||
        (lang === 'hi' ? 'मज़दूर द्वारा सुधार' : 'Worker correction'),
    });

    if (err) {
      setEditError(err);
      return;
    }
    setEditingCorrection(false);
  }

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-[#D8CEBD] bg-white p-5 shadow-sm">
        <h2 className="text-xl font-extrabold text-[#0B4F4F]">{t.historyHeading}</h2>

        <div role="search" className="mt-4">
          <form
            onSubmit={(e) => e.preventDefault()}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="flex flex-col gap-1">
              <label htmlFor="hist-search" className="text-xs font-bold text-[#485656]">
                {lang === 'hi' ? 'नाम से खोजें' : 'Search'}
              </label>
              <input
                id="hist-search"
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="min-h-11 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="hist-contractor" className="text-xs font-bold text-[#485656]">
                {lang === 'hi' ? 'ठेकेदार' : 'Contractor'}
              </label>
              <select
                id="hist-contractor"
                value={contractorFilter}
                onChange={(e) => setContractorFilter(e.target.value)}
                className="min-h-11 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3"
              >
                <option value="all">{t.allContractors}</option>
                {diary.contractors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="hist-from" className="text-xs font-bold text-[#485656]">
                {t.fromDate}
              </label>
              <input
                id="hist-from"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="min-h-11 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="hist-to" className="text-xs font-bold text-[#485656]">
                {t.toDate}
              </label>
              <input
                id="hist-to"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="min-h-11 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3"
              />
            </div>
          </form>
        </div>
      </section>

      {filteredSummaries.length === 0 ? (
        <div className="rounded-3xl border border-[#D8CEBD] bg-white p-6 text-center text-[#485656]">
          {t.noEntriesYet}
        </div>
      ) : (
        filteredSummaries.map((cs) => {
          const paidRatio =
            cs.totalEarnedPaise > 0
              ? Math.min(100, Math.round((cs.totalReceivedPaise / cs.totalEarnedPaise) * 100))
              : 100;

          return (
            <section
              key={cs.contractor.id}
              className="space-y-3.5 rounded-3xl border border-[#D8CEBD] bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFE8DC] pb-3.5">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E3F1EF] text-base font-black text-[#0B4F4F]"
                  >
                    {cs.contractor.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <h3 className="text-lg font-extrabold text-[#172121]">
                      {cs.contractor.name}
                    </h3>
                    <p className="text-xs font-medium text-[#485656]">
                      {lang === 'hi' ? 'कुल कमाई' : 'Earned'}: {formatINR(cs.totalEarnedPaise)} ·{' '}
                      {lang === 'hi' ? 'मिला' : 'Received'}: {formatINR(cs.totalReceivedPaise)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-extrabold ${
                      cs.totalPendingPaise > 0
                        ? 'bg-[#FEF3E2] text-[#9A4A00]'
                        : 'bg-[#DCFCE7] text-[#166534]'
                    }`}
                  >
                    <Clock className="h-4 w-4" aria-hidden="true" />
                    {cs.totalPendingPaise > 0
                      ? `${lang === 'hi' ? 'बाकी:' : 'Pending:'} ${formatINR(cs.totalPendingPaise)}`
                      : lang === 'hi'
                        ? 'हिसाब साफ़ ✓'
                        : 'Settled ✓'}
                  </span>
                </div>
              </div>

              {/* Contractor progress bar & quick actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F8F4EC] p-3">
                <div className="min-w-44 flex-1">
                  <div className="mb-1 flex justify-between text-xs font-bold text-[#485656]">
                    <span>{lang === 'hi' ? 'भुगतान स्थिति' : 'Collection progress'}</span>
                    <span>{paidRatio}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#D8CEBD]">
                    <div
                      className="h-full rounded-full bg-[#0B4F4F]"
                      style={{ width: `${paidRatio}%` }}
                    />
                  </div>
                </div>

                <div className="flex gap-2">
                  {cs.totalPendingPaise > 0 && (
                    <button
                      type="button"
                      aria-label={
                        lang === 'hi'
                          ? `${cs.contractor.name} का भुगतान लिखें`
                          : `Add payment for ${cs.contractor.name}`
                      }
                      onClick={() => onRecordPaymentForContractor(cs.contractor.id)}
                      className="min-h-10 rounded-xl bg-[#0B4F4F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#083D3D]"
                    >
                      {lang === 'hi' ? '+ भुगतान लिखें' : '+ Add Payment'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={
                      lang === 'hi'
                        ? `${cs.contractor.name} की पर्ची भेजें`
                        : `Share statement for ${cs.contractor.name}`
                    }
                    onClick={() => onShareForContractor(cs.contractor.id)}
                    className="flex min-h-10 items-center gap-1 rounded-xl border border-[#0B4F4F]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#0B4F4F] hover:bg-[#E3F1EF]"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{lang === 'hi' ? 'पर्ची भेजें' : 'Statement'}</span>
                  </button>
                </div>
              </div>

              {/* Batches */}
              <div className="space-y-2.5">
                {cs.batches.map((bs) => (
                  <article
                    key={bs.batch.id}
                    className="rounded-2xl border border-[#EFE8DC] bg-[#F8F4EC] p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E3F1EF] px-2.5 py-0.5 text-xs font-bold text-[#0B4F4F]">
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            {t.workBadge}
                          </span>
                          <span className="font-extrabold text-[#172121]">
                            {bs.batch.batchLabel}
                          </span>
                          {bs.corrections.length > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#EDE9FE] px-2.5 py-0.5 text-xs font-bold text-[#5B21B6]">
                              <HistoryIcon className="h-3 w-3" aria-hidden="true" />
                              {t.correctionBadge} ({bs.corrections.length})
                            </span>
                          )}
                          {bs.batch.needsReturnClarification && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3E2] px-2.5 py-0.5 text-xs font-bold text-[#9A4A00]">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              {t.returnBadge}: {bs.batch.returnedPieces}
                            </span>
                          )}
                        </div>

                        <p className="mt-1.5 text-sm font-medium text-[#485656]">
                          {formatDisplayDate(bs.batch.workDate, lang)} · {bs.batch.quantity}{' '}
                          {lang === 'hi' ? 'पीस' : 'pcs'} ×{' '}
                          {formatINR(bs.batch.ratePaise, { decimals: 'always' })}/
                          {bs.batch.rateUnit === 'dozen'
                            ? lang === 'hi'
                              ? 'दर्जन'
                              : 'doz'
                            : lang === 'hi'
                              ? 'पीस'
                              : 'pc'}
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="text-base font-black text-[#172121]">
                          {formatINR(bs.batch.earnedPaise)}
                        </p>
                        <p
                          className={`text-xs font-bold ${
                            bs.pendingPaise === 0 ? 'text-[#166534]' : 'text-[#9A4A00]'
                          }`}
                        >
                          {bs.pendingPaise === 0
                            ? lang === 'hi'
                              ? 'पूरा मिला ✓'
                              : 'Settled ✓'
                            : `${lang === 'hi' ? 'बाकी' : 'Due'}: ${formatINR(bs.pendingPaise)}`}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => openDetail(bs)}
                        className="min-h-10 rounded-xl border border-[#0B4F4F]/35 bg-white px-3.5 py-1.5 text-xs font-bold text-[#0B4F4F] hover:bg-[#E3F1EF]"
                      >
                        {t.viewDetails}
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {/* Payments */}
              {cs.payments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#485656]">
                    {lang === 'hi' ? 'मिले हुए भुगतान' : 'Payments Received'}
                  </h4>
                  <ul className="space-y-1.5">
                    {cs.payments.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-[#166534]" aria-hidden="true" />
                          <span className="font-bold text-[#166534]">{t.paymentBadge}</span>
                          <span className="text-[#485656]">
                            {formatDisplayDate(p.paymentDate, lang)}
                          </span>
                        </div>
                        <span className="font-black text-[#166534]">
                          +{formatINR(p.amountPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Promises */}
              {cs.promises.filter((pr) => pr.status === 'pending').length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#9A4A00]">
                    {t.promiseBadge}
                  </h4>
                  {cs.promises
                    .filter((pr) => pr.status === 'pending')
                    .map((pr) => (
                      <div
                        key={pr.id}
                        className="flex items-center justify-between rounded-2xl border border-[#F59E0B]/40 bg-[#FEF3E2] px-3.5 py-2.5 text-sm text-[#7C2D12]"
                      >
                        <span>
                          {formatDisplayDate(pr.dueDate, lang)} {pr.note ? `· ${pr.note}` : ''}
                        </span>
                        <span className="font-extrabold">{formatINR(pr.promisedAmountPaise)}</span>
                      </div>
                    ))}
                </div>
              )}
            </section>
          );
        })
      )}

      {/* Batch Detail & Correction History Dialog */}
      <dialog
        ref={detailDialogRef}
        aria-labelledby={detailTitleId}
        onClose={closeDetail}
        className="w-[min(94vw,34rem)] rounded-3xl border border-[#D8CEBD] bg-white p-5 text-[#172121] shadow-2xl"
      >
        {selectedBatchDetail && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#EFE8DC] pb-3">
              <div>
                <h1 id={detailTitleId} className="text-lg font-extrabold text-[#0B4F4F]">
                  {selectedBatchDetail.contractorName} —{' '}
                  {selectedBatchDetail.summary.batch.batchLabel}
                </h1>
                <p className="text-xs text-[#485656]">
                  {formatDisplayDate(selectedBatchDetail.summary.batch.workDate, lang)}
                </p>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                className="min-h-10 rounded-xl border border-[#D8CEBD] px-3 text-sm font-bold hover:bg-[#F8F4EC]"
              >
                {lang === 'hi' ? 'बंद करें' : 'Close'}
              </button>
            </div>

            <div className="space-y-2 rounded-2xl bg-[#F8F4EC] p-4 text-sm">
              <p className="font-extrabold text-[#0B4F4F]">
                {lang === 'hi' ? 'हिसाब की गणना:' : 'Calculation:'}
              </p>
              <p className="font-semibold">
                {selectedBatchDetail.summary.batch.quantity} {lang === 'hi' ? 'पीस' : 'pcs'} ×{' '}
                {formatINR(selectedBatchDetail.summary.batch.ratePaise, { decimals: 'always' })} /{' '}
                {selectedBatchDetail.summary.batch.rateUnit === 'dozen'
                  ? lang === 'hi'
                    ? 'दर्जन (÷ 12)'
                    : 'dozen (÷ 12)'
                  : lang === 'hi'
                    ? 'पीस'
                    : 'piece'}{' '}
                = <strong>{formatINR(selectedBatchDetail.summary.batch.earnedPaise)}</strong>
              </p>
              <p>
                {lang === 'hi' ? 'मिला भुगतान:' : 'Allocated paid:'}{' '}
                <strong>{formatINR(selectedBatchDetail.summary.allocatedPaidPaise)}</strong> ·{' '}
                {lang === 'hi' ? 'बाकी:' : 'Pending:'}{' '}
                <strong>{formatINR(selectedBatchDetail.summary.pendingPaise)}</strong>
              </p>
              {selectedBatchDetail.summary.batch.returnedPieces > 0 && (
                <p className="font-semibold text-[#9A4A00]">
                  {lang === 'hi'
                    ? `वापसी/जाँच बाकी: ${selectedBatchDetail.summary.batch.returnedPieces} पीस (कमाई से अपने-आप नहीं घटाए गए)`
                    : `Returned pieces flagged: ${selectedBatchDetail.summary.batch.returnedPieces} (not auto-deducted)`}
                </p>
              )}
              {selectedBatchDetail.summary.batch.sourceTranscript && (
                <p className="border-t border-[#D8CEBD] pt-2 text-xs text-[#485656]">
                  <span className="font-bold">
                    {lang === 'hi' ? 'स्रोत बात: ' : 'Source transcript: '}
                  </span>
                  “{selectedBatchDetail.summary.batch.sourceTranscript}”
                </p>
              )}
            </div>

            {/* Correction History */}
            <div className="space-y-2">
              <h2 className="text-sm font-extrabold text-[#172121]">
                {lang === 'hi' ? 'सुधार का इतिहास' : 'Correction History'}
              </h2>
              {selectedBatchDetail.summary.corrections.length === 0 ? (
                <p className="text-xs text-[#647272]">
                  {lang === 'hi'
                    ? 'इस बैच में कोई सुधार नहीं हुआ है।'
                    : 'No corrections recorded on this batch.'}
                </p>
              ) : (
                <ul className="space-y-2">
                  {selectedBatchDetail.summary.corrections.map((cor) => (
                    <li
                      key={cor.id}
                      className="rounded-2xl border border-[#DDD6FE] bg-[#F5F3FF] p-3 text-xs"
                    >
                      <p className="font-extrabold text-[#5B21B6]">{cor.reason}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-white px-2 py-1 text-[#485656]">
                          {lang === 'hi' ? 'पहले:' : 'Before:'} {cor.previousSnapshot.quantity} pcs @{' '}
                          {formatINR(cor.previousSnapshot.ratePaise, { decimals: 'always' })} ={' '}
                          {formatINR(cor.previousSnapshot.earnedPaise)}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#5B21B6]" aria-hidden="true" />
                        <span className="rounded-lg bg-white px-2 py-1 font-bold text-[#172121]">
                          {lang === 'hi' ? 'अब:' : 'After:'} {cor.newSnapshot.quantity} pcs @{' '}
                          {formatINR(cor.newSnapshot.ratePaise, { decimals: 'always' })} ={' '}
                          {formatINR(cor.newSnapshot.earnedPaise)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {!editingCorrection ? (
              <button
                type="button"
                onClick={() => setEditingCorrection(true)}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-[#0B4F4F] bg-[#E3F1EF] px-4 py-2 text-sm font-extrabold text-[#0B4F4F]"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
                <span>
                  {lang === 'hi' ? 'इस बैच में सुधार जोड़ें' : 'Record Correction on Batch'}
                </span>
              </button>
            ) : (
              <form
                onSubmit={submitCorrection}
                className="space-y-3 rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] p-3.5"
              >
                {editError && (
                  <p role="alert" className="text-sm font-bold text-[#9F1D1D]">
                    {editError}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>{lang === 'hi' ? 'नई पीस संख्या' : 'New quantity'}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editQty}
                      onChange={(e) => setEditQty(e.target.value)}
                      className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>{lang === 'hi' ? 'नया रेट (₹)' : 'New rate (₹)'}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editRate}
                      onChange={(e) => setEditRate(e.target.value)}
                      className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>{lang === 'hi' ? 'इकाई' : 'Unit'}</span>
                    <select
                      value={editUnit}
                      onChange={(e) => setEditUnit(e.target.value as RateUnit)}
                      className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
                    >
                      <option value="piece">{lang === 'hi' ? 'प्रति पीस' : 'Per piece'}</option>
                      <option value="dozen">{lang === 'hi' ? 'प्रति दर्जन' : 'Per dozen'}</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>{lang === 'hi' ? 'वापस पीस' : 'Returned pcs'}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editReturned}
                      onChange={(e) => setEditReturned(e.target.value)}
                      className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
                    />
                  </label>
                </div>
                <label className="flex flex-col gap-1 text-xs font-bold">
                  <span>{lang === 'hi' ? 'सुधार का कारण' : 'Reason for correction'}</span>
                  <input
                    type="text"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder={
                      lang === 'hi' ? 'जैसे: गिनती में 10 पीस कम थे' : 'e.g. Count corrected to 110'
                    }
                    className="min-h-11 rounded-xl border border-[#767676] bg-white px-3"
                  />
                </label>
                <p className="text-xs font-bold text-[#0B4F4F]">
                  {(() => {
                    const q = Number.parseInt(editQty, 10);
                    const r = Number.parseFloat(editRate);
                    if (!Number.isInteger(q) || q < 0 || !Number.isFinite(r) || r < 0) return '';
                    return `${lang === 'hi' ? 'नई कमाई:' : 'New earnings:'} ${formatINR(
                      computeEarningsPaise(q, rupeesToPaise(r), editUnit),
                    )}`;
                  })()}
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCorrection(false)}
                    className="min-h-11 rounded-xl border border-[#D8CEBD] bg-white px-4 text-sm font-bold"
                  >
                    {lang === 'hi' ? 'रद्द' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    className="flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0B4F4F] px-4 text-sm font-bold text-white"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>{lang === 'hi' ? 'सुधार सेव करें' : 'Save Correction'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
