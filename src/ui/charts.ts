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
let activeCurrency: CurrencyCode = 'EUR';
let activeAltLabel = 'Alternativa';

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
    text: pick('--text-secondary', '#8e8e93'),
    grid: pick('--chart-grid', 'rgba(142, 142, 147, 0.16)'),
    amort: pick('--accent-green', '#30d158'),
    amortBg: pick('--accent-green-soft', 'rgba(48, 209, 88, 0.18)'),
    savings: pick('--accent-indigo', '#5e5ce6'),
    savingsBg: pick('--accent-indigo-soft', 'rgba(94, 92, 230, 0.18)'),
    barAmort: pick('--chart-bar-amort', 'rgba(48, 209, 88, 0.82)'),
    barSavings: pick('--chart-bar-savings', 'rgba(94, 92, 230, 0.82)'),
  };
}

function isCanvasVisible(canvas: HTMLCanvasElement | null): canvas is HTMLCanvasElement {
  return Boolean(canvas && canvas.offsetParent !== null && canvas.clientWidth > 0);
}

/**
 * Render or update both charts IN PLACE (no destroy/recreate churn during rapid
 * slider dragging or stepper taps) and skip hidden canvases to save mobile GPU RAM.
 */
export function renderCharts(
  series: BreakevenSeries,
  highlightQuota: number,
  breakevenQuota: number,
  currency: CurrencyCode,
  alternativeShortLabel = 'Alternativa',
): void {
  const diffCanvas = document.getElementById('chart-per-quota') as HTMLCanvasElement | null;
  const cumCanvas = document.getElementById('chart-cumulative') as HTMLCanvasElement | null;
  if (!diffCanvas && !cumCanvas) return;

  activeCurrency = currency;
  activeAltLabel = alternativeShortLabel;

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
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, system-ui, sans-serif';

  // Chart 1: Per-quota advantage (only in Completo mode when visible)
  if (isCanvasVisible(diffCanvas)) {
    if (chartPerQuota && chartPerQuota.canvas === diffCanvas) {
      chartPerQuota.data.labels = labels;
      const ds = chartPerQuota.data.datasets[0]!;
      ds.data = diffs;
      ds.backgroundColor = diffColors;
      const xScale = chartPerQuota.options.scales?.x;
      const yScale = chartPerQuota.options.scales?.y;
      if (xScale?.ticks) xScale.ticks.color = tokens.text;
      if (xScale?.grid) xScale.grid.color = tokens.grid;
      if (xScale && 'title' in xScale && xScale.title) xScale.title.color = tokens.text;
      if (yScale?.ticks) yScale.ticks.color = tokens.text;
      if (yScale?.grid) yScale.grid.color = tokens.grid;
      chartPerQuota.update('none');
    } else {
      if (chartPerQuota) {
        chartPerQuota.destroy();
        chartPerQuota = null;
      }
      chartPerQuota = new Chart(diffCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'Ventaja de amortizar vs. alternativa',
              data: diffs,
              backgroundColor: diffColors,
              borderRadius: 6,
              borderSkipped: false,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => `Cuota ${items[0]?.label ?? ''}`,
                label: (item) => {
                  const v = item.parsed.y ?? 0;
                  return v >= 0
                    ? `Amortizar gana: +${fmtMoney(v, activeCurrency)}`
                    : `${activeAltLabel} gana: +${fmtMoney(Math.abs(v), activeCurrency)}`;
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
    }
  }

  // Chart 2: Cumulative benefit comparison (visible in Step 6 & Completo)
  if (isCanvasVisible(cumCanvas)) {
    if (chartCumulative && chartCumulative.canvas === cumCanvas) {
      chartCumulative.data.labels = labels;
      const dsAmort = chartCumulative.data.datasets[0]!;
      dsAmort.data = amortBenefits;
      dsAmort.borderColor = tokens.amort;
      dsAmort.backgroundColor = tokens.amortBg;
      const dsSav = chartCumulative.data.datasets[1]!;
      dsSav.label = `Retorno neto (${alternativeShortLabel})`;
      dsSav.data = savingsBenefits;
      dsSav.borderColor = tokens.savings;
      dsSav.backgroundColor = tokens.savingsBg;
      const legendLabels = chartCumulative.options.plugins?.legend?.labels;
      if (legendLabels) legendLabels.color = tokens.text;
      const xScale = chartCumulative.options.scales?.x;
      const yScale = chartCumulative.options.scales?.y;
      if (xScale?.ticks) xScale.ticks.color = tokens.text;
      if (xScale?.grid) xScale.grid.color = tokens.grid;
      if (xScale && 'title' in xScale && xScale.title) xScale.title.color = tokens.text;
      if (yScale?.ticks) yScale.ticks.color = tokens.text;
      if (yScale?.grid) yScale.grid.color = tokens.grid;
      chartCumulative.update('none');
    } else {
      if (chartCumulative) {
        chartCumulative.destroy();
        chartCumulative = null;
      }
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
              borderWidth: 2.5,
              fill: true,
              tension: 0.34,
              pointRadius: 0,
              pointHoverRadius: 6,
            },
            {
              label: `Retorno neto (${alternativeShortLabel})`,
              data: savingsBenefits,
              borderColor: tokens.savings,
              backgroundColor: tokens.savingsBg,
              borderWidth: 2.5,
              fill: true,
              tension: 0.34,
              pointRadius: 0,
              pointHoverRadius: 6,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { intersect: false, mode: 'index' },
          plugins: {
            legend: {
              labels: { color: tokens.text, font: { family: systemFont, size: 12 } },
            },
            tooltip: {
              callbacks: {
                title: (items) => `${items[0]?.label ?? ''} cuotas amortizadas`,
                label: (item) => `${item.dataset.label ?? ''}: ${fmtMoney(item.parsed.y ?? 0, activeCurrency)}`,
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
  }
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
