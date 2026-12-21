import type {
  MortgageInput,
  ReducePaymentByAmountResult,
  ReduceTermByAmountResult,
  ReduceTermByQuotasResult,
  ScheduleResult,
  ScheduleRow,
} from '../types';

const EPSILON = 0.01;

/**
 * Return the active annual TIN percentage taking fixed vs. variable
 * (Euríbor + differential) mortgage mode into account.
 */
export function getEffectiveTinPercent(
  mortgage: Pick<MortgageInput, 'mortgageType' | 'tinPercent' | 'euriborPercent' | 'spreadPercent'>,
): number {
  const raw =
    mortgage.mortgageType === 'variable'
      ? mortgage.euriborPercent + mortgage.spreadPercent
      : mortgage.tinPercent;
  if (!Number.isFinite(raw)) return 0;
  return Math.min(30, Math.max(0, Math.round(raw * 1000) / 1000));
}

/**
 * Calculate the constant monthly payment under the French amortization system.
 */
export function calcMonthlyPayment(
  principal: number,
  annualTinPercent: number,
  months: number,
): number {
  if (!Number.isFinite(principal) || principal <= 0) {
    throw new RangeError('El capital debe ser un número positivo.');
  }
  if (!Number.isFinite(months) || months <= 0) {
    throw new RangeError('El plazo en meses debe ser un número positivo.');
  }
  if (!Number.isFinite(annualTinPercent) || annualTinPercent < 0) {
    throw new RangeError('El TIN anual no puede ser negativo.');
  }

  const r = annualTinPercent / 100 / 12;
  if (r === 0) {
    return principal / months;
  }

  const factor = Math.pow(1 + r, months);
  return (principal * (r * factor)) / (factor - 1);
}

/**
 * Validate that a custom monthly payment covers at least the first month's interest
 * so the loan does not enter negative amortization.
 */
export function validateMortgagePayment(
  principal: number,
  annualTinPercent: number,
  monthlyPayment: number,
): { valid: boolean; minPayment: number; message?: string } {
  const firstMonthInterest = principal * (annualTinPercent / 100 / 12);
  const minPayment = firstMonthInterest + EPSILON;

  if (!Number.isFinite(monthlyPayment) || monthlyPayment <= minPayment) {
    return {
      valid: false,
      minPayment,
      message: `La cuota mensual debe superar los intereses del primer mes (${minPayment.toFixed(2)}).`,
    };
  }

  return { valid: true, minPayment };
}

/**
 * Generate the full French amortization schedule.
 */
export function generateSchedule(
  principal: number,
  annualTinPercent: number,
  months: number,
  customPayment?: number | null,
): ScheduleResult {
  if (!Number.isFinite(principal) || principal <= 0) {
    return {
      schedule: [],
      monthlyPayment: 0,
      totalInterest: 0,
      error: 'Introduce un capital pendiente mayor que 0.',
    };
  }
  if (!Number.isFinite(months) || months < 1) {
    return {
      schedule: [],
      monthlyPayment: 0,
      totalInterest: 0,
      error: 'Introduce un plazo restante de al menos 1 mes.',
    };
  }
  if (!Number.isFinite(annualTinPercent) || annualTinPercent < 0) {
    return {
      schedule: [],
      monthlyPayment: 0,
      totalInterest: 0,
      error: 'El TIN anual debe ser mayor o igual que 0.',
    };
  }

  const calculatedPayment = calcMonthlyPayment(principal, annualTinPercent, months);
  const monthlyPayment =
    customPayment !== null && customPayment !== undefined && customPayment > 0
      ? customPayment
      : calculatedPayment;

  const paymentCheck = validateMortgagePayment(principal, annualTinPercent, monthlyPayment);
  if (!paymentCheck.valid) {
    return {
      schedule: [],
      monthlyPayment,
      totalInterest: 0,
      error: paymentCheck.message,
    };
  }

  const r = annualTinPercent / 100 / 12;
  const schedule: ScheduleRow[] = [];
  let balance = principal;
  let totalInterest = 0;

  // Hard cap safeguards against unexpected floating-point edge cases on custom low payments.
  const hardLimit = Math.min(1200, Math.max(months, 1) * 2 + 120);

  for (let i = 1; i <= hardLimit && balance > EPSILON; i++) {
    const interest = balance * r;
    let principalPaid = monthlyPayment - interest;

    if (principalPaid <= 0) {
      return {
        schedule: [],
        monthlyPayment,
        totalInterest: 0,
        error: 'La cuota no cubre los intereses mensuales.',
      };
    }

    if (principalPaid >= balance) {
      principalPaid = balance;
    }

    balance -= principalPaid;
    if (balance < EPSILON) balance = 0;
    totalInterest += interest;

    schedule.push({
      month: i,
      payment: principalPaid + interest,
      interest,
      principal: principalPaid,
      balance,
    });
  }

  return {
    schedule,
    monthlyPayment,
    totalInterest,
  };
}

/**
 * Exact French-system identity for term-reduction amortization by number of quotas:
 * Paying today the principal sum of the FIRST `N` scheduled installments shortens the
 * remaining term by exactly `N` months (keeping the constant monthly payment unchanged)
 * and saves the interest portions of those first `N` installments.
 */
export function analyzeReduceTermByQuotas(
  schedule: ScheduleRow[],
  numQuotas: number,
): ReduceTermByQuotasResult {
  const totalMonths = schedule.length;
  if (totalMonths === 0 || numQuotas <= 0) {
    const initialBalance =
      totalMonths > 0 ? schedule[0]!.balance + schedule[0]!.principal : 0;
    return {
      capitalCost: 0,
      interestSaved: 0,
      newMonths: totalMonths,
      newBalance: initialBalance,
      perQuota: [],
    };
  }

  const clampedQuotas = Math.min(Math.floor(numQuotas), totalMonths);
  const initialBalance = schedule[0]!.balance + schedule[0]!.principal;

  let capitalCost = 0;
  let interestSaved = 0;
  const perQuota = [];

  for (let i = 0; i < clampedQuotas; i++) {
    const q = schedule[i]!;
    capitalCost += q.principal;
    interestSaved += q.interest;
    perQuota.push({
      originalMonth: q.month,
      capital: q.principal,
      interest: q.interest,
      cumulativeCapital: capitalCost,
      cumulativeInterest: interestSaved,
    });
  }

  const newBalance = Math.max(0, initialBalance - capitalCost);
  const newMonths = Math.max(0, totalMonths - clampedQuotas);

  return {
    capitalCost,
    interestSaved,
    newMonths,
    newBalance,
    perQuota,
  };
}

/**
 * Simulate amortizing a fixed `extraAmount` while keeping the monthly payment constant
 * (reduces remaining term).
 */
export function analyzeReduceTermByAmount(
  principal: number,
  annualTinPercent: number,
  months: number,
  monthlyPayment: number,
  extraAmount: number,
): ReduceTermByAmountResult {
  const baseSchedule = generateSchedule(principal, annualTinPercent, months, monthlyPayment);
  const safeExtra = Math.max(0, Math.min(extraAmount, principal));
  const newBalance = Math.max(0, principal - safeExtra);

  if (newBalance <= EPSILON) {
    return {
      capitalCost: principal,
      newBalance: 0,
      newMonths: 0,
      monthsSaved: baseSchedule.schedule.length,
      interestSaved: baseSchedule.totalInterest,
      newTotalInterest: 0,
      isFullPayoff: true,
    };
  }

  if (safeExtra === 0) {
    return {
      capitalCost: 0,
      newBalance: principal,
      newMonths: baseSchedule.schedule.length,
      monthsSaved: 0,
      interestSaved: 0,
      newTotalInterest: baseSchedule.totalInterest,
      isFullPayoff: false,
    };
  }

  const newSchedule = generateSchedule(
    newBalance,
    annualTinPercent,
    baseSchedule.schedule.length,
    baseSchedule.monthlyPayment,
  );

  const newMonths = newSchedule.schedule.length;
  const monthsSaved = Math.max(0, baseSchedule.schedule.length - newMonths);
  const interestSaved = Math.max(0, baseSchedule.totalInterest - newSchedule.totalInterest);

  return {
    capitalCost: safeExtra,
    newBalance,
    newMonths,
    monthsSaved,
    interestSaved,
    newTotalInterest: newSchedule.totalInterest,
    isFullPayoff: false,
  };
}

/**
 * Simulate amortizing a fixed `extraAmount` while keeping the remaining term constant
 * (reduces monthly payment).
 */
export function analyzeReducePaymentByAmount(
  principal: number,
  annualTinPercent: number,
  months: number,
  monthlyPayment: number,
  extraAmount: number,
): ReducePaymentByAmountResult {
  const baseSchedule = generateSchedule(principal, annualTinPercent, months, monthlyPayment);
  const termMonths = baseSchedule.schedule.length || months;
  const safeExtra = Math.max(0, Math.min(extraAmount, principal));
  const newBalance = Math.max(0, principal - safeExtra);

  if (newBalance <= EPSILON) {
    return {
      capitalCost: principal,
      newBalance: 0,
      newMonthlyPayment: 0,
      monthlyRelief: baseSchedule.monthlyPayment,
      interestSaved: baseSchedule.totalInterest,
      newTotalInterest: 0,
      isFullPayoff: true,
    };
  }

  if (safeExtra === 0) {
    return {
      capitalCost: 0,
      newBalance: principal,
      newMonthlyPayment: baseSchedule.monthlyPayment,
      monthlyRelief: 0,
      interestSaved: 0,
      newTotalInterest: baseSchedule.totalInterest,
      isFullPayoff: false,
    };
  }

  const newMonthlyPayment = calcMonthlyPayment(newBalance, annualTinPercent, termMonths);
  const newSchedule = generateSchedule(
    newBalance,
    annualTinPercent,
    termMonths,
    newMonthlyPayment,
  );

  const monthlyRelief = Math.max(0, baseSchedule.monthlyPayment - newMonthlyPayment);
  const interestSaved = Math.max(0, baseSchedule.totalInterest - newSchedule.totalInterest);

  return {
    capitalCost: safeExtra,
    newBalance,
    newMonthlyPayment,
    monthlyRelief,
    interestSaved,
    newTotalInterest: newSchedule.totalInterest,
    isFullPayoff: false,
  };
}
