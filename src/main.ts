import './styles/main.css';
import {
  calcTaxDeductionBenefit,
  findBreakevenQuota,
  findClosestQuotasForAmount,
} from './engine/breakeven';
import { analyzeLinkedProducts } from './engine/insurance';
import {
  analyzeReducePaymentByAmount,
  analyzeReduceTermByAmount,
  analyzeReduceTermByQuotas,
  generateSchedule,
} from './engine/mortgage';
import { PRESETS, cloneConfig, getDefaultConfig } from './engine/presets';
import { ALTERNATIVE_PROFILES, calcSavingsReturn, SCENARIO_LABELS } from './engine/savings';
import {
  MAX_LINKED_PRODUCTS,
  parseConfigJson,
  serializeConfigExport,
} from './state/storage';
import type {
  AlternativeType,
  BreakevenResult,
  CurrencyCode,
  ExperienceMode,
  LinkedProduct,
  MarketScenario,
  RateBasis,
  ScheduleRow,
  SimulatorConfig,
  TaxTiming,
  ThemeMode,
} from './types';
import { destroyCharts, renderCharts } from './ui/charts';
import { byId, clear, el, setText, showToast } from './ui/dom';
import {
  currencySymbol,
  fmtEndDateFromNow,
  fmtMoney,
  fmtMonths,
  fmtPercent,
  fmtSignedMoney,
} from './ui/format';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const THEME_LABELS: Record<ThemeMode, string> = {
  system: 'Tema: Sistema',
  dark: 'Tema: Oscuro',
  light: 'Tema: Claro',
};

const THEME_ORDER: ThemeMode[] = ['system', 'dark', 'light'];

// Strictly ephemeral in-memory state (zero browser persistence)
let state: SimulatorConfig = getDefaultConfig();
let theme: ThemeMode = 'system';
let lastSchedule: ScheduleRow[] = [];
let lastBreakeven: BreakevenResult | null = null;
let tableExpanded = false;
let inputsExpanded = true;
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

function applyTheme(next: ThemeMode): void {
  theme = next;
  const root = document.documentElement;
  if (next === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', next);
  }
  setText('btn-theme', THEME_LABELS[next]);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    const isLight = next === 'light' || (next === 'system' && prefersLight);
    metaTheme.setAttribute('content', isLight ? '#f1f5f9' : '#0f172a');
  }

  if (lastBreakeven) {
    const highlight = state.amortizationMode === 'quotas' ? state.numQuotas : 12;
    const alt = ALTERNATIVE_PROFILES[state.savings.alternativeType];
    renderCharts(
      lastBreakeven.series,
      highlight,
      lastBreakeven.breakevenQuota,
      state.currency,
      alt.shortLabel,
    );
  }
}

function applyExperienceMode(mode: ExperienceMode): void {
  state.experienceMode = mode;
  const isQuick = mode === 'quick';
  const root = byId<HTMLDivElement>('app-root');
  root.classList.toggle('is-quick-mode', isQuick);
  root.classList.toggle('is-expert-mode', !isQuick);

  const tabQuick = byId<HTMLButtonElement>('tab-exp-quick');
  const tabExpert = byId<HTMLButtonElement>('tab-exp-expert');
  tabQuick.classList.toggle('active', isQuick);
  tabQuick.setAttribute('aria-selected', String(isQuick));
  tabExpert.classList.toggle('active', !isQuick);
  tabExpert.setAttribute('aria-selected', String(!isQuick));

  byId<HTMLElement>('charts-section').classList.toggle('charts-grid-single', isQuick);
  setText(
    'exp-mode-hint',
    isQuick
      ? 'Ajusta tu hipoteca con controles deslizantes y elige dónde dejar tu dinero.'
      : 'Control total: comisiones, IRPF progresivo, diferimiento fiscal, tabla y seguros vinculados.',
  );

  // Quick mode always operates on a fixed cash amount for simplicity.
  if (isQuick) {
    state.amortizationMode = 'amount';
  }
  applyModeUI();
}

function updateCurrencySymbols(): void {
  const sym = currencySymbol(state.currency);
  document.querySelectorAll('.js-currency-symbol').forEach((node) => {
    node.textContent = sym;
  });
}

function updateSliderFill(slider: HTMLInputElement): void {
  const min = Number(slider.min) || 0;
  const max = Number(slider.max) || 1;
  const val = Math.min(max, Math.max(min, Number(slider.value) || min));
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 100;
  slider.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

function syncQuickSlidersFromState(): void {
  const years = Math.max(1, Math.round(state.mortgage.remainingMonths / 12));

  const capSlider = byId<HTMLInputElement>('q-capital-slider');
  capSlider.value = String(Math.min(Number(capSlider.max), Math.max(Number(capSlider.min), state.mortgage.capital)));
  byId<HTMLInputElement>('q-capital-num').value = String(state.mortgage.capital);
  updateSliderFill(capSlider);

  const tinSlider = byId<HTMLInputElement>('q-tin-slider');
  tinSlider.value = String(Math.min(Number(tinSlider.max), Math.max(Number(tinSlider.min), state.mortgage.tinPercent)));
  byId<HTMLInputElement>('q-tin-num').value = String(state.mortgage.tinPercent);
  updateSliderFill(tinSlider);

  const yearsSlider = byId<HTMLInputElement>('q-years-slider');
  yearsSlider.value = String(Math.min(Number(yearsSlider.max), Math.max(Number(yearsSlider.min), years)));
  byId<HTMLInputElement>('q-years-num').value = String(years);
  updateSliderFill(yearsSlider);

  const amtSlider = byId<HTMLInputElement>('q-amount-slider');
  amtSlider.value = String(Math.min(Number(amtSlider.max), Math.max(Number(amtSlider.min), state.extraAmount)));
  byId<HTMLInputElement>('q-amount-num').value = String(state.extraAmount);
  updateSliderFill(amtSlider);
}

function syncAlternativeUI(): void {
  const altType = state.savings.alternativeType;
  const profile = ALTERNATIVE_PROFILES[altType];

  document.querySelectorAll<HTMLButtonElement>('.alt-card[data-alt]').forEach((btn) => {
    const isActive = btn.dataset.alt === altType;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  const scenStrip = byId<HTMLDivElement>('market-scenario-strip');
  scenStrip.hidden = !profile.isEquity;
  if (profile.isEquity && profile.scenarios) {
    document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((btn) => {
      const scen = btn.dataset.scenario as MarketScenario;
      const rate = profile.scenarios![scen];
      btn.textContent = `${SCENARIO_LABELS[scen]} (${fmtPercent(rate, 1)})`;
      btn.classList.toggle('active', scen === state.savings.marketScenario);
    });
  }

  // Contextual legal/tax notice (always visible in both modes)
  const noticeBox = byId<HTMLDivElement>('alternative-notice');
  if (altType === 'idle') {
    noticeBox.className = 'notice-box notice-neutral';
    setText('notice-title', 'Dinero parado sin rentabilidad (0 %)');
    setText(
      'notice-body',
      'No genera intereses ni impuestos, pero pierde poder adquisitivo cada año con la inflación. Amortizar te garantiza un ahorro real igual al interés de tu hipoteca.',
    );
  } else if (altType === 'savings') {
    noticeBox.className = 'notice-box notice-info';
    setText('notice-title', 'Aviso fiscal — Cuenta remunerada / depósito');
    setText(
      'notice-body',
      'Las ganancias generadas tributan anualmente en la base del ahorro del IRPF y deben declararse a Hacienda en la renta de cada ejercicio (especialmente importante en cuentas extranjeras sin retención automática en España). Los intereses aquí mostrados son estimaciones netas orientativas.',
    );
  } else {
    noticeBox.className = 'notice-box notice-warning';
    setText('notice-title', `Aviso de riesgo e impuestos — ${profile.label}`);
    setText(
      'notice-body',
      'Toda inversión en renta variable conlleva riesgo de pérdida de capital y fuerte volatilidad: las rentabilidades medias históricas no están garantizadas ni predicen resultados futuros. Amortizar hipoteca supone un ahorro garantizado libre de riesgo. En fondos indexados traspasables, los impuestos se difieren hasta el reembolso final (solo tributa la plusvalía al vender).',
    );
  }
}

function syncFormFromState(): void {
  updateCurrencySymbols();
  byId<HTMLSelectElement>('currency-select').value = state.currency;
  byId<HTMLInputElement>('capital').value = String(state.mortgage.capital);
  byId<HTMLInputElement>('tin-rate').value = String(state.mortgage.tinPercent);
  byId<HTMLInputElement>('remaining-months').value = String(state.mortgage.remainingMonths);
  byId<HTMLInputElement>('custom-payment').value =
    state.mortgage.customMonthlyPayment !== null ? String(state.mortgage.customMonthlyPayment) : '';
  byId<HTMLInputElement>('early-fee').value = String(state.mortgage.earlyRepaymentFeePercent);

  const isIdle = state.savings.alternativeType === 'idle';
  byId<HTMLInputElement>('savings-rate').value = String(state.savings.ratePercent);
  byId<HTMLInputElement>('savings-rate').disabled = isIdle;
  byId<HTMLSelectElement>('savings-basis').value = state.savings.rateBasis;
  byId<HTMLSelectElement>('savings-basis').disabled = isIdle;
  byId<HTMLSelectElement>('tax-timing').value = state.savings.taxTiming;
  byId<HTMLSelectElement>('tax-timing').disabled = isIdle;
  byId<HTMLInputElement>('tax-rate').value = String(state.savings.taxRatePercent);
  byId<HTMLInputElement>('progressive-irpf').checked = state.savings.useProgressiveSpanishIrpf;
  byId<HTMLInputElement>('tax-rate').disabled = isIdle || state.savings.useProgressiveSpanishIrpf;
  byId<HTMLInputElement>('progressive-irpf').disabled = isIdle;

  byId<HTMLInputElement>('tax-deduction-enabled').checked = state.taxDeduction.enabled;
  byId<HTMLDivElement>('deduction-fields').hidden = !state.taxDeduction.enabled;
  byId<HTMLInputElement>('deduction-max-base').value = String(state.taxDeduction.maxAnnualBase);
  byId<HTMLInputElement>('deduction-rate').value = String(state.taxDeduction.deductionRatePercent);
  byId<HTMLInputElement>('deduction-used').value = String(state.taxDeduction.alreadyPaidThisYear);

  byId<HTMLInputElement>('extra-amount').value = String(state.extraAmount);
  syncQuickSlidersFromState();
  syncAlternativeUI();
  applyExperienceMode(state.experienceMode);
  renderProductsEditor();
}

function applyModeUI(): void {
  const isQuotas = state.amortizationMode === 'quotas';
  const tabQuotas = byId<HTMLButtonElement>('tab-mode-quotas');
  const tabAmount = byId<HTMLButtonElement>('tab-mode-amount');
  tabQuotas.classList.toggle('active', isQuotas);
  tabQuotas.setAttribute('aria-selected', String(isQuotas));
  tabAmount.classList.toggle('active', !isQuotas);
  tabAmount.setAttribute('aria-selected', String(!isQuotas));
  byId<HTMLDivElement>('panel-mode-quotas').hidden = !isQuotas;
  byId<HTMLDivElement>('panel-mode-amount').hidden = isQuotas;
}

function parseNonNeg(id: string, fallback: number): number {
  const raw = byId<HTMLInputElement>(id).value.trim();
  if (raw === '') return fallback;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function readExpertInputsIntoState(): void {
  const capital = Math.max(100, Math.min(50_000_000, parseNonNeg('capital', state.mortgage.capital)));
  const tinPercent = Math.max(0, Math.min(30, parseNonNeg('tin-rate', state.mortgage.tinPercent)));
  const remainingMonths = Math.max(
    1,
    Math.min(600, Math.round(parseNonNeg('remaining-months', state.mortgage.remainingMonths))),
  );
  const customRaw = byId<HTMLInputElement>('custom-payment').value.trim();
  const customNum = customRaw === '' ? null : Number(customRaw);
  const customMonthlyPayment =
    customNum !== null && Number.isFinite(customNum) && customNum > 0 ? customNum : null;

  state.mortgage = {
    capital,
    tinPercent,
    remainingMonths,
    customMonthlyPayment,
    earlyRepaymentFeePercent: Math.max(
      0,
      Math.min(10, parseNonNeg('early-fee', state.mortgage.earlyRepaymentFeePercent)),
    ),
  };

  state.savings = {
    ...state.savings,
    ratePercent:
      state.savings.alternativeType === 'idle'
        ? 0
        : Math.max(0, Math.min(50, parseNonNeg('savings-rate', state.savings.ratePercent))),
    rateBasis: byId<HTMLSelectElement>('savings-basis').value as RateBasis,
    taxTiming: byId<HTMLSelectElement>('tax-timing').value as TaxTiming,
    taxRatePercent: Math.max(0, Math.min(50, parseNonNeg('tax-rate', state.savings.taxRatePercent))),
    useProgressiveSpanishIrpf: byId<HTMLInputElement>('progressive-irpf').checked,
  };

  state.taxDeduction = {
    enabled: byId<HTMLInputElement>('tax-deduction-enabled').checked,
    maxAnnualBase: Math.max(0, Math.min(1_000_000, parseNonNeg('deduction-max-base', 9_040))),
    deductionRatePercent: Math.max(0, Math.min(50, parseNonNeg('deduction-rate', 15))),
    alreadyPaidThisYear: Math.max(0, Math.min(1_000_000, parseNonNeg('deduction-used', 0))),
  };

  state.extraAmount = Math.max(0, Math.min(50_000_000, parseNonNeg('extra-amount', state.extraAmount)));
  state.numQuotas = Math.max(
    1,
    Math.min(remainingMonths, Number(byId<HTMLInputElement>('quota-slider').value) || 1),
  );

  const isIdle = state.savings.alternativeType === 'idle';
  byId<HTMLInputElement>('tax-rate').disabled = isIdle || state.savings.useProgressiveSpanishIrpf;
  byId<HTMLDivElement>('deduction-fields').hidden = !state.taxDeduction.enabled;

  syncQuickSlidersFromState();
}

function selectAlternative(type: AlternativeType): void {
  const profile = ALTERNATIVE_PROFILES[type];
  const scenarioRate =
    profile.scenarios?.[state.savings.marketScenario] ?? profile.defaultRatePercent;

  state.savings = {
    ...state.savings,
    alternativeType: type,
    ratePercent: scenarioRate,
    taxTiming: profile.defaultTaxTiming,
    rateBasis: 'tae',
  };

  syncFormFromState();
  recalculate();
}

function renderProductsEditor(): void {
  const container = byId<HTMLDivElement>('products-list');
  clear(container);

  const sym = currencySymbol(state.currency);

  state.linkedProducts.forEach((product, idx) => {
    const row = el('div', {
      className: `product-row${product.enabled ? '' : ' is-disabled'}`,
      attrs: { 'data-product-id': product.id },
    });

    const headField = el('div', { className: 'field' });
    const headLabel = el('label', { text: 'Producto / Bonificación' });
    const checkbox = el('input', {
      attrs: { type: 'checkbox', 'aria-label': `Incluir ${product.name}` },
    }) as HTMLInputElement;
    checkbox.checked = product.enabled;
    checkbox.addEventListener('change', () => {
      product.enabled = checkbox.checked;
      row.classList.toggle('is-disabled', !product.enabled);
      updateProductsSummary();
    });

    const nameInput = el('input', {
      attrs: { type: 'text', maxlength: '60', 'aria-label': 'Nombre del producto' },
    }) as HTMLInputElement;
    nameInput.value = product.name;
    nameInput.addEventListener('input', () => {
      product.name = nameInput.value.trim().slice(0, 60) || `Producto ${idx + 1}`;
    });

    headField.appendChild(headLabel);
    headField.appendChild(el('div', { className: 'product-head' }, [checkbox, nameInput]));

    const bankField = el('div', { className: 'field' });
    const bankInput = el('input', {
      attrs: { type: 'number', min: '0', max: '50000', step: '1', inputmode: 'decimal' },
    }) as HTMLInputElement;
    bankInput.value = String(product.bankAnnualCost);
    bankInput.addEventListener('input', () => {
      const val = Number(bankInput.value);
      product.bankAnnualCost = Number.isFinite(val) && val >= 0 ? Math.min(50_000, val) : 0;
      updateProductsSummary();
    });
    bankField.appendChild(el('label', { text: `Banco (${sym}/año)` }));
    bankField.appendChild(bankInput);

    const extField = el('div', { className: 'field' });
    const extInput = el('input', {
      attrs: { type: 'number', min: '0', max: '50000', step: '1', inputmode: 'decimal' },
    }) as HTMLInputElement;
    extInput.value = String(product.externalAnnualCost);
    extInput.addEventListener('input', () => {
      const val = Number(extInput.value);
      product.externalAnnualCost = Number.isFinite(val) && val >= 0 ? Math.min(50_000, val) : 0;
      updateProductsSummary();
    });
    extField.appendChild(el('label', { text: `Externo (${sym}/año)` }));
    extField.appendChild(extInput);

    const penField = el('div', { className: 'field' });
    const penInput = el('input', {
      attrs: { type: 'number', min: '0', max: '10', step: '0.05', inputmode: 'decimal' },
    }) as HTMLInputElement;
    penInput.value = String(product.tinPenaltyPercent);
    penInput.addEventListener('input', () => {
      const val = Number(penInput.value);
      product.tinPenaltyPercent = Number.isFinite(val) && val >= 0 ? Math.min(10, val) : 0;
      updateProductsSummary();
    });
    penField.appendChild(el('label', { text: 'Penalización TIN (%)' }));
    penField.appendChild(penInput);

    const resBox = el('div', { className: 'product-result' }, [
      el('span', { className: 'kpi-label', text: 'Ahorro neto/año' }),
      el('span', {
        className: 'product-result-val',
        text: '—',
        attrs: { id: `prod-res-${product.id}` },
      }),
      el('span', {
        className: 'field-hint',
        text: '—',
        attrs: { id: `prod-pen-${product.id}` },
      }),
    ]);

    const removeBtn = el('button', {
      className: 'btn btn-danger-ghost btn-sm no-print',
      text: 'Quitar',
      attrs: { type: 'button', 'aria-label': `Quitar ${product.name}` },
    });
    removeBtn.addEventListener('click', () => {
      state.linkedProducts = state.linkedProducts.filter((p) => p.id !== product.id);
      renderProductsEditor();
      updateProductsSummary();
    });

    row.appendChild(headField);
    row.appendChild(bankField);
    row.appendChild(extField);
    row.appendChild(penField);
    row.appendChild(resBox);
    row.appendChild(removeBtn);
    container.appendChild(row);
  });

  if (state.linkedProducts.length === 0) {
    container.appendChild(
      el('p', {
        className: 'panel-subtitle',
        text: 'No hay productos vinculados añadidos. Pulsa "+ Añadir producto" para comparar seguros o bonificaciones.',
      }),
    );
  }

  updateProductsSummary();
}

function updateProductsSummary(): void {
  const summary = analyzeLinkedProducts(
    state.mortgage.capital,
    state.mortgage.tinPercent,
    state.mortgage.remainingMonths,
    state.linkedProducts,
  );

  for (const item of summary.items) {
    const valNode = document.getElementById(`prod-res-${item.id}`);
    const penNode = document.getElementById(`prod-pen-${item.id}`);
    if (valNode) {
      valNode.textContent = fmtSignedMoney(item.netAnnualSaving, state.currency);
      valNode.className = `product-result-val ${item.netAnnualSaving >= 0 ? 'text-positive' : 'text-negative'}`;
    }
    if (penNode) {
      penNode.textContent = `Multa: +${fmtMoney(item.monthlyPenalty, state.currency)}/mes`;
    }
  }

  setText(
    'prod-sum-penalty',
    summary.enabledCount > 0
      ? `+${fmtPercent(summary.totalTinPenaltyPercent)} TIN (+${fmtMoney(summary.combinedMonthlyPenalty, state.currency)}/mes)`
      : 'Sin productos activos',
  );

  const annualNode = byId('prod-sum-annual');
  annualNode.textContent =
    summary.enabledCount > 0
      ? `${fmtSignedMoney(summary.combinedNetAnnualSaving, state.currency)} / año`
      : '—';
  annualNode.className = `summary-big ${
    summary.enabledCount === 0
      ? ''
      : summary.combinedNetAnnualSaving >= 0
        ? 'text-positive'
        : 'text-negative'
  }`;

  setText(
    'prod-sum-total',
    summary.enabledCount > 0
      ? fmtSignedMoney(summary.combinedRemainingTermSaving, state.currency)
      : '—',
  );
}

function renderTable(breakeven: BreakevenResult): void {
  const tbody = byId<HTMLTableSectionElement>('quota-table-body');
  clear(tbody);

  const { series } = breakeven;
  const maxRows = Math.min(series.quotas.length, 240);
  const frag = document.createDocumentFragment();

  for (let i = 0; i < maxRows; i++) {
    const quotaNum = series.quotas[i]!;
    const prevCap = i > 0 ? series.cumulativeCapitals[i - 1]! : 0;
    const prevInt = i > 0 ? series.cumulativeInterests[i - 1]! : 0;
    const cumCap = series.cumulativeCapitals[i]!;
    const cumInt = series.cumulativeInterests[i]!;
    const cap = cumCap - prevCap;
    const interest = cumInt - prevInt;
    const amortBen = series.amortBenefits[i]!;
    const savBen = series.savingsBenefits[i]!;
    const diff = series.diffs[i]!;

    const isBreakeven = quotaNum === breakeven.breakevenQuota;
    const pastBreakeven = breakeven.breakevenQuota > 0 && quotaNum > breakeven.breakevenQuota;

    const tr = el('tr', {
      className: isBreakeven ? 'breakeven-row' : pastBreakeven ? 'past-breakeven' : '',
    });

    tr.appendChild(el('td', { text: isBreakeven ? `${quotaNum} (corte)` : String(quotaNum) }));
    tr.appendChild(el('td', { text: fmtMoney(cap, state.currency) }));
    tr.appendChild(el('td', { text: fmtMoney(interest, state.currency) }));
    tr.appendChild(el('td', { text: fmtMoney(cumCap, state.currency) }));
    tr.appendChild(el('td', { text: fmtMoney(amortBen, state.currency), className: 'text-positive' }));
    tr.appendChild(el('td', { text: fmtMoney(savBen, state.currency) }));
    tr.appendChild(
      el('td', {
        text: fmtSignedMoney(diff, state.currency),
        className: diff >= 0 ? 'text-positive' : 'text-negative',
      }),
    );

    frag.appendChild(tr);
  }

  tbody.appendChild(frag);
}

function recalculate(): void {
  const { capital, tinPercent, remainingMonths, customMonthlyPayment, earlyRepaymentFeePercent } =
    state.mortgage;
  const altProfile = ALTERNATIVE_PROFILES[state.savings.alternativeType];

  setText('remaining-months-hint', `Equivale a ${fmtMonths(remainingMonths)}.`);

  const scheduleResult = generateSchedule(
    capital,
    tinPercent,
    remainingMonths,
    customMonthlyPayment,
  );

  const errorBanner = byId<HTMLDivElement>('validation-banner');
  if (scheduleResult.error || scheduleResult.schedule.length === 0) {
    errorBanner.hidden = false;
    errorBanner.textContent = scheduleResult.error ?? 'Revisa los parámetros de tu hipoteca.';
    lastSchedule = [];
    lastBreakeven = null;
    destroyCharts();
    return;
  }

  errorBanner.hidden = true;
  lastSchedule = scheduleResult.schedule;
  const activePayment = scheduleResult.monthlyPayment;
  const totalMonths = lastSchedule.length;

  setText(
    'payment-hint',
    customMonthlyPayment === null
      ? `Cuota calculada: ${fmtMoney(activePayment, state.currency)}/mes.`
      : `Usando tu cuota manual (${fmtMoney(activePayment, state.currency)}/mes).`,
  );

  const slider = byId<HTMLInputElement>('quota-slider');
  const maxQuotas = Math.max(1, Math.min(totalMonths - 1, Math.floor(totalMonths * 0.9)));
  slider.max = String(maxQuotas);
  if (state.numQuotas > maxQuotas) {
    state.numQuotas = maxQuotas;
  }
  slider.value = String(state.numQuotas);
  setText('slider-max-label', `${maxQuotas} cuota${maxQuotas !== 1 ? 's' : ''}`);
  setText('slider-current-label', `${state.numQuotas} cuota${state.numQuotas !== 1 ? 's' : ''}`);
  updateSliderFill(slider);

  let extraCapital = 0;
  let termNewMonths = totalMonths;
  let termInterestSaved = 0;
  let termIsFullPayoff = false;

  if (state.amortizationMode === 'quotas') {
    const qRes = analyzeReduceTermByQuotas(lastSchedule, state.numQuotas);
    extraCapital = qRes.capitalCost;
    termNewMonths = qRes.newMonths;
    termInterestSaved = qRes.interestSaved;
    termIsFullPayoff = qRes.newBalance <= 0.01;
  } else {
    const tRes = analyzeReduceTermByAmount(
      capital,
      tinPercent,
      totalMonths,
      activePayment,
      state.extraAmount,
    );
    extraCapital = tRes.capitalCost;
    termNewMonths = tRes.newMonths;
    termInterestSaved = tRes.interestSaved;
    termIsFullPayoff = tRes.isFullPayoff;
  }

  const pRes = analyzeReducePaymentByAmount(
    capital,
    tinPercent,
    totalMonths,
    activePayment,
    extraCapital,
  );

  const fee = extraCapital * (earlyRepaymentFeePercent / 100);
  const totalOutlay = extraCapital + fee;
  const deduction = calcTaxDeductionBenefit(extraCapital, state.taxDeduction);

  const termNetBenefit = termInterestSaved - fee + deduction.benefit;
  const payNetBenefit = pRes.interestSaved - fee + deduction.benefit;

  const savingsResult = calcSavingsReturn(extraCapital, state.savings, totalMonths);

  // Card 1: Reduce term
  setText('term-benefit', fmtMoney(termNetBenefit, state.currency));
  setText('term-capital', fmtMoney(extraCapital, state.currency));
  setText('term-total-cost', fmtMoney(totalOutlay, state.currency));
  setText('term-fee', fmtMoney(fee, state.currency));
  setText('term-interest-saved', fmtMoney(termInterestSaved, state.currency));
  setText(
    'term-new-months',
    termIsFullPayoff ? '0 meses (liquidada)' : `${termNewMonths} (${fmtMonths(termNewMonths)})`,
  );
  setText('term-new-date', termIsFullPayoff ? 'Hoy' : fmtEndDateFromNow(termNewMonths));
  setText('term-payment', termIsFullPayoff ? fmtMoney(0, state.currency) : fmtMoney(activePayment, state.currency));

  // Card 2: Reduce payment
  setText('pay-benefit', fmtMoney(payNetBenefit, state.currency));
  setText('pay-capital', fmtMoney(extraCapital, state.currency));
  setText('pay-total-cost', fmtMoney(totalOutlay, state.currency));
  setText('pay-new-payment', fmtMoney(pRes.newMonthlyPayment, state.currency));
  setText('pay-monthly-relief', `${fmtMoney(pRes.monthlyRelief, state.currency)}/mes`);
  setText('pay-interest-saved', fmtMoney(pRes.interestSaved, state.currency));
  setText('pay-months', `${totalMonths} (${fmtMonths(totalMonths)})`);
  setText('pay-date', fmtEndDateFromNow(totalMonths));

  // Card 3: Alternative
  setText('sav-card-badge', altProfile.shortLabel);
  setText(
    'sav-card-sublabel',
    altProfile.isEquity
      ? 'Estimación neta histórica no garantizada (con volatilidad)'
      : state.savings.alternativeType === 'idle'
        ? 'Sin remuneración en el banco (pierde frente a la inflación)'
        : 'Retorno neto compuesto en todo el plazo restante',
  );
  setText('sav-net', fmtMoney(savingsResult.netInterest, state.currency));
  setText('sav-capital', fmtMoney(extraCapital, state.currency));
  setText('sav-gross', fmtMoney(savingsResult.grossInterest, state.currency));
  setText('sav-tax', fmtMoney(savingsResult.tax, state.currency));
  setText(
    'sav-tax-timing',
    state.savings.alternativeType === 'idle'
      ? 'Exento (0 %)'
      : state.savings.taxTiming === 'deferred'
        ? 'Diferida al rescate'
        : 'Anual (IRPF)',
  );
  setText('sav-final', fmtMoney(savingsResult.finalBalance, state.currency));
  setText('sav-effective-rate', fmtPercent(savingsResult.effectiveNetRatePercent));
  setText('sav-horizon', fmtMonths(totalMonths));

  const dedNote = byId<HTMLParagraphElement>('deduction-note');
  if (state.taxDeduction.enabled) {
    dedNote.hidden = false;
    dedNote.textContent = `Deducción fiscal aplicada: base restante ${fmtMoney(deduction.remainingBase, state.currency)} → deducible ${fmtMoney(deduction.deductibleAmount, state.currency)} → beneficio fiscal ${fmtMoney(deduction.benefit, state.currency)} (sumado tanto a las tarjetas como al punto de corte y gráficos).`;
  } else {
    dedNote.hidden = true;
  }

  // Verdict
  const diffBestAmortVsAlt = termNetBenefit - savingsResult.netInterest;
  const amortWins = diffBestAmortVsAlt >= 0;
  const banner = byId('verdict-banner');
  const cardTerm = byId('card-term');
  const cardSavings = byId('card-savings');

  cardTerm.classList.remove('is-winner');
  cardSavings.classList.remove('is-winner-savings');

  if (amortWins) {
    banner.className = 'verdict-banner winner-amort';
    cardTerm.classList.add('is-winner');
    setText(
      'verdict-title',
      `Amortizar (reducir plazo) supera a "${altProfile.shortLabel}" en ${fmtMoney(Math.abs(diffBestAmortVsAlt), state.currency)}`,
    );
    setText(
      'verdict-subtitle',
      state.savings.alternativeType === 'idle'
        ? `Dejar ${fmtMoney(extraCapital, state.currency)} parado te hace perder ${fmtMoney(termNetBenefit, state.currency)} en intereses seguros.`
        : `Ahorras ${fmtMoney(termNetBenefit - payNetBenefit, state.currency)} más reduciendo plazo que reduciendo cuota (y libre de riesgo).`,
    );
  } else {
    banner.className = 'verdict-banner winner-savings';
    cardSavings.classList.add('is-winner-savings');
    setText(
      'verdict-title',
      `"${altProfile.shortLabel}" proyecta ${fmtMoney(Math.abs(diffBestAmortVsAlt), state.currency)} más (neto)`,
    );
    setText(
      'verdict-subtitle',
      altProfile.isEquity
        ? `Estimación histórica al ${fmtPercent(state.savings.ratePercent)} anual (tributación diferida). No está garantizada: conlleva riesgo de mercado.`
        : `Además mantienes liquidez total de tus ${fmtMoney(extraCapital, state.currency)} mientras rinda ${fmtPercent(state.savings.ratePercent)} ${state.savings.rateBasis.toUpperCase()}.`,
    );
  }

  // Breakeven (O(N))
  const breakeven = findBreakevenQuota(
    lastSchedule,
    state.savings,
    earlyRepaymentFeePercent,
    state.taxDeduction,
  );
  lastBreakeven = breakeven;

  setText(
    'bk-max-adv',
    breakeven.maxAdvantage > 0 ? fmtMoney(breakeven.maxAdvantage, state.currency) : '—',
  );
  setText(
    'bk-best-quota',
    breakeven.bestQuota > 0
      ? `Al amortizar ${breakeven.bestQuota} cuota${breakeven.bestQuota !== 1 ? 's' : ''}`
      : 'No compensa amortizar',
  );
  setText(
    'bk-cost',
    breakeven.bestCost > 0 ? fmtMoney(breakeven.bestCost, state.currency) : '—',
  );
  setText(
    'bk-best-quota-cost',
    breakeven.bestQuota > 0
      ? `Equivale a cuota ${breakeven.bestQuota}`
      : '—',
  );
  setText(
    'bk-quotas',
    breakeven.breakevenQuota > 0
      ? `${breakeven.breakevenQuota} cuota${breakeven.breakevenQuota !== 1 ? 's' : ''}`
      : 'Ninguna',
  );
  setText(
    'bk-breakeven-cost',
    breakeven.breakevenCost > 0
      ? `Hasta ${fmtMoney(breakeven.breakevenCost, state.currency)} amortizados`
      : '—',
  );
  setText('bk-total-interest', fmtMoney(scheduleResult.totalInterest, state.currency));

  setText(
    'breakeven-explanation',
    breakeven.breakevenQuota > 0
      ? `La ventaja máxima (${fmtMoney(breakeven.maxAdvantage, state.currency)}) se alcanza al amortizar ${breakeven.bestQuota} cuotas (${fmtMoney(breakeven.bestCost, state.currency)}). A partir de la cuota ${breakeven.breakevenQuota} (${fmtMoney(breakeven.breakevenCost, state.currency)}) deja de compensar frente a "${altProfile.shortLabel}".`
      : `Con los parámetros actuales, "${altProfile.shortLabel}" (${fmtPercent(state.savings.ratePercent)} ${state.savings.rateBasis.toUpperCase()}) supera el ahorro de amortizar desde la primera cuota.`,
  );

  const highlight =
    state.amortizationMode === 'quotas'
      ? state.numQuotas
      : Math.max(12, Math.min(totalMonths - 1, Math.round(extraCapital / Math.max(1, activePayment))));
  renderCharts(
    breakeven.series,
    highlight,
    breakeven.breakevenQuota,
    state.currency,
    altProfile.shortLabel,
  );
  if (tableExpanded) {
    renderTable(breakeven);
  }

  updateProductsSummary();
}

function isRunningStandalone(): boolean {
  const mq = window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mq || iosStandalone;
}

function setupInstallExperience(): void {
  const installBtn = byId<HTMLButtonElement>('btn-install-app');
  const modal = byId<HTMLDivElement>('install-modal');
  const closeBtn = byId<HTMLButtonElement>('btn-close-install-modal');
  const okBtn = byId<HTMLButtonElement>('btn-install-modal-ok');

  if (isRunningStandalone()) {
    installBtn.hidden = true;
    return;
  }

  installBtn.hidden = false;

  const closeModal = () => {
    modal.hidden = true;
    installBtn.focus();
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    installBtn.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installBtn.hidden = true;
    modal.hidden = true;
    showToast('ProfitPath instalada en tu pantalla de inicio.', 'success');
  });

  installBtn.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice.outcome === 'accepted') {
        installBtn.hidden = true;
      }
      return;
    }
    modal.hidden = false;
    closeBtn.focus();
  });

  closeBtn.addEventListener('click', closeModal);
  okBtn.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) closeModal();
  });
}

function initPresets(): void {
  const select = byId<HTMLSelectElement>('preset-select');
  for (const preset of PRESETS) {
    select.appendChild(
      el('option', {
        text: preset.label,
        attrs: { value: preset.id, title: preset.description },
      }),
    );
  }
  select.addEventListener('change', () => {
    const found = PRESETS.find((p) => p.id === select.value);
    if (!found) return;
    const currentExpMode = state.experienceMode;
    state = cloneConfig(found.config);
    state.experienceMode = currentExpMode;
    syncFormFromState();
    recalculate();
    showToast(`Ejemplo cargado: ${found.label}`, 'info');
    select.value = '';
  });
}

function bindQuickSliderPair(
  sliderId: string,
  numId: string,
  applyValue: (val: number) => void,
): void {
  const slider = byId<HTMLInputElement>(sliderId);
  const numInput = byId<HTMLInputElement>(numId);

  slider.addEventListener('input', () => {
    const val = Number(slider.value);
    if (!Number.isFinite(val)) return;
    numInput.value = String(val);
    updateSliderFill(slider);
    applyValue(val);
    recalculate();
  });

  numInput.addEventListener('input', () => {
    const raw = numInput.value.trim();
    if (raw === '') return;
    const val = Number(raw);
    if (!Number.isFinite(val) || val < 0) return;
    const min = Number(slider.min) || 0;
    const max = Number(slider.max) || val;
    slider.value = String(Math.min(max, Math.max(min, val)));
    updateSliderFill(slider);
    applyValue(val);
    recalculate();
  });
}

function bindEvents(): void {
  // Experience mode switch
  byId('tab-exp-quick').addEventListener('click', () => {
    applyExperienceMode('quick');
    syncQuickSlidersFromState();
    recalculate();
  });
  byId('tab-exp-expert').addEventListener('click', () => {
    applyExperienceMode('expert');
    syncFormFromState();
    recalculate();
  });
  byId('btn-go-expert').addEventListener('click', () => {
    applyExperienceMode('expert');
    syncFormFromState();
    recalculate();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Quick sliders synced to state + expert fields
  bindQuickSliderPair('q-capital-slider', 'q-capital-num', (val) => {
    state.mortgage.capital = Math.max(100, Math.min(50_000_000, val));
    byId<HTMLInputElement>('capital').value = String(state.mortgage.capital);
  });
  bindQuickSliderPair('q-tin-slider', 'q-tin-num', (val) => {
    state.mortgage.tinPercent = Math.max(0, Math.min(30, val));
    byId<HTMLInputElement>('tin-rate').value = String(state.mortgage.tinPercent);
  });
  bindQuickSliderPair('q-years-slider', 'q-years-num', (val) => {
    const years = Math.max(1, Math.min(50, Math.round(val)));
    state.mortgage.remainingMonths = years * 12;
    byId<HTMLInputElement>('remaining-months').value = String(state.mortgage.remainingMonths);
  });
  bindQuickSliderPair('q-amount-slider', 'q-amount-num', (val) => {
    state.extraAmount = Math.max(0, Math.min(50_000_000, val));
    byId<HTMLInputElement>('extra-amount').value = String(state.extraAmount);
  });

  // Alternative selector buttons
  document.querySelectorAll<HTMLButtonElement>('.alt-card[data-alt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectAlternative(btn.dataset.alt as AlternativeType);
    });
  });

  // Market scenarios (MSCI World / S&P 500)
  document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const scen = btn.dataset.scenario as MarketScenario;
      const profile = ALTERNATIVE_PROFILES[state.savings.alternativeType];
      if (!profile.scenarios) return;
      state.savings.marketScenario = scen;
      state.savings.ratePercent = profile.scenarios[scen];
      syncFormFromState();
      recalculate();
    });
  });

  // Theme cycle
  byId('btn-theme').addEventListener('click', () => {
    const nextIdx = (THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length;
    applyTheme(THEME_ORDER[nextIdx]!);
  });

  byId('btn-print').addEventListener('click', () => window.print());

  byId<HTMLSelectElement>('currency-select').addEventListener('change', (e) => {
    state.currency = (e.target as HTMLSelectElement).value as CurrencyCode;
    updateCurrencySymbols();
    renderProductsEditor();
    recalculate();
  });

  byId('btn-toggle-inputs').addEventListener('click', () => {
    inputsExpanded = !inputsExpanded;
    byId<HTMLButtonElement>('btn-toggle-inputs').setAttribute('aria-expanded', String(inputsExpanded));
    byId<HTMLDivElement>('inputs-body').hidden = !inputsExpanded;
  });

  const inputIds = [
    'capital',
    'tin-rate',
    'remaining-months',
    'custom-payment',
    'early-fee',
    'savings-rate',
    'savings-basis',
    'tax-timing',
    'tax-rate',
    'progressive-irpf',
    'tax-deduction-enabled',
    'deduction-max-base',
    'deduction-rate',
    'deduction-used',
    'extra-amount',
    'quota-slider',
  ];

  for (const id of inputIds) {
    const node = byId(id);
    const evt =
      node.tagName === 'SELECT' || (node as HTMLInputElement).type === 'checkbox'
        ? 'change'
        : 'input';
    node.addEventListener(evt, () => {
      readExpertInputsIntoState();
      recalculate();
    });
  }

  byId('tab-mode-quotas').addEventListener('click', () => {
    if (state.amortizationMode === 'amount' && lastSchedule.length > 1) {
      state.numQuotas = findClosestQuotasForAmount(lastSchedule, state.extraAmount);
      byId<HTMLInputElement>('quota-slider').value = String(state.numQuotas);
    }
    state.amortizationMode = 'quotas';
    applyModeUI();
    recalculate();
  });
  byId('tab-mode-amount').addEventListener('click', () => {
    if (state.amortizationMode === 'quotas' && lastSchedule.length > 1) {
      const qRes = analyzeReduceTermByQuotas(lastSchedule, state.numQuotas);
      state.extraAmount = Math.round(qRes.capitalCost * 100) / 100;
      byId<HTMLInputElement>('extra-amount').value = String(state.extraAmount);
      syncQuickSlidersFromState();
    }
    state.amortizationMode = 'amount';
    applyModeUI();
    recalculate();
  });

  document.querySelectorAll<HTMLButtonElement>('.chip[data-amount]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const amount = Number(chip.dataset.amount);
      if (!Number.isFinite(amount)) return;
      state.extraAmount = amount;
      byId<HTMLInputElement>('extra-amount').value = String(amount);
      syncQuickSlidersFromState();
      recalculate();
    });
  });

  byId('btn-toggle-table').addEventListener('click', () => {
    tableExpanded = !tableExpanded;
    const btn = byId<HTMLButtonElement>('btn-toggle-table');
    const wrapper = byId<HTMLDivElement>('table-wrapper');
    btn.setAttribute('aria-expanded', String(tableExpanded));
    btn.textContent = tableExpanded ? 'Ocultar tabla' : 'Mostrar tabla';
    wrapper.hidden = !tableExpanded;
    if (tableExpanded && lastBreakeven) {
      renderTable(lastBreakeven);
    }
  });

  byId('btn-add-product').addEventListener('click', () => {
    if (state.linkedProducts.length >= MAX_LINKED_PRODUCTS) {
      showToast(`Máximo ${MAX_LINKED_PRODUCTS} productos vinculados.`, 'error');
      return;
    }
    const newProduct: LinkedProduct = {
      id: `prod-${Date.now().toString(36)}`,
      name: `Producto ${state.linkedProducts.length + 1}`,
      enabled: true,
      bankAnnualCost: 200,
      externalAnnualCost: 100,
      tinPenaltyPercent: 0.1,
    };
    state.linkedProducts.push(newProduct);
    renderProductsEditor();
  });

  byId('btn-export-json').addEventListener('click', () => {
    const json = serializeConfigExport(state);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = el('a', {
      attrs: {
        href: url,
        download: `profitpath-escenario-${new Date().toISOString().slice(0, 10)}.json`,
      },
    });
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showToast('Escenario exportado a archivo JSON.', 'success');
  });

  const fileInput = byId<HTMLInputElement>('import-file-input');
  byId('btn-import-json').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseConfigJson(text);
      if (!result.ok) {
        showToast(result.error, 'error');
        return;
      }
      state = result.config;
      syncFormFromState();
      recalculate();
      showToast('Configuración cargada en memoria (no se almacena).', 'success');
    } catch {
      showToast('No se pudo leer el archivo seleccionado.', 'error');
    }
  });

  byId('btn-reset-defaults').addEventListener('click', () => {
    const keepMode = state.experienceMode;
    state = getDefaultConfig();
    state.experienceMode = keepMode;
    applyTheme('system');
    syncFormFromState();
    recalculate();
    showToast('Valores restablecidos al ejemplo por defecto.', 'info');
  });

  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (theme === 'system') {
      applyTheme('system');
    }
  });
}

function registerServiceWorker(): void {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore registration errors in restricted browser contexts
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  initPresets();
  applyTheme(theme);
  syncFormFromState();
  bindEvents();
  setupInstallExperience();
  recalculate();
  registerServiceWorker();
});
