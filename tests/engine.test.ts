import { describe, expect, it } from 'vitest';
import {
  calcTaxDeductionBenefit,
  findBreakevenQuota,
  findClosestQuotasForAmount,
} from '../src/engine/breakeven';
import { analyzeLinkedProducts } from '../src/engine/insurance';
import {
  analyzeReducePaymentByAmount,
  analyzeReduceTermByAmount,
  analyzeReduceTermByQuotas,
  calcMonthlyPayment,
  generateSchedule,
  getEffectiveTinPercent,
} from '../src/engine/mortgage';
import {
  calcSavingsReturn,
  calcSpanishProgressiveIrpf,
  toMonthlySavingsRate,
} from '../src/engine/savings';
import { fmtMoney, fmtNumber } from '../src/ui/format';
import type { LinkedProduct, SavingsInput, TaxDeductionInput } from '../src/types';

const NO_DEDUCTION: TaxDeductionInput = {
  enabled: false,
  maxAnnualBase: 9_040,
  deductionRatePercent: 15,
  alreadyPaidThisYear: 0,
};

describe('Mortgage French amortization engine', () => {
  it('calculates exact monthly payment for standard and 0% TIN loans', () => {
    expect(calcMonthlyPayment(120_000, 0, 120)).toBeCloseTo(1_000, 6);
    const pmt = calcMonthlyPayment(150_000, 2.5, 240);
    expect(pmt).toBeCloseTo(794.8543, 3);
  });

  it('rejects negative amortization when custom monthly payment is too low', () => {
    const res = generateSchedule(150_000, 4.0, 240, 400);
    expect(res.error).toBeDefined();
    expect(res.schedule).toHaveLength(0);
  });

  it('satisfies exact French identity: amortizing first N quotas equals re-simulating remaining balance', () => {
    const principal = 150_000;
    const tin = 2.8;
    const months = 240;
    const base = generateSchedule(principal, tin, months);
    expect(base.error).toBeUndefined();

    const byQuotas = analyzeReduceTermByQuotas(base.schedule, 18);
    const byAmount = analyzeReduceTermByAmount(
      principal,
      tin,
      months,
      base.monthlyPayment,
      byQuotas.capitalCost,
    );

    expect(byAmount.newMonths).toBe(byQuotas.newMonths);
    expect(byAmount.interestSaved).toBeCloseTo(byQuotas.interestSaved, 1);
  });

  it('proves reducing term saves more interest than reducing payment when TIN > 0', () => {
    const principal = 180_000;
    const tin = 3.2;
    const months = 240;
    const base = generateSchedule(principal, tin, months);
    const extra = 20_000;

    const termRes = analyzeReduceTermByAmount(principal, tin, months, base.monthlyPayment, extra);
    const payRes = analyzeReducePaymentByAmount(principal, tin, months, base.monthlyPayment, extra);

    expect(termRes.monthsSaved).toBeGreaterThan(0);
    expect(payRes.monthlyRelief).toBeGreaterThan(0);
    expect(termRes.interestSaved).toBeGreaterThan(payRes.interestSaved);
    expect(payRes.newMonthlyPayment).toBeLessThan(base.monthlyPayment);
  });

  it('handles full payoff edge case when extra amount >= remaining capital', () => {
    const principal = 40_000;
    const tin = 2.5;
    const months = 60;
    const base = generateSchedule(principal, tin, months);

    const termRes = analyzeReduceTermByAmount(principal, tin, months, base.monthlyPayment, 50_000);
    const payRes = analyzeReducePaymentByAmount(principal, tin, months, base.monthlyPayment, 50_000);

    expect(termRes.isFullPayoff).toBe(true);
    expect(termRes.newBalance).toBe(0);
    expect(termRes.newMonths).toBe(0);
    expect(termRes.interestSaved).toBeCloseTo(base.totalInterest, 2);

    expect(payRes.isFullPayoff).toBe(true);
    expect(payRes.newMonthlyPayment).toBe(0);
  });
});

describe('Savings, index funds & tax deferral engine', () => {
  it('converts TAE accurately to monthly rate lower than TIN/12', () => {
    const taeMonthly = toMonthlySavingsRate(3.0, 'tae');
    const tinMonthly = toMonthlySavingsRate(3.0, 'tin');
    expect(Math.pow(1 + taeMonthly, 12) - 1).toBeCloseTo(0.03, 10);
    expect(taeMonthly).toBeLessThan(tinMonthly);
  });

  it('applies Spanish progressive IRPF brackets accurately', () => {
    expect(calcSpanishProgressiveIrpf(0)).toBe(0);
    expect(calcSpanishProgressiveIrpf(6_000)).toBeCloseTo(1_140, 2);
    expect(calcSpanishProgressiveIrpf(50_000)).toBeCloseTo(10_380, 2);
    expect(calcSpanishProgressiveIrpf(200_000)).toBeCloseTo(44_880, 2);
    expect(calcSpanishProgressiveIrpf(300_000)).toBeCloseTo(71_880, 2);
    expect(calcSpanishProgressiveIrpf(350_000)).toBeCloseTo(86_880, 2);
  });

  it('returns zero gain and zero tax for idle bank money', () => {
    const idle: SavingsInput = {
      alternativeType: 'idle',
      ratePercent: 5,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'periodic',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: false,
      equitySplitPercent: 40,
      equityIndex: 'msci_world',
      equityRatePercent: 7.0,
    };
    const res = calcSavingsReturn(10_000, idle, 120);
    expect(res.grossInterest).toBe(0);
    expect(res.tax).toBe(0);
    expect(res.netInterest).toBe(0);
    expect(res.finalBalance).toBe(10_000);
  });

  it('produces net interest matching flat tax withholding for periodic accounts', () => {
    const savings: SavingsInput = {
      alternativeType: 'savings',
      ratePercent: 3.0,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'periodic',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: false,
      equitySplitPercent: 40,
      equityIndex: 'msci_world',
      equityRatePercent: 7.0,
    };
    const res = calcSavingsReturn(10_000, savings, 12);
    expect(res.grossInterest).toBeGreaterThan(0);
    expect(res.tax).toBeCloseTo(res.grossInterest * 0.19, 2);
    expect(res.netInterest).toBeCloseTo(res.grossInterest - res.tax, 2);
  });

  it('shows deferred taxation (index funds) strictly beats periodic taxation over 20 years', () => {
    const periodic: SavingsInput = {
      alternativeType: 'savings',
      ratePercent: 7.0,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'periodic',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: false,
      equitySplitPercent: 40,
      equityIndex: 'msci_world',
      equityRatePercent: 7.0,
    };
    const deferred: SavingsInput = {
      ...periodic,
      alternativeType: 'msci_world',
      taxTiming: 'deferred',
    };
    const pRes = calcSavingsReturn(10_000, periodic, 240);
    const dRes = calcSavingsReturn(10_000, deferred, 240);
    expect(dRes.netInterest).toBeGreaterThan(pRes.netInterest);
    expect(dRes.tax).toBeCloseTo(dRes.grossInterest * 0.19, 2);
  });

  it('applies progressive IRPF brackets once on total gain for deferred redemption', () => {
    const deferredProg: SavingsInput = {
      alternativeType: 'sp500',
      ratePercent: 8.5,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'deferred',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: true,
      equitySplitPercent: 40,
      equityIndex: 'sp500',
      equityRatePercent: 8.5,
    };
    const res = calcSavingsReturn(20_000, deferredProg, 240);
    expect(res.grossInterest).toBeGreaterThan(6_000);
    expect(res.tax).toBeCloseTo(calcSpanishProgressiveIrpf(res.grossInterest), 4);
  });

  it('computes mixed split allocation (remunerada periodic + equity deferred) accurately', () => {
    const mixed: SavingsInput = {
      alternativeType: 'mixed',
      ratePercent: 2.5,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'periodic',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: false,
      equitySplitPercent: 40,
      equityIndex: 'msci_world',
      equityRatePercent: 7.0,
    };
    const res = calcSavingsReturn(20_000, mixed, 180);
    expect(res.savingsSlice).toBeDefined();
    expect(res.equitySlice).toBeDefined();
    expect(res.savingsSlice!.capital).toBeCloseTo(12_000, 4);
    expect(res.equitySlice!.capital).toBeCloseTo(8_000, 4);
    expect(res.netInterest).toBeCloseTo(
      res.savingsSlice!.netInterest + res.equitySlice!.netInterest,
      4,
    );
    expect(res.tax).toBeCloseTo(res.savingsSlice!.tax + res.equitySlice!.tax, 4);

    const pureSav = calcSavingsReturn(10_000, { ...mixed, equitySplitPercent: 0 }, 120);
    const directSav = calcSavingsReturn(10_000, { ...mixed, alternativeType: 'savings' }, 120);
    expect(pureSav.netInterest).toBeCloseTo(directSav.netInterest, 4);

    const pureEq = calcSavingsReturn(10_000, { ...mixed, equitySplitPercent: 100 }, 120);
    const directEq = calcSavingsReturn(
      10_000,
      { ...mixed, alternativeType: 'msci_world', ratePercent: 7.0, taxTiming: 'deferred' },
      120,
    );
    expect(pureEq.netInterest).toBeCloseTo(directEq.netInterest, 4);
  });

  it('computes fixed vs variable effective TIN (Euríbor + spread)', () => {
    expect(
      getEffectiveTinPercent({
        mortgageType: 'fixed',
        tinPercent: 2.5,
        euriborPercent: 3.1,
        spreadPercent: 0.9,
      }),
    ).toBeCloseTo(2.5, 4);
    expect(
      getEffectiveTinPercent({
        mortgageType: 'variable',
        tinPercent: 2.5,
        euriborPercent: 2.4,
        spreadPercent: 0.85,
      }),
    ).toBeCloseTo(3.25, 4);
  });
});

describe('Breakeven engine (O(N) consistency)', () => {
  it('matches tax deduction and deferred tax timing consistently', () => {
    const base = generateSchedule(150_000, 2.0, 240);
    const savings: SavingsInput = {
      alternativeType: 'savings',
      ratePercent: 3.0,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'periodic',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: false,
      equitySplitPercent: 40,
      equityIndex: 'msci_world',
      equityRatePercent: 7.0,
    };

    const withoutDed = findBreakevenQuota(base.schedule, savings, 0, NO_DEDUCTION);
    const withDedConfig: TaxDeductionInput = {
      enabled: true,
      maxAnnualBase: 9_040,
      deductionRatePercent: 15,
      alreadyPaidThisYear: 4_000,
    };
    const withDed = findBreakevenQuota(base.schedule, savings, 0, withDedConfig);

    expect(withDed.breakevenQuota).toBeGreaterThanOrEqual(withoutDed.breakevenQuota);
    const firstCap = withDed.series.cumulativeCapitals[0]!;
    const expectedDed = calcTaxDeductionBenefit(firstCap, withDedConfig).benefit;
    expect(withDed.series.deductionBenefits[0]).toBeCloseTo(expectedDed, 6);
    expect(withDed.series.amortBenefits[0]).toBeCloseTo(
      withoutDed.series.amortBenefits[0]! + expectedDed,
      6,
    );

    const deferredSavings: SavingsInput = { ...savings, alternativeType: 'msci_world', taxTiming: 'deferred' };
    const bkDeferred = findBreakevenQuota(base.schedule, deferredSavings, 0, NO_DEDUCTION);
    const directDeferred = calcSavingsReturn(firstCap, deferredSavings, base.schedule.length).netInterest;
    expect(bkDeferred.series.savingsBenefits[0]).toBeCloseTo(directDeferred, 4);
  });

  it('separates bestQuota (optimal advantage) from breakevenQuota (last profitable) and syncs amount to quotas', () => {
    const base = generateSchedule(180_000, 3.2, 264);
    const savings: SavingsInput = {
      alternativeType: 'savings',
      ratePercent: 2.5,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'periodic',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: false,
      equitySplitPercent: 40,
      equityIndex: 'msci_world',
      equityRatePercent: 7.0,
    };
    const bk = findBreakevenQuota(base.schedule, savings, 0, NO_DEDUCTION);
    expect(bk.bestQuota).toBeGreaterThan(0);
    expect(bk.breakevenQuota).toBeGreaterThan(bk.bestQuota);
    expect(bk.bestCost).toBeCloseTo(bk.series.cumulativeCapitals[bk.bestQuota - 1]!, 4);
    expect(bk.breakevenCost).toBeCloseTo(bk.series.cumulativeCapitals[bk.breakevenQuota - 1]!, 4);
    expect(bk.maxAdvantage).toBeCloseTo(bk.series.diffs[bk.bestQuota - 1]!, 4);

    const closest = findClosestQuotasForAmount(base.schedule, 15_000);
    expect(closest).toBeGreaterThan(12);
    const approxCapital = bk.series.cumulativeCapitals[closest - 1]!;
    expect(Math.abs(approxCapital - 15_000)).toBeLessThan(600);
  });

  it('matches mixed breakeven series with direct calcSavingsReturn (flat and progressive)', () => {
    const base = generateSchedule(140_000, 2.4, 216);
    const mixedFlat: SavingsInput = {
      alternativeType: 'mixed',
      ratePercent: 2.5,
      rateBasis: 'tae',
      taxRatePercent: 19,
      taxTiming: 'periodic',
      marketScenario: 'historical',
      useProgressiveSpanishIrpf: false,
      equitySplitPercent: 40,
      equityIndex: 'msci_world',
      equityRatePercent: 7.0,
    };
    const bkFlat = findBreakevenQuota(base.schedule, mixedFlat, 0, NO_DEDUCTION);
    const firstCap = bkFlat.series.cumulativeCapitals[0]!;
    const directFlat = calcSavingsReturn(firstCap, mixedFlat, base.schedule.length).netInterest;
    expect(bkFlat.series.savingsBenefits[0]).toBeCloseTo(directFlat, 4);

    const mixedProg: SavingsInput = { ...mixedFlat, useProgressiveSpanishIrpf: true };
    const bkProg = findBreakevenQuota(base.schedule, mixedProg, 0, NO_DEDUCTION);
    const directProg = calcSavingsReturn(firstCap, mixedProg, base.schedule.length).netInterest;
    expect(bkProg.series.savingsBenefits[0]).toBeCloseTo(directProg, 4);
  });
});

describe('Linked products optimizer', () => {
  it('computes individual and compound combined TIN penalties correctly', () => {
    const products: LinkedProduct[] = [
      {
        id: 'p1',
        name: 'Seguro A',
        enabled: true,
        bankAnnualCost: 300,
        externalAnnualCost: 120,
        tinPenaltyPercent: 0.25,
      },
      {
        id: 'p2',
        name: 'Seguro B',
        enabled: true,
        bankAnnualCost: 350,
        externalAnnualCost: 180,
        tinPenaltyPercent: 0.25,
      },
      {
        id: 'p3',
        name: 'Inactivo',
        enabled: false,
        bankAnnualCost: 100,
        externalAnnualCost: 50,
        tinPenaltyPercent: 0.5,
      },
    ];

    const summary = analyzeLinkedProducts(150_000, 2.0, 240, products);
    expect(summary.enabledCount).toBe(2);
    expect(summary.totalTinPenaltyPercent).toBeCloseTo(0.5, 6);

    const p1 = summary.items[0]!;
    const p2 = summary.items[1]!;
    expect(summary.combinedMonthlyPenalty).toBeGreaterThanOrEqual(
      p1.monthlyPenalty + p2.monthlyPenalty - 0.01,
    );
    expect(summary.combinedNetAnnualSaving).toBeCloseTo(
      300 + 350 - (120 + 180 + summary.combinedAnnualPenalty),
      4,
    );
  });
});

describe('Number formatting consistency', () => {
  it('always displays thousands grouping dots for 4-digit numbers in es-ES', () => {
    expect(fmtNumber(8000, 0)).toBe('8.000');
    expect(fmtMoney(1862.86, 'EUR')).toContain('1.862,86');
  });
});
