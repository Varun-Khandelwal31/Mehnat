import type { RateUnit } from './schemas.js';

/**
 * Explicit rounding rule for piece/dozen earnings:
 * - Piece rate: exact integer multiplication `quantity * ratePaise`.
 * - Dozen rate: `(quantity * ratePaise) / 12` rounded half-up to the nearest integer paisa
 *   via `Math.floor((quantity * ratePaise + 6) / 12)`.
 *   Example: 24 pieces at ₹30/dozen (3000 paise) -> (24 * 3000 + 6) / 12 = 6000 paise (₹60).
 */
export function computeEarningsPaise(
  quantity: number,
  ratePaise: number,
  unit: RateUnit,
): number {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new Error(`Invalid quantity: ${quantity}`);
  }
  if (!Number.isInteger(ratePaise) || ratePaise < 0) {
    throw new Error(`Invalid ratePaise: ${ratePaise}`);
  }
  if (unit === 'piece') {
    return quantity * ratePaise;
  }
  return Math.floor((quantity * ratePaise + 6) / 12);
}

/**
 * Converts a rupee value (number or decimal string like "2.50") to integer paise.
 */
export function rupeesToPaise(input: number | string): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) {
      throw new Error(`Invalid rupee amount: ${input}`);
    }
    return Math.round(input * 100);
  }
  const cleaned = input.trim().replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error(`Invalid rupee string: ${input}`);
    }
    return Math.round(parsed * 100);
  }
  const [whole, frac = ''] = cleaned.split('.');
  const paddedFrac = (frac + '00').slice(0, 2);
  return Number(whole) * 100 + Number(paddedFrac);
}

export function paiseToRupeesNumber(paise: number): number {
  return paise / 100;
}

/**
 * Formats integer paise in readable Indian currency notation (e.g. ₹300, ₹2.50, ₹1,200).
 */
export function formatINR(
  paise: number,
  options: { decimals?: 'auto' | 'always' } = {},
): string {
  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const sign = safePaise < 0 ? '-' : '';
  const absPaise = Math.abs(safePaise);
  const hasFraction = absPaise % 100 !== 0;
  const showDecimals = options.decimals === 'always' || hasFraction;
  const rupees = absPaise / 100;

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(rupees);

  return `${sign}₹${formatted}`;
}

/**
 * Formats integer paise into natural spoken Hindi (Devanagari) for readback/TTS.
 */
export function formatHindiSpeechRupees(paise: number): string {
  const safePaise = Math.max(0, Math.round(paise));
  if (safePaise === 250) return 'ढाई रुपये';
  if (safePaise === 150) return 'डेढ़ रुपये';
  if (safePaise === 50) return 'पचास पैसे';

  const whole = Math.floor(safePaise / 100);
  const rem = safePaise % 100;

  if (rem === 0) {
    return `${whole} रुपये`;
  }
  if (rem === 50 && whole >= 2) {
    return `${whole} रुपये 50 पैसे`;
  }
  return `${whole} रुपये ${rem} पैसे`;
}
