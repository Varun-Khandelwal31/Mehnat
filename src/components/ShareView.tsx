import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileDown,
  FileText,
  Share2,
  ShieldAlert,
} from 'lucide-react';
import {
  buildContractorStatementText,
  computeContractorSummary,
} from '@shared/ledger';
import { formatINR } from '@shared/money';
import type { DiaryState } from '@shared/schemas';
import { UI_STRINGS, type UiLang } from '../i18n/strings';
import { buildStatementPdfBlob } from '../utils/pdfExport';

interface ShareViewProps {
  lang: UiLang;
  diary: DiaryState;
  preselectedContractorId?: string | null;
}

export function ShareView({ lang, diary, preselectedContractorId }: ShareViewProps) {
  const t = UI_STRINGS[lang];
  const [selectedContractorId, setSelectedContractorId] = useState<string>(
    () => preselectedContractorId || diary.contractors[0]?.id || '',
  );
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showPlainText, setShowPlainText] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (
      preselectedContractorId &&
      diary.contractors.some((c) => c.id === preselectedContractorId)
    ) {
      setSelectedContractorId(preselectedContractorId);
    }
  }, [preselectedContractorId, diary.contractors]);

  const effectiveContractorId =
    diary.contractors.some((c) => c.id === selectedContractorId)
      ? selectedContractorId
      : diary.contractors[0]?.id ?? '';

  const summary = useMemo(
    () =>
      effectiveContractorId
        ? computeContractorSummary(diary, effectiveContractorId)
        : null,
    [diary, effectiveContractorId],
  );

  const statementText = useMemo(
    () =>
      effectiveContractorId
        ? buildContractorStatementText(diary, effectiveContractorId, {
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
            lang,
          })
        : '',
    [diary, effectiveContractorId, fromDate, toDate, lang],
  );

  const filteredBatches = useMemo(() => {
    if (!summary) return [];
    return summary.batches.filter(
      (b) =>
        (!fromDate || b.batch.workDate >= fromDate) &&
        (!toDate || b.batch.workDate <= toDate),
    );
  }, [summary, fromDate, toDate]);

  const filteredPayments = useMemo(() => {
    if (!summary) return [];
    return summary.payments.filter(
      (p) =>
        (!fromDate || p.paymentDate >= fromDate) &&
        (!toDate || p.paymentDate <= toDate),
    );
  }, [summary, fromDate, toDate]);

  const filteredPromises = useMemo(() => {
    if (!summary) return [];
    return summary.promises.filter(
      (pr) =>
        pr.status === 'pending' &&
        (!fromDate || pr.dueDate >= fromDate) &&
        (!toDate || pr.dueDate <= toDate),
    );
  }, [summary, fromDate, toDate]);

  const periodEarned = filteredBatches.reduce((s, b) => s + b.batch.earnedPaise, 0);
  const periodPaid = filteredPayments.reduce((s, p) => s + p.amountPaise, 0);
  const periodBalance = Math.max(0, periodEarned - periodPaid);

  const isNative = Capacitor.isNativePlatform();
  const canShare =
    isNative ||
    (typeof navigator !== 'undefined' && typeof navigator.share === 'function');

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function blobToBase64(blob: Blob): Promise<string> {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  async function handleCopyText() {
    if (!statementText) return;
    try {
      await navigator.clipboard.writeText(statementText);
      setStatusMsg(lang === 'hi' ? 'विवरण कॉपी हो गया!' : 'Statement copied to clipboard!');
    } catch {
      setShowPlainText(true);
      setStatusMsg(
        lang === 'hi'
          ? 'कॉपी नहीं हो सका — नीचे दिए टेक्स्ट को चुनकर कॉपी करें।'
          : 'Clipboard blocked — please copy the text below manually.',
      );
    }
  }

  function handleDownloadTxt() {
    if (!statementText || !summary) return;
    const blob = new Blob([statementText], { type: 'text/plain;charset=utf-8' });
    triggerDownload(blob, `mehnat-${summary.contractor.name}.txt`);
    setStatusMsg(lang === 'hi' ? 'टेक्स्ट फ़ाइल डाउनलोड हुई।' : 'Text file downloaded.');
  }

  async function handleDownloadPdf() {
    if (!statementText || !summary) return;
    const title =
      lang === 'hi'
        ? `मेहनत हिसाब — ${summary.contractor.name}`
        : `Mehnat Statement — ${summary.contractor.name}`;
    const blob = buildStatementPdfBlob(title, statementText);

    if (isNative) {
      try {
        const base64Data = await blobToBase64(blob);
        const safeName = summary.contractor.name.replace(/[^\p{L}\p{N}_-]+/gu, '_');
        const fileRes = await Filesystem.writeFile({
          path: `mehnat-${safeName || 'statement'}.pdf`,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({
          title,
          url: fileRes.uri,
          dialogTitle: title,
        });
        setStatusMsg(lang === 'hi' ? 'PDF शेयर शीट खोली गई।' : 'Opened share sheet for PDF.');
        return;
      } catch {
        // Fall through to browser download fallback
      }
    }

    triggerDownload(blob, `mehnat-${summary.contractor.name}.pdf`);
    setStatusMsg(lang === 'hi' ? 'PDF डाउनलोड हुआ।' : 'PDF downloaded.');
  }

  async function handleDeviceShare() {
    if (!statementText || !summary || !canShare) return;
    try {
      if (isNative) {
        await Share.share({
          title: `${t.appTitle} — ${summary.contractor.name}`,
          text: statementText,
          dialogTitle: `${t.appTitle} — ${summary.contractor.name}`,
        });
      } else {
        await navigator.share({
          title: `${t.appTitle} — ${summary.contractor.name}`,
          text: statementText,
        });
      }
      setStatusMsg(lang === 'hi' ? 'शेयर शीट खोली गई।' : 'Share sheet opened.');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        handleDownloadTxt();
      }
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-[#D8CEBD] bg-white p-5 shadow-sm">
        <h2 className="text-xl font-extrabold text-[#0B4F4F]">{t.shareHeading}</h2>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="share-contractor" className="text-xs font-bold text-[#485656]">
              {t.selectContractor}
            </label>
            <select
              id="share-contractor"
              value={effectiveContractorId}
              onChange={(e) => setSelectedContractorId(e.target.value)}
              className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3"
            >
              {diary.contractors.length === 0 ? (
                <option value="">
                  {lang === 'hi' ? 'कोई ठेकेदार नहीं' : 'No contractors yet'}
                </option>
              ) : (
                diary.contractors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="share-from" className="text-xs font-bold text-[#485656]">
              {t.fromDate}
            </label>
            <input
              id="share-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="share-to" className="text-xs font-bold text-[#485656]">
              {t.toDate}
            </label>
            <input
              id="share-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-12 rounded-2xl border border-[#767676] bg-[#F8F4EC] px-3"
            />
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] p-3 text-xs font-medium text-[#485656]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#0B4F4F]" aria-hidden="true" />
          <p>{t.shareDisclaimer}</p>
        </div>
      </section>

      {summary ? (
        <section className="overflow-hidden rounded-3xl border border-[#D8CEBD] bg-white shadow-sm">
          {/* Parchi Slip Header */}
          <div className="mehnat-hero-gradient flex flex-wrap items-center justify-between gap-2 px-5 py-4 text-white">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-white/80">
                {t.sharePreview}
              </p>
              <h3 className="text-xl font-black">{summary.contractor.name}</h3>
              {(fromDate || toDate) && (
                <p className="text-xs text-white/85">
                  {fromDate || '…'} → {toDate || '…'}
                </p>
              )}
            </div>
            <div className="rounded-2xl bg-black/20 px-4 py-2 text-right">
              <p className="text-xs text-white/80">
                {lang === 'hi' ? 'अवधि बाकी' : 'Period Balance'}
              </p>
              <p className="text-2xl font-black">{formatINR(periodBalance)}</p>
            </div>
          </div>

          <div className="space-y-4 p-5">
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-2xl bg-[#F8F4EC] p-3">
                <p className="text-xs font-semibold text-[#485656]">{t.statEarned}</p>
                <p className="mt-0.5 text-base font-black">{formatINR(periodEarned)}</p>
              </div>
              <div className="rounded-2xl bg-[#F0FDF4] p-3">
                <p className="text-xs font-semibold text-[#166534]">{t.statReceived}</p>
                <p className="mt-0.5 text-base font-black text-[#166534]">
                  {formatINR(periodPaid)}
                </p>
              </div>
              <div className="rounded-2xl bg-[#E3F1EF] p-3">
                <p className="text-xs font-semibold text-[#0B4F4F]">{t.statPending}</p>
                <p className="mt-0.5 text-base font-black text-[#0B4F4F]">
                  {formatINR(summary.totalPendingPaise)}
                </p>
              </div>
            </div>

            {/* Readable table preview */}
            <div className="overflow-x-auto rounded-2xl border border-[#EFE8DC]">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">
                  {lang === 'hi' ? 'ठेकेदार के काम का विवरण' : 'Contractor work statement'}
                </caption>
                <thead className="bg-[#F8F4EC]">
                  <tr className="border-b border-[#D8CEBD] text-xs font-bold text-[#485656]">
                    <th scope="col" className="px-3 py-2.5">
                      {lang === 'hi' ? 'तारीख / बैच' : 'Date / Batch'}
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      {lang === 'hi' ? 'पीस' : 'Qty'}
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      {lang === 'hi' ? 'रेट' : 'Rate'}
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      {lang === 'hi' ? 'कमाई' : 'Earned'}
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      {lang === 'hi' ? 'बाकी' : 'Pending'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DC]">
                  {filteredBatches.map((b) => (
                    <tr key={b.batch.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-bold">{b.batch.workDate}</p>
                        <p className="text-xs text-[#485656]">{b.batch.batchLabel}</p>
                      </td>
                      <td className="px-3 py-2.5 font-semibold">{b.batch.quantity}</td>
                      <td className="px-3 py-2.5">
                        {formatINR(b.batch.ratePaise, { decimals: 'always' })}/
                        {b.batch.rateUnit === 'dozen' ? 'doz' : 'pc'}
                      </td>
                      <td className="px-3 py-2.5 font-extrabold">
                        {formatINR(b.batch.earnedPaise)}
                      </td>
                      <td className="px-3 py-2.5 font-extrabold text-[#0B4F4F]">
                        {formatINR(b.pendingPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredPromises.length > 0 && (
              <div className="rounded-2xl border border-[#F59E0B]/40 bg-[#FEF3E2] p-3 text-xs font-bold text-[#7C2D12]">
                {lang === 'hi' ? 'भुगतान के वादे (अभी मिले नहीं): ' : 'Promises (not yet received): '}
                {filteredPromises
                  .map((pr) => `${formatINR(pr.promisedAmountPaise)} (${pr.dueDate})`)
                  .join(', ')}
              </div>
            )}

            {/* Collapsible Plain-Text View */}
            <div>
              <button
                type="button"
                onClick={() => setShowPlainText((v) => !v)}
                aria-expanded={showPlainText}
                className="flex min-h-10 items-center gap-1.5 text-xs font-bold text-[#0B4F4F] hover:underline"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>
                  {lang === 'hi'
                    ? 'WhatsApp / SMS सादा टेक्स्ट देखें'
                    : 'View plain-text statement'}
                </span>
                {showPlainText ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              {showPlainText && (
                <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] p-3.5 text-xs leading-relaxed text-[#172121]">
                  {statementText}
                </pre>
              )}
            </div>

            {statusMsg && (
              <div
                role="status"
                className="rounded-2xl bg-[#E3F1EF] px-3.5 py-2.5 text-sm font-bold text-[#0B4F4F]"
              >
                {statusMsg}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#0B4F4F] px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#083D3D]"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                <span>{t.downloadPdf}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyText}
                className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0B4F4F] bg-[#E3F1EF] px-4 py-2.5 text-sm font-extrabold text-[#0B4F4F]"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>{t.copyText}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadTxt}
                className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#D8CEBD] bg-[#F8F4EC] px-4 py-2.5 text-sm font-extrabold text-[#172121]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>{t.downloadTxt}</span>
              </button>

              {canShare && (
                <button
                  type="button"
                  onClick={handleDeviceShare}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0B4F4F] bg-white px-4 py-2.5 text-sm font-extrabold text-[#0B4F4F]"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>{t.shareDevice}</span>
                </button>
              )}
            </div>
          </div>
        </section>
      ) : (
        <div className="rounded-3xl border border-[#D8CEBD] bg-white p-6 text-center text-[#485656]">
          {t.noEntriesYet}
        </div>
      )}
    </div>
  );
}
