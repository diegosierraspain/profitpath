import { describe, expect, it } from 'vitest';
import { calcTaxDeductionBenefit, findBreakevenQuota } from '../src/engine/breakeven';
import { analyzeLinkedProducts } from '../src/engine/insurance';
import {
  analyzeReducePaymentByAmount,
  analyzeReduceTermByAmount,
  analyzeReduceTermByQuotas,
  calcMonthlyPayment,
  generateSchedule,
} from '../src/engine/mortgage';
import {
  calcSavingsReturn,
  calcSpanishProgressiveIrpf,
  toMonthlySavingsRate,
} from '../src/engine/savings';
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
    // Standard textbook French formula: 150,000 at 2.5% TIN over 240 months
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

describe('Savings & tax engine', () => {
  it('converts TAE accurately to monthly rate lower than TIN/12', () => {
    const taeMonthly = toMonthlySavingsRate(3.0, 'tae');
    const tinMonthly = toMonthlySavingsRate(3.0, 'tin');
    expect(Math.pow(1 + taeMonthly, 12) - 1).toBeCloseTo(0.03, 10);
    expect(taeMonthly).toBeLessThan(tinMonthly);
  });

  it('applies Spanish progressive IRPF brackets accurately', () => {
    expect(calcSpanishProgressiveIrpf(0)).toBe(0);
    expect(calcSpanishProgressiveIrpf(6_000)).toBeCloseTo(1_140, 2);
    // 6,000 * 0.19 + 44,000 * 0.21 = 1,140 + 9,240 = 10,380
    expect(calcSpanishProgressiveIrpf(50_000)).toBeCloseTo(10_380, 2);
    // + 150,000 * 0.23 = 34,500 => 44,880
    expect(calcSpanishProgressiveIrpf(200_000)).toBeCloseTo(44_880, 2);
    // + 100,000 * 0.27 = 27,000 => 71,880
    expect(calcSpanishProgressiveIrpf(300_000)).toBeCloseTo(71_880, 2);
    // + 50,000 * 0.30 = 15,000 => 86,880
    expect(calcSpanishProgressiveIrpf(350_000)).toBeCloseTo(86_880, 2);
  });

  it('produces net interest matching flat tax withholding', () => {
    const savings: SavingsInput = {
      ratePercent: 3.0,
      rateBasis: 'tae',
      taxRatePercent: 19,
      useProgressiveSpanishIrpf: false,
    };
    const res = calcSavingsReturn(10_000, savings, 12);
    expect(res.grossInterest).toBeGreaterThan(0);
    expect(res.tax).toBeCloseTo(res.grossInterest * 0.19, 2);
    expect(res.netInterest).toBeCloseTo(res.grossInterest - res.tax, 2);
  });
});

describe('Breakeven engine (O(N) consistency)', () => {
  it('matches tax deduction consistently across breakeven and individual helper', () => {
    const base = generateSchedule(150_000, 2.0, 240);
    const savings: SavingsInput = {
      ratePercent: 3.0,
      rateBasis: 'tae',
      taxRatePercent: 19,
      useProgressiveSpanishIrpf: false,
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
    // Compound +0.50% TIN penalty is slightly higher than 2 * individual +0.25% penalty
    expect(summary.combinedMonthlyPenalty).toBeGreaterThanOrEqual(
      p1.monthlyPenalty + p2.monthlyPenalty - 0.01,
    );
    expect(summary.combinedNetAnnualSaving).toBeCloseTo(
      300 + 350 - (120 + 180 + summary.combinedAnnualPenalty),
      4,
    );
  });
});
