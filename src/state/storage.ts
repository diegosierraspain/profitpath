import type {
  AlternativeType,
  AmortizationInputMode,
  CurrencyCode,
  EquityIndexType,
  ExperienceMode,
  LinkedProduct,
  MarketScenario,
  MortgageRateType,
  RateBasis,
  SimulatorConfig,
  TaxTiming,
  ThemeMode,
} from '../types';
import { cloneConfig, createDefaultLinkedProducts, getDefaultConfig } from '../engine/presets';

export const MAX_LINKED_PRODUCTS = 10;
export const MAX_IMPORT_BYTES = 100 * 1024;
const MAX_STRING_LEN = 60;

const VALID_EXPERIENCE = new Set<ExperienceMode>(['quick', 'expert']);
const VALID_CURRENCIES = new Set<CurrencyCode>(['EUR', 'USD', 'GBP']);
const VALID_MODES = new Set<AmortizationInputMode>(['quotas', 'amount']);
const VALID_RATE_BASIS = new Set<RateBasis>(['tae', 'tin']);
const VALID_MORTGAGE_TYPES = new Set<MortgageRateType>(['fixed', 'variable']);
const VALID_EQUITY_INDICES = new Set<EquityIndexType>(['msci_world', 'sp500']);
const VALID_ALTERNATIVES = new Set<AlternativeType>([
  'idle',
  'savings',
  'msci_world',
  'sp500',
  'mixed',
]);
const VALID_TAX_TIMING = new Set<TaxTiming>(['periodic', 'deferred']);
const VALID_SCENARIOS = new Set<MarketScenario>(['conservative', 'historical', 'optimistic']);
const VALID_THEMES = new Set<ThemeMode>(['system', 'dark', 'light']);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function safeGet(obj: Record<string, unknown>, key: string): unknown {
  if (FORBIDDEN_KEYS.has(key)) return undefined;
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

function clampFinite(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  return Math.round(clampFinite(value, fallback, min, max));
}

function sanitizeString(value: unknown, fallback: string, maxLen = MAX_STRING_LEN): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function sanitizeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function sanitizeLinkedProduct(raw: unknown, index: number): LinkedProduct | null {
  if (!isPlainRecord(raw)) return null;
  const idRaw = sanitizeString(safeGet(raw, 'id'), `prod-${index + 1}`, 32);
  const safeId = idRaw.replace(/[^a-zA-Z0-9_-]/g, '') || `prod-${index + 1}`;
  return {
    id: safeId,
    name: sanitizeString(safeGet(raw, 'name'), `Producto ${index + 1}`),
    enabled: sanitizeBoolean(safeGet(raw, 'enabled'), true),
    bankAnnualCost: clampFinite(safeGet(raw, 'bankAnnualCost'), 0, 0, 50_000),
    externalAnnualCost: clampFinite(safeGet(raw, 'externalAnnualCost'), 0, 0, 50_000),
    tinPenaltyPercent: clampFinite(safeGet(raw, 'tinPenaltyPercent'), 0, 0, 10),
  };
}

/**
 * Strictly validate and clamp any untrusted configuration payload
 * (from manual JSON import) without copying prototype keys.
 * ProfitPath operates strictly in-memory: zero browser storage APIs are used.
 */
export function sanitizeConfig(raw: unknown): SimulatorConfig {
  const defaults = getDefaultConfig();
  if (!isPlainRecord(raw)) {
    return defaults;
  }

  const expRaw = safeGet(raw, 'experienceMode');
  const experienceMode: ExperienceMode =
    typeof expRaw === 'string' && VALID_EXPERIENCE.has(expRaw as ExperienceMode)
      ? (expRaw as ExperienceMode)
      : defaults.experienceMode;

  const currencyRaw = safeGet(raw, 'currency');
  const currency: CurrencyCode =
    typeof currencyRaw === 'string' && VALID_CURRENCIES.has(currencyRaw as CurrencyCode)
      ? (currencyRaw as CurrencyCode)
      : defaults.currency;

  const modeRaw = safeGet(raw, 'amortizationMode');
  const amortizationMode: AmortizationInputMode =
    typeof modeRaw === 'string' && VALID_MODES.has(modeRaw as AmortizationInputMode)
      ? (modeRaw as AmortizationInputMode)
      : defaults.amortizationMode;

  const mortgageRaw = isPlainRecord(safeGet(raw, 'mortgage'))
    ? (safeGet(raw, 'mortgage') as Record<string, unknown>)
    : {};
  const mortgageTypeRaw = safeGet(mortgageRaw, 'mortgageType');
  const mortgageType: MortgageRateType =
    typeof mortgageTypeRaw === 'string' && VALID_MORTGAGE_TYPES.has(mortgageTypeRaw as MortgageRateType)
      ? (mortgageTypeRaw as MortgageRateType)
      : defaults.mortgage.mortgageType;
  const euriborPercent = clampFinite(
    safeGet(mortgageRaw, 'euriborPercent'),
    defaults.mortgage.euriborPercent,
    0,
    20,
  );
  const spreadPercent = clampFinite(
    safeGet(mortgageRaw, 'spreadPercent'),
    defaults.mortgage.spreadPercent,
    0,
    10,
  );
  const customPayRaw = safeGet(mortgageRaw, 'customMonthlyPayment');
  const customMonthlyPayment =
    customPayRaw === null || customPayRaw === undefined || customPayRaw === ''
      ? null
      : (() => {
          const parsed = clampFinite(customPayRaw, 0, 0, 5_000_000);
          return parsed > 0 ? parsed : null;
        })();

  const savingsRaw = isPlainRecord(safeGet(raw, 'savings'))
    ? (safeGet(raw, 'savings') as Record<string, unknown>)
    : {};

  const altRaw = safeGet(savingsRaw, 'alternativeType');
  const alternativeType: AlternativeType =
    typeof altRaw === 'string' && VALID_ALTERNATIVES.has(altRaw as AlternativeType)
      ? (altRaw as AlternativeType)
      : defaults.savings.alternativeType;

  const basisRaw = safeGet(savingsRaw, 'rateBasis');
  const rateBasis: RateBasis =
    typeof basisRaw === 'string' && VALID_RATE_BASIS.has(basisRaw as RateBasis)
      ? (basisRaw as RateBasis)
      : defaults.savings.rateBasis;

  const timingRaw = safeGet(savingsRaw, 'taxTiming');
  const taxTiming: TaxTiming =
    typeof timingRaw === 'string' && VALID_TAX_TIMING.has(timingRaw as TaxTiming)
      ? (timingRaw as TaxTiming)
      : defaults.savings.taxTiming;

  const scenRaw = safeGet(savingsRaw, 'marketScenario');
  const marketScenario: MarketScenario =
    typeof scenRaw === 'string' && VALID_SCENARIOS.has(scenRaw as MarketScenario)
      ? (scenRaw as MarketScenario)
      : defaults.savings.marketScenario;

  const eqIdxRaw = safeGet(savingsRaw, 'equityIndex');
  const equityIndex: EquityIndexType =
    typeof eqIdxRaw === 'string' && VALID_EQUITY_INDICES.has(eqIdxRaw as EquityIndexType)
      ? (eqIdxRaw as EquityIndexType)
      : defaults.savings.equityIndex;

  const taxDedRaw = isPlainRecord(safeGet(raw, 'taxDeduction'))
    ? (safeGet(raw, 'taxDeduction') as Record<string, unknown>)
    : {};

  const productsRaw = safeGet(raw, 'linkedProducts');
  let linkedProducts: LinkedProduct[];
  if (Array.isArray(productsRaw)) {
    const cleaned: LinkedProduct[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < productsRaw.length && cleaned.length < MAX_LINKED_PRODUCTS; i++) {
      const item = sanitizeLinkedProduct(productsRaw[i], i);
      if (item && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        cleaned.push(item);
      }
    }
    linkedProducts = cleaned;
  } else {
    linkedProducts = createDefaultLinkedProducts();
  }

  const remainingMonths = clampInt(
    safeGet(mortgageRaw, 'remainingMonths'),
    defaults.mortgage.remainingMonths,
    1,
    600,
  );

  const hasLinkedRaw = safeGet(raw, 'hasLinkedProducts');
  const hasLinkedProducts =
    typeof hasLinkedRaw === 'boolean'
      ? hasLinkedRaw
      : Array.isArray(productsRaw)
        ? linkedProducts.some((p) => p.enabled)
        : defaults.hasLinkedProducts;

  const baseTin = clampFinite(
    safeGet(mortgageRaw, 'tinPercent'),
    defaults.mortgage.tinPercent,
    0,
    30,
  );
  const tinPercent =
    mortgageType === 'variable' ? Math.min(30, Math.max(0, euriborPercent + spreadPercent)) : baseTin;

  return {
    experienceMode,
    currency,
    amortizationMode,
    numQuotas: clampInt(
      safeGet(raw, 'numQuotas'),
      defaults.numQuotas,
      1,
      Math.max(1, remainingMonths),
    ),
    extraAmount: clampFinite(safeGet(raw, 'extraAmount'), defaults.extraAmount, 0, 50_000_000),
    mortgage: {
      mortgageType,
      capital: clampFinite(
        safeGet(mortgageRaw, 'capital'),
        defaults.mortgage.capital,
        100,
        50_000_000,
      ),
      tinPercent,
      euriborPercent,
      spreadPercent,
      remainingMonths,
      customMonthlyPayment,
      earlyRepaymentFeePercent: clampFinite(
        safeGet(mortgageRaw, 'earlyRepaymentFeePercent'),
        defaults.mortgage.earlyRepaymentFeePercent,
        0,
        10,
      ),
    },
    savings: {
      alternativeType,
      ratePercent: clampFinite(
        safeGet(savingsRaw, 'ratePercent'),
        defaults.savings.ratePercent,
        0,
        50,
      ),
      rateBasis,
      taxRatePercent: clampFinite(
        safeGet(savingsRaw, 'taxRatePercent'),
        defaults.savings.taxRatePercent,
        0,
        50,
      ),
      taxTiming,
      marketScenario,
      useProgressiveSpanishIrpf: sanitizeBoolean(
        safeGet(savingsRaw, 'useProgressiveSpanishIrpf'),
        defaults.savings.useProgressiveSpanishIrpf,
      ),
      equitySplitPercent: clampFinite(
        safeGet(savingsRaw, 'equitySplitPercent'),
        defaults.savings.equitySplitPercent,
        0,
        100,
      ),
      equityIndex,
      equityRatePercent: clampFinite(
        safeGet(savingsRaw, 'equityRatePercent'),
        defaults.savings.equityRatePercent,
        0,
        50,
      ),
    },
    taxDeduction: {
      enabled: sanitizeBoolean(safeGet(taxDedRaw, 'enabled'), defaults.taxDeduction.enabled),
      maxAnnualBase: clampFinite(
        safeGet(taxDedRaw, 'maxAnnualBase'),
        defaults.taxDeduction.maxAnnualBase,
        0,
        1_000_000,
      ),
      deductionRatePercent: clampFinite(
        safeGet(taxDedRaw, 'deductionRatePercent'),
        defaults.taxDeduction.deductionRatePercent,
        0,
        50,
      ),
      alreadyPaidThisYear: clampFinite(
        safeGet(taxDedRaw, 'alreadyPaidThisYear'),
        defaults.taxDeduction.alreadyPaidThisYear,
        0,
        1_000_000,
      ),
    },
    hasLinkedProducts,
    linkedProducts,
  };
}

export function isValidTheme(value: unknown): value is ThemeMode {
  return typeof value === 'string' && VALID_THEMES.has(value as ThemeMode);
}

/**
 * Parse a JSON string safely, rejecting oversized payloads and prototype-pollution keys.
 */
export function parseConfigJson(
  jsonText: string,
): { ok: true; config: SimulatorConfig } | { ok: false; error: string } {
  if (typeof jsonText !== 'string' || jsonText.length === 0) {
    return { ok: false, error: 'El archivo JSON está vacío.' };
  }
  const byteSize = new TextEncoder().encode(jsonText).byteLength;
  if (byteSize > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'El archivo supera el límite permitido de 100 KB.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'El formato del archivo JSON no es válido.' };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, error: 'La raíz del archivo JSON debe ser un objeto.' };
  }

  const maybeConfig = safeGet(parsed, 'config');
  const candidate = isPlainRecord(maybeConfig) ? maybeConfig : parsed;

  return { ok: true, config: sanitizeConfig(candidate) };
}

export function serializeConfigExport(config: SimulatorConfig): string {
  return JSON.stringify(
    {
      app: 'profitpath',
      version: '3.0.0',
      exportedAt: new Date().toISOString(),
      config: cloneConfig(config),
    },
    null,
    2,
  );
}
