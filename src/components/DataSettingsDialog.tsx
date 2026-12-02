import { useEffect, useId, useRef, useState } from 'react';
import { Download, RotateCcw, Server, Shield, Trash2, Upload } from 'lucide-react';
import type { DiaryState } from '@shared/schemas';
import { UI_STRINGS, type UiLang } from '../i18n/strings';
import { getApiBaseUrl, setApiBaseUrl } from '../voice/voiceClient';

interface DataSettingsDialogProps {
  open: boolean;
  lang: UiLang;
  mode: 'personal' | 'sample';
  diary: DiaryState;
  onClose: () => void;
  onToggleMode: (nextMode: 'personal' | 'sample') => void;
  onResetSample: () => void;
  onImportJson: (jsonText: string) => string | null;
  onDeleteAllPersonal: () => void;
}

export function DataSettingsDialog({
  open,
  lang,
  mode,
  diary,
  onClose,
  onToggleMode,
  onResetSample,
  onImportJson,
  onDeleteAllPersonal,
}: DataSettingsDialogProps) {
  const t = UI_STRINGS[lang];
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmDeleteRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const deleteTitleId = useId();

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setFeedback(null);
      setServerUrlInput(getApiBaseUrl());
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  function handleClose() {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    onClose();
  }

  function handleExportJson() {
    const blob = new Blob([JSON.stringify(diary, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mehnat-backup-${mode}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedback({
      type: 'ok',
      text: lang === 'hi' ? 'JSON बैकअप डाउनलोड हो गया।' : 'JSON backup downloaded.',
    });
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const err = onImportJson(text);
      if (err) {
        setFeedback({ type: 'err', text: err });
      } else {
        setFeedback({
          type: 'ok',
          text:
            lang === 'hi'
              ? 'JSON रिकॉर्ड सफलतापूर्वक लोड हो गए।'
              : 'JSON records imported into your personal diary.',
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: lang === 'hi' ? 'फ़ाइल पढ़ने में समस्या हुई।' : 'Could not read selected file.',
      });
    }
  }

  function openDeleteConfirmation() {
    confirmDeleteRef.current?.showModal();
  }

  function closeDeleteConfirmation(shouldDelete: boolean) {
    if (confirmDeleteRef.current) {
      confirmDeleteRef.current.returnValue = '';
      confirmDeleteRef.current.close();
    }
    if (shouldDelete) {
      onDeleteAllPersonal();
      setFeedback({
        type: 'ok',
        text: lang === 'hi' ? 'सारा व्यक्तिगत डेटा मिटा दिया गया।' : 'All personal records deleted.',
      });
    }
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={handleClose}
        className="w-[min(94vw,32rem)] rounded-2xl border border-[#DCD3C4] bg-white p-5 text-[#1A2424] shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#EFE8DC] pb-3">
          <h1 id={titleId} className="text-xl font-bold text-[#0F5C5C]">
            {t.dataToolsTitle}
          </h1>
          <button
            type="button"
            onClick={handleClose}
            className="min-h-11 rounded-xl border border-[#DCD3C4] px-3 text-sm font-bold hover:bg-[#FAF6F0]"
          >
            {lang === 'hi' ? 'बंद करें' : 'Close'}
          </button>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-[#DCD3C4] bg-[#FAF6F0] p-3.5 text-sm space-y-2">
            <div className="flex items-center gap-2 font-bold text-[#0F5C5C]">
              <Shield className="h-4 w-4" aria-hidden="true" />
              <span>{t.privacyNoticeTitle}</span>
            </div>
            <p className="text-xs leading-relaxed text-[#4A5757]">{t.privacyNoticeShort}</p>
            <p className="text-xs leading-relaxed text-[#4A5757]">{t.deviceStorageNote}</p>
            <a
              href="/privacy-policy.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-xs font-bold text-[#0F5C5C] underline"
            >
              {lang === 'hi' ? 'गोपनीयता नीति (Privacy Policy) पढ़ें' : 'Read Privacy Policy'}
            </a>
          </div>

          <div className="rounded-2xl border border-[#DCD3C4] p-3.5 space-y-2">
            <label
              htmlFor="voice-server-url"
              className="flex items-center gap-2 text-sm font-bold text-[#1A2424]"
            >
              <Server className="h-4 w-4 text-[#0F5C5C]" aria-hidden="true" />
              <span>
                {lang === 'hi'
                  ? 'वॉइस सर्वर URL (मोबाइल ऐप के लिए)'
                  : 'Voice Server URL (optional / mobile app)'}
              </span>
            </label>
            <div className="flex gap-2">
              <input
                id="voice-server-url"
                type="url"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="https://your-mehnat-server.example.com"
                className="min-h-11 flex-1 rounded-xl border border-[#767676] bg-[#FAF6F0] px-3 text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  setApiBaseUrl(serverUrlInput);
                  setFeedback({
                    type: 'ok',
                    text:
                      lang === 'hi'
                        ? 'सर्वर URL सेव हो गया। ऐप को रीफ्रेश करें।'
                        : 'Server URL saved. Refresh or reopen to apply.',
                  });
                }}
                className="min-h-11 rounded-xl bg-[#0F5C5C] px-4 text-sm font-bold text-white"
              >
                {lang === 'hi' ? 'सेव' : 'Save'}
              </button>
            </div>
          </div>

          {/* Sample Diary Isolation Toggle */}
          <div className="rounded-2xl border border-[#DCD3C4] p-3.5 space-y-2.5">
            <p className="text-sm font-bold">
              {lang === 'hi' ? 'डायरी मोड' : 'Diary Mode'}:{' '}
              <span className="text-[#0F5C5C]">
                {mode === 'sample'
                  ? lang === 'hi'
                    ? 'नमूना डायरी (काल्पनिक)'
                    : 'Sample Diary (Fictional)'
                  : lang === 'hi'
                    ? 'मेरी व्यक्तिगत डायरी'
                    : 'Personal Diary'}
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onToggleMode(mode === 'sample' ? 'personal' : 'sample')}
                className="min-h-11 rounded-xl border border-[#0F5C5C] bg-[#E6F2F1] px-3.5 py-2 text-sm font-bold text-[#0F5C5C]"
              >
                {mode === 'sample' ? t.backToPersonal : t.trySample}
              </button>
              {mode === 'sample' && (
                <button
                  type="button"
                  onClick={onResetSample}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl border border-[#DCD3C4] px-3.5 py-2 text-sm font-bold"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{t.resetSample}</span>
                </button>
              )}
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              className={`rounded-xl p-3 text-sm font-bold ${
                feedback.type === 'ok'
                  ? 'bg-[#E6F2F1] text-[#0F5C5C]'
                  : 'bg-[#FDECEC] text-[#9F1D1D]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#0F5C5C] bg-white px-4 py-2 text-sm font-bold text-[#0F5C5C] hover:bg-[#FAF6F0]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t.exportJson}</span>
            </button>

            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#0F5C5C] bg-[#E6F2F1] px-4 py-2 text-sm font-bold text-[#0F5C5C] hover:bg-[#D5E9E7]">
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>{t.importJson}</span>
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleFileChange}
                className="visually-hidden"
              />
            </label>
          </div>

          <div className="border-t border-[#EFE8DC] pt-3">
            <button
              type="button"
              onClick={openDeleteConfirmation}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#DC2626]/50 bg-[#FDECEC] px-4 py-2 text-sm font-bold text-[#9F1D1D] hover:bg-[#FAD4D4]"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>{t.deleteAllData}</span>
            </button>
          </div>
        </div>
      </dialog>

      {/* Separate confirmation modal for destructive Delete All Data */}
      <dialog
        ref={confirmDeleteRef}
        aria-labelledby={deleteTitleId}
        onClose={() => closeDeleteConfirmation(false)}
        className="w-[min(92vw,26rem)] rounded-2xl border border-[#DC2626] bg-white p-5 text-[#1A2424] shadow-2xl"
      >
        <h1 id={deleteTitleId} className="text-lg font-extrabold text-[#9F1D1D]">
          {t.deleteConfirmTitle}
        </h1>
        <p className="mt-2 text-sm text-[#4A5757]">{t.deleteConfirmBody}</p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => closeDeleteConfirmation(true)}
            className="min-h-11 rounded-xl bg-[#9F1D1D] px-4 py-2 text-sm font-bold text-white"
          >
            {t.confirmDelete}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => closeDeleteConfirmation(false)}
            className="min-h-11 rounded-xl border border-[#DCD3C4] bg-[#FAF6F0] px-4 py-2 text-sm font-bold text-[#1A2424]"
          >
            {t.keepData}
          </button>
        </div>
      </dialog>
    </>
  );
}
