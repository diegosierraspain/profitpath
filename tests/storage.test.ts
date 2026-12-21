import { describe, expect, it } from 'vitest';
import {
  MAX_IMPORT_BYTES,
  MAX_LINKED_PRODUCTS,
  parseConfigJson,
  sanitizeConfig,
  serializeConfigExport,
} from '../src/state/storage';
import { getDefaultConfig } from '../src/engine/presets';

describe('Storage sanitizer & JSON import security', () => {
  it('blocks prototype pollution keys cleanly', () => {
    const malicious =
      '{"__proto__":{"polluted":true},"constructor":{"prototype":{"evil":1}},"currency":"USD","mortgage":{"capital":200000,"tinPercent":3.1,"remainingMonths":180}}';
    const result = parseConfigJson(malicious);
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).evil).toBeUndefined();
    if (result.ok) {
      expect(result.config.currency).toBe('USD');
      expect(result.config.mortgage.capital).toBe(200_000);
    }
  });

  it('clamps out-of-range, NaN, and Infinity values safely', () => {
    const sanitized = sanitizeConfig({
      currency: 'INVALID',
      amortizationMode: 'bad',
      numQuotas: 99_999,
      extraAmount: -500,
      mortgage: {
        capital: 999_999_999_999,
        tinPercent: Number.POSITIVE_INFINITY,
        remainingMonths: 0,
        customMonthlyPayment: -10,
        earlyRepaymentFeePercent: 99,
      },
      savings: {
        ratePercent: Number.NaN,
        rateBasis: 'unknown',
        taxRatePercent: 80,
        useProgressiveSpanishIrpf: 'yes',
      },
      linkedProducts: Array.from({ length: 25 }, (_, i) => ({
        id: `p-${i}`,
        name: `Prod\u0000${i}`.repeat(20),
        enabled: true,
        bankAnnualCost: -20,
        externalAnnualCost: 999_999,
        tinPenaltyPercent: 99,
      })),
    });

    expect(sanitized.currency).toBe('EUR');
    expect(sanitized.mortgage.capital).toBe(50_000_000);
    expect(sanitized.mortgage.remainingMonths).toBe(1);
    expect(sanitized.mortgage.customMonthlyPayment).toBeNull();
    expect(sanitized.mortgage.earlyRepaymentFeePercent).toBe(10);
    expect(sanitized.savings.taxRatePercent).toBe(50);
    expect(sanitized.savings.useProgressiveSpanishIrpf).toBe(false);
    expect(sanitized.linkedProducts).toHaveLength(MAX_LINKED_PRODUCTS);
    expect(sanitized.linkedProducts[0]!.bankAnnualCost).toBe(0);
    expect(sanitized.linkedProducts[0]!.externalAnnualCost).toBe(50_000);
    expect(sanitized.linkedProducts[0]!.tinPenaltyPercent).toBe(10);
    expect(sanitized.linkedProducts[0]!.name.length).toBeLessThanOrEqual(60);
    expect(sanitized.linkedProducts[0]!.name).not.toContain('\u0000');
  });

  it('rejects oversized and malformed JSON payloads', () => {
    expect(parseConfigJson('').ok).toBe(false);
    expect(parseConfigJson('{bad json').ok).toBe(false);
    expect(parseConfigJson('[1,2,3]').ok).toBe(false);
    const huge = JSON.stringify({ pad: 'a'.repeat(MAX_IMPORT_BYTES + 10) });
    const hugeRes = parseConfigJson(huge);
    expect(hugeRes.ok).toBe(false);
  });

  it('validates new v2.2 mode, alternative, taxTiming and scenario fields', () => {
    const valid = sanitizeConfig({
      experienceMode: 'expert',
      savings: {
        alternativeType: 'sp500',
        taxTiming: 'deferred',
        marketScenario: 'optimistic',
        ratePercent: 10.5,
      },
    });
    expect(valid.experienceMode).toBe('expert');
    expect(valid.savings.alternativeType).toBe('sp500');
    expect(valid.savings.taxTiming).toBe('deferred');
    expect(valid.savings.marketScenario).toBe('optimistic');

    const invalid = sanitizeConfig({
      experienceMode: 'hacker',
      savings: {
        alternativeType: 'crypto_scam',
        taxTiming: 'never',
        marketScenario: 'moon',
      },
    });
    expect(invalid.experienceMode).toBe('quick');
    expect(invalid.savings.alternativeType).toBe('savings');
    expect(invalid.savings.taxTiming).toBe('periodic');
    expect(invalid.savings.marketScenario).toBe('historical');
  });

  it('validates v3.0 fixed/variable, mixed split and hasLinkedProducts fields', () => {
    const v3 = sanitizeConfig({
      hasLinkedProducts: true,
      mortgage: {
        mortgageType: 'variable',
        euriborPercent: 2.35,
        spreadPercent: 0.9,
        tinPercent: 1.0,
      },
      savings: {
        alternativeType: 'mixed',
        equitySplitPercent: 35,
        equityIndex: 'sp500',
        equityRatePercent: 8.5,
      },
    });
    expect(v3.hasLinkedProducts).toBe(true);
    expect(v3.mortgage.mortgageType).toBe('variable');
    expect(v3.mortgage.tinPercent).toBeCloseTo(3.25, 4);
    expect(v3.savings.alternativeType).toBe('mixed');
    expect(v3.savings.equitySplitPercent).toBe(35);
    expect(v3.savings.equityIndex).toBe('sp500');
    expect(v3.savings.equityRatePercent).toBe(8.5);

    const clamped = sanitizeConfig({
      mortgage: { mortgageType: 'weird', euriborPercent: 99, spreadPercent: -5 },
      savings: { equitySplitPercent: 150, equityIndex: 'nasdaq', equityRatePercent: -2 },
    });
    expect(clamped.mortgage.mortgageType).toBe('fixed');
    expect(clamped.mortgage.euriborPercent).toBe(20);
    expect(clamped.mortgage.spreadPercent).toBe(0);
    expect(clamped.savings.equitySplitPercent).toBe(100);
    expect(clamped.savings.equityIndex).toBe('msci_world');
    expect(clamped.savings.equityRatePercent).toBe(0);
  });

  it('maintains backward compatibility with v2.2 JSON payloads', () => {
    const v22 = JSON.stringify({
      app: 'profitpath',
      version: '2.2.0',
      config: {
        currency: 'EUR',
        mortgage: { capital: 175000, tinPercent: 2.8, remainingMonths: 240 },
        savings: { alternativeType: 'savings', ratePercent: 2.5 },
        linkedProducts: [
          { id: 'p1', name: 'Vida', enabled: true, bankAnnualCost: 300, externalAnnualCost: 120, tinPenaltyPercent: 0.2 },
        ],
      },
    });
    const res = parseConfigJson(v22);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.mortgage.mortgageType).toBe('fixed');
      expect(res.config.mortgage.tinPercent).toBe(2.8);
      expect(res.config.hasLinkedProducts).toBe(true);
    }
  });

  it('round-trips exported JSON cleanly', () => {
    const cfg = getDefaultConfig();
    cfg.currency = 'GBP';
    cfg.mortgage.capital = 225_000;
    cfg.mortgage.mortgageType = 'variable';
    cfg.mortgage.euriborPercent = 2.5;
    cfg.mortgage.spreadPercent = 0.75;
    cfg.savings.alternativeType = 'mixed';
    cfg.savings.equitySplitPercent = 30;
    cfg.hasLinkedProducts = true;
    const exported = serializeConfigExport(cfg);
    const imported = parseConfigJson(exported);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.config.currency).toBe('GBP');
      expect(imported.config.mortgage.capital).toBe(225_000);
      expect(imported.config.mortgage.mortgageType).toBe('variable');
      expect(imported.config.mortgage.tinPercent).toBeCloseTo(3.25, 4);
      expect(imported.config.savings.alternativeType).toBe('mixed');
      expect(imported.config.savings.equitySplitPercent).toBe(30);
      expect(imported.config.hasLinkedProducts).toBe(true);
      expect(imported.config.linkedProducts).toHaveLength(cfg.linkedProducts.length);
    }
  });
});
