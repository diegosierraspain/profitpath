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
  getEffectiveTinPercent,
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
  EquityIndexType,
  ExperienceMode,
  LinkedProduct,
  MarketScenario,
  MortgageRateType,
  RateBasis,
  ScheduleRow,
  SimulatorConfig,
  TaxTiming,
  ThemeMode,
  WizardStep,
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
import { hydrateIcons, iconEl, type IconName } from './ui/icons';
import { captureCanvasAsJpeg, downloadPdfReport, type PdfReportData } from './ui/pdf';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const THEME_LABELS: Record<ThemeMode, string> = {
  system: 'Tema: Sistema',
  dark: 'Tema: Oscuro',
  light: 'Tema: Claro',
};

const THEME_ICONS: Record<ThemeMode, IconName> = {
  system: 'monitor',
  dark: 'moon',
  light: 'sun',
};

const THEME_ORDER: ThemeMode[] = ['system', 'dark', 'light'];

// Strictly ephemeral in-memory state (zero browser persistence)
let state: SimulatorConfig = getDefaultConfig();
let theme: ThemeMode = 'system';
let wizardStep: WizardStep = 1;
let isRefiningFromResult = false;
let lastSchedule: ScheduleRow[] = [];
let lastBreakeven: BreakevenResult | null = null;
let lastPdfData: PdfReportData | null = null;
let tableExpanded = false;
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let pendingRecalcRaf: number | null = null;

function isResultsVisible(): boolean {
  return state.experienceMode === 'expert' || wizardStep === 6;
}

function scheduleRecalculate(): void {
  if (!isResultsVisible()) {
    recalculate();
    return;
  }
  if (pendingRecalcRaf !== null) return;
  pendingRecalcRaf = window.requestAnimationFrame(() => {
    pendingRecalcRaf = null;
    recalculate();
  });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function getActiveTin(): number {
  const tin = getEffectiveTinPercent(state.mortgage);
  state.mortgage.tinPercent = tin;
  return tin;
}

function getAlternativeShortLabel(): string {
  const alt = state.savings.alternativeType;
  if (alt === 'mixed') {
    const eqPct = Math.round(state.savings.equitySplitPercent);
    return `Mixto ${100 - eqPct}/${eqPct}`;
  }
  return ALTERNATIVE_PROFILES[alt].shortLabel;
}

function setIconSlot(slotId: string, name: IconName, className = 'ui-icon'): void {
  const slot = document.getElementById(slotId);
  if (!slot) return;
  clear(slot);
  slot.appendChild(iconEl(name, className));
}

function applyTheme(next: ThemeMode): void {
  theme = next;
  const root = document.documentElement;
  if (next === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', next);
  }
  const btn = byId<HTMLButtonElement>('btn-theme');
  btn.title = THEME_LABELS[next];
  btn.setAttribute('aria-label', THEME_LABELS[next]);
  setIconSlot('theme-icon-slot', THEME_ICONS[next], 'ui-icon-sm');

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    const isLight = next === 'light' || (next === 'system' && prefersLight);
    metaTheme.setAttribute('content', isLight ? '#eef3fb' : '#070b14');
  }

  if (lastBreakeven && isResultsVisible()) {
    const highlight = state.amortizationMode === 'quotas' ? state.numQuotas : 12;
    renderCharts(
      lastBreakeven.series,
      highlight,
      lastBreakeven.breakevenQuota,
      state.currency,
      getAlternativeShortLabel(),
    );
  }
}

function updateSliderFill(slider: HTMLInputElement): void {
  const min = Number(slider.min) || 0;
  const max = Number(slider.max) || 1;
  const val = Math.min(max, Math.max(min, Number(slider.value) || min));
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 100;
  slider.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

function syncSliderAndNum(sliderId: string, numId: string | null, value: number): void {
  const slider = byId<HTMLInputElement>(sliderId);
  const min = Number(slider.min) || 0;
  const max = Number(slider.max) || value;
  slider.value = String(Math.min(max, Math.max(min, value)));
  updateSliderFill(slider);
  if (numId) {
    byId<HTMLInputElement>(numId).value = String(value);
  }
}

function updateCurrencySymbols(): void {
  const sym = currencySymbol(state.currency);
  document.querySelectorAll('.js-currency-symbol').forEach((node) => {
    node.textContent = sym;
  });
}

function applyWizardStep(step: WizardStep, shouldScroll = true): void {
  wizardStep = step;
  const isQuick = state.experienceMode === 'quick';

  for (let i = 1; i <= 5; i++) {
    const card = byId<HTMLElement>(`step-${i}`);
    card.hidden = i !== step;
  }

  const showResults = !isQuick || step === 6;
  byId<HTMLElement>('results-view').hidden = !showResults;
  byId<HTMLElement>('refine-bar').hidden = !(isQuick && step === 6);
  byId<HTMLElement>('result-live-tweak').hidden = !(isQuick && step === 6);
  byId<HTMLElement>('wizard-nav').hidden = !(isQuick && step <= 5);

  // Update progress track & pills
  const label = step <= 5 ? `Paso ${step} de 5` : 'Resultado';
  setText('wizard-step-label', label);
  const fillPct = step <= 5 ? (step / 5) * 100 : 100;
  byId<HTMLDivElement>('wizard-progress-fill').style.width = `${fillPct}%`;

  document.querySelectorAll<HTMLButtonElement>('.step-pill[data-step-nav]').forEach((pill) => {
    const pStep = Number(pill.dataset.stepNav) as WizardStep;
    const isActive = pStep === step;
    const isDone = pStep < step;
    pill.classList.toggle('active', isActive);
    pill.classList.toggle('done', isDone && !isActive);
    if (isActive) {
      pill.setAttribute('aria-current', 'step');
    } else {
      pill.removeAttribute('aria-current');
    }
  });

  // Navigation Dock buttons
  const prevBtn = byId<HTMLButtonElement>('btn-w-prev');
  const nextBtn = byId<HTMLButtonElement>('btn-w-next');
  const nextLabel = byId('btn-w-next-label');
  prevBtn.disabled = step === 1;

  if (isRefiningFromResult && step <= 5) {
    nextLabel.textContent = 'Volver al resultado';
    nextBtn.classList.add('is-finish');
    setIconSlot('btn-w-next-icon', 'check', 'ui-icon-sm');
  } else if (step === 5) {
    nextLabel.textContent = 'Ver resultado';
    nextBtn.classList.add('is-finish');
    setIconSlot('btn-w-next-icon', 'sparkles', 'ui-icon-sm');
  } else {
    nextLabel.textContent = 'Siguiente';
    nextBtn.classList.remove('is-finish');
    setIconSlot('btn-w-next-icon', 'chevronRight', 'ui-icon-sm');
  }

  if (step === 6) {
    isRefiningFromResult = false;
  }

  if (shouldScroll) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (step === 6) {
    recalculate();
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

  if (isQuick) {
    state.amortizationMode = 'amount';
  }
  applyModeUI();
  applyWizardStep(wizardStep, false);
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

function syncMortgageTypeUI(): void {
  const isVar = state.mortgage.mortgageType === 'variable';
  const activeTin = getActiveTin();

  document.querySelectorAll<HTMLButtonElement>('[data-mtype]').forEach((btn) => {
    const active = btn.dataset.mtype === state.mortgage.mortgageType;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  byId('w-fixed-box').hidden = isVar;
  byId('w-variable-box').hidden = !isVar;
  byId('c-fixed-row').hidden = isVar;
  byId('c-variable-row').hidden = !isVar;
  byId('variable-rate-badge').hidden = !isVar;

  setText('w-variable-total-tin', `${fmtPercent(activeTin, 2)} TIN`);
}

function syncAlternativeUI(): void {
  const alt = state.savings.alternativeType;
  const isEquityOnly = alt === 'msci_world' || alt === 'sp500';
  const isMixed = alt === 'mixed';
  const isSavings = alt === 'savings';
  const isIdle = alt === 'idle';
  const profile = ALTERNATIVE_PROFILES[alt];

  // Wizard step 4 choice tiles (msci_world/sp500 both highlight the "Renta variable" tile)
  document.querySelectorAll<HTMLButtonElement>('.choice-tile[data-alt]').forEach((btn) => {
    const target = btn.dataset.alt;
    const isActive =
      target === alt || (target === 'msci_world' && isEquityOnly);
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  // Complete dashboard 5 mini tiles
  document.querySelectorAll<HTMLButtonElement>('.alt-mini-tile[data-alt]').forEach((btn) => {
    const isActive = btn.dataset.alt === alt;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  // Wizard sub-boxes
  byId('w-alt-savings-box').hidden = !(isSavings || isMixed);
  byId('w-also-equity-wrap').hidden = !isSavings;
  byId<HTMLInputElement>('w-also-equity-toggle').checked = isMixed;
  byId('w-alt-mixed-box').hidden = !isMixed;
  byId('w-alt-equity-box').hidden = !(isEquityOnly || isMixed);

  // Complete dashboard sub-boxes
  byId('c-mixed-wrap').hidden = !isMixed;
  byId('c-eq-rate-wrap').hidden = !isMixed;
  byId('c-tax-wrap').hidden = isMixed;
  byId('market-scenario-strip').hidden = !(isEquityOnly || isMixed);
  setText('c-rate-label', isMixed ? 'Remunerada' : 'Rentabilidad');

  byId<HTMLInputElement>('savings-rate').disabled = isIdle;
  byId<HTMLSelectElement>('savings-basis').disabled = isIdle || isMixed;
  byId<HTMLSelectElement>('tax-timing').disabled = isIdle || isMixed;
  byId<HTMLInputElement>('tax-rate').disabled = isIdle || state.savings.useProgressiveSpanishIrpf;
  byId<HTMLInputElement>('progressive-irpf').disabled = isIdle;

  // Equity index buttons
  const eqIndex = isEquityOnly ? alt : state.savings.equityIndex;
  document.querySelectorAll<HTMLButtonElement>('[data-eq-index]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.eqIndex === eqIndex);
  });

  // Scenario chips
  const activeEqProfile = ALTERNATIVE_PROFILES[eqIndex];
  if (activeEqProfile.scenarios) {
    document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((btn) => {
      const scen = btn.dataset.scenario as MarketScenario;
      const rate = activeEqProfile.scenarios![scen];
      const shortNames: Record<MarketScenario, string> = {
        conservative: 'Conserv.',
        historical: 'Histórico',
        optimistic: 'Optimista',
      };
      const isCompact = btn.classList.contains('chip-sm');
      btn.textContent = isCompact
        ? `${shortNames[scen]} ${fmtPercent(rate, 1)}`
        : `${SCENARIO_LABELS[scen]} (${fmtPercent(rate, 1)})`;
      btn.classList.toggle('active', scen === state.savings.marketScenario);
    });
  }

  // Split allocation bar visual update
  const eqPct = Math.round(Math.min(90, Math.max(10, state.savings.equitySplitPercent)));
  const savPct = 100 - eqPct;
  const eqMoney = state.extraAmount * (eqPct / 100);
  const savMoney = state.extraAmount - eqMoney;

  byId<HTMLDivElement>('w-split-bar-sav').style.width = `${savPct}%`;
  byId<HTMLDivElement>('w-split-bar-eq').style.width = `${eqPct}%`;
  byId<HTMLDivElement>('c-split-bar-sav').style.width = `${savPct}%`;
  byId<HTMLDivElement>('c-split-bar-eq').style.width = `${eqPct}%`;
  setText('w-split-total-label', fmtMoney(state.extraAmount, state.currency));
  setText('w-split-sav-val', `${savPct} % · ${fmtMoney(savMoney, state.currency)}`);
  setText('w-split-eq-val', `${eqPct} % · ${fmtMoney(eqMoney, state.currency)}`);
  setText('c-split-label', `${savPct}% Remun. / ${eqPct}% Bolsa`);

  // Notices (Step 4 concise + Results detailed)
  const wNotice = byId<HTMLDivElement>('w-alt-notice');
  const rNotice = byId<HTMLDivElement>('alternative-notice');

  if (isIdle) {
    wNotice.className = 'glass-notice notice-neutral';
    rNotice.className = 'glass-notice notice-neutral';
    setIconSlot('w-notice-icon', 'info', 'ui-icon-sm');
    setIconSlot('results-notice-icon', 'info', 'ui-icon-sm');
    setText('w-notice-text', 'Sin rentabilidad ni impuestos; la inflación reduce su valor cada año.');
    setText('notice-title', 'Dinero parado (0 %)');
    setText('notice-body', 'No genera intereses ni impuestos, pero pierde poder adquisitivo frente a la inflación.');
  } else if (isSavings) {
    wNotice.className = 'glass-notice notice-info';
    rNotice.className = 'glass-notice notice-info';
    setIconSlot('w-notice-icon', 'info', 'ui-icon-sm');
    setIconSlot('results-notice-icon', 'info', 'ui-icon-sm');
    setText('w-notice-text', 'Las ganancias de cuentas remuneradas deben declararse anualmente a Hacienda (IRPF).');
    setText('notice-title', 'Aviso fiscal — Cuenta remunerada');
    setText('notice-body', 'Los intereses tributan cada año en la base del ahorro del IRPF y deben declararse a Hacienda (clave en cuentas extranjeras sin retención automática).');
  } else if (isMixed) {
    wNotice.className = 'glass-notice notice-warning';
    rNotice.className = 'glass-notice notice-warning';
    setIconSlot('w-notice-icon', 'alert', 'ui-icon-sm');
    setIconSlot('results-notice-icon', 'alert', 'ui-icon-sm');
    setText('w-notice-text', 'La parte remunerada tributa cada año en Hacienda; la renta variable tiene riesgo de pérdida y tributa al vender.');
    setText('notice-title', 'Aviso fiscal y de riesgo — Cartera mixta');
    setText('notice-body', 'La cesta remunerada debe declararse anualmente en el IRPF. La parte en renta variable no está garantizada y conlleva riesgo de pérdida de capital; en fondos traspasables tributa solo al reembolsar.');
  } else {
    wNotice.className = 'glass-notice notice-warning';
    rNotice.className = 'glass-notice notice-warning';
    setIconSlot('w-notice-icon', 'alert', 'ui-icon-sm');
    setIconSlot('results-notice-icon', 'alert', 'ui-icon-sm');
    setText('w-notice-text', 'La renta variable no está garantizada y conlleva riesgo de pérdida de capital.');
    setText('notice-title', `Aviso de riesgo e impuestos — ${profile.label}`);
    setText('notice-body', 'Las rentabilidades medias históricas no garantizan resultados futuros y existe riesgo de pérdida. En fondos indexados traspasables, los impuestos se difieren hasta el reembolso final.');
  }
}

function syncInsuranceToggleUI(): void {
  const enabled = state.hasLinkedProducts;
  byId('w-ins-no').classList.toggle('active', !enabled);
  byId('w-ins-no').setAttribute('aria-pressed', String(!enabled));
  byId('w-ins-yes').classList.toggle('active', enabled);
  byId('w-ins-yes').setAttribute('aria-pressed', String(enabled));
  byId('w-ins-editor-wrap').hidden = !enabled;

  byId<HTMLInputElement>('c-ins-toggle').checked = enabled;
  byId('c-ins-body').hidden = !enabled;
  byId('btn-add-product').hidden = !enabled;
}

function syncAllControlsFromState(): void {
  updateCurrencySymbols();
  const years = Math.max(1, Math.round(state.mortgage.remainingMonths / 12));
  const activeTin = getActiveTin();

  byId<HTMLSelectElement>('currency-select').value = state.currency;

  // Wizard sliders & numeric pills
  syncSliderAndNum('w-tin-slider', 'w-tin-num', state.mortgage.tinPercent);
  syncSliderAndNum('w-euribor-slider', 'w-euribor-num', state.mortgage.euriborPercent);
  syncSliderAndNum('w-spread-slider', 'w-spread-num', state.mortgage.spreadPercent);
  syncSliderAndNum('w-capital-slider', 'w-capital-num', state.mortgage.capital);
  syncSliderAndNum('w-years-slider', 'w-years-num', years);
  syncSliderAndNum('w-amount-slider', 'w-amount-num', state.extraAmount);
  syncSliderAndNum('r-amount-slider', null, state.extraAmount);
  setText('r-amount-val', fmtMoney(state.extraAmount, state.currency));

  const hasFee = state.mortgage.earlyRepaymentFeePercent > 0;
  byId<HTMLInputElement>('w-fee-toggle').checked = hasFee;
  byId('w-fee-box').hidden = !hasFee;
  syncSliderAndNum('w-fee-slider', null, state.mortgage.earlyRepaymentFeePercent);
  setText('w-fee-status-text', hasFee ? `Sí (${fmtPercent(state.mortgage.earlyRepaymentFeePercent, 2)})` : 'No (0 %)');
  setText('w-fee-val-label', fmtPercent(state.mortgage.earlyRepaymentFeePercent, 2));

  syncSliderAndNum('w-sav-rate-slider', 'w-sav-rate-num', state.savings.ratePercent);
  syncSliderAndNum('w-split-slider', null, state.savings.equitySplitPercent);
  const eqRateDisplay =
    state.savings.alternativeType === 'msci_world' || state.savings.alternativeType === 'sp500'
      ? state.savings.ratePercent
      : state.savings.equityRatePercent;
  syncSliderAndNum('w-eq-rate-slider', 'w-eq-rate-num', eqRateDisplay);

  // Complete dashboard sliders & inputs
  syncSliderAndNum('c-capital-slider', 'capital', state.mortgage.capital);
  syncSliderAndNum('c-tin-slider', 'tin-rate', activeTin);
  syncSliderAndNum('c-euribor-slider', 'c-euribor-num', state.mortgage.euriborPercent);
  syncSliderAndNum('c-spread-slider', 'c-spread-num', state.mortgage.spreadPercent);
  syncSliderAndNum('c-months-slider', 'remaining-months', state.mortgage.remainingMonths);
  syncSliderAndNum('c-fee-slider', 'early-fee', state.mortgage.earlyRepaymentFeePercent);
  syncSliderAndNum('c-amount-slider', 'extra-amount', state.extraAmount);
  syncSliderAndNum('c-split-slider', null, state.savings.equitySplitPercent);
  syncSliderAndNum('c-eq-rate-slider', 'c-eq-rate-num', state.savings.equityRatePercent);

  byId<HTMLInputElement>('custom-payment').value =
    state.mortgage.customMonthlyPayment !== null ? String(state.mortgage.customMonthlyPayment) : '';
  byId<HTMLInputElement>('savings-rate').value = String(state.savings.ratePercent);
  byId<HTMLSelectElement>('savings-basis').value = state.savings.rateBasis;
  byId<HTMLSelectElement>('tax-timing').value = state.savings.taxTiming;
  byId<HTMLInputElement>('tax-rate').value = String(state.savings.taxRatePercent);
  byId<HTMLInputElement>('progressive-irpf').checked = state.savings.useProgressiveSpanishIrpf;

  byId<HTMLInputElement>('tax-deduction-enabled').checked = state.taxDeduction.enabled;
  byId('deduction-fields').hidden = !state.taxDeduction.enabled;
  byId<HTMLInputElement>('deduction-max-base').value = String(state.taxDeduction.maxAnnualBase);
  byId<HTMLInputElement>('deduction-rate').value = String(state.taxDeduction.deductionRatePercent);
  byId<HTMLInputElement>('deduction-used').value = String(state.taxDeduction.alreadyPaidThisYear);

  syncMortgageTypeUI();
  syncAlternativeUI();
  syncInsuranceToggleUI();
  renderAllInsuranceEditors();
}

function getInsuranceIcon(name: string): { icon: IconName; tint: string } {
  const lower = name.toLowerCase();
  if (lower.includes('vida')) return { icon: 'heart', tint: 'badge-tint-red' };
  if (lower.includes('hogar') || lower.includes('casa')) return { icon: 'home', tint: 'badge-tint-blue' };
  return { icon: 'shield', tint: 'badge-tint-indigo' };
}

function renderInsuranceCards(containerId: string, prefix: string): void {
  const container = byId<HTMLDivElement>(containerId);
  clear(container);
  const sym = currencySymbol(state.currency);

  if (state.linkedProducts.length === 0) {
    container.appendChild(
      el('p', {
        className: 'ins-penalty-hint',
        text: 'No hay seguros añadidos todavía.',
      }),
    );
    return;
  }

  state.linkedProducts.forEach((product, idx) => {
    const meta = getInsuranceIcon(product.name);
    const card = el('div', {
      className: `ins-card${product.enabled ? '' : ' is-disabled'}`,
      attrs: { 'data-product-id': product.id },
    });

    const iconWrap = el('span', { className: `ins-card-icon ${meta.tint}` }, [
      iconEl(meta.icon, 'ui-icon-sm'),
    ]);

    const nameInput = el('input', {
      className: 'ins-name-input',
      attrs: { type: 'text', maxlength: '60', 'aria-label': 'Nombre del seguro' },
    }) as HTMLInputElement;
    nameInput.value = product.name;
    nameInput.addEventListener('input', () => {
      product.name = nameInput.value.trim().slice(0, 60) || `Seguro ${idx + 1}`;
      updateProductsSummary();
    });

    const toggleInput = el('input', {
      attrs: { type: 'checkbox', 'aria-label': `Incluir ${product.name}` },
    }) as HTMLInputElement;
    toggleInput.checked = product.enabled;
    toggleInput.addEventListener('change', () => {
      product.enabled = toggleInput.checked;
      renderAllInsuranceEditors();
      updateProductsSummary();
    });
    const toggleLabel = el('label', { className: 'ios-switch ios-switch-sm' }, [
      toggleInput,
      el('span', { className: 'ios-switch-track' }),
    ]);

    const topRow = el('div', { className: 'ins-card-top' }, [iconWrap, nameInput, toggleLabel]);

    const bankInput = el('input', {
      attrs: { type: 'number', min: '0', max: '50000', step: '10', inputmode: 'decimal' },
    }) as HTMLInputElement;
    bankInput.value = String(product.bankAnnualCost);
    bankInput.addEventListener('input', () => {
      const val = Number(bankInput.value);
      product.bankAnnualCost = Number.isFinite(val) && val >= 0 ? Math.min(50_000, val) : 0;
      syncOtherInsuranceInputs(product.id, 'bank', product.bankAnnualCost, prefix);
      updateProductsSummary();
    });

    const extInput = el('input', {
      attrs: { type: 'number', min: '0', max: '50000', step: '10', inputmode: 'decimal' },
    }) as HTMLInputElement;
    extInput.value = String(product.externalAnnualCost);
    extInput.addEventListener('input', () => {
      const val = Number(extInput.value);
      product.externalAnnualCost = Number.isFinite(val) && val >= 0 ? Math.min(50_000, val) : 0;
      syncOtherInsuranceInputs(product.id, 'ext', product.externalAnnualCost, prefix);
      updateProductsSummary();
    });

    const penInput = el('input', {
      attrs: { type: 'number', min: '0', max: '10', step: '0.05', inputmode: 'decimal' },
    }) as HTMLInputElement;
    penInput.value = String(product.tinPenaltyPercent);
    penInput.addEventListener('input', () => {
      const val = Number(penInput.value);
      product.tinPenaltyPercent = Number.isFinite(val) && val >= 0 ? Math.min(10, val) : 0;
      syncOtherInsuranceInputs(product.id, 'pen', product.tinPenaltyPercent, prefix);
      updateProductsSummary();
    });

    const fieldsGrid = el('div', { className: 'ins-fields-grid' }, [
      el('div', { className: 'ins-field' }, [
        el('label', { text: `Banco (${sym}/año)` }),
        bankInput,
      ]),
      el('div', { className: 'ins-field' }, [
        el('label', { text: `Externo (${sym}/año)` }),
        extInput,
      ]),
      el('div', { className: 'ins-field ins-field-pen' }, [
        el('label', { text: 'Sube TIN (%)' }),
        penInput,
      ]),
    ]);

    bankInput.dataset.insRole = 'bank';
    extInput.dataset.insRole = 'ext';
    penInput.dataset.insRole = 'pen';

    const savingPill = el('span', {
      className: 'ins-saving-pill',
      text: '—',
      attrs: { id: `${prefix}-res-${product.id}` },
    });
    const penaltyHint = el('span', {
      className: 'ins-penalty-hint',
      text: '—',
      attrs: { id: `${prefix}-pen-${product.id}` },
    });
    const removeBtn = el(
      'button',
      {
        className: 'ins-remove-btn',
        attrs: { type: 'button', 'aria-label': `Quitar ${product.name}` },
      },
      [iconEl('trash', 'ui-icon-xs')],
    );
    removeBtn.addEventListener('click', () => {
      state.linkedProducts = state.linkedProducts.filter((p) => p.id !== product.id);
      renderAllInsuranceEditors();
      updateProductsSummary();
    });

    const footRow = el('div', { className: 'ins-card-foot' }, [
      savingPill,
      penaltyHint,
      removeBtn,
    ]);

    card.appendChild(topRow);
    card.appendChild(fieldsGrid);
    card.appendChild(footRow);
    container.appendChild(card);
  });
}

function syncOtherInsuranceInputs(
  productId: string,
  role: 'bank' | 'ext' | 'pen',
  value: number,
  sourcePrefix: string,
): void {
  const otherContainer = sourcePrefix === 'w' ? 'products-list' : 'wizard-products-list';
  const node = document.querySelector<HTMLInputElement>(
    `#${otherContainer} [data-product-id="${productId}"] input[data-ins-role="${role}"]`,
  );
  if (node) node.value = String(value);
}

function renderAllInsuranceEditors(): void {
  renderInsuranceCards('wizard-products-list', 'w');
  renderInsuranceCards('products-list', 'c');
}

function updateProductsSummary(): void {
  const activeTin = getActiveTin();
  const summary = analyzeLinkedProducts(
    state.mortgage.capital,
    activeTin,
    state.mortgage.remainingMonths,
    state.linkedProducts,
  );

  for (const item of summary.items) {
    const pos = item.netAnnualSaving >= 0;
    const text = `${fmtSignedMoney(item.netAnnualSaving, state.currency)}/año`;
    const penText = `Penaliza +${fmtMoney(item.monthlyPenalty, state.currency)}/mes`;

    for (const prefix of ['w', 'c']) {
      const valNode = document.getElementById(`${prefix}-res-${item.id}`);
      const penNode = document.getElementById(`${prefix}-pen-${item.id}`);
      if (valNode) {
        valNode.textContent = text;
        valNode.className = `ins-saving-pill ${pos ? 'is-pos' : 'is-neg'}`;
      }
      if (penNode) {
        penNode.textContent = penText;
      }
    }
  }

  // Wizard step 5 summary pill
  const wPill = byId('w-ins-summary-pill');
  if (summary.enabledCount > 0) {
    const isPos = summary.combinedNetAnnualSaving >= 0;
    wPill.className = `live-equation-pill ${isPos ? 'pill-green' : 'pill-amber'}`;
    setText('w-ins-summary-label', isPos ? 'Ahorras sacándolos' : 'Mejor dejarlos en el banco');
    setText('w-ins-summary-val', `${fmtSignedMoney(summary.combinedNetAnnualSaving, state.currency)}/año`);
  } else {
    wPill.className = 'live-equation-pill pill-blue';
    setText('w-ins-summary-label', 'Seguros activos');
    setText('w-ins-summary-val', 'Ninguno');
  }

  // Complete dashboard summary
  setText(
    'prod-sum-penalty',
    summary.enabledCount > 0
      ? `+${fmtPercent(summary.totalTinPenaltyPercent)} (+${fmtMoney(summary.combinedMonthlyPenalty, state.currency)}/mes)`
      : 'Sin activos',
  );
  const annualNode = byId('prod-sum-annual');
  annualNode.textContent =
    summary.enabledCount > 0
      ? `${fmtSignedMoney(summary.combinedNetAnnualSaving, state.currency)}/año`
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

  // Results Insurance Card
  const resInsCard = byId('insurance-result-card');
  const activeItems = summary.items.filter((i) => i.enabled);
  if (state.hasLinkedProducts && activeItems.length > 0) {
    resInsCard.hidden = false;
    const totalEl = byId('res-ins-total');
    totalEl.textContent = `${fmtSignedMoney(summary.combinedNetAnnualSaving, state.currency)}/año`;
    totalEl.className = `ins-res-total ${summary.combinedNetAnnualSaving >= 0 ? 'text-positive' : 'text-negative'}`;

    const rowsWrap = byId('res-ins-rows');
    clear(rowsWrap);
    for (const item of activeItems) {
      const val = el('strong', {
        text: `${fmtSignedMoney(item.netAnnualSaving, state.currency)}/año`,
        className: item.netAnnualSaving >= 0 ? 'text-positive' : 'text-negative',
      });
      rowsWrap.appendChild(
        el('div', { className: 'res-ins-item' }, [
          el('span', { text: item.name }),
          val,
        ]),
      );
    }
  } else {
    resInsCard.hidden = true;
  }
}

function updateRefineChips(): void {
  const mLabel =
    state.mortgage.mortgageType === 'variable'
      ? `Variable ${fmtPercent(getActiveTin(), 2)}`
      : `Fija ${fmtPercent(getActiveTin(), 2)}`;
  setText('ref-chip-1', mLabel);
  const years = Math.max(1, Math.round(state.mortgage.remainingMonths / 12));
  setText('ref-chip-2', `${Math.round(state.mortgage.capital / 1000)}k · ${years}a`);
  setText('ref-chip-3', fmtMoney(state.extraAmount, state.currency));
  setText('ref-chip-4', getAlternativeShortLabel());
  const activeCount = state.hasLinkedProducts
    ? state.linkedProducts.filter((p) => p.enabled).length
    : 0;
  setText('ref-chip-5', activeCount > 0 ? `Seguros (${activeCount})` : 'Sin seguros');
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
  const { capital, remainingMonths, customMonthlyPayment, earlyRepaymentFeePercent } =
    state.mortgage;
  const tinPercent = getActiveTin();
  const altShort = getAlternativeShortLabel();
  const altProfile = ALTERNATIVE_PROFILES[state.savings.alternativeType];

  setText('remaining-months-hint', fmtMonths(remainingMonths));
  setText('w-variable-total-tin', `${fmtPercent(tinPercent, 2)} TIN`);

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

  const pmtText = `${fmtMoney(activePayment, state.currency)}/mes`;
  setText('w-live-payment', pmtText);
  setText('c-payment-badge', `Cuota: ${pmtText}`);

  // On wizard Steps 1–5, skip heavy breakeven / Chart.js / table work completely.
  // This prevents hidden-canvas GPU churn on mobile when tapping steppers rapidly.
  if (!isResultsVisible()) {
    updateProductsSummary();
    updateRefineChips();
    return;
  }

  // Quota slider bounds
  const slider = byId<HTMLInputElement>('quota-slider');
  const maxQuotas = Math.max(1, Math.min(totalMonths - 1, Math.floor(totalMonths * 0.9)));
  slider.max = String(maxQuotas);
  if (state.numQuotas > maxQuotas) state.numQuotas = maxQuotas;
  slider.value = String(state.numQuotas);
  setText('slider-max-label', `${maxQuotas} cuotas`);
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
  const deduction = calcTaxDeductionBenefit(extraCapital, state.taxDeduction);

  const termNetBenefit = termInterestSaved - fee + deduction.benefit;
  const payNetBenefit = pRes.interestSaved - fee + deduction.benefit;

  const savingsResult = calcSavingsReturn(extraCapital, state.savings, totalMonths);

  // Card 1: Reduce term
  setText('term-benefit', fmtMoney(termNetBenefit, state.currency));
  setText('term-interest-saved', fmtMoney(termInterestSaved, state.currency));
  setText('term-fee', fmtMoney(fee, state.currency));
  setText(
    'term-new-months',
    termIsFullPayoff ? '0 meses (pagada)' : fmtMonths(termNewMonths),
  );
  setText('term-new-date', termIsFullPayoff ? 'Hoy' : fmtEndDateFromNow(termNewMonths));
  setText('term-payment', termIsFullPayoff ? fmtMoney(0, state.currency) : pmtText);

  // Card 2: Reduce payment
  setText('pay-benefit', fmtMoney(payNetBenefit, state.currency));
  setText('pay-new-payment', `${fmtMoney(pRes.newMonthlyPayment, state.currency)}/mes`);
  setText('pay-monthly-relief', `−${fmtMoney(pRes.monthlyRelief, state.currency)}/mes`);
  setText('pay-interest-saved', fmtMoney(pRes.interestSaved, state.currency));
  setText('pay-months', fmtMonths(totalMonths));
  setText('pay-date', fmtEndDateFromNow(totalMonths));

  // Card 3: Alternative (with Mixed slices when active)
  setText('sav-card-badge', altShort);
  setText('sav-net', fmtMoney(savingsResult.netInterest, state.currency));
  setText('sav-capital', fmtMoney(extraCapital, state.currency));
  setText('sav-gross', fmtMoney(savingsResult.grossInterest, state.currency));
  setText('sav-tax', fmtMoney(savingsResult.tax, state.currency));
  setText('sav-final', fmtMoney(savingsResult.finalBalance, state.currency));
  setText('sav-effective-rate', fmtPercent(savingsResult.effectiveNetRatePercent));

  const mixedBox = byId('sav-mixed-slices');
  if (savingsResult.savingsSlice && savingsResult.equitySlice) {
    mixedBox.hidden = false;
    setText('slice-sav-net', `+${fmtMoney(savingsResult.savingsSlice.netInterest, state.currency)}`);
    setText('slice-eq-net', `+${fmtMoney(savingsResult.equitySlice.netInterest, state.currency)}`);
  } else {
    mixedBox.hidden = true;
  }

  const dedNote = byId<HTMLParagraphElement>('deduction-note');
  if (state.taxDeduction.enabled) {
    dedNote.hidden = false;
    dedNote.textContent = `Deducción fiscal aplicada: +${fmtMoney(deduction.benefit, state.currency)} sobre base deducible de ${fmtMoney(deduction.deductibleAmount, state.currency)}.`;
  } else {
    dedNote.hidden = true;
  }

  // Verdict Hero
  const diff = termNetBenefit - savingsResult.netInterest;
  const amortWins = diff >= 0;
  const banner = byId('verdict-banner');
  const cardTerm = byId('card-term');
  const cardSavings = byId('card-savings');

  cardTerm.classList.remove('is-winner');
  cardSavings.classList.remove('is-winner-savings');

  if (amortWins) {
    banner.className = 'verdict-hero glass-card winner-amort';
    cardTerm.classList.add('is-winner');
    setIconSlot('verdict-icon-slot', 'check', 'ui-icon');
    setText('verdict-kicker', 'Te conviene amortizar');
    setText(
      'verdict-title',
      `Ganas ${fmtMoney(Math.abs(diff), state.currency)} más reduciendo plazo`,
    );
    setText(
      'verdict-subtitle',
      state.savings.alternativeType === 'idle'
        ? `Dejar ${fmtMoney(extraCapital, state.currency)} parado te hace perder ${fmtMoney(termNetBenefit, state.currency)} seguros.`
        : `Frente a "${altShort}", con ahorro garantizado y sin riesgo.`,
    );
  } else {
    banner.className = 'verdict-hero glass-card winner-savings';
    cardSavings.classList.add('is-winner-savings');
    setIconSlot('verdict-icon-slot', 'trendUp', 'ui-icon');
    setText('verdict-kicker', 'Te conviene mantener tu dinero');
    setText(
      'verdict-title',
      `"${altShort}" proyecta ${fmtMoney(Math.abs(diff), state.currency)} más`,
    );
    setText(
      'verdict-subtitle',
      altProfile.isEquity
        ? 'Estimación histórica neta, no garantizada (con volatilidad y riesgo).'
        : `Mantienes liquidez total de tus ${fmtMoney(extraCapital, state.currency)}.`,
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
    breakeven.bestQuota > 0 ? `Cuota ${breakeven.bestQuota}` : 'No compensa',
  );
  setText(
    'bk-cost',
    breakeven.bestCost > 0 ? fmtMoney(breakeven.bestCost, state.currency) : '—',
  );
  setText(
    'bk-best-quota-cost',
    breakeven.bestQuota > 0 ? `Óptimo en cuota ${breakeven.bestQuota}` : '—',
  );
  setText(
    'bk-quotas',
    breakeven.breakevenQuota > 0 ? `${breakeven.breakevenQuota} cuotas` : 'Ninguna',
  );
  setText(
    'bk-breakeven-cost',
    breakeven.breakevenCost > 0 ? `Hasta ${fmtMoney(breakeven.breakevenCost, state.currency)}` : '—',
  );
  setText('bk-total-interest', fmtMoney(scheduleResult.totalInterest, state.currency));

  setText(
    'breakeven-explanation',
    breakeven.breakevenQuota > 0
      ? `Máximo ahorro en la cuota ${breakeven.bestQuota} (${fmtMoney(breakeven.bestCost, state.currency)}). Deja de compensar tras la cuota ${breakeven.breakevenQuota} (${fmtMoney(breakeven.breakevenCost, state.currency)}).`
      : `"${altShort}" supera el ahorro de amortizar desde la primera cuota.`,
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
    altShort,
  );

  if (tableExpanded) {
    renderTable(breakeven);
  }

  updateProductsSummary();
  updateRefineChips();

  // Build snapshot for instant client-side PDF export
  const insSummary = analyzeLinkedProducts(capital, tinPercent, totalMonths, state.linkedProducts);
  const activeIns = state.hasLinkedProducts ? insSummary.items.filter((i) => i.enabled) : [];
  const altNoticeTitle = byId('notice-title').textContent ?? '';
  const altNoticeBody = byId('notice-body').textContent ?? '';
  const dateLabel = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(new Date());

  lastPdfData = {
    dateLabel,
    verdictKicker: byId('verdict-kicker').textContent ?? 'Resultado',
    verdictTitle: byId('verdict-title').textContent ?? '',
    verdictSubtitle: byId('verdict-subtitle').textContent ?? '',
    verdictWinsAmort: amortWins,
    mortgageTypeBadge:
      state.mortgage.mortgageType === 'variable'
        ? `Variable (${fmtPercent(state.mortgage.euriborPercent, 2)} + ${fmtPercent(state.mortgage.spreadPercent, 2)})`
        : `Fija ${fmtPercent(tinPercent, 2)}`,
    inputs: [
      { label: 'Capital pendiente', value: fmtMoney(capital, state.currency) },
      { label: 'Tipo efectivo (TIN)', value: fmtPercent(tinPercent, 2) },
      { label: 'Plazo restante', value: fmtMonths(totalMonths) },
      { label: 'Cuota mensual actual', value: pmtText },
      { label: 'Dinero a simular', value: fmtMoney(extraCapital, state.currency) },
      { label: 'Comisión amort.', value: fmtPercent(earlyRepaymentFeePercent, 2) },
    ],
    termCard: {
      title: 'Reducir plazo',
      big: fmtMoney(termNetBenefit, state.currency),
      rows: [
        { label: 'Intereses ahorrados', value: fmtMoney(termInterestSaved, state.currency) },
        { label: 'Comisión', value: fmtMoney(fee, state.currency) },
        { label: 'Nuevo plazo', value: termIsFullPayoff ? 'Liquidada' : fmtMonths(termNewMonths) },
        { label: 'Fin estimado', value: termIsFullPayoff ? 'Hoy' : fmtEndDateFromNow(termNewMonths) },
      ],
    },
    paymentCard: {
      title: 'Reducir cuota',
      big: fmtMoney(payNetBenefit, state.currency),
      rows: [
        { label: 'Nueva cuota', value: `${fmtMoney(pRes.newMonthlyPayment, state.currency)}/mes` },
        { label: 'Alivio mensual', value: `-${fmtMoney(pRes.monthlyRelief, state.currency)}/mes` },
        { label: 'Intereses ahorrados', value: fmtMoney(pRes.interestSaved, state.currency) },
        { label: 'Fin estimado', value: fmtEndDateFromNow(totalMonths) },
      ],
    },
    altCard: {
      title: altShort,
      big: fmtMoney(savingsResult.netInterest, state.currency),
      slices:
        savingsResult.savingsSlice && savingsResult.equitySlice
          ? [
              { label: 'Remunerada', value: `+${fmtMoney(savingsResult.savingsSlice.netInterest, state.currency)}` },
              { label: 'Renta variable', value: `+${fmtMoney(savingsResult.equitySlice.netInterest, state.currency)}` },
            ]
          : undefined,
      rows: [
        { label: 'Capital', value: fmtMoney(extraCapital, state.currency) },
        { label: 'Ganancia bruta', value: fmtMoney(savingsResult.grossInterest, state.currency) },
        { label: 'Impuestos est.', value: fmtMoney(savingsResult.tax, state.currency) },
        { label: 'Saldo final neto', value: fmtMoney(savingsResult.finalBalance, state.currency) },
        { label: 'Rent. neta', value: fmtPercent(savingsResult.effectiveNetRatePercent) },
      ],
    },
    deductionNote: state.taxDeduction.enabled
      ? `Deducción fiscal aplicada: +${fmtMoney(deduction.benefit, state.currency)} sobre ${fmtMoney(deduction.deductibleAmount, state.currency)}.`
      : undefined,
    insurances:
      activeIns.length > 0
        ? {
            totalLabel: `${fmtSignedMoney(insSummary.combinedNetAnnualSaving, state.currency)}/año`,
            totalIsPositive: insSummary.combinedNetAnnualSaving >= 0,
            rows: activeIns.map((item) => ({
              name: item.name,
              bankAnnual: fmtMoney(item.bankAnnualCost, state.currency),
              externalAnnual: fmtMoney(item.externalAnnualCost, state.currency),
              netSaving: `${fmtSignedMoney(item.netAnnualSaving, state.currency)}/año`,
              isPositive: item.netAnnualSaving >= 0,
            })),
          }
        : undefined,
    noticeTitle: altNoticeTitle,
    noticeBody: altNoticeBody,
  };
}

function selectMortgageType(nextType: MortgageRateType): void {
  state.mortgage.mortgageType = nextType;
  if (nextType === 'variable') {
    state.mortgage.tinPercent = round2(state.mortgage.euriborPercent + state.mortgage.spreadPercent);
  }
  syncAllControlsFromState();
  recalculate();
}

function selectAlternative(type: AlternativeType): void {
  const prevEqIdx = state.savings.equityIndex;
  const prevEqRate = state.savings.equityRatePercent;

  if (type === 'mixed') {
    state.savings.alternativeType = 'mixed';
    state.savings.ratePercent = state.savings.ratePercent > 0 ? state.savings.ratePercent : 2.5;
    state.savings.equityIndex = prevEqIdx || 'msci_world';
    state.savings.equityRatePercent =
      prevEqRate > 0 ? prevEqRate : ALTERNATIVE_PROFILES[state.savings.equityIndex].defaultRatePercent;
    if (state.savings.equitySplitPercent <= 0 || state.savings.equitySplitPercent >= 100) {
      state.savings.equitySplitPercent = 40;
    }
    state.savings.taxTiming = 'periodic';
  } else {
    const profile = ALTERNATIVE_PROFILES[type];
    const scenarioRate =
      profile.scenarios?.[state.savings.marketScenario] ?? profile.defaultRatePercent;
    state.savings.alternativeType = type;
    state.savings.ratePercent = scenarioRate;
    state.savings.taxTiming = profile.defaultTaxTiming;
    state.savings.rateBasis = 'tae';
    if (type === 'msci_world' || type === 'sp500') {
      state.savings.equityIndex = type;
      state.savings.equityRatePercent = scenarioRate;
    }
  }

  syncAllControlsFromState();
  recalculate();
}

function selectEquityIndex(idx: EquityIndexType): void {
  const profile = ALTERNATIVE_PROFILES[idx];
  const rate = profile.scenarios?.[state.savings.marketScenario] ?? profile.defaultRatePercent;
  state.savings.equityIndex = idx;
  state.savings.equityRatePercent = rate;
  if (state.savings.alternativeType === 'msci_world' || state.savings.alternativeType === 'sp500') {
    state.savings.alternativeType = idx;
    state.savings.ratePercent = rate;
  }
  syncAllControlsFromState();
  recalculate();
}

function bindSliderPair(
  sliderId: string,
  numId: string | null,
  applyVal: (val: number) => void,
): void {
  const slider = byId<HTMLInputElement>(sliderId);
  slider.addEventListener('input', () => {
    const val = Number(slider.value);
    if (!Number.isFinite(val)) return;
    if (numId) byId<HTMLInputElement>(numId).value = String(val);
    updateSliderFill(slider);
    applyVal(val);
    syncAlternativeUI();
    scheduleRecalculate();
  });

  if (numId) {
    const num = byId<HTMLInputElement>(numId);
    num.addEventListener('input', () => {
      const raw = num.value.trim();
      if (raw === '') return;
      const val = Number(raw);
      if (!Number.isFinite(val) || val < 0) return;
      const min = Number(slider.min) || 0;
      const max = Number(slider.max) || val;
      slider.value = String(Math.min(max, Math.max(min, val)));
      updateSliderFill(slider);
      applyVal(val);
      syncAlternativeUI();
      scheduleRecalculate();
    });
  }
}

function addLinkedProduct(): void {
  if (state.linkedProducts.length >= MAX_LINKED_PRODUCTS) {
    showToast(`Máximo ${MAX_LINKED_PRODUCTS} seguros.`, 'error');
    return;
  }
  const newProduct: LinkedProduct = {
    id: `prod-${Date.now().toString(36)}`,
    name: `Seguro ${state.linkedProducts.length + 1}`,
    enabled: true,
    bankAnnualCost: 220,
    externalAnnualCost: 110,
    tinPenaltyPercent: 0.1,
  };
  state.linkedProducts.push(newProduct);
  state.hasLinkedProducts = true;
  syncInsuranceToggleUI();
  renderAllInsuranceEditors();
  updateProductsSummary();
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
    const keepMode = state.experienceMode;
    state = cloneConfig(found.config);
    state.experienceMode = keepMode;
    syncAllControlsFromState();
    recalculate();
    showToast(`Ejemplo: ${found.label}`, 'info');
    select.value = '';
  });
}

function setupInstallExperience(): void {
  const installBtn = byId<HTMLButtonElement>('btn-install-app');
  const modal = byId<HTMLDivElement>('install-modal');
  const closeBtn = byId<HTMLButtonElement>('btn-close-install-modal');
  const okBtn = byId<HTMLButtonElement>('btn-install-modal-ok');

  const mq = window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (mq || iosStandalone) {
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
    showToast('ProfitPath instalada.', 'success');
  });

  installBtn.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice.outcome === 'accepted') installBtn.hidden = true;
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

function bindEvents(): void {
  // Mode switcher (Guiado / Completo)
  byId('tab-exp-quick').addEventListener('click', () => {
    applyExperienceMode('quick');
    syncAllControlsFromState();
    recalculate();
  });
  byId('tab-exp-expert').addEventListener('click', () => {
    applyExperienceMode('expert');
    syncAllControlsFromState();
    recalculate();
  });
  byId('btn-go-expert').addEventListener('click', () => {
    applyExperienceMode('expert');
    syncAllControlsFromState();
    recalculate();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Wizard step pills & navigation dock
  document.querySelectorAll<HTMLButtonElement>('.step-pill[data-step-nav]').forEach((pill) => {
    pill.addEventListener('click', () => {
      const target = Number(pill.dataset.stepNav) as WizardStep;
      isRefiningFromResult = false;
      applyWizardStep(target);
    });
  });

  byId('btn-w-prev').addEventListener('click', () => {
    if (wizardStep > 1) {
      applyWizardStep((wizardStep - 1) as WizardStep);
    }
  });

  byId('btn-w-next').addEventListener('click', () => {
    if (isRefiningFromResult) {
      applyWizardStep(6);
      return;
    }
    if (wizardStep < 6) {
      applyWizardStep((wizardStep + 1) as WizardStep);
    }
  });

  // Refine chips from Results Screen
  document.querySelectorAll<HTMLButtonElement>('[data-refine-step]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const target = Number(chip.dataset.refineStep) as WizardStep;
      isRefiningFromResult = true;
      applyWizardStep(target);
    });
  });

  // Circular - / + stepper buttons (guard against iOS double-tap zoom)
  document.querySelectorAll<HTMLButtonElement>('.stepper-btn[data-step-target]').forEach((btn) => {
    btn.addEventListener('dblclick', (e) => {
      e.preventDefault();
    });
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.stepTarget;
      const delta = Number(btn.dataset.stepDelta);
      if (!targetId || !Number.isFinite(delta)) return;
      const slider = byId<HTMLInputElement>(targetId);
      const min = Number(slider.min) || 0;
      const max = Number(slider.max) || 100;
      const cur = Number(slider.value) || 0;
      const next = Math.min(max, Math.max(min, round2(cur + delta)));
      slider.value = String(next);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  // Mortgage type buttons (both wizard & complete)
  document.querySelectorAll<HTMLButtonElement>('[data-mtype]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectMortgageType(btn.dataset.mtype as MortgageRateType);
    });
  });

  // Wizard sliders
  bindSliderPair('w-tin-slider', 'w-tin-num', (v) => {
    state.mortgage.tinPercent = Math.min(30, Math.max(0, v));
    syncSliderAndNum('c-tin-slider', 'tin-rate', state.mortgage.tinPercent);
  });
  bindSliderPair('w-euribor-slider', 'w-euribor-num', (v) => {
    state.mortgage.euriborPercent = Math.min(20, Math.max(0, v));
    state.mortgage.tinPercent = getActiveTin();
    syncSliderAndNum('c-euribor-slider', 'c-euribor-num', state.mortgage.euriborPercent);
  });
  bindSliderPair('w-spread-slider', 'w-spread-num', (v) => {
    state.mortgage.spreadPercent = Math.min(10, Math.max(0, v));
    state.mortgage.tinPercent = getActiveTin();
    syncSliderAndNum('c-spread-slider', 'c-spread-num', state.mortgage.spreadPercent);
  });
  bindSliderPair('w-capital-slider', 'w-capital-num', (v) => {
    state.mortgage.capital = Math.min(50_000_000, Math.max(100, v));
    syncSliderAndNum('c-capital-slider', 'capital', state.mortgage.capital);
  });
  bindSliderPair('w-years-slider', 'w-years-num', (v) => {
    const years = Math.min(50, Math.max(1, Math.round(v)));
    state.mortgage.remainingMonths = years * 12;
    syncSliderAndNum('c-months-slider', 'remaining-months', state.mortgage.remainingMonths);
  });
  bindSliderPair('w-amount-slider', 'w-amount-num', (v) => {
    state.extraAmount = Math.min(50_000_000, Math.max(0, v));
    syncSliderAndNum('c-amount-slider', 'extra-amount', state.extraAmount);
    syncSliderAndNum('r-amount-slider', null, state.extraAmount);
    setText('r-amount-val', fmtMoney(state.extraAmount, state.currency));
  });
  bindSliderPair('r-amount-slider', null, (v) => {
    state.extraAmount = Math.min(50_000_000, Math.max(0, v));
    setText('r-amount-val', fmtMoney(state.extraAmount, state.currency));
    syncSliderAndNum('w-amount-slider', 'w-amount-num', state.extraAmount);
    syncSliderAndNum('c-amount-slider', 'extra-amount', state.extraAmount);
  });

  // Step 3 commission switch
  byId<HTMLInputElement>('w-fee-toggle').addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    state.mortgage.earlyRepaymentFeePercent = checked
      ? Math.max(0.25, state.mortgage.earlyRepaymentFeePercent || 0.25)
      : 0;
    syncAllControlsFromState();
    recalculate();
  });
  bindSliderPair('w-fee-slider', null, (v) => {
    state.mortgage.earlyRepaymentFeePercent = Math.min(10, Math.max(0, v));
    setText('w-fee-val-label', fmtPercent(state.mortgage.earlyRepaymentFeePercent, 2));
    setText('w-fee-status-text', v > 0 ? `Sí (${fmtPercent(v, 2)})` : 'No (0 %)');
    syncSliderAndNum('c-fee-slider', 'early-fee', state.mortgage.earlyRepaymentFeePercent);
  });

  // Step 4 alternatives & split toggle
  document.querySelectorAll<HTMLButtonElement>('[data-alt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectAlternative(btn.dataset.alt as AlternativeType);
    });
  });

  byId<HTMLInputElement>('w-also-equity-toggle').addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    selectAlternative(checked ? 'mixed' : 'savings');
  });

  bindSliderPair('w-sav-rate-slider', 'w-sav-rate-num', (v) => {
    state.savings.ratePercent = Math.min(50, Math.max(0, v));
    byId<HTMLInputElement>('savings-rate').value = String(state.savings.ratePercent);
  });
  bindSliderPair('w-split-slider', null, (v) => {
    state.savings.equitySplitPercent = Math.min(90, Math.max(10, Math.round(v)));
    syncSliderAndNum('c-split-slider', null, state.savings.equitySplitPercent);
  });
  bindSliderPair('c-split-slider', null, (v) => {
    state.savings.equitySplitPercent = Math.min(90, Math.max(10, Math.round(v)));
    syncSliderAndNum('w-split-slider', null, state.savings.equitySplitPercent);
  });

  document.querySelectorAll<HTMLButtonElement>('[data-eq-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectEquityIndex(btn.dataset.eqIndex as EquityIndexType);
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const scen = btn.dataset.scenario as MarketScenario;
      const eqIdx =
        state.savings.alternativeType === 'msci_world' || state.savings.alternativeType === 'sp500'
          ? state.savings.alternativeType
          : state.savings.equityIndex;
      const rate = ALTERNATIVE_PROFILES[eqIdx].scenarios?.[scen];
      if (rate === undefined) return;
      state.savings.marketScenario = scen;
      state.savings.equityRatePercent = rate;
      if (state.savings.alternativeType === 'msci_world' || state.savings.alternativeType === 'sp500') {
        state.savings.ratePercent = rate;
      }
      syncAllControlsFromState();
      recalculate();
    });
  });

  bindSliderPair('w-eq-rate-slider', 'w-eq-rate-num', (v) => {
    state.savings.equityRatePercent = Math.min(50, Math.max(0, v));
    if (state.savings.alternativeType === 'msci_world' || state.savings.alternativeType === 'sp500') {
      state.savings.ratePercent = state.savings.equityRatePercent;
      byId<HTMLInputElement>('savings-rate').value = String(state.savings.ratePercent);
    }
    syncSliderAndNum('c-eq-rate-slider', 'c-eq-rate-num', state.savings.equityRatePercent);
  });
  bindSliderPair('c-eq-rate-slider', 'c-eq-rate-num', (v) => {
    state.savings.equityRatePercent = Math.min(50, Math.max(0, v));
    syncSliderAndNum('w-eq-rate-slider', 'w-eq-rate-num', state.savings.equityRatePercent);
  });

  // Step 5 & Complete Insurance toggles
  byId('w-ins-no').addEventListener('click', () => {
    state.hasLinkedProducts = false;
    syncInsuranceToggleUI();
    updateProductsSummary();
    updateRefineChips();
  });
  byId('w-ins-yes').addEventListener('click', () => {
    state.hasLinkedProducts = true;
    syncInsuranceToggleUI();
    renderAllInsuranceEditors();
    updateProductsSummary();
    updateRefineChips();
  });
  byId<HTMLInputElement>('c-ins-toggle').addEventListener('change', (e) => {
    state.hasLinkedProducts = (e.target as HTMLInputElement).checked;
    syncInsuranceToggleUI();
    renderAllInsuranceEditors();
    updateProductsSummary();
    updateRefineChips();
  });
  byId('w-btn-add-product').addEventListener('click', addLinkedProduct);
  byId('btn-add-product').addEventListener('click', addLinkedProduct);

  // Quick amount chips
  document.querySelectorAll<HTMLButtonElement>('[data-amount]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const amount = Number(chip.dataset.amount);
      if (!Number.isFinite(amount)) return;
      state.extraAmount = amount;
      syncAllControlsFromState();
      recalculate();
    });
  });

  // Complete dashboard sliders
  bindSliderPair('c-capital-slider', 'capital', (v) => {
    state.mortgage.capital = Math.min(50_000_000, Math.max(100, v));
    syncSliderAndNum('w-capital-slider', 'w-capital-num', state.mortgage.capital);
  });
  bindSliderPair('c-tin-slider', 'tin-rate', (v) => {
    state.mortgage.tinPercent = Math.min(30, Math.max(0, v));
    syncSliderAndNum('w-tin-slider', 'w-tin-num', state.mortgage.tinPercent);
  });
  bindSliderPair('c-euribor-slider', 'c-euribor-num', (v) => {
    state.mortgage.euriborPercent = Math.min(20, Math.max(0, v));
    state.mortgage.tinPercent = getActiveTin();
    syncSliderAndNum('w-euribor-slider', 'w-euribor-num', state.mortgage.euriborPercent);
  });
  bindSliderPair('c-spread-slider', 'c-spread-num', (v) => {
    state.mortgage.spreadPercent = Math.min(10, Math.max(0, v));
    state.mortgage.tinPercent = getActiveTin();
    syncSliderAndNum('w-spread-slider', 'w-spread-num', state.mortgage.spreadPercent);
  });
  bindSliderPair('c-months-slider', 'remaining-months', (v) => {
    state.mortgage.remainingMonths = Math.min(600, Math.max(1, Math.round(v)));
    syncSliderAndNum('w-years-slider', 'w-years-num', Math.max(1, Math.round(state.mortgage.remainingMonths / 12)));
  });
  bindSliderPair('c-fee-slider', 'early-fee', (v) => {
    state.mortgage.earlyRepaymentFeePercent = Math.min(10, Math.max(0, v));
    byId<HTMLInputElement>('w-fee-toggle').checked = v > 0;
    byId('w-fee-box').hidden = v <= 0;
    syncSliderAndNum('w-fee-slider', null, state.mortgage.earlyRepaymentFeePercent);
    setText('w-fee-val-label', fmtPercent(v, 2));
    setText('w-fee-status-text', v > 0 ? `Sí (${fmtPercent(v, 2)})` : 'No (0 %)');
  });
  bindSliderPair('c-amount-slider', 'extra-amount', (v) => {
    state.extraAmount = Math.min(50_000_000, Math.max(0, v));
    syncSliderAndNum('w-amount-slider', 'w-amount-num', state.extraAmount);
    syncSliderAndNum('r-amount-slider', null, state.extraAmount);
    setText('r-amount-val', fmtMoney(state.extraAmount, state.currency));
  });

  // Remaining Complete inputs
  byId<HTMLInputElement>('custom-payment').addEventListener('input', (e) => {
    const raw = (e.target as HTMLInputElement).value.trim();
    const num = raw === '' ? null : Number(raw);
    state.mortgage.customMonthlyPayment = num !== null && Number.isFinite(num) && num > 0 ? num : null;
    recalculate();
  });
  byId<HTMLInputElement>('savings-rate').addEventListener('input', (e) => {
    const val = Number((e.target as HTMLInputElement).value);
    if (!Number.isFinite(val) || val < 0) return;
    state.savings.ratePercent = Math.min(50, val);
    syncSliderAndNum('w-sav-rate-slider', 'w-sav-rate-num', state.savings.ratePercent);
    recalculate();
  });
  byId<HTMLSelectElement>('savings-basis').addEventListener('change', (e) => {
    state.savings.rateBasis = (e.target as HTMLSelectElement).value as RateBasis;
    recalculate();
  });
  byId<HTMLSelectElement>('tax-timing').addEventListener('change', (e) => {
    state.savings.taxTiming = (e.target as HTMLSelectElement).value as TaxTiming;
    recalculate();
  });
  byId<HTMLInputElement>('tax-rate').addEventListener('input', (e) => {
    const val = Number((e.target as HTMLInputElement).value);
    if (!Number.isFinite(val) || val < 0) return;
    state.savings.taxRatePercent = Math.min(50, val);
    recalculate();
  });
  byId<HTMLInputElement>('progressive-irpf').addEventListener('change', (e) => {
    state.savings.useProgressiveSpanishIrpf = (e.target as HTMLInputElement).checked;
    syncAlternativeUI();
    recalculate();
  });
  byId<HTMLInputElement>('tax-deduction-enabled').addEventListener('change', (e) => {
    state.taxDeduction.enabled = (e.target as HTMLInputElement).checked;
    byId('deduction-fields').hidden = !state.taxDeduction.enabled;
    recalculate();
  });
  for (const [id, key] of [
    ['deduction-max-base', 'maxAnnualBase'],
    ['deduction-rate', 'deductionRatePercent'],
    ['deduction-used', 'alreadyPaidThisYear'],
  ] as const) {
    byId<HTMLInputElement>(id).addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      if (!Number.isFinite(val) || val < 0) return;
      state.taxDeduction[key] = key === 'deductionRatePercent' ? Math.min(50, val) : Math.min(1_000_000, val);
      recalculate();
    });
  }

  byId<HTMLInputElement>('quota-slider').addEventListener('input', (e) => {
    state.numQuotas = Math.max(1, Number((e.target as HTMLInputElement).value) || 1);
    recalculate();
  });

  // Amount <-> Quotas sync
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
      state.extraAmount = round2(qRes.capitalCost);
      syncAllControlsFromState();
    }
    state.amortizationMode = 'amount';
    applyModeUI();
    recalculate();
  });

  // Theme, currency, print
  byId('btn-theme').addEventListener('click', () => {
    const nextIdx = (THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length;
    applyTheme(THEME_ORDER[nextIdx]!);
  });
  byId('btn-print').addEventListener('click', () => window.print());
  byId('btn-download-pdf').addEventListener('click', () => {
    if (!lastPdfData) {
      recalculate();
    }
    if (!lastPdfData) return;
    const chartCanvas = document.getElementById('chart-cumulative') as HTMLCanvasElement | null;
    const chartJpeg = captureCanvasAsJpeg(chartCanvas);
    const filename = `profitpath-resumen-${new Date().toISOString().slice(0, 10)}.pdf`;
    downloadPdfReport({ ...lastPdfData, chartJpeg }, filename);
    showToast('Resumen PDF descargado.', 'success');
  });
  byId<HTMLSelectElement>('currency-select').addEventListener('change', (e) => {
    state.currency = (e.target as HTMLSelectElement).value as CurrencyCode;
    syncAllControlsFromState();
    recalculate();
  });

  // Table toggle
  byId('btn-toggle-table').addEventListener('click', () => {
    tableExpanded = !tableExpanded;
    const btn = byId<HTMLButtonElement>('btn-toggle-table');
    btn.setAttribute('aria-expanded', String(tableExpanded));
    btn.textContent = tableExpanded ? 'Ocultar tabla' : 'Mostrar tabla';
    byId('table-wrapper').hidden = !tableExpanded;
    if (tableExpanded && lastBreakeven) renderTable(lastBreakeven);
  });

  // JSON Export / Import / Reset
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
    showToast('Escenario exportado.', 'success');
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
      syncAllControlsFromState();
      recalculate();
      showToast('Escenario cargado.', 'success');
    } catch {
      showToast('No se pudo leer el archivo.', 'error');
    }
  });

  byId('btn-reset-defaults').addEventListener('click', () => {
    const keepMode = state.experienceMode;
    state = getDefaultConfig();
    state.experienceMode = keepMode;
    applyTheme('system');
    syncAllControlsFromState();
    recalculate();
    showToast('Valores restablecidos.', 'info');
  });

  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (theme === 'system') applyTheme('system');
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
  hydrateIcons();
  initPresets();
  applyTheme(theme);
  syncAllControlsFromState();
  applyExperienceMode(state.experienceMode);
  bindEvents();
  setupInstallExperience();
  recalculate();
  registerServiceWorker();
});
