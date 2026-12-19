import type { CurrencyCode } from '../types';

// TS ES2022 lib narrows useGrouping to boolean; runtime ES Intl supports 'always'.
const GROUP_ALWAYS = 'always' as unknown as boolean;

const CURRENCY_CONFIG: Record<CurrencyCode, { locale: string; symbol: string }> = {
  EUR: { locale: 'es-ES', symbol: '€' },
  USD: { locale: 'en-US', symbol: '$' },
  GBP: { locale: 'en-GB', symbol: '£' },
};

export function fmtNumber(num: number, decimals = 2): string {
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: GROUP_ALWAYS,
  }).format(safe);
}

export function fmtMoney(num: number, currency: CurrencyCode, decimals = 2): string {
  const safe = Number.isFinite(num) ? num : 0;
  const cfg = CURRENCY_CONFIG[currency];
  return new Intl.NumberFormat(cfg.locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: GROUP_ALWAYS,
  }).format(safe);
}

export function fmtSignedMoney(num: number, currency: CurrencyCode): string {
  const prefix = num > 0 ? '+' : '';
  return `${prefix}${fmtMoney(num, currency)}`;
}

export function fmtPercent(num: number, decimals = 2): string {
  return `${fmtNumber(num, decimals)} %`;
}

export function fmtMonths(months: number): string {
  const safe = Math.max(0, Math.round(months));
  const years = Math.floor(safe / 12);
  const rem = safe % 12;
  if (years === 0) return `${rem} mes${rem !== 1 ? 'es' : ''}`;
  if (rem === 0) return `${years} año${years !== 1 ? 's' : ''}`;
  return `${years}a ${rem}m`;
}

export function fmtEndDateFromNow(monthsFromNow: number): string {
  const now = new Date();
  const target = new Date(
    now.getFullYear(),
    now.getMonth() + Math.max(0, Math.round(monthsFromNow)),
    1,
  );
  return new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric' }).format(target);
}

export function currencySymbol(currency: CurrencyCode): string {
  return CURRENCY_CONFIG[currency].symbol;
}
