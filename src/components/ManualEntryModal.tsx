import { useEffect, useId, useRef, useState } from 'react';
import { todayIST } from '@shared/date';
import { computeEarningsPaise, formatINR, rupeesToPaise } from '@shared/money';
import type { Contractor, RateUnit } from '@shared/schemas';
import type { ContractorSummary } from '@shared/ledger';
import type { UiLang } from '../i18n/strings';

interface ManualEntryModalProps {
  open: boolean;
  mode: 'work' | 'payment';
  preselectedContractorId?: string | null;
  lang: UiLang;
  contractors: Contractor[];
  contractorSummaries: ContractorSummary[];
  onClose: () => void;
  onSubmitWork: (payload: {
    contractorId?: string | null;
    contractorName: string;
    batchLabel: string;
    workDate: string;
    quantity: number;
    ratePaise: number;
    rateUnit: RateUnit;
    initialPaidPaise: number;
    returnedPieces: number;
    returnNote?: string;
    promise?: { promisedAmountPaise: number; dueDate: string } | null;
  }) => string | null;
  onSubmitPayment: (payload: {
    contractorId: string;
    paymentDate: string;
    amountPaise: number;
    allocations?: Array<{ batchId: string; amountPaise: number }>;
    note?: string;
  }) => string | null;
}

export function ManualEntryModal({
  open,
  mode,
  preselectedContractorId,
  lang,
  contractors,
  contractorSummaries,
  onClose,
  onSubmitWork,
  onSubmitPayment,
}: ManualEntryModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const errorId = useId();

  // Work state
  const [contractorName, setContractorName] = useState('');
  const [batchLabel, setBatchLabel] = useState('');
  const [workDate, setWorkDate] = useState(todayIST());
  const [quantityStr, setQuantityStr] = useState('');
  const [rateStr, setRateStr] = useState('');
  const [rateUnit, setRateUnit] = useState<RateUnit>('piece');
  const [paidStr, setPaidStr] = useState('0');
  const [returnedStr, setReturnedStr] = useState('0');
  const [promiseDate, setPromiseDate] = useState('');
  const [promiseAmountStr, setPromiseAmountStr] = useState('');

  // Payment state
  const [selectedContractorId, setSelectedContractorId] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIST());
  const [paymentAmountStr, setPaymentAmountStr] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [paymentNote, setPaymentNote] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setErrorMsg(null);
      setWorkDate(todayIST());
      setPaymentDate(todayIST());
      if (mode === 'payment') {
        const preferred =
          (preselectedContractorId &&
            contractorSummaries.find((s) => s.contractor.id === preselectedContractorId)) ||
          contractorSummaries.find((s) => s.totalPendingPaise > 0);
        if (preferred) {
          setSelectedContractorId(preferred.contractor.id);
          const pendingBatches = preferred.batches.filter((b) => b.pendingPaise > 0);
          setSelectedBatchId(pendingBatches[0]?.batch.id ?? '');
          if (preferred.totalPendingPaise > 0) {
            setPaymentAmountStr((preferred.totalPendingPaise / 100).toString());
          }
        }
      } else if (preselectedContractorId) {
        const ctr = contractors.find((c) => c.id === preselectedContractorId);
        if (ctr) setContractorName(ctr.name);
      }
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open, mode, preselectedContractorId, contractors, contractorSummaries]);

  const selectedSummary = contractorSummaries.find(
    (s) => s.contractor.id === selectedContractorId,
  );
  const pendingBatches = selectedSummary?.batches.filter((b) => b.pendingPaise > 0) ?? [];

  const previewEarned = (() => {
    const qty = Number.parseInt(quantityStr, 10);
    const rate = Number.parseFloat(rateStr);
    if (!Number.isInteger(qty) || qty < 0 || !Number.isFinite(rate) || rate < 0) return null;
    try {
      return computeEarningsPaise(qty, rupeesToPaise(rate), rateUnit);
    } catch {
      return null;
    }
  })();

  function handleClose() {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    onClose();
  }

  function handleWorkSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const qty = Number.parseInt(quantityStr, 10);
    const rate = Number.parseFloat(rateStr);
    const paid = Number.parseFloat(paidStr || '0');
    const returned = Number.parseInt(returnedStr || '0', 10);

    if (!contractorName.trim()) {
      setErrorMsg(lang === 'hi' ? 'ठेकेदार का नाम लिखें।' : 'Please enter contractor name.');
      return;
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      setErrorMsg(lang === 'hi' ? 'सही पीस संख्या लिखें।' : 'Enter a valid piece quantity.');
      return;
    }
    if (!Number.isFinite(rate) || rate <= 0) {
      setErrorMsg(lang === 'hi' ? 'सही रेट रुपये में लिखें।' : 'Enter a valid rate in rupees.');
      return;
    }
    if (!Number.isFinite(paid) || paid < 0) {
      setErrorMsg(
        lang === 'hi' ? 'मिले हुए पैसे शून्य या उससे ज़्यादा लिखें।' : 'Enter valid received amount.',
      );
      return;
    }

    const ratePaise = rupeesToPaise(rate);
    const initialPaidPaise = rupeesToPaise(paid);
    const promisedPaise = promiseAmountStr.trim()
      ? rupeesToPaise(Number.parseFloat(promiseAmountStr))
      : 0;

    const err = onSubmitWork({
      contractorName: contractorName.trim(),
      batchLabel: batchLabel.trim() || `${workDate} सिलाई बैच`,
      workDate,
      quantity: qty,
      ratePaise,
      rateUnit,
      initialPaidPaise,
      returnedPieces: Number.isInteger(returned) && returned >= 0 ? returned : 0,
      promise:
        promiseDate && promisedPaise > 0
          ? { promisedAmountPaise: promisedPaise, dueDate: promiseDate }
          : null,
    });
    if (err) {
      setErrorMsg(err);
      return;
    }
    setContractorName('');
    setBatchLabel('');
    setQuantityStr('');
    setRateStr('');
    setPaidStr('0');
    setReturnedStr('0');
    setPromiseAmountStr('');
    setPromiseDate('');
    handleClose();
  }

  function handlePaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!selectedContractorId) {
      setErrorMsg(lang === 'hi' ? 'ठेकेदार चुनें।' : 'Please select a contractor.');
      return;
    }
    const amt = Number.parseFloat(paymentAmountStr);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg(lang === 'hi' ? 'भुगतान की सही राशि लिखें।' : 'Enter a valid payment amount.');
      return;
    }

    const amountPaise = rupeesToPaise(amt);
    let allocations: Array<{ batchId: string; amountPaise: number }> | undefined;
    if (
      pendingBatches.length > 1 &&
      selectedSummary &&
      amountPaise < selectedSummary.totalPendingPaise
    ) {
      if (!selectedBatchId) {
        setErrorMsg(
          lang === 'hi'
            ? 'कृपया चुनें कि यह भुगतान किस बैच के लिए है।'
            : 'Please choose which batch this payment applies to.',
        );
        return;
      }
      allocations = [{ batchId: selectedBatchId, amountPaise }];
    }

    const err = onSubmitPayment({
      contractorId: selectedContractorId,
      paymentDate,
      amountPaise,
      allocations,
      note: paymentNote.trim() || undefined,
    });
    if (err) {
      setErrorMsg(err);
      return;
    }
    setPaymentAmountStr('');
    setPaymentNote('');
    handleClose();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleClose}
      className="w-[min(94vw,33rem)] rounded-3xl border border-[#D8CEBD] bg-white p-5 text-[#172121] shadow-2xl"
    >
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#EFE8DC] pb-3">
        <div>
          <h1 id={titleId} className="text-xl font-extrabold text-[#0B4F4F]">
            {mode === 'work'
              ? lang === 'hi'
                ? 'हाथ से काम दर्ज करें'
                : 'Manual Work Entry'
              : lang === 'hi'
                ? 'हाथ से भुगतान दर्ज करें'
                : 'Manual Payment Entry'}
          </h1>
          <p className="text-xs text-[#485656]">
            {lang === 'hi'
              ? 'यह एंट्री सीधे आपके फ़ोन पर सेव होगी।'
              : 'Saved locally in your personal diary.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="min-h-11 rounded-xl border border-[#D8CEBD] px-3.5 py-2 text-sm font-bold text-[#172121] hover:bg-[#F8F4EC]"
        >
          {lang === 'hi' ? 'बंद करें' : 'Close'}
        </button>
      </div>

      {errorMsg && (
        <div
          id={errorId}
          role="alert"
          className="mb-4 rounded-2xl border border-[#DC2626] bg-[#FDECEC] p-3 text-sm font-semibold text-[#9F1D1D]"
        >
          {errorMsg}
        </div>
      )}

      {mode === 'work' ? (
        <form onSubmit={handleWorkSubmit} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="manual-contractor" className="text-sm font-bold">
              {lang === 'hi' ? 'ठेकेदार का नाम *' : 'Contractor name *'}
            </label>
            <input
              id="manual-contractor"
              name="contractorName"
              list="mehnat-contractors-list"
              required
              autoFocus
              value={contractorName}
              onChange={(e) => setContractorName(e.target.value)}
              className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
              placeholder={lang === 'hi' ? 'जैसे: रमेश' : 'e.g. Ramesh'}
            />
            <datalist id="mehnat-contractors-list">
              {contractors.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-date" className="text-sm font-bold">
                {lang === 'hi' ? 'काम की तारीख *' : 'Work date *'}
              </label>
              <input
                id="manual-date"
                type="date"
                required
                value={workDate}
                onChange={(e) => setWorkDate(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-batch" className="text-sm font-bold">
                {lang === 'hi' ? 'बैच / काम का नाम' : 'Batch / item label'}
              </label>
              <input
                id="manual-batch"
                type="text"
                value={batchLabel}
                onChange={(e) => setBatchLabel(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
                placeholder={lang === 'hi' ? 'जैसे: कुर्ती सिलाई' : 'e.g. Kurti stitching'}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-qty" className="text-sm font-bold">
                {lang === 'hi' ? 'पीस की संख्या *' : 'Quantity (pieces) *'}
              </label>
              <input
                id="manual-qty"
                type="text"
                inputMode="numeric"
                required
                value={quantityStr}
                onChange={(e) => setQuantityStr(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
                placeholder="120"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-rate" className="text-sm font-bold">
                {lang === 'hi' ? 'रेट (₹ में) *' : 'Rate (in ₹) *'}
              </label>
              <input
                id="manual-rate"
                type="text"
                inputMode="decimal"
                required
                value={rateStr}
                onChange={(e) => setRateStr(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
                placeholder="2.50"
              />
            </div>
          </div>

          <fieldset className="rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC]/50 p-3">
            <legend className="px-1.5 text-sm font-bold">
              {lang === 'hi' ? 'रेट की इकाई *' : 'Rate unit *'}
            </legend>
            <div className="mt-1 flex flex-wrap gap-3">
              <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-[#D8CEBD] bg-white px-3 py-2 text-base font-semibold">
                <input
                  type="radio"
                  name="rateUnit"
                  value="piece"
                  checked={rateUnit === 'piece'}
                  onChange={() => setRateUnit('piece')}
                  className="h-5 w-5 accent-[#0B4F4F]"
                />
                <span>{lang === 'hi' ? 'प्रति पीस' : 'Per piece'}</span>
              </label>
              <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-[#D8CEBD] bg-white px-3 py-2 text-base font-semibold">
                <input
                  type="radio"
                  name="rateUnit"
                  value="dozen"
                  checked={rateUnit === 'dozen'}
                  onChange={() => setRateUnit('dozen')}
                  className="h-5 w-5 accent-[#0B4F4F]"
                />
                <span>{lang === 'hi' ? 'प्रति दर्जन (12 पीस)' : 'Per dozen (12 pcs)'}</span>
              </label>
            </div>
          </fieldset>

          {previewEarned !== null && (
            <div className="flex items-center justify-between rounded-2xl border border-[#0B4F4F]/25 bg-[#E3F1EF] px-4 py-3 text-sm font-bold text-[#0B4F4F]">
              <span>{lang === 'hi' ? 'कुल कमाई (गणना):' : 'Calculated earnings:'}</span>
              <span className="text-xl font-extrabold">{formatINR(previewEarned)}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-paid" className="text-sm font-bold">
                {lang === 'hi' ? 'अभी मिले पैसे (₹)' : 'Received now (₹)'}
              </label>
              <input
                id="manual-paid"
                type="text"
                inputMode="decimal"
                value={paidStr}
                onChange={(e) => setPaidStr(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-returned" className="text-sm font-bold">
                {lang === 'hi' ? 'वापस/रिजेक्ट पीस (जाँच हेतु)' : 'Returned pieces (flagged only)'}
              </label>
              <input
                id="manual-returned"
                type="text"
                inputMode="numeric"
                value={returnedStr}
                onChange={(e) => setReturnedStr(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-promise-amt" className="text-sm font-bold">
                {lang === 'hi' ? 'वादा राशि (₹, वैकल्पिक)' : 'Promised amount (₹, optional)'}
              </label>
              <input
                id="manual-promise-amt"
                type="text"
                inputMode="decimal"
                value={promiseAmountStr}
                onChange={(e) => setPromiseAmountStr(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
                placeholder="100"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="manual-promise-date" className="text-sm font-bold">
                {lang === 'hi' ? 'वादा तारीख' : 'Promise due date'}
              </label>
              <input
                id="manual-promise-date"
                type="date"
                value={promiseDate}
                onChange={(e) => setPromiseDate(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-12 rounded-2xl border border-[#D8CEBD] px-4 py-2 font-bold hover:bg-[#F8F4EC]"
            >
              {lang === 'hi' ? 'रद्द करें' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="min-h-12 rounded-2xl bg-[#0B4F4F] px-6 py-2 font-extrabold text-white shadow-sm hover:bg-[#083D3D]"
            >
              {lang === 'hi' ? 'काम सेव करें' : 'Save Work'}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handlePaymentSubmit} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pay-contractor" className="text-sm font-bold">
              {lang === 'hi' ? 'ठेकेदार चुनें *' : 'Select contractor *'}
            </label>
            <select
              id="pay-contractor"
              required
              autoFocus
              value={selectedContractorId}
              onChange={(e) => {
                setSelectedContractorId(e.target.value);
                const next = contractorSummaries.find(
                  (s) => s.contractor.id === e.target.value,
                );
                const firstPending = next?.batches.find((b) => b.pendingPaise > 0);
                setSelectedBatchId(firstPending?.batch.id ?? '');
                if (next && next.totalPendingPaise > 0) {
                  setPaymentAmountStr((next.totalPendingPaise / 100).toString());
                }
              }}
              className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
            >
              <option value="">
                {lang === 'hi' ? '-- ठेकेदार चुनें --' : '-- Select contractor --'}
              </option>
              {contractorSummaries.map((s) => (
                <option key={s.contractor.id} value={s.contractor.id}>
                  {s.contractor.name} ({lang === 'hi' ? 'बाकी' : 'Pending'}:{' '}
                  {formatINR(s.totalPendingPaise)})
                </option>
              ))}
            </select>
          </div>

          {selectedSummary && (
            <div className="flex items-center justify-between rounded-2xl bg-[#E3F1EF] px-4 py-3 text-sm font-bold text-[#0B4F4F]">
              <span>{lang === 'hi' ? 'कुल बाकी राशि:' : 'Total pending balance:'}</span>
              <span className="text-lg font-extrabold">
                {formatINR(selectedSummary.totalPendingPaise)}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="pay-amount" className="text-sm font-bold">
                {lang === 'hi' ? 'मिले हुए पैसे (₹) *' : 'Amount received (₹) *'}
              </label>
              <input
                id="pay-amount"
                type="text"
                inputMode="decimal"
                required
                value={paymentAmountStr}
                onChange={(e) => setPaymentAmountStr(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
                placeholder="75"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="pay-date" className="text-sm font-bold">
                {lang === 'hi' ? 'भुगतान तारीख *' : 'Payment date *'}
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
              />
            </div>
          </div>

          {pendingBatches.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="pay-batch" className="text-sm font-bold">
                {lang === 'hi'
                  ? 'किस बैच के लिए भुगतान है? (एक से ज़्यादा बैच बाकी हैं)'
                  : 'Apply payment to which batch?'}
              </label>
              <select
                id="pay-batch"
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
              >
                {pendingBatches.map((b) => (
                  <option key={b.batch.id} value={b.batch.id}>
                    {b.batch.batchLabel} ({b.batch.workDate}) —{' '}
                    {lang === 'hi' ? 'बाकी' : 'Pending'} {formatINR(b.pendingPaise)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="pay-note" className="text-sm font-bold">
              {lang === 'hi' ? 'नोट (वैकल्पिक)' : 'Note (optional)'}
            </label>
            <input
              id="pay-note"
              type="text"
              value={paymentNote}
              onChange={(e) => setPaymentNote(e.target.value)}
              className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3.5 py-2"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-12 rounded-2xl border border-[#D8CEBD] px-4 py-2 font-bold hover:bg-[#F8F4EC]"
            >
              {lang === 'hi' ? 'रद्द करें' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="min-h-12 rounded-2xl bg-[#0B4F4F] px-6 py-2 font-extrabold text-white shadow-sm hover:bg-[#083D3D]"
            >
              {lang === 'hi' ? 'भुगतान सेव करें' : 'Save Payment'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
