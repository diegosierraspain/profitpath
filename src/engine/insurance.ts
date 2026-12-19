import type {
  LinkedProduct,
  LinkedProductAnalysis,
  LinkedProductsSummary,
} from '../types';
import { calcMonthlyPayment } from './mortgage';

/**
 * Compare bank-linked products (e.g. life/home insurance, alarm, cards) against
 * external quotes, accounting for both individual TIN penalties and the exact
 * compound penalty when canceling ALL enabled products simultaneously.
 */
export function analyzeLinkedProducts(
  principal: number,
  currentTinPercent: number,
  remainingMonths: number,
  products: LinkedProduct[],
): LinkedProductsSummary {
  if (principal <= 0 || remainingMonths <= 0) {
    return {
      items: [],
      enabledCount: 0,
      totalBankAnnual: 0,
      totalExternalAnnual: 0,
      totalTinPenaltyPercent: 0,
      combinedMonthlyPenalty: 0,
      combinedAnnualPenalty: 0,
      combinedNetAnnualSaving: 0,
      combinedRemainingTermSaving: 0,
    };
  }

  const basePayment = calcMonthlyPayment(principal, currentTinPercent, remainingMonths);
  const remainingYears = remainingMonths / 12;

  let enabledCount = 0;
  let totalBankAnnual = 0;
  let totalExternalAnnual = 0;
  let totalTinPenaltyPercent = 0;

  const items: LinkedProductAnalysis[] = products.map((product) => {
    const safeBank = Math.max(0, product.bankAnnualCost);
    const safeExt = Math.max(0, product.externalAnnualCost);
    const safePenaltyPct = Math.max(0, product.tinPenaltyPercent);

    const penalizedPayment = calcMonthlyPayment(
      principal,
      currentTinPercent + safePenaltyPct,
      remainingMonths,
    );
    const monthlyPenalty = Math.max(0, penalizedPayment - basePayment);
    const annualPenalty = monthlyPenalty * 12;
    const netAnnualSaving = safeBank - (safeExt + annualPenalty);
    const remainingTermSaving = netAnnualSaving * remainingYears;

    if (product.enabled) {
      enabledCount += 1;
      totalBankAnnual += safeBank;
      totalExternalAnnual += safeExt;
      totalTinPenaltyPercent += safePenaltyPct;
    }

    return {
      id: product.id,
      name: product.name,
      enabled: product.enabled,
      bankAnnualCost: safeBank,
      externalAnnualCost: safeExt,
      tinPenaltyPercent: safePenaltyPct,
      monthlyPenalty,
      annualPenalty,
      netAnnualSaving,
      remainingTermSaving,
    };
  });

  const combinedPenalizedPayment = calcMonthlyPayment(
    principal,
    currentTinPercent + totalTinPenaltyPercent,
    remainingMonths,
  );
  const combinedMonthlyPenalty = Math.max(0, combinedPenalizedPayment - basePayment);
  const combinedAnnualPenalty = combinedMonthlyPenalty * 12;
  const combinedNetAnnualSaving =
    enabledCount > 0
      ? totalBankAnnual - (totalExternalAnnual + combinedAnnualPenalty)
      : 0;
  const combinedRemainingTermSaving = combinedNetAnnualSaving * remainingYears;

  return {
    items,
    enabledCount,
    totalBankAnnual,
    totalExternalAnnual,
    totalTinPenaltyPercent,
    combinedMonthlyPenalty,
    combinedAnnualPenalty,
    combinedNetAnnualSaving,
    combinedRemainingTermSaving,
  };
}
