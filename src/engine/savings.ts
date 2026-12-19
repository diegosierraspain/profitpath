import type { SavingsInput, SavingsResult } from '../types';

/**
 * Progressive Spanish savings tax brackets (base del ahorro IRPF).
 * Up to 6,000: 19%
 * 6,000 - 50,000: 21%
 * 50,000 - 200,000: 23%
 * 200,000 - 300,000: 27%
 * Above 300,000: 30%
 */
const SPANISH_IRPF_BRACKETS: ReadonlyArray<{ limit: number; rate: number }> = [
  { limit: 6_000, rate: 0.19 },
  { limit: 50_000, rate: 0.21 },
  { limit: 200_000, rate: 0.23 },
  { limit: 300_000, rate: 0.27 },
  { limit: Number.POSITIVE_INFINITY, rate: 0.3 },
];

export function calcSpanishProgressiveIrpf(annualGrossInterest: number): number {
  if (!Number.isFinite(annualGrossInterest) || annualGrossInterest <= 0) {
    return 0;
  }

  let tax = 0;
  let prevLimit = 0;

  for (const bracket of SPANISH_IRPF_BRACKETS) {
    if (annualGrossInterest <= prevLimit) break;
    const taxable = Math.min(annualGrossInterest, bracket.limit) - prevLimit;
    tax += taxable * bracket.rate;
    prevLimit = bracket.limit;
  }

  return tax;
}

/**
 * Convert annual rate (TAE or TIN) to equivalent monthly compounding rate.
 */
export function toMonthlySavingsRate(ratePercent: number, basis: SavingsInput['rateBasis']): number {
  const safeRate = Math.max(0, ratePercent) / 100;
  if (safeRate === 0) return 0;
  if (basis === 'tae') {
    return Math.pow(1 + safeRate, 1 / 12) - 1;
  }
  return safeRate / 12;
}

/**
 * Simulate savings account compounding over `months` with tax applied either
 * monthly at a flat withholding rate or annually under progressive Spanish IRPF brackets.
 */
export function calcSavingsReturn(
  capital: number,
  savings: SavingsInput,
  months: number,
): SavingsResult {
  if (!Number.isFinite(capital) || capital <= 0 || !Number.isFinite(months) || months <= 0) {
    return {
      finalBalance: Math.max(0, capital || 0),
      grossInterest: 0,
      tax: 0,
      netInterest: 0,
      effectiveNetRatePercent: 0,
    };
  }

  const monthlyRate = toMonthlySavingsRate(savings.ratePercent, savings.rateBasis);
  if (monthlyRate === 0) {
    return {
      finalBalance: capital,
      grossInterest: 0,
      tax: 0,
      netInterest: 0,
      effectiveNetRatePercent: 0,
    };
  }

  const flatTaxRate = Math.min(1, Math.max(0, savings.taxRatePercent / 100));
  let balance = capital;
  let totalGross = 0;
  let totalTax = 0;
  let yearGross = 0;

  const totalMonths = Math.round(months);

  for (let m = 1; m <= totalMonths; m++) {
    const gross = balance * monthlyRate;
    totalGross += gross;

    if (savings.useProgressiveSpanishIrpf) {
      yearGross += gross;
      balance += gross;
      const isYearEnd = m % 12 === 0 || m === totalMonths;
      if (isYearEnd) {
        const yearTax = calcSpanishProgressiveIrpf(yearGross);
        totalTax += yearTax;
        balance -= yearTax;
        yearGross = 0;
      }
    } else {
      const monthTax = gross * flatTaxRate;
      totalTax += monthTax;
      balance += gross - monthTax;
    }
  }

  const netInterest = Math.max(0, totalGross - totalTax);
  const effectiveAnnualFactor = Math.pow(balance / capital, 12 / totalMonths) - 1;
  const effectiveNetRatePercent = Number.isFinite(effectiveAnnualFactor)
    ? effectiveAnnualFactor * 100
    : 0;

  return {
    finalBalance: balance,
    grossInterest: totalGross,
    tax: totalTax,
    netInterest,
    effectiveNetRatePercent,
  };
}

/**
 * Helper returning the net growth multiplier per unit of capital over `months`
 * under a flat tax rate (allows O(1) savings calculation in breakeven loops).
 */
export function calcFlatSavingsMultiplier(
  ratePercent: number,
  rateBasis: SavingsInput['rateBasis'],
  taxRatePercent: number,
  months: number,
): number {
  const monthlyRate = toMonthlySavingsRate(ratePercent, rateBasis);
  if (monthlyRate === 0 || months <= 0) return 0;
  const netMonthlyRate = monthlyRate * (1 - Math.min(1, Math.max(0, taxRatePercent / 100)));
  return Math.pow(1 + netMonthlyRate, Math.round(months)) - 1;
}
