import { useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Copy, Download, FileDown, Share2, ShieldAlert } from 'lucide-react';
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
}

export function ShareView({ lang, diary }: ShareViewProps) {
  const t = UI_STRINGS[lang];
  const [selectedContractorId, setSelectedContractorId] = useState<string>(
    () => diary.contractors[0]?.id ?? '',
  );
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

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
      <section className="rounded-3xl border border-[#DCD3C4] bg-white p-5 shadow-sm">
        <h2 className="text-xl font-bold text-[#0F5C5C]">{t.shareHeading}</h2>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="share-contractor" className="text-xs font-bold text-[#4A5757]">
              {t.selectContractor}
            </label>
            <select
              id="share-contractor"
              value={effectiveContractorId}
              onChange={(e) => setSelectedContractorId(e.target.value)}
              className="min-h-12 rounded-xl border border-[#767676] bg-[#FAF6F0] px-3"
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
            <label htmlFor="share-from" className="text-xs font-bold text-[#4A5757]">
              {t.fromDate}
            </label>
            <input
              id="share-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-12 rounded-xl border border-[#767676] bg-[#FAF6F0] px-3"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="share-to" className="text-xs font-bold text-[#4A5757]">
              {t.toDate}
            </label>
            <input
              id="share-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-12 rounded-xl border border-[#767676] bg-[#FAF6F0] px-3"
            />
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#DCD3C4] bg-[#FAF6F0] p-3 text-xs text-[#4A5757]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5C5C]" aria-hidden="true" />
          <p>{t.shareDisclaimer}</p>
        </div>
      </section>

      {summary ? (
        <section className="space-y-4 rounded-3xl border border-[#DCD3C4] bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DC] pb-3">
            <h3 className="text-lg font-extrabold text-[#1A2424]">
              {t.sharePreview}: {summary.contractor.name}
            </h3>
            <span className="rounded-full bg-[#E6F2F1] px-3 py-1 text-sm font-extrabold text-[#0F5C5C]">
              {lang === 'hi' ? 'अवधि बाकी: ' : 'Period Balance: '}
              {formatINR(periodBalance)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl bg-[#FAF6F0] p-3">
              <p className="text-xs text-[#4A5757]">{t.statEarned}</p>
              <p className="text-base font-extrabold">{formatINR(periodEarned)}</p>
            </div>
            <div className="rounded-2xl bg-[#F0FDF4] p-3">
              <p className="text-xs text-[#166534]">{t.statReceived}</p>
              <p className="text-base font-extrabold text-[#166534]">{formatINR(periodPaid)}</p>
            </div>
            <div className="rounded-2xl bg-[#E6F2F1] p-3">
              <p className="text-xs text-[#0F5C5C]">{t.statPending}</p>
              <p className="text-base font-extrabold text-[#0F5C5C]">
                {formatINR(summary.totalPendingPaise)}
              </p>
            </div>
          </div>

          {/* Readable table preview */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">
                {lang === 'hi' ? 'ठेकेदार के काम का विवरण' : 'Contractor work statement'}
              </caption>
              <thead>
                <tr className="border-b border-[#DCD3C4] text-xs text-[#4A5757]">
                  <th scope="col" className="py-2 pr-2">{lang === 'hi' ? 'तारीख' : 'Date'}</th>
                  <th scope="col" className="py-2 pr-2">{lang === 'hi' ? 'पीस' : 'Qty'}</th>
                  <th scope="col" className="py-2 pr-2">{lang === 'hi' ? 'रेट' : 'Rate'}</th>
                  <th scope="col" className="py-2 pr-2">{lang === 'hi' ? 'कमाई' : 'Earned'}</th>
                  <th scope="col" className="py-2">{lang === 'hi' ? 'बाकी' : 'Pending'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC]">
                {filteredBatches.map((b) => (
                  <tr key={b.batch.id}>
                    <td className="py-2 pr-2">{b.batch.workDate}</td>
                    <td className="py-2 pr-2">{b.batch.quantity}</td>
                    <td className="py-2 pr-2">
                      {formatINR(b.batch.ratePaise, { decimals: 'always' })}/
                      {b.batch.rateUnit === 'dozen' ? 'doz' : 'pc'}
                    </td>
                    <td className="py-2 pr-2 font-bold">{formatINR(b.batch.earnedPaise)}</td>
                    <td className="py-2 font-bold text-[#0F5C5C]">{formatINR(b.pendingPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-[#DCD3C4] bg-[#FAF6F0] p-3.5 text-xs leading-relaxed text-[#1A2424]">
            {statementText}
          </pre>

          {statusMsg && (
            <div role="status" className="rounded-xl bg-[#E6F2F1] px-3 py-2 text-sm font-bold text-[#0F5C5C]">
              {statusMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#0F5C5C] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0B4747]"
            >
              <FileDown className="h-4 w-4" aria-hidden="true" />
              <span>{t.downloadPdf}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyText}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0F5C5C] bg-[#E6F2F1] px-4 py-2.5 text-sm font-bold text-[#0F5C5C]"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span>{t.copyText}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTxt}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#DCD3C4] bg-[#FAF6F0] px-4 py-2.5 text-sm font-bold text-[#1A2424]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t.downloadTxt}</span>
            </button>

            {canShare && (
              <button
                type="button"
                onClick={handleDeviceShare}
                className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-[#0F5C5C] bg-white px-4 py-2.5 text-sm font-bold text-[#0F5C5C]"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                <span>{t.shareDevice}</span>
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="rounded-3xl border border-[#DCD3C4] bg-white p-6 text-center text-[#4A5757]">
          {t.noEntriesYet}
        </div>
      )}
    </div>
  );
}
