import type { LinkedProduct, PresetDefinition, SimulatorConfig } from '../types';

export function createDefaultLinkedProducts(): LinkedProduct[] {
  return [
    {
      id: 'prod-life',
      name: 'Seguro de Vida',
      enabled: true,
      bankAnnualCost: 300,
      externalAnnualCost: 120,
      tinPenaltyPercent: 0.25,
    },
    {
      id: 'prod-home',
      name: 'Seguro de Hogar',
      enabled: true,
      bankAnnualCost: 350,
      externalAnnualCost: 180,
      tinPenaltyPercent: 0.25,
    },
  ];
}

export const PRESETS: ReadonlyArray<PresetDefinition> = [
  {
    id: 'standard',
    label: 'Hipoteca Estándar',
    description: '150.000 €, 2,50% TIN, 20 años vs. cuenta al 2,50% TAE',
    config: {
      experienceMode: 'quick',
      currency: 'EUR',
      amortizationMode: 'amount',
      numQuotas: 12,
      extraAmount: 10_000,
      mortgage: {
        capital: 150_000,
        tinPercent: 2.5,
        remainingMonths: 240,
        customMonthlyPayment: null,
        earlyRepaymentFeePercent: 0,
      },
      savings: {
        alternativeType: 'savings',
        ratePercent: 2.5,
        rateBasis: 'tae',
        taxRatePercent: 19,
        taxTiming: 'periodic',
        marketScenario: 'historical',
        useProgressiveSpanishIrpf: false,
      },
      taxDeduction: {
        enabled: false,
        maxAnnualBase: 9_040,
        deductionRatePercent: 15,
        alreadyPaidThisYear: 0,
      },
      linkedProducts: createDefaultLinkedProducts(),
    },
  },
  {
    id: 'highRate',
    label: 'Hipoteca Tipo Alto',
    description: '200.000 €, 3,60% TIN, 25 años vs. cuenta al 2,00% TAE',
    config: {
      experienceMode: 'quick',
      currency: 'EUR',
      amortizationMode: 'amount',
      numQuotas: 12,
      extraAmount: 15_000,
      mortgage: {
        capital: 200_000,
        tinPercent: 3.6,
        remainingMonths: 300,
        customMonthlyPayment: null,
        earlyRepaymentFeePercent: 0.15,
      },
      savings: {
        alternativeType: 'savings',
        ratePercent: 2.0,
        rateBasis: 'tae',
        taxRatePercent: 19,
        taxTiming: 'periodic',
        marketScenario: 'historical',
        useProgressiveSpanishIrpf: false,
      },
      taxDeduction: {
        enabled: false,
        maxAnnualBase: 9_040,
        deductionRatePercent: 15,
        alreadyPaidThisYear: 0,
      },
      linkedProducts: [
        {
          id: 'prod-life',
          name: 'Seguro de Vida',
          enabled: true,
          bankAnnualCost: 420,
          externalAnnualCost: 150,
          tinPenaltyPercent: 0.25,
        },
        {
          id: 'prod-home',
          name: 'Seguro de Hogar',
          enabled: true,
          bankAnnualCost: 390,
          externalAnnualCost: 210,
          tinPenaltyPercent: 0.15,
        },
      ],
    },
  },
  {
    id: 'lateStage',
    label: 'Tramo Final vs. Indexado',
    description: '55.000 €, 1,90% TIN, 7 años vs. MSCI World (~7,0% hist.)',
    config: {
      experienceMode: 'quick',
      currency: 'EUR',
      amortizationMode: 'amount',
      numQuotas: 12,
      extraAmount: 10_000,
      mortgage: {
        capital: 55_000,
        tinPercent: 1.9,
        remainingMonths: 84,
        customMonthlyPayment: null,
        earlyRepaymentFeePercent: 0,
      },
      savings: {
        alternativeType: 'msci_world',
        ratePercent: 7.0,
        rateBasis: 'tae',
        taxRatePercent: 19,
        taxTiming: 'deferred',
        marketScenario: 'historical',
        useProgressiveSpanishIrpf: false,
      },
      taxDeduction: {
        enabled: false,
        maxAnnualBase: 9_040,
        deductionRatePercent: 15,
        alreadyPaidThisYear: 0,
      },
      linkedProducts: createDefaultLinkedProducts(),
    },
  },
];

export function cloneConfig(config: SimulatorConfig): SimulatorConfig {
  return {
    experienceMode: config.experienceMode,
    currency: config.currency,
    amortizationMode: config.amortizationMode,
    numQuotas: config.numQuotas,
    extraAmount: config.extraAmount,
    mortgage: { ...config.mortgage },
    savings: { ...config.savings },
    taxDeduction: { ...config.taxDeduction },
    linkedProducts: config.linkedProducts.map((p) => ({ ...p })),
  };
}

export function getDefaultConfig(): SimulatorConfig {
  return cloneConfig(PRESETS[0]!.config);
}
