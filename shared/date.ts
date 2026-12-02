import { Temporal } from 'temporal-polyfill';

export const INDIA_TIME_ZONE = 'Asia/Kolkata';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayIST(): string {
  return Temporal.Now.plainDateISO(INDIA_TIME_ZONE).toString();
}

export function nowIsoTimestamp(): string {
  return Temporal.Now.instant().toString();
}

export function isValidIsoPlainDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  try {
    Temporal.PlainDate.from(value);
    return true;
  } catch {
    return false;
  }
}

export function addDaysPlainDate(isoDate: string, days: number): string {
  return Temporal.PlainDate.from(isoDate).add({ days }).toString();
}

export function comparePlainDates(a: string, b: string): number {
  return Temporal.PlainDate.compare(
    Temporal.PlainDate.from(a),
    Temporal.PlainDate.from(b),
  );
}

export function formatDisplayDate(
  isoDate: string,
  lang: 'hi' | 'en',
  sessionDateIST: string = todayIST(),
): string {
  if (!isValidIsoPlainDate(isoDate)) return isoDate;
  const d = Temporal.PlainDate.from(isoDate);
  const today = Temporal.PlainDate.from(sessionDateIST);
  const diff = d.since(today, { largestUnit: 'day' }).days;

  const formattedShort = d.toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  if (diff === 0) {
    return lang === 'hi' ? `आज (${formattedShort})` : `Today (${formattedShort})`;
  }
  if (diff === -1) {
    return lang === 'hi' ? `कल (${formattedShort})` : `Yesterday (${formattedShort})`;
  }
  if (diff === 1) {
    return lang === 'hi' ? `आने वाला कल (${formattedShort})` : `Tomorrow (${formattedShort})`;
  }
  return formattedShort;
}

export interface RelativeDateResolution {
  isoDate: string | null;
  ambiguous: boolean;
  clarificationHintHi?: string;
  clarificationHintEn?: string;
}

/**
 * Resolves spoken relative dates against the actual session date in Asia/Kolkata.
 * Marks genuinely ambiguous Hindi phrases (like "kal" for work/payment or "parso")
 * so the UI asks the user and displays the resolved date.
 */
export function resolveRelativeDateHint(
  rawHint: string | undefined | null,
  sessionDateIST: string,
  context: 'work_or_payment' | 'promise',
): RelativeDateResolution {
  if (!rawHint || !rawHint.trim()) {
    return { isoDate: sessionDateIST, ambiguous: false };
  }

  const normalized = rawHint.trim().toLowerCase();

  if (isValidIsoPlainDate(normalized)) {
    return { isoDate: normalized, ambiguous: false };
  }

  if (
    /\b(aaj|today)\b/.test(normalized) ||
    normalized.includes('आज')
  ) {
    return { isoDate: sessionDateIST, ambiguous: false };
  }

  if (
    /\b(yesterday|beeta\s*kal|pichla\s*kal)\b/.test(normalized) ||
    normalized.includes('बीता कल')
  ) {
    return { isoDate: addDaysPlainDate(sessionDateIST, -1), ambiguous: false };
  }

  if (
    /\b(tomorrow|aane\s*wala\s*kal|agla\s*kal)\b/.test(normalized) ||
    normalized.includes('आने वाला कल')
  ) {
    return { isoDate: addDaysPlainDate(sessionDateIST, 1), ambiguous: false };
  }

  // Plain "kal" / "कल": unambiguous for future payment promises, ambiguous for work/payment entries.
  if (/\bkal\b/.test(normalized) || normalized === 'कल' || normalized.includes('कल')) {
    if (context === 'promise') {
      return { isoDate: addDaysPlainDate(sessionDateIST, 1), ambiguous: false };
    }
    const candidate = addDaysPlainDate(sessionDateIST, -1);
    return {
      isoDate: candidate,
      ambiguous: true,
      clarificationHintHi: `आपने "कल" कहा — क्या तारीख ${formatDisplayDate(candidate, 'hi', sessionDateIST)} थी?`,
      clarificationHintEn: `You said "kal" — did you mean ${formatDisplayDate(candidate, 'en', sessionDateIST)}?`,
    };
  }

  // "parso" / "परसों": could be 2 days ago or 2 days ahead.
  if (/\bparso\b/.test(normalized) || normalized.includes('परसों')) {
    const offset = context === 'promise' ? 2 : -2;
    const candidate = addDaysPlainDate(sessionDateIST, offset);
    return {
      isoDate: candidate,
      ambiguous: true,
      clarificationHintHi: `"परसों" की तारीख ${formatDisplayDate(candidate, 'hi', sessionDateIST)} मान ली गई है — कृपया जांच लें।`,
      clarificationHintEn: `"Parso" was resolved to ${formatDisplayDate(candidate, 'en', sessionDateIST)} — please confirm.`,
    };
  }

  return {
    isoDate: null,
    ambiguous: true,
    clarificationHintHi: `तारीख "${rawHint}" साफ नहीं हुई — कृपया सही तारीख चुनें।`,
    clarificationHintEn: `Could not clearly resolve date "${rawHint}" — please confirm the date.`,
  };
}
