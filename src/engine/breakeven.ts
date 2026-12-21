import type {
  BreakevenResult,
  SavingsInput,
  ScheduleRow,
  TaxDeductionBenefit,
  TaxDeductionInput,
} from '../types';
import { calcFlatSavingsMultiplier, calcMixedFlatMultiplier, calcSavingsReturn } from './savings';

/**
 * Calculate the optional annual tax deduction benefit (e.g. Spanish pre-2013 primary residence).
 */
export function calcTaxDeductionBenefit(
  amortizedCapital: number,
  taxDeduction: TaxDeductionInput,
): TaxDeductionBenefit {
  if (!taxDeduction.enabled || amortizedCapital <= 0) {
    return {
      remainingBase: 0,
      deductibleAmount: 0,
      benefit: 0,
    };
  }

  const remainingBase = Math.max(0, taxDeduction.maxAnnualBase - taxDeduction.alreadyPaidThisYear);
  const deductibleAmount = Math.min(amortizedCapital, remainingBase);
  const benefit = deductibleAmount * (Math.max(0, taxDeduction.deductionRatePercent) / 100);

  return {
    remainingBase,
    deductibleAmount,
    benefit,
  };
}

/**
 * Compute the full breakeven analysis and chart series in a single O(N) pass.
 * Includes early repayment fees, optional tax deduction, and periodic vs deferred taxation.
 */
export function findBreakevenQuota(
  schedule: ScheduleRow[],
  savings: SavingsInput,
  feeRatePercent: number,
  taxDeduction: TaxDeductionInput,
): BreakevenResult {
  const totalMonths = schedule.length;
  const quotas: number[] = [];
  const amortBenefits: number[] = [];
  const savingsBenefits: number[] = [];
  const diffs: number[] = [];
  const cumulativeCapitals: number[] = [];
  const cumulativeInterests: number[] = [];
  const deductionBenefits: number[] = [];

  if (totalMonths <= 1) {
    return {
      breakevenQuota: 0,
      breakevenCost: 0,
      bestQuota: 0,
      maxAdvantage: 0,
      bestCost: 0,
      series: {
        quotas,
        amortBenefits,
        savingsBenefits,
        diffs,
        cumulativeCapitals,
        cumulativeInterests,
        deductionBenefits,
      },
    };
  }

  const feeRatio = Math.max(0, feeRatePercent) / 100;
  const isIdle =
    savings.alternativeType === 'idle' ||
    (savings.alternativeType !== 'mixed' && savings.ratePercent <= 0);
  const flatMultiplier = isIdle
    ? 0
    : savings.useProgressiveSpanishIrpf
      ? null
      : savings.alternativeType === 'mixed'
        ? calcMixedFlatMultiplier(savings, totalMonths)
        : calcFlatSavingsMultiplier(
            savings.ratePercent,
            savings.rateBasis,
            savings.taxRatePercent,
            totalMonths,
            savings.taxTiming,
          );

  let cumCapital = 0;
  let cumInterest = 0;
  let breakevenQuota = 0;
  let breakevenCost = 0;
  let bestQuota = 0;
  let maxAdvantage = 0;
  let bestCost = 0;

  const limit = totalMonths - 1;

  for (let i = 0; i < limit; i++) {
    const row = schedule[i]!;
    const n = i + 1;
    cumCapital += row.principal;
    cumInterest += row.interest;

    const fee = cumCapital * feeRatio;
    const taxDed = calcTaxDeductionBenefit(cumCapital, taxDeduction).benefit;
    const amortBenefit = cumInterest - fee + taxDed;

    const savingsNet =
      flatMultiplier !== null
        ? cumCapital * flatMultiplier
        : calcSavingsReturn(cumCapital, savings, totalMonths).netInterest;

    const diff = amortBenefit - savingsNet;

    quotas.push(n);
    amortBenefits.push(amortBenefit);
    savingsBenefits.push(savingsNet);
    diffs.push(diff);
    cumulativeCapitals.push(cumCapital);
    cumulativeInterests.push(cumInterest);
    deductionBenefits.push(taxDed);

    if (diff > 0) {
      breakevenQuota = n;
      breakevenCost = cumCapital;
      if (diff > maxAdvantage) {
        maxAdvantage = diff;
        bestCost = cumCapital;
        bestQuota = n;
      }
    }
  }

  return {
    breakevenQuota,
    breakevenCost,
    bestQuota,
    maxAdvantage,
    bestCost,
    series: {
      quotas,
      amortBenefits,
      savingsBenefits,
      diffs,
      cumulativeCapitals,
      cumulativeInterests,
      deductionBenefits,
    },
  };
}

/**
 * Returns the quota count (1..schedule.length-1) whose cumulative amortized principal
 * is closest to the specified lump-sum amount. Used to keep "amount" and "quotas" modes synced.
 */
export function findClosestQuotasForAmount(schedule: ScheduleRow[], amount: number): number {
  const limit = Math.max(0, schedule.length - 1);
  if (limit === 0) return 1;
  if (!Number.isFinite(amount) || amount <= 0) return 1;

  let cumCapital = 0;
  let bestN = 1;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (let i = 0; i < limit; i++) {
    cumCapital += schedule[i]!.principal;
    const diff = Math.abs(cumCapital - amount);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestN = i + 1;
    }
    if (cumCapital >= amount && diff > bestDiff) {
      break;
    }
  }

  return bestN;
}
