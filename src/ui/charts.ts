import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import type { BreakevenSeries, CurrencyCode } from '../types';
import { fmtMoney, fmtNumber } from './format';

// Register only the Chart.js modules actually used (tree-shakeable, smaller bundle).
Chart.register(
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Filler,
  Tooltip,
  Legend,
);

let chartPerQuota: Chart<'bar'> | null = null;
let chartCumulative: Chart<'line'> | null = null;

function readThemeTokens(): {
  text: string;
  grid: string;
  amort: string;
  amortBg: string;
  savings: string;
  savingsBg: string;
  barAmort: string;
  barSavings: string;
} {
  const styles = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    text: pick('--text-secondary', '#94a3b8'),
    grid: pick('--chart-grid', 'rgba(148, 163, 184, 0.14)'),
    amort: pick('--accent-green', '#10b981'),
    amortBg: pick('--accent-green-soft', 'rgba(16, 185, 129, 0.15)'),
    savings: pick('--accent-indigo', '#6366f1'),
    savingsBg: pick('--accent-indigo-soft', 'rgba(99, 102, 241, 0.15)'),
    barAmort: pick('--chart-bar-amort', 'rgba(16, 185, 129, 0.78)'),
    barSavings: pick('--chart-bar-savings', 'rgba(99, 102, 241, 0.78)'),
  };
}

export function renderCharts(
  series: BreakevenSeries,
  highlightQuota: number,
  breakevenQuota: number,
  currency: CurrencyCode,
  alternativeShortLabel = 'Alternativa',
): void {
  const diffCanvas = document.getElementById('chart-per-quota') as HTMLCanvasElement | null;
  const cumCanvas = document.getElementById('chart-cumulative') as HTMLCanvasElement | null;
  if (!diffCanvas || !cumCanvas) return;

  if (chartPerQuota) {
    chartPerQuota.destroy();
    chartPerQuota = null;
  }
  if (chartCumulative) {
    chartCumulative.destroy();
    chartCumulative = null;
  }

  const breakevenRange =
    breakevenQuota > 0 ? breakevenQuota + Math.max(12, Math.round(breakevenQuota * 0.08)) : 0;
  const maxShow = Math.min(series.quotas.length, Math.max(highlightQuota * 2, breakevenRange, 48));
  if (maxShow <= 0) return;

  const labels = series.quotas.slice(0, maxShow);
  const diffs = series.diffs.slice(0, maxShow);
  const amortBenefits = series.amortBenefits.slice(0, maxShow);
  const savingsBenefits = series.savingsBenefits.slice(0, maxShow);

  const tokens = readThemeTokens();
  const diffColors = diffs.map((d) => (d >= 0 ? tokens.barAmort : tokens.barSavings));
  const systemFont =
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  chartPerQuota = new Chart(diffCanvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Ventaja de amortizar vs. cuenta',
          data: diffs,
          backgroundColor: diffColors,
          borderRadius: 3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 220 },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => `Cuota ${items[0]?.label ?? ''}`,
            label: (item) => {
              const v = item.parsed.y ?? 0;
              return v >= 0
                ? `Amortizar gana: +${fmtMoney(v, currency)}`
                : `${alternativeShortLabel} gana: +${fmtMoney(Math.abs(v), currency)}`;
            },
          },
        },
      },
      scales: {
        x: {
          title: {
            display: true,
            text: 'Cuotas amortizadas',
            color: tokens.text,
            font: { family: systemFont, size: 11 },
          },
          ticks: { color: tokens.text, font: { family: systemFont, size: 10 }, maxTicksLimit: 14 },
          grid: { color: tokens.grid },
        },
        y: {
          ticks: {
            color: tokens.text,
            font: { family: systemFont, size: 10 },
            callback: (value) => fmtNumber(Number(value), 0),
          },
          grid: { color: tokens.grid },
        },
      },
    },
  });

  chartCumulative = new Chart(cumCanvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Beneficio por amortizar',
          data: amortBenefits,
          borderColor: tokens.amort,
          backgroundColor: tokens.amortBg,
          borderWidth: 2,
          fill: true,
          tension: 0.25,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
        {
          label: `Retorno neto (${alternativeShortLabel})`,
          data: savingsBenefits,
          borderColor: tokens.savings,
          backgroundColor: tokens.savingsBg,
          borderWidth: 2,
          fill: true,
          tension: 0.25,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 220 },
      interaction: { intersect: false, mode: 'index' },
      plugins: {
        legend: {
          labels: { color: tokens.text, font: { family: systemFont, size: 12 } },
        },
        tooltip: {
          callbacks: {
            title: (items) => `${items[0]?.label ?? ''} cuotas amortizadas`,
            label: (item) => `${item.dataset.label ?? ''}: ${fmtMoney(item.parsed.y ?? 0, currency)}`,
          },
        },
      },
      scales: {
        x: {
          title: {
            display: true,
            text: 'Cuotas amortizadas',
            color: tokens.text,
            font: { family: systemFont, size: 11 },
          },
          ticks: { color: tokens.text, font: { family: systemFont, size: 10 }, maxTicksLimit: 14 },
          grid: { color: tokens.grid },
        },
        y: {
          ticks: {
            color: tokens.text,
            font: { family: systemFont, size: 10 },
            callback: (value) => fmtNumber(Number(value), 0),
          },
          grid: { color: tokens.grid },
        },
      },
    },
  });
}

export function destroyCharts(): void {
  if (chartPerQuota) {
    chartPerQuota.destroy();
    chartPerQuota = null;
  }
  if (chartCumulative) {
    chartCumulative.destroy();
    chartCumulative = null;
  }
}
