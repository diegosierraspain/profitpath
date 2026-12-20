export type CurrencyCode = 'EUR' | 'USD' | 'GBP';

export type ExperienceMode = 'quick' | 'expert';

export type AmortizationInputMode = 'quotas' | 'amount';

export type RateBasis = 'tae' | 'tin';

export type AlternativeType = 'idle' | 'savings' | 'msci_world' | 'sp500';

export type TaxTiming = 'periodic' | 'deferred';

export type MarketScenario = 'conservative' | 'historical' | 'optimistic';

export type ThemeMode = 'system' | 'dark' | 'light';

export interface MortgageInput {
  capital: number;
  tinPercent: number;
  remainingMonths: number;
  customMonthlyPayment: number | null;
  earlyRepaymentFeePercent: number;
}

export interface SavingsInput {
  alternativeType: AlternativeType;
  ratePercent: number;
  rateBasis: RateBasis;
  taxRatePercent: number;
  taxTiming: TaxTiming;
  marketScenario: MarketScenario;
  useProgressiveSpanishIrpf: boolean;
}

export interface TaxDeductionInput {
  enabled: boolean;
  maxAnnualBase: number;
  deductionRatePercent: number;
  alreadyPaidThisYear: number;
}

export interface LinkedProduct {
  id: string;
  name: string;
  enabled: boolean;
  bankAnnualCost: number;
  externalAnnualCost: number;
  tinPenaltyPercent: number;
}

export interface SimulatorConfig {
  experienceMode: ExperienceMode;
  currency: CurrencyCode;
  amortizationMode: AmortizationInputMode;
  numQuotas: number;
  extraAmount: number;
  mortgage: MortgageInput;
  savings: SavingsInput;
  taxDeduction: TaxDeductionInput;
  linkedProducts: LinkedProduct[];
}

export interface ScheduleRow {
  month: number;
  payment: number;
  interest: number;
  principal: number;
  balance: number;
}

export interface ScheduleResult {
  schedule: ScheduleRow[];
  monthlyPayment: number;
  totalInterest: number;
  error?: string;
}

export interface QuotaStep {
  originalMonth: number;
  capital: number;
  interest: number;
  cumulativeCapital: number;
  cumulativeInterest: number;
}

export interface ReduceTermByQuotasResult {
  capitalCost: number;
  interestSaved: number;
  newMonths: number;
  newBalance: number;
  perQuota: QuotaStep[];
}

export interface ReduceTermByAmountResult {
  capitalCost: number;
  newBalance: number;
  newMonths: number;
  monthsSaved: number;
  interestSaved: number;
  newTotalInterest: number;
  isFullPayoff: boolean;
}

export interface ReducePaymentByAmountResult {
  capitalCost: number;
  newBalance: number;
  newMonthlyPayment: number;
  monthlyRelief: number;
  interestSaved: number;
  newTotalInterest: number;
  isFullPayoff: boolean;
}

export interface SavingsResult {
  finalBalance: number;
  grossInterest: number;
  tax: number;
  netInterest: number;
  effectiveNetRatePercent: number;
}

export interface TaxDeductionBenefit {
  remainingBase: number;
  deductibleAmount: number;
  benefit: number;
}

export interface BreakevenSeries {
  quotas: number[];
  amortBenefits: number[];
  savingsBenefits: number[];
  diffs: number[];
  cumulativeCapitals: number[];
  cumulativeInterests: number[];
  deductionBenefits: number[];
}

export interface BreakevenResult {
  breakevenQuota: number;
  breakevenCost: number;
  bestQuota: number;
  maxAdvantage: number;
  bestCost: number;
  series: BreakevenSeries;
}

export interface LinkedProductAnalysis {
  id: string;
  name: string;
  enabled: boolean;
  bankAnnualCost: number;
  externalAnnualCost: number;
  tinPenaltyPercent: number;
  monthlyPenalty: number;
  annualPenalty: number;
  netAnnualSaving: number;
  remainingTermSaving: number;
}

export interface LinkedProductsSummary {
  items: LinkedProductAnalysis[];
  enabledCount: number;
  totalBankAnnual: number;
  totalExternalAnnual: number;
  totalTinPenaltyPercent: number;
  combinedMonthlyPenalty: number;
  combinedAnnualPenalty: number;
  combinedNetAnnualSaving: number;
  combinedRemainingTermSaving: number;
}

export interface PresetDefinition {
  id: string;
  label: string;
  description: string;
  config: SimulatorConfig;
}
