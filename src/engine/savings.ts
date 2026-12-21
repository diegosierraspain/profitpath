import type {
  AlternativeType,
  MarketScenario,
  SavingsInput,
  SavingsResult,
  TaxTiming,
} from '../types';

export interface AlternativeProfile {
  type: AlternativeType;
  label: string;
  shortLabel: string;
  subtitle: string;
  defaultRatePercent: number;
  defaultTaxTiming: TaxTiming;
  isEquity: boolean;
  scenarios?: Record<MarketScenario, number>;
}

export const ALTERNATIVE_PROFILES: Record<AlternativeType, AlternativeProfile> = {
  idle: {
    type: 'idle',
    label: 'Parado en el banco',
    shortLabel: 'Parado (0%)',
    subtitle: '0 % rentabilidad',
    defaultRatePercent: 0,
    defaultTaxTiming: 'periodic',
    isEquity: false,
  },
  savings: {
    type: 'savings',
    label: 'Cuenta remunerada',
    shortLabel: 'Remunerada',
    subtitle: '2,5 % TAE ref.',
    defaultRatePercent: 2.5,
    defaultTaxTiming: 'periodic',
    isEquity: false,
  },
  msci_world: {
    type: 'msci_world',
    label: 'MSCI World (Indexado)',
    shortLabel: 'MSCI World',
    subtitle: '~7,0 % anual hist.',
    defaultRatePercent: 7.0,
    defaultTaxTiming: 'deferred',
    isEquity: true,
    scenarios: {
      conservative: 5.0,
      historical: 7.0,
      optimistic: 9.0,
    },
  },
  sp500: {
    type: 'sp500',
    label: 'S&P 500 (Indexado)',
    shortLabel: 'S&P 500',
    subtitle: '~8,5 % anual hist.',
    defaultRatePercent: 8.5,
    defaultTaxTiming: 'deferred',
    isEquity: true,
    scenarios: {
      conservative: 6.0,
      historical: 8.5,
      optimistic: 10.5,
    },
  },
  mixed: {
    type: 'mixed',
    label: 'Mixto (Remunerada + Bolsa)',
    shortLabel: 'Mixto',
    subtitle: 'Parte segura + parte bolsa',
    defaultRatePercent: 2.5,
    defaultTaxTiming: 'periodic',
    isEquity: true,
    scenarios: {
      conservative: 5.0,
      historical: 7.0,
      optimistic: 9.0,
    },
  },
};

export const SCENARIO_LABELS: Record<MarketScenario, string> = {
  conservative: 'Conservador',
  historical: 'Histórico',
  optimistic: 'Optimista',
};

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
 * Simulate alternative investment compounding over `months`:
 * - `idle`: 0% return and 0 tax.
 * - `deferred` (index funds): compounds gross until the end and applies tax ONCE on total gain.
 * - `periodic` (remunerated account): applies tax monthly (flat) or yearly (progressive IRPF).
 */
export function calcSavingsReturn(
  capital: number,
  savings: SavingsInput,
  months: number,
): SavingsResult {
  if (
    !Number.isFinite(capital) ||
    capital <= 0 ||
    !Number.isFinite(months) ||
    months <= 0 ||
    savings.alternativeType === 'idle'
  ) {
    return {
      finalBalance: Math.max(0, capital || 0),
      grossInterest: 0,
      tax: 0,
      netInterest: 0,
      effectiveNetRatePercent: 0,
    };
  }

  if (savings.alternativeType === 'mixed') {
    const eqWeight = Math.min(100, Math.max(0, savings.equitySplitPercent ?? 40)) / 100;
    const eqCapital = capital * eqWeight;
    const savCapital = capital - eqCapital;
    const eqIndex = savings.equityIndex ?? 'msci_world';
    const eqRate = Number.isFinite(savings.equityRatePercent) ? Math.max(0, savings.equityRatePercent) : 7.0;

    const savRes = calcSavingsReturn(
      savCapital,
      {
        ...savings,
        alternativeType: 'savings',
        taxTiming: 'periodic',
      },
      months,
    );
    const eqRes = calcSavingsReturn(
      eqCapital,
      {
        ...savings,
        alternativeType: eqIndex,
        ratePercent: eqRate,
        rateBasis: 'tae',
        taxTiming: 'deferred',
      },
      months,
    );

    const grossInterest = savRes.grossInterest + eqRes.grossInterest;
    const tax = savRes.tax + eqRes.tax;
    const netInterest = savRes.netInterest + eqRes.netInterest;
    const finalBalance = capital + netInterest;
    const totalMonths = Math.round(months);
    const effectiveAnnualFactor =
      capital > 0 && totalMonths > 0 ? Math.pow(finalBalance / capital, 12 / totalMonths) - 1 : 0;
    const effectiveNetRatePercent = Number.isFinite(effectiveAnnualFactor)
      ? effectiveAnnualFactor * 100
      : 0;

    return {
      finalBalance,
      grossInterest,
      tax,
      netInterest,
      effectiveNetRatePercent,
      savingsSlice: {
        capital: savCapital,
        grossInterest: savRes.grossInterest,
        tax: savRes.tax,
        netInterest: savRes.netInterest,
        finalBalance: savRes.finalBalance,
      },
      equitySlice: {
        capital: eqCapital,
        grossInterest: eqRes.grossInterest,
        tax: eqRes.tax,
        netInterest: eqRes.netInterest,
        finalBalance: eqRes.finalBalance,
      },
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
  const totalMonths = Math.round(months);

  if (savings.taxTiming === 'deferred') {
    const grossFinal = capital * Math.pow(1 + monthlyRate, totalMonths);
    const totalGross = Math.max(0, grossFinal - capital);
    const totalTax = savings.useProgressiveSpanishIrpf
      ? calcSpanishProgressiveIrpf(totalGross)
      : totalGross * flatTaxRate;
    const netInterest = Math.max(0, totalGross - totalTax);
    const finalBalance = capital + netInterest;
    const effectiveAnnualFactor = Math.pow(finalBalance / capital, 12 / totalMonths) - 1;
    const effectiveNetRatePercent = Number.isFinite(effectiveAnnualFactor)
      ? effectiveAnnualFactor * 100
      : 0;

    return {
      finalBalance,
      grossInterest: totalGross,
      tax: totalTax,
      netInterest,
      effectiveNetRatePercent,
    };
  }

  let balance = capital;
  let totalGross = 0;
  let totalTax = 0;
  let yearGross = 0;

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
 * under a flat tax rate (allows O(1) calculation in breakeven loops).
 */
export function calcFlatSavingsMultiplier(
  ratePercent: number,
  rateBasis: SavingsInput['rateBasis'],
  taxRatePercent: number,
  months: number,
  taxTiming: TaxTiming = 'periodic',
): number {
  const monthlyRate = toMonthlySavingsRate(ratePercent, rateBasis);
  if (monthlyRate === 0 || months <= 0) return 0;
  const safeTax = Math.min(1, Math.max(0, taxRatePercent / 100));
  const roundedMonths = Math.round(months);
  if (taxTiming === 'deferred') {
    return (Math.pow(1 + monthlyRate, roundedMonths) - 1) * (1 - safeTax);
  }
  const netMonthlyRate = monthlyRate * (1 - safeTax);
  return Math.pow(1 + netMonthlyRate, roundedMonths) - 1;
}

/**
 * Weighted flat-tax net growth multiplier for a mixed portfolio
 * (remunerated account periodic + equity index deferred).
 */
export function calcMixedFlatMultiplier(savings: SavingsInput, months: number): number {
  const eqWeight = Math.min(100, Math.max(0, savings.equitySplitPercent ?? 40)) / 100;
  const savWeight = 1 - eqWeight;
  const eqRate = Number.isFinite(savings.equityRatePercent) ? Math.max(0, savings.equityRatePercent) : 7.0;
  const savMult = calcFlatSavingsMultiplier(
    savings.ratePercent,
    savings.rateBasis,
    savings.taxRatePercent,
    months,
    'periodic',
  );
  const eqMult = calcFlatSavingsMultiplier(
    eqRate,
    'tae',
    savings.taxRatePercent,
    months,
    'deferred',
  );
  return savWeight * savMult + eqWeight * eqMult;
}
