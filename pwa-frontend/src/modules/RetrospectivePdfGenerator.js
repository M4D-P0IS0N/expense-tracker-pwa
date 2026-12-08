import { escapeHtml } from '../utils/escapeHtml.js';
import {
  getEffectiveTransactionAmount,
  shouldApplySplitByTwo,
  shouldIgnoreThirdParty,
} from '../utils/splitTransactionAmount.js';
import {
  buildCategoryBreakdownData,
  buildSubcategoryRankingData,
  normalizeCategory,
  normalizeSubcategory,
} from '../utils/categoryUtils.js';
import { parseReportDateParts } from './MonthlyPdfGenerator.js';

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const MONTH_SHORT_NAMES = [
  'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez',
];

const CHART_PALETTE = [
  '#4f46e5', '#ec4899', '#0ea5e9', '#10b981', '#f59e0b',
  '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#64748b',
];

const SUB_PALETTE = [
  '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899',
  '#8b5cf6', '#14b8a6', '#f97316', '#64748b',
];

function formatCurrency(val) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(val) || 0);
}

function formatCompactCurrency(val) {
  const num = Number(val) || 0;
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 1000) {
    return `${sign}R$ ${(abs / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k`;
  }
  return `${sign}R$ ${Math.round(abs).toLocaleString('pt-BR')}`;
}

function formatCompactAxisNumber(val) {
  const num = Number(val) || 0;
  if (num >= 1000) {
    return `${(num / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k`;
  }
  return Math.round(num).toLocaleString('pt-BR');
}

function formatAxisCurrency(val) {
  const num = Number(val) || 0;
  return `R$ ${Math.round(num).toLocaleString('pt-BR')}`;
}

function formatTableValueCompact(val) {
  const num = Number(val) || 0;
  if (num <= 0) return '—';
  if (num < 100) {
    return num.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  return Math.round(num).toLocaleString('pt-BR');
}

function formatPct(val, digits = 1) {
  return `${(Number(val) || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

function drawRoundedBar(ctx, x, y, width, height, radius) {
  if (width <= 0 || height <= 0) return;
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x, y + height);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height);
  ctx.closePath();
  ctx.fill();
}

function computeNiceScaleMax(rawMax, steps = 5) {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 1000;
  const padded = rawMax * 1.15;
  const roughStep = padded / steps;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;
  let niceUnit = 1;
  if (normalized <= 1) niceUnit = 1;
  else if (normalized <= 2) niceUnit = 2;
  else if (normalized <= 2.5) niceUnit = 2.5;
  else if (normalized <= 5) niceUnit = 5;
  else niceUnit = 10;
  return niceUnit * magnitude * steps;
}

/**
 * Renders a 2x-DPI grouped bar chart (Income vs Expense per month) with:
 * - Nice-step R$ currency values on the Y-axis
 * - Non-overlapping bar value readouts
 * - Aligned exact Rec (R$) / Desp (R$) row directly beneath each month column
 * - Dashed average expense reference line
 */
function renderMonthlyBarChart(monthlyStats, avgActiveExpense) {
  const dpr = 2;
  const width = 760;
  const height = 316;
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.fillRect !== 'function') return canvas.toDataURL('image/png');
  if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const padLeft = 74;
  const padRight = 16;
  const padTop = 44;
  const padBottom = 68;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let rawMax = 0;
  monthlyStats.forEach((s) => {
    if (s.income > rawMax) rawMax = s.income;
    if (s.expense > rawMax) rawMax = s.expense;
  });
  if (avgActiveExpense > rawMax) rawMax = avgActiveExpense;

  const gridRows = 5;
  const maxVal = computeNiceScaleMax(rawMax, gridRows);

  // Horizontal gridlines & formatted R$ Y-axis values
  ctx.strokeStyle = '#eef2f6';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#475569';
  ctx.font = '600 9.5px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= gridRows; i++) {
    const yVal = (maxVal / gridRows) * i;
    const yPos = padTop + plotH - (i / gridRows) * plotH;
    ctx.beginPath();
    ctx.moveTo(padLeft, yPos);
    ctx.lineTo(width - padRight, yPos);
    ctx.stroke();

    ctx.fillText(formatAxisCurrency(yVal), padLeft - 8, yPos);
  }

  // Y-axis baseline border
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padLeft, padTop);
  ctx.lineTo(padLeft, padTop + plotH);
  ctx.lineTo(width - padRight, padTop + plotH);
  ctx.stroke();

  // Legend
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(padLeft + 6, 14, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('Receitas', padLeft + 16, 14);

  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(padLeft + 88, 14, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.fillText('Despesas', padLeft + 98, 14);

  if (avgActiveExpense > 0) {
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft + 174, 14);
    ctx.lineTo(padLeft + 196, 14);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    ctx.fillStyle = '#92400e';
    ctx.font = '600 10.5px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`Média Desp. (${formatCurrency(avgActiveExpense)})`, padLeft + 202, 14);
  }

  // Row headers for aligned exact monthly values below the X-axis
  const monthLabelY = padTop + plotH + 15;
  const incomeRowY = padTop + plotH + 33;
  const expenseRowY = padTop + plotH + 49;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(padLeft, padTop + plotH + 24, plotW, 34);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padLeft, padTop + plotH + 24);
  ctx.lineTo(width - padRight, padTop + plotH + 24);
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = '700 8.5px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#047857';
  ctx.fillText('Rec (R$)', padLeft - 8, incomeRowY);
  ctx.fillStyle = '#b91c1c';
  ctx.fillText('Desp (R$)', padLeft - 8, expenseRowY);

  const numMonths = Math.max(1, monthlyStats.length);
  const groupW = plotW / numMonths;
  const barGap = 3;
  const barW = Math.max(7, Math.min(20, (groupW - 14) / 2));

  monthlyStats.forEach((stat, idx) => {
    const centerX = padLeft + idx * groupW + groupW / 2;
    const incomeX = centerX - barW - barGap / 2;
    const expenseX = centerX + barGap / 2;

    const incomeH = (stat.income / maxVal) * plotH;
    const expenseH = (stat.expense / maxVal) * plotH;
    const incomeTopY = padTop + plotH - incomeH;
    const expenseTopY = padTop + plotH - expenseH;

    if (incomeH > 0) {
      ctx.fillStyle = '#10b981';
      drawRoundedBar(ctx, incomeX, incomeTopY, barW, incomeH, 4);
    }

    if (expenseH > 0) {
      ctx.fillStyle = '#ef4444';
      drawRoundedBar(ctx, expenseX, expenseTopY, barW, expenseH, 4);
    }

    // Compact bar-top labels (staggered slightly when heights are very close to avoid overlap)
    const closeHeights = incomeH > 0 && expenseH > 0 && Math.abs(incomeTopY - expenseTopY) < 12;
    ctx.font = '700 8px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    if (stat.income > 0) {
      const labelY = closeHeights && incomeTopY <= expenseTopY ? Math.max(padTop - 4, incomeTopY - 11) : Math.max(padTop - 4, incomeTopY - 3);
      ctx.fillStyle = '#047857';
      ctx.fillText(formatCompactAxisNumber(stat.income), incomeX + barW / 2, labelY);
    }
    if (stat.expense > 0) {
      const labelY = closeHeights && expenseTopY < incomeTopY ? Math.max(padTop - 4, expenseTopY - 11) : Math.max(padTop - 4, expenseTopY - 3);
      ctx.fillStyle = '#b91c1c';
      ctx.fillText(formatCompactAxisNumber(stat.expense), expenseX + barW / 2, labelY);
    }

    // X-axis month name
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(stat.monthName, centerX, monthLabelY);

    // Aligned exact monthly income & expense values directly under each month column
    ctx.font = '600 8.5px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = stat.income > 0 ? '#047857' : '#94a3b8';
    ctx.fillText(formatTableValueCompact(stat.income), centerX, incomeRowY);

    ctx.fillStyle = stat.expense > 0 ? '#b91c1c' : '#94a3b8';
    ctx.fillText(formatTableValueCompact(stat.expense), centerX, expenseRowY);
  });

  // Dashed average expense reference line
  if (avgActiveExpense > 0) {
    const avgY = padTop + plotH - (avgActiveExpense / maxVal) * plotH;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, avgY);
    ctx.lineTo(width - padRight, avgY);
    ctx.stroke();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
  }

  return canvas.toDataURL('image/png');
}

/**
 * Renders a 2x-DPI cumulative net balance evolution line chart across months.
 */
function renderCumulativeBalanceChart(monthlyStats) {
  const dpr = 2;
  const width = 430;
  const height = 240;
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.fillRect !== 'function') return canvas.toDataURL('image/png');
  if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const padLeft = 62;
  const padRight = 18;
  const padTop = 26;
  const padBottom = 36;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = monthlyStats.map((s) => s.cumulativeBalance);
  let minVal = Math.min(0, ...values);
  let maxVal = Math.max(0, ...values);
  if (maxVal === minVal) {
    maxVal += 500;
    minVal -= 500;
  } else {
    const span = maxVal - minVal;
    maxVal += span * 0.14;
    if (minVal < 0) minVal -= span * 0.14;
  }

  const range = maxVal - minVal;
  const toY = (val) => padTop + plotH - ((val - minVal) / range) * plotH;

  // Gridlines
  const steps = 4;
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#64748b';
  ctx.font = '500 9.5px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= steps; i++) {
    const val = minVal + (range / steps) * i;
    const y = toY(val);
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();
    ctx.fillText(formatCompactCurrency(val), padLeft - 6, y);
  }

  // Zero baseline
  const zeroY = toY(0);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(padLeft, zeroY);
  ctx.lineTo(width - padRight, zeroY);
  ctx.stroke();
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

  const count = monthlyStats.length;
  const getX = (idx) => (count === 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW);

  const finalBalance = values[values.length - 1] || 0;
  const lineColor = finalBalance >= 0 ? '#4f46e5' : '#e11d48';
  const areaColor = finalBalance >= 0 ? 'rgba(79, 70, 229, 0.10)' : 'rgba(225, 29, 72, 0.10)';

  if (count > 1) {
    ctx.beginPath();
    ctx.moveTo(getX(0), zeroY);
    monthlyStats.forEach((s, idx) => {
      ctx.lineTo(getX(idx), toY(s.cumulativeBalance));
    });
    ctx.lineTo(getX(count - 1), zeroY);
    ctx.closePath();
    ctx.fillStyle = areaColor;
    ctx.fill();
  }

  // Curve line
  ctx.beginPath();
  monthlyStats.forEach((s, idx) => {
    const x = getX(idx);
    const y = toY(s.cumulativeBalance);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Points & X labels
  monthlyStats.forEach((s, idx) => {
    const x = getX(idx);
    const y = toY(s.cumulativeBalance);

    ctx.beginPath();
    ctx.arc(x, y, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = s.cumulativeBalance >= 0 ? '#4f46e5' : '#e11d48';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.font = '600 9.5px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(s.monthName, x, padTop + plotH + 15);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Renders a 2x-DPI doughnut chart for annual category or subcategory breakdown.
 */
function renderDoughnutChart(rawEntries, centerSubtitle = 'SAÍDAS NO ANO', emptyLabel = 'Sem despesas registradas no ano') {
  const positive = rawEntries.filter((c) => c.value > 0).sort((a, b) => b.value - a.value);
  const maxSlices = 7;
  const slices = positive.length <= maxSlices
    ? positive
    : [
        ...positive.slice(0, maxSlices - 1),
        {
          label: `Outras (${positive.length - (maxSlices - 1)})`,
          value: positive.slice(maxSlices - 1).reduce((acc, c) => acc + c.value, 0),
        },
      ];

  const total = slices.reduce((acc, s) => acc + s.value, 0);
  const dpr = 2;
  const width = 430;
  const height = Math.max(236, slices.length * 26 + 34);
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.fillRect !== 'function') return canvas.toDataURL('image/png');
  if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (total <= 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emptyLabel, width / 2, height / 2);
    return canvas.toDataURL('image/png');
  }

  const centerX = 94;
  const centerY = height / 2;
  const outerRadius = 76;
  const innerRadius = 48;

  let currentAngle = -0.5 * Math.PI;
  slices.forEach((slice, i) => {
    const sliceAngle = (slice.value / total) * 2 * Math.PI;
    ctx.beginPath();
    ctx.arc(centerX, centerY, outerRadius, currentAngle, currentAngle + sliceAngle);
    ctx.arc(centerX, centerY, innerRadius, currentAngle + sliceAngle, currentAngle, true);
    ctx.closePath();
    ctx.fillStyle = CHART_PALETTE[i % CHART_PALETTE.length];
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    currentAngle += sliceAngle;
  });

  // Center readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#64748b';
  ctx.font = '700 9px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(centerSubtitle.toUpperCase(), centerX, centerY - 9);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 12.5px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(formatCompactCurrency(total), centerX, centerY + 8);

  // Right-side legend
  const legendX = 188;
  const startY = Math.max(20, (height - slices.length * 26) / 2 + 10);
  ctx.textAlign = 'left';

  slices.forEach((slice, i) => {
    const itemY = startY + i * 26;
    const pct = ((slice.value / total) * 100).toFixed(1).replace('.', ',');
    const shortLabel = slice.label.length > 20 ? `${slice.label.slice(0, 19)}…` : slice.label;

    ctx.beginPath();
    ctx.arc(legendX + 5, itemY, 5, 0, Math.PI * 2);
    ctx.fillStyle = CHART_PALETTE[i % CHART_PALETTE.length];
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${shortLabel} (${pct}%)`, legendX + 16, itemY - 4);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 9.5px "Segoe UI", system-ui, sans-serif';
    const metaSuffix = slice.meta ? ` • ${slice.meta.length > 15 ? `${slice.meta.slice(0, 14)}…` : slice.meta}` : '';
    ctx.fillText(`${formatCurrency(slice.value)}${metaSuffix}`, legendX + 16, itemY + 8);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Computes annual evolution metadata (monthly series, peak, active months, 2nd vs 1st half trend)
 * for a list of expense transactions.
 */
function computeAnnualEvolutionSeries(txList, endMonthNumber, isSplitByTwoEnabled) {
  const monthlySeries = new Array(endMonthNumber).fill(0);

  txList.forEach((tx) => {
    const parts = parseReportDateParts(tx?.date);
    if (!parts || parts.month < 1 || parts.month > endMonthNumber) return;
    const amt = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
    if (amt > 0) {
      monthlySeries[parts.month - 1] += amt;
    }
  });

  let peakMonthIdx = 0;
  let peakAmount = 0;
  let activeMonths = 0;
  const activeValues = [];

  monthlySeries.forEach((val, idx) => {
    if (val > 0) {
      activeMonths += 1;
      activeValues.push(val);
    }
    if (val > peakAmount) {
      peakAmount = val;
      peakMonthIdx = idx;
    }
  });

  let trendDeltaPct = null;
  if (activeValues.length >= 2) {
    const mid = Math.floor(activeValues.length / 2);
    const firstAvg = activeValues.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
    const secondHalf = activeValues.slice(mid);
    const secondAvg = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
    if (firstAvg > 0) {
      trendDeltaPct = ((secondAvg - firstAvg) / firstAvg) * 100;
    }
  }

  return {
    monthlySeries,
    activeMonths,
    peakMonthIdx,
    peakMonthName: MONTH_SHORT_NAMES[peakMonthIdx] || 'Jan',
    peakAmount,
    trendDeltaPct,
  };
}

/**
 * Renders a crisp vector inline SVG mini-bar sparkline showing a subcategory's
 * evolution across the months of the year.
 */
function renderEvolutionSparklineSvg(evolution, color) {
  const series = evolution?.monthlySeries || [];
  const count = Math.max(1, series.length);
  const maxVal = Math.max(...series, 1);
  const svgW = 108;
  const svgH = 26;
  const padX = 2;
  const padTop = 3;
  const padBottom = 3;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padTop - padBottom;
  const slotW = plotW / count;
  const barW = Math.max(3, Math.min(8, slotW - 2));

  const bars = series
    .map((val, idx) => {
      const x = padX + idx * slotW + (slotW - barW) / 2;
      if (val <= 0) {
        const y = padTop + plotH - 2;
        return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" fill="#e2e8f0" />`;
      }
      const h = Math.max(3, (val / maxVal) * plotH);
      const y = padTop + plotH - h;
      const isPeak = idx === evolution.peakMonthIdx && evolution.peakAmount > 0;
      const opacity = isPeak ? '1' : '0.62';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${color}" fill-opacity="${opacity}" />`;
    })
    .join('');

  return `<svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="Evolução mensal ao longo do ano" style="display:block;">
    <line x1="${padX}" y1="${(padTop + plotH).toFixed(1)}" x2="${(svgW - padX).toFixed(1)}" y2="${(padTop + plotH).toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />
    ${bars}
  </svg>`;
}

function formatEvolutionMetaHtml(evolution, endMonthNumber) {
  if (!evolution || evolution.peakAmount <= 0) {
    return '<span class="muted">Sem evolução</span>';
  }
  let trendSpan = `<span class="muted">${evolution.activeMonths}/${endMonthNumber}m</span>`;
  if (evolution.trendDeltaPct !== null) {
    if (evolution.trendDeltaPct >= 5) {
      trendSpan = `<span style="color:#dc2626; font-weight:700;">↑ +${escapeHtml(formatPct(evolution.trendDeltaPct, 0))}</span>`;
    } else if (evolution.trendDeltaPct <= -5) {
      trendSpan = `<span style="color:#059669; font-weight:700;">↓ ${escapeHtml(formatPct(Math.abs(evolution.trendDeltaPct), 0))}</span>`;
    } else {
      trendSpan = '<span style="color:#4f46e5; font-weight:600;">→ Estável</span>';
    }
  }
  return `<div class="evo-meta">Pico: <strong>${escapeHtml(evolution.peakMonthName)}</strong> (${escapeHtml(formatCompactCurrency(evolution.peakAmount))}) • ${trendSpan}</div>`;
}

/**
 * Pure analytics builder for the Annual Retrospective report.
 */
export function buildRetrospectiveAnalytics({
  allTransactions = [],
  isSplitByTwoEnabled = false,
  selectedYear = null,
  now = new Date(),
}) {
  const realCurrentYear = now.getFullYear();
  const targetYear = Number.isInteger(selectedYear) ? selectedYear : realCurrentYear;
  const endMonthNumber = targetYear < realCurrentYear ? 12 : targetYear > realCurrentYear ? 12 : now.getMonth() + 1;
  const endMonthName = MONTH_NAMES[endMonthNumber - 1];

  const yearTransactions = [];
  allTransactions.forEach((tx) => {
    const parts = parseReportDateParts(tx?.date);
    if (!parts) return;
    if (parts.year === targetYear && parts.month >= 1 && parts.month <= endMonthNumber) {
      yearTransactions.push({ tx, parts });
    }
  });

  const monthlyStats = Array.from({ length: endMonthNumber }, (_, i) => ({
    monthNumber: i + 1,
    monthName: MONTH_SHORT_NAMES[i],
    fullMonthName: MONTH_NAMES[i],
    income: 0,
    expense: 0,
    grossExpense: 0,
    balance: 0,
    cumulativeBalance: 0,
    expenseMoMPct: null,
    count: 0,
    splitCount: 0,
  }));

  let totalYearIncome = 0;
  let totalYearExpense = 0;
  let grossYearExpense = 0;
  let incomeTxCount = 0;
  let activeExpenseTxCount = 0;
  let halvedTxCount = 0;
  let ignoredThirdPartyTxCount = 0;

  let recurringExpense = 0;
  let recurringCount = 0;
  let installmentExpense = 0;
  let installmentCount = 0;
  let variableExpense = 0;
  let variableCount = 0;

  // All expenses are credit card; compare Parceladas vs À Vista
  let installmentTotalExpense = 0;
  let installmentTotalCount = 0;
  let spotTotalExpense = 0;
  let spotTotalCount = 0;

  let definedCardsExpense = 0;
  const cardsMap = new Map();
  const expenseItems = [];

  yearTransactions.forEach(({ tx, parts }) => {
    const mIdx = parts.month - 1;
    const rawAmount = Number(tx.amount) || 0;
    const effectiveAmount = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
    const isHalved = shouldApplySplitByTwo(tx, isSplitByTwoEnabled);
    const isIgnoredThirdParty = shouldIgnoreThirdParty(tx, isSplitByTwoEnabled);

    monthlyStats[mIdx].count += 1;
    if (isHalved || isIgnoredThirdParty) {
      monthlyStats[mIdx].splitCount += 1;
    }

    if (tx.type === 'Income') {
      monthlyStats[mIdx].income += effectiveAmount;
      totalYearIncome += effectiveAmount;
      incomeTxCount += 1;
    } else if (tx.type === 'Expense') {
      monthlyStats[mIdx].expense += effectiveAmount;
      monthlyStats[mIdx].grossExpense += rawAmount;
      totalYearExpense += effectiveAmount;
      grossYearExpense += rawAmount;

      if (isHalved) halvedTxCount += 1;
      if (isIgnoredThirdParty) ignoredThirdPartyTxCount += 1;
      if (effectiveAmount > 0) activeExpenseTxCount += 1;

      const isInstallment = (tx.total_installments || 1) > 1;
      if (isInstallment) {
        installmentTotalExpense += effectiveAmount;
        if (effectiveAmount > 0) installmentTotalCount += 1;
      } else {
        spotTotalExpense += effectiveAmount;
        if (effectiveAmount > 0) spotTotalCount += 1;
      }

      if (tx.is_recurring) {
        recurringExpense += effectiveAmount;
        if (effectiveAmount > 0) recurringCount += 1;
      } else if (isInstallment) {
        installmentExpense += effectiveAmount;
        if (effectiveAmount > 0) installmentCount += 1;
      } else {
        variableExpense += effectiveAmount;
        if (effectiveAmount > 0) variableCount += 1;
      }

      if (tx.credit_card_name && String(tx.credit_card_name).trim()) {
        definedCardsExpense += effectiveAmount;
        const cardKey = String(tx.credit_card_name).trim();
        if (!cardsMap.has(cardKey)) {
          cardsMap.set(cardKey, {
            name: cardKey,
            amount: 0,
            count: 0,
            installmentAmount: 0,
            spotAmount: 0,
          });
        }
        const card = cardsMap.get(cardKey);
        card.amount += effectiveAmount;
        if (effectiveAmount > 0) card.count += 1;
        if (isInstallment) card.installmentAmount += effectiveAmount;
        else card.spotAmount += effectiveAmount;
      }

      expenseItems.push({
        tx,
        parts,
        rawAmount,
        effectiveAmount,
        isHalved,
        isIgnoredThirdParty,
      });
    }
  });

  let runningCumulative = 0;
  let prevExpenseForMoM = null;
  let surplusMonthsCount = 0;
  let deficitMonthsCount = 0;
  let activeMonthsCount = 0;
  let currentSurplusStreak = 0;
  let maxSurplusStreak = 0;

  monthlyStats.forEach((s) => {
    s.balance = s.income - s.expense;
    runningCumulative += s.balance;
    s.cumulativeBalance = runningCumulative;

    if (prevExpenseForMoM !== null && prevExpenseForMoM > 0 && s.count > 0) {
      s.expenseMoMPct = ((s.expense - prevExpenseForMoM) / prevExpenseForMoM) * 100;
    }
    if (s.expense > 0) {
      prevExpenseForMoM = s.expense;
    }

    const isActive = s.count > 0 || s.income > 0 || s.expense > 0;
    if (isActive) {
      activeMonthsCount += 1;
      if (s.balance >= 0) {
        surplusMonthsCount += 1;
        currentSurplusStreak += 1;
        if (currentSurplusStreak > maxSurplusStreak) maxSurplusStreak = currentSurplusStreak;
      } else {
        deficitMonthsCount += 1;
        currentSurplusStreak = 0;
      }
    }
  });

  const divisorMonths = Math.max(1, activeMonthsCount || endMonthNumber);
  const totalYearBalance = totalYearIncome - totalYearExpense;
  const monthlyAvgIncome = totalYearIncome / endMonthNumber;
  const monthlyAvgExpense = totalYearExpense / endMonthNumber;
  const activeMonthlyAvgExpense = totalYearExpense / divisorMonths;
  const savingsRateNum = totalYearIncome > 0 ? ((totalYearIncome - totalYearExpense) / totalYearIncome) * 100 : null;
  const sharedReliefAmount = Math.max(0, grossYearExpense - totalYearExpense);

  const rigidityPct = totalYearExpense > 0 ? ((recurringExpense + installmentExpense) / totalYearExpense) * 100 : 0;
  const recurringSharePct = totalYearExpense > 0 ? (recurringExpense / totalYearExpense) * 100 : 0;
  const installmentSharePct = totalYearExpense > 0 ? (installmentTotalExpense / totalYearExpense) * 100 : 0;
  const spotSharePct = totalYearExpense > 0 ? (spotTotalExpense / totalYearExpense) * 100 : 0;

  // Record Months & Trend Analysis
  const activeMonthsList = monthlyStats.filter((s) => s.count > 0 || s.income > 0 || s.expense > 0);
  const expenseActiveMonths = monthlyStats.filter((s) => s.expense > 0);

  let highestExpenseMonth = monthlyStats[0];
  monthlyStats.forEach((s) => {
    if (s.expense > highestExpenseMonth.expense) highestExpenseMonth = s;
  });

  let lowestExpenseMonth = expenseActiveMonths.length > 0 ? expenseActiveMonths[0] : monthlyStats[0];
  expenseActiveMonths.forEach((s) => {
    if (s.expense < lowestExpenseMonth.expense) lowestExpenseMonth = s;
  });

  let bestBalanceMonth = activeMonthsList.length > 0 ? activeMonthsList[0] : monthlyStats[0];
  activeMonthsList.forEach((s) => {
    if (s.balance > bestBalanceMonth.balance) bestBalanceMonth = s;
  });

  // Spending trajectory: compare 2nd half of active expense months vs 1st half
  let trendDeltaPct = null;
  if (expenseActiveMonths.length >= 2) {
    const mid = Math.floor(expenseActiveMonths.length / 2);
    const firstHalf = expenseActiveMonths.slice(0, mid);
    const secondHalf = expenseActiveMonths.slice(mid);
    const firstAvg = firstHalf.reduce((acc, m) => acc + m.expense, 0) / firstHalf.length;
    const secondAvg = secondHalf.reduce((acc, m) => acc + m.expense, 0) / secondHalf.length;
    if (firstAvg > 0) {
      trendDeltaPct = ((secondAvg - firstAvg) / firstAvg) * 100;
    }
  }

  // Category & Subcategory Breakdown across the year with per-subcategory ticket average and annual evolution
  const rawYearExpenseTxs = yearTransactions.filter(({ tx }) => tx.type === 'Expense').map(({ tx }) => tx);
  const { categories: categoryBreakdown } = buildCategoryBreakdownData(rawYearExpenseTxs, isSplitByTwoEnabled);
  const subcategoryRanking = buildSubcategoryRankingData(rawYearExpenseTxs, isSplitByTwoEnabled);

  const enrichedCategories = categoryBreakdown
    .filter((c) => c.amount > 0)
    .map((c) => {
      const activeCount = c.transactions.filter((t) => getEffectiveTransactionAmount(t, isSplitByTwoEnabled) > 0).length;
      const avgCatTicket = activeCount > 0 ? c.amount / activeCount : 0;
      const evolution = computeAnnualEvolutionSeries(c.transactions, endMonthNumber, isSplitByTwoEnabled);

      const subcategoriesDetailed = (c.subcategories || [])
        .filter((s) => s.amount > 0)
        .map((s) => {
          const subActiveCount = s.transactions.filter(
            (t) => getEffectiveTransactionAmount(t, isSplitByTwoEnabled) > 0
          ).length;
          const avgTicket = subActiveCount > 0 ? s.amount / subActiveCount : 0;
          const exactPercentOfCategory = c.amount > 0 ? (s.amount / c.amount) * 100 : 0;
          const exactPercentOfTotal = totalYearExpense > 0 ? (s.amount / totalYearExpense) * 100 : 0;
          const subEvolution = computeAnnualEvolutionSeries(s.transactions, endMonthNumber, isSplitByTwoEnabled);

          return {
            ...s,
            activeCount: subActiveCount,
            avgTicket,
            monthlyAverage: s.amount / endMonthNumber,
            exactPercentOfCategory,
            exactPercentOfTotal,
            evolution: subEvolution,
          };
        });

      const namedSubs = subcategoriesDetailed.filter((s) => !s.isUncategorized);

      return {
        ...c,
        activeCount,
        avgCatTicket,
        monthlyAverage: c.amount / endMonthNumber,
        evolution,
        subcategoriesDetailed,
        namedSubs,
      };
    });

  const enrichedSubcategories = subcategoryRanking.items
    .filter((item) => item.amount > 0)
    .map((item) => {
      const subActiveCount = item.transactions.filter(
        (t) => getEffectiveTransactionAmount(t, isSplitByTwoEnabled) > 0
      ).length;
      return {
        ...item,
        activeCount: subActiveCount,
        avgTicket: subActiveCount > 0 ? item.amount / subActiveCount : 0,
        monthlyAverage: item.amount / endMonthNumber,
        exactPercentOfTotal: totalYearExpense > 0 ? (item.amount / totalYearExpense) * 100 : 0,
      };
    });

  const top3CategoriesSum = enrichedCategories.slice(0, 3).reduce((acc, c) => acc + c.amount, 0);
  const paretoTop3Pct = totalYearExpense > 0 ? (top3CategoriesSum / totalYearExpense) * 100 : 0;

  const cardsBreakdown = Array.from(cardsMap.values())
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((card) => ({
      ...card,
      percentOfDefinedCards: definedCardsExpense > 0 ? (card.amount / definedCardsExpense) * 100 : 0,
      percentOfTotal: totalYearExpense > 0 ? (card.amount / totalYearExpense) * 100 : 0,
    }));

  // Top 10 largest expenses in the year
  const sortedExpenses = [...expenseItems].sort((a, b) => b.effectiveAmount - a.effectiveAmount);
  const positiveTop = sortedExpenses.filter((item) => item.effectiveAmount > 0);
  const topExpenses = (positiveTop.length > 0 ? positiveTop : sortedExpenses).slice(0, 10);

  // Executive Narrative Insights
  const insights = [];
  if (totalYearIncome > 0 && savingsRateNum !== null) {
    const tier = savingsRateNum >= 20
      ? 'excelente capacidade de acumulação'
      : savingsRateNum >= 10
        ? 'faixa saudável de formação de reserva'
        : savingsRateNum >= 0
          ? 'margem positiva porém estreita'
          : 'déficit acumulado no período';
    insights.push(
      `Resultado acumulado de <strong>${escapeHtml(formatCurrency(totalYearBalance))}</strong> (${escapeHtml(formatPct(savingsRateNum))} da renda anual — <em>${tier}</em>), com <strong>${surplusMonthsCount} de ${Math.max(1, activeMonthsCount)}</strong> meses ativos fechando no azul.`
    );
  } else if (totalYearExpense > 0) {
    insights.push(
      `Desembolso acumulado de <strong>${escapeHtml(formatCurrency(totalYearExpense))}</strong> no ano (média de <strong>${escapeHtml(formatCurrency(monthlyAvgExpense))}/mês</strong>), sem receitas lançadas no período.`
    );
  }

  if (trendDeltaPct !== null) {
    const dirText = trendDeltaPct <= -3
      ? `desaceleraram <strong>${escapeHtml(formatPct(Math.abs(trendDeltaPct)))}</strong>`
      : trendDeltaPct >= 3
        ? `aceleraram <strong>+${escapeHtml(formatPct(trendDeltaPct))}</strong>`
        : `permaneceram estáveis (<strong>${trendDeltaPct >= 0 ? '+' : ''}${escapeHtml(formatPct(trendDeltaPct))}</strong>)`;
    insights.push(
      `Trajetória de gastos: na metade mais recente dos meses ativos, suas despesas ${dirText} em comparação ao início do ciclo. O pico ocorreu em <strong>${escapeHtml(highestExpenseMonth.fullMonthName)}</strong> (${escapeHtml(formatCurrency(highestExpenseMonth.expense))}).`
    );
  } else if (highestExpenseMonth && highestExpenseMonth.expense > 0) {
    insights.push(
      `Média mensal de saídas em <strong>${escapeHtml(formatCurrency(monthlyAvgExpense))}</strong>, tendo <strong>${escapeHtml(highestExpenseMonth.fullMonthName)}</strong> como mês de maior pressão (${escapeHtml(formatCurrency(highestExpenseMonth.expense))}).`
    );
  }

  if (enrichedCategories.length > 0 && totalYearExpense > 0) {
    const topCat = enrichedCategories[0];
    const subLead = topCat.namedSubs.length > 0
      ? ` (liderada por <em>${escapeHtml(topCat.namedSubs[0].name)}</em>: ${escapeHtml(formatCurrency(topCat.namedSubs[0].amount))} • ${escapeHtml(formatPct(topCat.namedSubs[0].exactPercentOfCategory, 0))} da categoria)`
      : '';
    insights.push(
      `Concentração de Pareto: <strong>${escapeHtml(topCat.full)}</strong> liderou os gastos do ano com <strong>${escapeHtml(formatCurrency(topCat.amount))}</strong> (${topCat.percentOfTotal}%)${subLead}. As Top 3 categorias respondem por <strong>${escapeHtml(formatPct(paretoTop3Pct))}</strong> de todas as despesas.`
    );
  }

  if (totalYearExpense > 0) {
    insights.push(
      `Estrutura anual: <strong>${escapeHtml(formatPct(installmentSharePct))}</strong> das despesas foram parceladas (${escapeHtml(formatCurrency(installmentTotalExpense))}) e <strong>${escapeHtml(formatPct(spotSharePct))}</strong> à vista (${escapeHtml(formatCurrency(spotTotalExpense))}), com índice de rigidez de <strong>${escapeHtml(formatPct(rigidityPct))}</strong> (fixas + parceladas).`
    );
  }

  if (sharedReliefAmount > 0) {
    insights.push(
      `Despesas compartilhadas e reembolsáveis abateram <strong>${escapeHtml(formatCurrency(sharedReliefAmount))}</strong> do gasto bruto anual (${escapeHtml(formatCurrency(grossYearExpense))}) em ${halvedTxCount} divisões por 2 e ${ignoredThirdPartyTxCount} itens de terceiros.`
    );
  }

  return {
    targetYear,
    endMonthNumber,
    endMonthName,
    yearTransactionsCount: yearTransactions.length,
    incomeTxCount,
    activeExpenseTxCount,
    activeMonthsCount,
    surplusMonthsCount,
    deficitMonthsCount,
    maxSurplusStreak,
    monthlyStats,
    totalYearIncome,
    totalYearExpense,
    grossYearExpense,
    sharedReliefAmount,
    totalYearBalance,
    monthlyAvgIncome,
    monthlyAvgExpense,
    activeMonthlyAvgExpense,
    savingsRateNum,
    rigidityPct,
    recurringSharePct,
    installmentSharePct,
    spotSharePct,
    installmentTotalExpense,
    installmentTotalCount,
    spotTotalExpense,
    spotTotalCount,
    definedCardsExpense,
    paretoTop3Pct,
    recurringExpense,
    recurringCount,
    installmentExpense,
    installmentCount,
    variableExpense,
    variableCount,
    highestExpenseMonth,
    lowestExpenseMonth,
    bestBalanceMonth,
    trendDeltaPct,
    enrichedCategories,
    enrichedSubcategories,
    unassignedSubcategoryAmount: subcategoryRanking.unassignedAmount,
    cardsBreakdown,
    topExpenses,
    insights,
  };
}

export function buildRetrospectivePdfHtml(analytics) {
  const {
    targetYear,
    endMonthNumber,
    endMonthName,
    activeMonthsCount,
    surplusMonthsCount,
    maxSurplusStreak,
    monthlyStats,
    totalYearIncome,
    totalYearExpense,
    grossYearExpense,
    sharedReliefAmount,
    totalYearBalance,
    monthlyAvgIncome,
    monthlyAvgExpense,
    activeMonthlyAvgExpense,
    savingsRateNum,
    rigidityPct,
    recurringSharePct,
    installmentSharePct,
    spotSharePct,
    installmentTotalExpense,
    installmentTotalCount,
    spotTotalExpense,
    spotTotalCount,
    paretoTop3Pct,
    recurringExpense,
    recurringCount,
    installmentExpense,
    installmentCount,
    variableExpense,
    variableCount,
    highestExpenseMonth,
    lowestExpenseMonth,
    bestBalanceMonth,
    trendDeltaPct,
    enrichedCategories,
    enrichedSubcategories,
    unassignedSubcategoryAmount,
    cardsBreakdown,
    topExpenses,
    insights,
  } = analytics;

  const barChartDataUrl = renderMonthlyBarChart(monthlyStats, activeMonthlyAvgExpense);
  const cumulativeChartDataUrl = renderCumulativeBalanceChart(monthlyStats);
  const categoryChartDataUrl = renderDoughnutChart(
    enrichedCategories.map((c) => ({ label: c.name, value: c.amount })),
    'CATEGORIAS',
    'Sem despesas registradas no ano'
  );

  const subcategoryChartEntries = [
    ...enrichedSubcategories.map((s) => ({
      label: s.subcategoryName,
      value: s.amount,
      meta: s.categoryName,
    })),
    ...(enrichedSubcategories.length > 0 && unassignedSubcategoryAmount > 0
      ? [{ label: 'Sem subcategoria', value: unassignedSubcategoryAmount, meta: 'Não classificado' }]
      : []),
  ];
  const subcategoryChartDataUrl = subcategoryChartEntries.length > 0
    ? renderDoughnutChart(subcategoryChartEntries, 'SUBCATEGORIAS', 'Sem subcategorias informadas no ano')
    : '';

  const savingsRateStr = savingsRateNum !== null ? formatPct(savingsRateNum) : '0,0%';
  const savingsColor = savingsRateNum === null ? '#64748b' : savingsRateNum >= 15 ? '#059669' : savingsRateNum >= 0 ? '#4f46e5' : '#dc2626';
  const savingsStatusLabel = savingsRateNum === null
    ? 'Sem receita'
    : savingsRateNum >= 20
      ? 'Excelente retenção'
      : savingsRateNum >= 10
        ? 'Poupança saudável'
        : savingsRateNum >= 0
          ? 'Margem positiva'
          : 'Acima da receita';

  const peakVsAvgPct = activeMonthlyAvgExpense > 0 && highestExpenseMonth.expense > 0
    ? ((highestExpenseMonth.expense - activeMonthlyAvgExpense) / activeMonthlyAvgExpense) * 100
    : 0;

  let trendBadgeText = 'Base insuficiente (< 2 meses)';
  let trendColor = '#475569';
  if (trendDeltaPct !== null) {
    if (trendDeltaPct <= -3) {
      trendBadgeText = `↓ ${formatPct(Math.abs(trendDeltaPct))} (Desacelerando)`;
      trendColor = '#059669';
    } else if (trendDeltaPct >= 3) {
      trendBadgeText = `↑ +${formatPct(trendDeltaPct)} (Em alta)`;
      trendColor = '#dc2626';
    } else {
      trendBadgeText = `→ ${trendDeltaPct >= 0 ? '+' : ''}${formatPct(trendDeltaPct)} (Estável)`;
      trendColor = '#4f46e5';
    }
  }

  const topCatLeader = enrichedCategories[0] || null;
  const top3SubText = topCatLeader
    ? `Líder: ${topCatLeader.name} (${topCatLeader.percentOfTotal}%)`
    : 'Sem despesas registradas';

  const topSubcategoriesDistributionHtml = enrichedSubcategories.length > 0
    ? enrichedSubcategories
        .slice(0, 7)
        .map((sub, idx) => {
          const color = SUB_PALETTE[idx % SUB_PALETTE.length];
          const fillW = Math.min(100, Math.max(4, sub.exactPercentOfTotal));
          return `<div class="sub-dist-row">
            <div class="sub-dist-head">
              <div class="sub-dist-label">
                <span class="sub-dot" style="background:${color};"></span>
                <span class="fw-700" style="color:#0f172a;">${escapeHtml(sub.subcategoryName)}</span>
                <span class="sub-cat-pill">${escapeHtml(sub.categoryEmoji)} ${escapeHtml(sub.categoryName)}</span>
              </div>
              <div class="ta-right">
                <span class="fw-700">${escapeHtml(formatCurrency(sub.amount))}</span>
                <span class="muted"> (${escapeHtml(formatPct(sub.exactPercentOfTotal))})</span>
              </div>
            </div>
            <div class="bar-row">
              <div class="bar-track"><div class="bar-fill" style="width:${fillW.toFixed(1)}%; background:${color};"></div></div>
              <span class="sub-dist-ticket">Ticket: ${escapeHtml(formatCurrency(sub.avgTicket))}</span>
            </div>
          </div>`;
        })
        .join('')
    : '<div class="chart-empty">Nenhuma subcategoria informada nas despesas do ano.</div>';

  const monthlyRowsHtml = monthlyStats
    .map((s) => {
      const balColor = s.balance >= 0 ? '#059669' : '#dc2626';
      const cumColor = s.cumulativeBalance >= 0 ? '#334155' : '#dc2626';
      const monthSavingsPct = s.income > 0 ? formatPct(((s.income - s.expense) / s.income) * 100) : '—';
      const splitBadge = s.splitCount > 0 ? ' <span class="tag tag-indigo">½</span>' : '';

      let momCell = '<span class="muted">—</span>';
      if (s.expenseMoMPct !== null) {
        const isUp = s.expenseMoMPct > 0.5;
        const isDown = s.expenseMoMPct < -0.5;
        const momColor = isUp ? '#dc2626' : isDown ? '#059669' : '#64748b';
        const arrow = isUp ? '↑ +' : isDown ? '↓ ' : '• ';
        momCell = `<span style="color:${momColor}; font-weight:700;">${arrow}${escapeHtml(formatPct(s.expenseMoMPct))}</span>`;
      }

      return `<tr class="${s.count === 0 ? 'row-muted' : ''}">
        <td class="fw-700">${escapeHtml(s.fullMonthName)}${splitBadge}</td>
        <td class="ta-right txt-green fw-600">${escapeHtml(formatCurrency(s.income))}</td>
        <td class="ta-right txt-red fw-600">${escapeHtml(formatCurrency(s.expense))}</td>
        <td class="ta-right">${momCell}</td>
        <td class="ta-right fw-700" style="color:${balColor};">${escapeHtml(formatCurrency(s.balance))}</td>
        <td class="ta-right fw-600" style="color:${cumColor};">${escapeHtml(formatCurrency(s.cumulativeBalance))}</td>
        <td class="ta-right fw-600">${escapeHtml(monthSavingsPct)}</td>
      </tr>`;
    })
    .join('');

  // Prominent Annual Category & Subcategories Cards with Per-Subcategory Ticket & Annual Evolution Sparklines (Item 5)
  const categoryBreakdownCardsHtml = enrichedCategories
    .map((cat, idx) => {
      const catColor = CHART_PALETTE[idx % CHART_PALETTE.length];
      const hasSubList = cat.subcategoriesDetailed && cat.subcategoriesDetailed.length > 0;

      const stackedBarHtml = hasSubList
        ? `<div class="cat-stacked-bar" aria-label="Composição de subcategorias em ${escapeHtml(cat.name)}">
            ${cat.subcategoriesDetailed
              .map((sub, subIdx) => {
                const subColor = sub.isUncategorized ? '#cbd5e1' : SUB_PALETTE[subIdx % SUB_PALETTE.length];
                const widthPct = Math.max(1.5, sub.exactPercentOfCategory);
                return `<div class="cat-stacked-seg" style="width:${widthPct.toFixed(2)}%; background:${subColor};" title="${escapeHtml(sub.name)}: ${escapeHtml(formatPct(sub.exactPercentOfCategory))}"></div>`;
              })
              .join('')}
          </div>`
        : '';

      const subRowsHtml = hasSubList
        ? `<table class="sub-table">
            <thead>
              <tr>
                <th>Subcategoria</th>
                <th class="ta-center" style="width:48px;">Itens</th>
                <th class="ta-right" style="width:94px;">Ticket Médio</th>
                <th class="ta-right" style="width:102px;">Total / Ano</th>
                <th style="width:146px;">Consumo da Cat.</th>
                <th style="width:162px;">Evolução no Ano</th>
              </tr>
            </thead>
            <tbody>
              ${cat.subcategoriesDetailed
                .map((sub, subIdx) => {
                  const subColor = sub.isUncategorized ? '#94a3b8' : SUB_PALETTE[subIdx % SUB_PALETTE.length];
                  const fillW = Math.min(100, Math.max(sub.amount > 0 ? 4 : 0, sub.exactPercentOfCategory));
                  const sparkSvg = renderEvolutionSparklineSvg(sub.evolution, subColor);
                  const evoMeta = formatEvolutionMetaHtml(sub.evolution, endMonthNumber);

                  return `<tr>
                    <td>
                      <div class="sub-name-cell">
                        <span class="sub-dot" style="background:${subColor};"></span>
                        <div>
                          <div class="${sub.isUncategorized ? 'muted fw-600' : 'fw-700'}" style="${sub.isUncategorized ? '' : 'color:#0f172a;'}">${escapeHtml(sub.name)}</div>
                          <div class="sub-line">${escapeHtml(formatPct(sub.exactPercentOfTotal))} do ano</div>
                        </div>
                      </div>
                    </td>
                    <td class="ta-center">${sub.activeCount}</td>
                    <td class="ta-right fw-600" style="color:#334155;">${escapeHtml(formatCurrency(sub.avgTicket))}</td>
                    <td class="ta-right">
                      <div class="fw-700">${escapeHtml(formatCurrency(sub.amount))}</div>
                      <div class="sub-line">${escapeHtml(formatCurrency(sub.monthlyAverage))}/m</div>
                    </td>
                    <td>
                      <div class="bar-row">
                        <div class="bar-track bar-track-lg"><div class="bar-fill" style="width:${fillW.toFixed(1)}%; background:${subColor};"></div></div>
                        <span class="bar-pct fw-700" style="color:${subColor};">${escapeHtml(formatPct(sub.exactPercentOfCategory, 0))}</span>
                      </div>
                    </td>
                    <td>
                      <div class="evo-cell">
                        ${sparkSvg}
                        ${evoMeta}
                      </div>
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`
        : `<div class="cat-nosub-strip">
            <div>
              <div class="muted">Sem subcategorias definidas nesta categoria</div>
              <div style="margin-top:2px;"><strong>${cat.activeCount}</strong> item(ns) • Ticket médio: <strong>${escapeHtml(formatCurrency(cat.avgCatTicket))}</strong> • Média: <strong>${escapeHtml(formatCurrency(cat.monthlyAverage))}/mês</strong></div>
            </div>
            <div class="evo-cell">
              ${renderEvolutionSparklineSvg(cat.evolution, catColor)}
              ${formatEvolutionMetaHtml(cat.evolution, endMonthNumber)}
            </div>
          </div>`;

      return `<div class="cat-card avoid-break">
        <div class="cat-card-head">
          <div class="cat-card-title-wrap">
            <span class="dot" style="background:${catColor};"></span>
            <span class="cat-card-title">${escapeHtml(cat.full)}</span>
            <span class="muted">(${cat.activeCount} ${cat.activeCount === 1 ? 'item' : 'itens'} • Média ${escapeHtml(formatCurrency(cat.monthlyAverage))}/mês)</span>
          </div>
          <div class="cat-card-totals">
            <span class="cat-card-amount">${escapeHtml(formatCurrency(cat.amount))}</span>
            <span class="cat-card-share" style="background:${catColor}18; color:${catColor}; border-color:${catColor}40;">${cat.percentOfTotal}% do ano</span>
          </div>
        </div>
        ${stackedBarHtml}
        ${subRowsHtml}
      </div>`;
    })
    .join('');

  const installmentVsSpotHtml = `
    <div class="split-compare-box">
      <div class="split-compare-head">
        <div>
          <span class="fw-700" style="color:#d97706;">Parceladas (${installmentTotalCount})</span>
          <div class="sub-line">${escapeHtml(formatCurrency(installmentTotalExpense))} (${escapeHtml(formatPct(installmentSharePct))})</div>
        </div>
        <div class="ta-right">
          <span class="fw-700" style="color:#059669;">À Vista (${spotTotalCount})</span>
          <div class="sub-line">${escapeHtml(formatCurrency(spotTotalExpense))} (${escapeHtml(formatPct(spotSharePct))})</div>
        </div>
      </div>
      <div class="dual-bar-track">
        <div class="dual-bar-left" style="width:${Math.min(100, Math.max(0, installmentSharePct)).toFixed(1)}%;"></div>
        <div class="dual-bar-right" style="width:${Math.min(100, Math.max(0, spotSharePct)).toFixed(1)}%;"></div>
      </div>
    </div>
  `;

  const modalities = [
    {
      label: '🔁 Fixas / Recorrentes',
      sub: `Média: ${formatCurrency(recurringExpense / endMonthNumber)}/mês`,
      count: recurringCount,
      amount: recurringExpense,
      pct: totalYearExpense > 0 ? (recurringExpense / totalYearExpense) * 100 : 0,
      color: '#4f46e5',
    },
    {
      label: '🔢 Compras Parceladas',
      sub: `Média: ${formatCurrency(installmentExpense / endMonthNumber)}/mês`,
      count: installmentCount,
      amount: installmentExpense,
      pct: totalYearExpense > 0 ? (installmentExpense / totalYearExpense) * 100 : 0,
      color: '#f59e0b',
    },
    {
      label: '⚡ Variáveis / Pontuais',
      sub: `Média: ${formatCurrency(variableExpense / endMonthNumber)}/mês`,
      count: variableCount,
      amount: variableExpense,
      pct: totalYearExpense > 0 ? (variableExpense / totalYearExpense) * 100 : 0,
      color: '#10b981',
    },
  ];

  const modalityHtml = modalities
    .map(
      (m) => `<div class="mini-row">
        <div class="mini-head">
          <div>
            <span class="fw-700">${escapeHtml(m.label)}</span>
            <span class="muted"> (${m.count})</span>
            <div class="sub-line">${escapeHtml(m.sub)}</div>
          </div>
          <div class="ta-right">
            <div class="fw-700">${escapeHtml(formatCurrency(m.amount))}</div>
            <div class="sub-line">${escapeHtml(formatPct(m.pct))}</div>
          </div>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, m.amount > 0 ? Math.max(3, m.pct) : 0)}%; background:${m.color};"></div></div>
      </div>`
    )
    .join('');

  const cardsHtml = cardsBreakdown.length > 0
    ? cardsBreakdown
        .map(
          (card) => `<div class="mini-row">
            <div class="mini-head">
              <div>
                <span class="fw-700">💳 ${escapeHtml(card.name)}</span>
                <span class="muted"> (${card.count} lanç.)</span>
                <div class="sub-line">À vista: ${escapeHtml(formatCurrency(card.spotAmount))} • Parc.: ${escapeHtml(formatCurrency(card.installmentAmount))}</div>
              </div>
              <div class="ta-right">
                <div class="fw-700">${escapeHtml(formatCurrency(card.amount))}</div>
                <div class="sub-line">${escapeHtml(formatPct(card.percentOfTotal))} do ano</div>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, Math.max(4, card.percentOfDefinedCards))}%; background:#f97316;"></div></div>
          </div>`
        )
        .join('')
    : '<p class="muted" style="margin:8px 0;">Nenhum cartão específico atribuído às despesas do período.</p>';

  const topExpensesHtml = topExpenses
    .map((item) => {
      const { tx, parts, rawAmount, effectiveAmount, isHalved, isIgnoredThirdParty } = item;
      const normCat = normalizeCategory(tx.category);
      const normSub = normalizeSubcategory(tx.subcategory);
      const catDisplay = normCat.full + (normSub ? ` › ${normSub}` : '');
      const shareOfYear = totalYearExpense > 0 ? formatPct((effectiveAmount / totalYearExpense) * 100) : '0,0%';

      const detailsList = [];
      if ((tx.total_installments || 1) > 1) detailsList.push(`Parc. ${tx.installment_number}/${tx.total_installments}`);
      else if (tx.is_recurring) detailsList.push('Fixa');
      if (tx.credit_card_name) detailsList.push(`💳 ${tx.credit_card_name}`);
      if (isHalved) detailsList.push(`½ Div. 2 (Orig: ${formatCurrency(rawAmount)})`);
      if (isIgnoredThirdParty) detailsList.push(`👤 Terceiro Isento (Orig: ${formatCurrency(rawAmount)})`);
      else if (tx.is_third_party) detailsList.push('👤 Terceiros');

      return `<tr>
        <td class="mono">${escapeHtml(parts.formatted)}</td>
        <td class="fw-700">${escapeHtml(tx.description || 'Sem descrição')}</td>
        <td>${escapeHtml(catDisplay)}</td>
        <td class="ta-right txt-red fw-700">${escapeHtml(formatCurrency(effectiveAmount))}</td>
        <td class="ta-right fw-600">${escapeHtml(shareOfYear)}</td>
        <td class="sub-line">${escapeHtml(detailsList.join(' • ') || 'À vista')}</td>
      </tr>`;
    })
    .join('');

  const generatedNow = new Date();
  const generatedStr = `${generatedNow.toLocaleDateString('pt-BR')} às ${generatedNow.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Retrospectiva Anual ${targetYear} - App de Custos</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      margin: 0;
      padding: 24px;
      font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
      color: #0f172a;
      background: #f1f5f9;
      line-height: 1.45;
    }
    .container {
      max-width: 940px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 28px 32px;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 2px solid #e2e8f0;
      padding-bottom: 18px;
      margin-bottom: 20px;
    }
    .header-title h1 {
      margin: 0;
      font-size: 25px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.02em;
    }
    .header-title p {
      margin: 5px 0 0 0;
      font-size: 12.5px;
      color: #64748b;
    }
    .btn-print {
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      border: 1px solid #4f46e5;
      border-radius: 10px;
      background: #4f46e5;
      color: #ffffff;
      white-space: nowrap;
      box-shadow: 0 2px 6px rgba(79, 70, 229, 0.25);
    }
    .btn-print:hover { background: #4338ca; }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 11px;
      margin-bottom: 16px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-top: 3px solid #64748b;
      padding: 12px 13px;
      border-radius: 11px;
      background: #f8fafc;
    }
    .kpi-card.c-green { border-top-color: #10b981; }
    .kpi-card.c-red { border-top-color: #ef4444; }
    .kpi-card.c-indigo { border-top-color: #4f46e5; }
    .kpi-card.c-amber { border-top-color: #f59e0b; }
    .kpi-card.c-sky { border-top-color: #0ea5e9; }
    .kpi-card h4 {
      margin: 0 0 4px 0;
      color: #64748b;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .kpi-card .val {
      margin: 0;
      font-weight: 800;
      font-size: 18px;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
    }
    .kpi-card .sub {
      margin: 4px 0 0 0;
      font-size: 10.5px;
      color: #64748b;
    }

    .highlights-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 11px;
      margin-bottom: 18px;
    }
    .highlight-box {
      border: 1px solid #e2e8f0;
      border-radius: 11px;
      padding: 11px 13px;
      background: #ffffff;
    }
    .highlight-box .hl-tag {
      font-size: 10.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
      margin-bottom: 4px;
    }
    .highlight-box .hl-main {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
    }
    .highlight-box .hl-sub {
      font-size: 11px;
      color: #64748b;
      margin-top: 2px;
    }

    .insights-card {
      background: linear-gradient(135deg, #f0fdf4 0%, #eef2ff 100%);
      border: 1px solid #bbf7d0;
      border-radius: 12px;
      padding: 14px 18px;
      margin-bottom: 22px;
      color: #1e293b;
      font-size: 12.5px;
    }
    .insights-card .ins-title {
      margin: 0 0 8px 0;
      font-size: 12px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #166534;
    }
    .insights-card ul { margin: 0; padding-left: 18px; }
    .insights-card li { margin-bottom: 5px; }
    .insights-card li:last-child { margin-bottom: 0; }

    .chart-full {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      background: #ffffff;
      margin-bottom: 14px;
    }
    .charts-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 16px;
    }
    .chart-box {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      background: #ffffff;
    }
    .chart-box h3, .chart-full h3 {
      margin: 0 0 3px 0;
      font-size: 13.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .chart-sub {
      margin: 0 0 10px 0;
      font-size: 11px;
      color: #64748b;
    }
    .chart-box img, .chart-full img {
      width: 100%;
      height: auto;
      display: block;
      margin: 0 auto;
    }
    .chart-empty {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 170px;
      border: 1px dashed #cbd5e1;
      border-radius: 10px;
      color: #64748b;
      font-size: 12px;
      text-align: center;
      padding: 16px;
      background: #f8fafc;
    }

    .sub-dist-row {
      padding: 6px 0;
      border-bottom: 1px dashed #e2e8f0;
    }
    .sub-dist-row:last-child { border-bottom: none; padding-bottom: 0; }
    .sub-dist-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      margin-bottom: 4px;
    }
    .sub-dist-label {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .sub-cat-pill {
      font-size: 9.5px;
      color: #475569;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      padding: 1px 6px;
      border-radius: 999px;
    }
    .sub-dist-ticket {
      font-size: 10px;
      color: #64748b;
      white-space: nowrap;
    }

    .two-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 24px;
    }
    .panel {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      background: #ffffff;
    }
    .panel h3 {
      margin: 0 0 10px 0;
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
    }
    .split-compare-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 9px;
      padding: 10px 12px;
      margin-bottom: 10px;
    }
    .split-compare-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 7px;
      font-size: 12px;
    }
    .dual-bar-track {
      display: flex;
      width: 100%;
      height: 9px;
      border-radius: 999px;
      overflow: hidden;
      background: #e2e8f0;
      gap: 2px;
    }
    .dual-bar-left { background: #f59e0b; height: 100%; }
    .dual-bar-right { background: #10b981; height: 100%; }

    .mini-row {
      padding: 8px 0;
      border-bottom: 1px dashed #e2e8f0;
    }
    .mini-row:last-child { border-bottom: none; padding-bottom: 0; }
    .mini-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 6px;
      font-size: 12.5px;
    }

    .section-block { margin-bottom: 24px; }
    .section-title-wrap {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0 0 10px 0;
      border-left: 4px solid #4f46e5;
      padding-left: 10px;
    }
    .section-title {
      font-size: 15.5px;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .section-sub { font-size: 11.5px; color: #64748b; }

    /* Category & Subcategory Breakdown Cards */
    .cat-cards-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .cat-card {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      overflow: hidden;
      background: #ffffff;
    }
    .cat-card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      padding: 10px 14px;
      background: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
    }
    .cat-card-title-wrap {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .cat-card-title {
      font-size: 13.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .cat-card-totals {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .cat-card-amount {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }
    .cat-card-share {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid transparent;
    }
    .cat-stacked-bar {
      display: flex;
      width: 100%;
      height: 6px;
      background: #f1f5f9;
      gap: 1px;
    }
    .cat-stacked-seg { height: 100%; }
    .sub-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11.5px;
    }
    .sub-table th {
      background: #ffffff;
      border-top: none;
      border-bottom: 1px solid #e2e8f0;
      padding: 6px 10px;
      font-size: 9.5px;
      color: #64748b;
    }
    .sub-table td {
      padding: 7px 10px;
      border-bottom: 1px solid #f1f5f9;
    }
    .sub-table tbody tr:last-child td { border-bottom: none; }
    .sub-name-cell {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .sub-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .evo-cell {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .evo-meta {
      font-size: 9.5px;
      color: #64748b;
      white-space: nowrap;
    }
    .cat-nosub-strip {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      padding: 9px 14px;
      font-size: 11.5px;
      color: #334155;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    th, td {
      border-bottom: 1px solid #e2e8f0;
      padding: 8px 10px;
      text-align: left;
      vertical-align: middle;
    }
    th {
      background-color: #f8fafc;
      border-top: 1px solid #e2e8f0;
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
    }
    tbody tr:nth-child(even) { background-color: #fcfcfd; }
    tfoot td {
      background-color: #f8fafc;
      border-top: 2px solid #cbd5e1;
      font-weight: 800;
      padding: 9px 10px;
    }
    .row-muted { opacity: 0.58; }

    .dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
    .sub-line { font-size: 10.5px; color: #64748b; margin-top: 1px; }
    .muted { color: #94a3b8; font-size: 11px; }
    .mono { font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace; font-size: 11.5px; }
    .fw-600 { font-weight: 600; }
    .fw-700 { font-weight: 700; }
    .ta-right { text-align: right; }
    .ta-center { text-align: center; }
    .txt-green { color: #059669; }
    .txt-red { color: #dc2626; }

    .bar-row { display: flex; align-items: center; gap: 7px; }
    .bar-track {
      flex: 1;
      height: 7px;
      background: #f1f5f9;
      border-radius: 999px;
      overflow: hidden;
    }
    .bar-track-lg { height: 9px; }
    .bar-fill { height: 100%; border-radius: 999px; }
    .bar-pct { font-size: 11px; color: #475569; min-width: 34px; text-align: right; }

    .tag {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 9.5px;
      font-weight: 700;
    }
    .tag-indigo { background: #eef2ff; color: #4338ca; border: 1px solid #c7d2fe; }

    .footer {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: #94a3b8;
    }
    .avoid-break { break-inside: avoid; page-break-inside: avoid; }

    @media print {
      .no-print { display: none !important; }
      body { padding: 0; background: #ffffff; }
      .container { max-width: 100%; border: none; box-shadow: none; padding: 0; border-radius: 0; }
    }
  </style>
</head>
<body onload="window.print()">
  <div class="container">
    <div class="header">
      <div class="header-title">
        <h1>📊 Retrospectiva Financeira ${targetYear}</h1>
        <p>Análise acumulada: Janeiro a ${escapeHtml(endMonthName)} de ${targetYear}</p>
      </div>
      <button class="btn-print no-print" onclick="window.print()">🖨️ Imprimir / Salvar PDF</button>
    </div>

    <div class="kpi-grid avoid-break">
      <div class="kpi-card c-green">
        <h4>Receitas no Ano</h4>
        <p class="val txt-green">${escapeHtml(formatCurrency(totalYearIncome))}</p>
        <p class="sub">Média: ${escapeHtml(formatCurrency(monthlyAvgIncome))}/mês</p>
      </div>
      <div class="kpi-card c-red">
        <h4>Despesas Efetivas</h4>
        <p class="val txt-red">${escapeHtml(formatCurrency(totalYearExpense))}</p>
        <p class="sub">${sharedReliefAmount > 0 ? `Bruto: ${escapeHtml(formatCurrency(grossYearExpense))}` : `Média: ${escapeHtml(formatCurrency(monthlyAvgExpense))}/mês`}</p>
      </div>
      <div class="kpi-card ${totalYearBalance >= 0 ? 'c-green' : 'c-red'}">
        <h4>Resultado Líquido</h4>
        <p class="val" style="color:${totalYearBalance >= 0 ? '#059669' : '#dc2626'};">${escapeHtml(formatCurrency(totalYearBalance))}</p>
        <p class="sub">${totalYearBalance >= 0 ? 'Superávit acumulado' : 'Déficit acumulado'}</p>
      </div>
      <div class="kpi-card c-indigo">
        <h4>Taxa de Poupança</h4>
        <p class="val" style="color:${savingsColor};">${escapeHtml(savingsRateStr)}</p>
        <p class="sub">${escapeHtml(savingsStatusLabel)}</p>
      </div>
      <div class="kpi-card c-green">
        <h4>Consistência Mensal</h4>
        <p class="val" style="color:#0f172a;">${surplusMonthsCount} <span style="font-size:13px; color:#64748b; font-weight:600;">/ ${Math.max(1, activeMonthsCount)} meses</span></p>
        <p class="sub">No azul • Maior sequência: ${maxSurplusStreak}m</p>
      </div>
      <div class="kpi-card c-sky">
        <h4>Parcelado vs. À Vista</h4>
        <p class="val" style="color:#0369a1;">${escapeHtml(formatPct(installmentSharePct))} <span style="font-size:12px; font-weight:600;">parc.</span></p>
        <p class="sub">À vista: ${escapeHtml(formatPct(spotSharePct))} (${escapeHtml(formatCompactCurrency(spotTotalExpense))})</p>
      </div>
      <div class="kpi-card c-amber">
        <h4>Rigidez Anual</h4>
        <p class="val" style="color:#b45309;">${escapeHtml(formatPct(rigidityPct))}</p>
        <p class="sub">Fixas (${escapeHtml(formatPct(recurringSharePct, 0))}) + Parc. (${escapeHtml(formatPct(installmentSharePct, 0))})</p>
      </div>
      <div class="kpi-card c-indigo">
        <h4>Concentração Top 3</h4>
        <p class="val" style="color:#4338ca;">${escapeHtml(formatPct(paretoTop3Pct))}</p>
        <p class="sub">${escapeHtml(top3SubText)}</p>
      </div>
    </div>

    <div class="highlights-grid avoid-break">
      <div class="highlight-box">
        <div class="hl-tag">🏆 Melhor Saldo Mensal</div>
        <div class="hl-main">${escapeHtml(bestBalanceMonth.fullMonthName)}</div>
        <div class="hl-sub" style="color:${bestBalanceMonth.balance >= 0 ? '#059669' : '#dc2626'}; font-weight:700;">${escapeHtml(formatCurrency(bestBalanceMonth.balance))}</div>
      </div>
      <div class="highlight-box">
        <div class="hl-tag">🔥 Pico de Gastos</div>
        <div class="hl-main">${escapeHtml(highestExpenseMonth.fullMonthName)}</div>
        <div class="hl-sub txt-red fw-700">${escapeHtml(formatCurrency(highestExpenseMonth.expense))} ${peakVsAvgPct > 0 ? `(+${escapeHtml(formatPct(peakVsAvgPct, 0))} vs méd.)` : ''}</div>
      </div>
      <div class="highlight-box">
        <div class="hl-tag">🌱 Mês Mais Enxuto</div>
        <div class="hl-main">${escapeHtml(lowestExpenseMonth.fullMonthName)}</div>
        <div class="hl-sub txt-green fw-700">${escapeHtml(formatCurrency(lowestExpenseMonth.expense))}</div>
      </div>
      <div class="highlight-box">
        <div class="hl-tag">🧭 Tendência Recente</div>
        <div class="hl-main" style="color:${trendColor}; font-size:13px;">${escapeHtml(trendBadgeText)}</div>
        <div class="hl-sub">2ª metade vs. início do ano</div>
      </div>
    </div>

    ${insights.length > 0 ? `
    <div class="insights-card avoid-break">
      <p class="ins-title">💡 Síntese Executiva & Diagnóstico do Ano</p>
      <ul>
        ${insights.map((line) => `<li>${line}</li>`).join('')}
      </ul>
    </div>
    ` : ''}

    <div class="chart-full avoid-break">
      <h3>Evolução Mensal Comparativa (Receitas vs. Despesas)</h3>
      <p class="chart-sub">Escala em R$ no eixo Y, valores mensais alinhados por coluna e linha de média mensal de gastos ativos</p>
      <img src="${barChartDataUrl}" alt="Gráfico de Evolução Mensal" style="max-height:280px; object-fit:contain;">
    </div>

    <div class="charts-row avoid-break">
      <div class="chart-box">
        <h3>Distribuição Anual por Categoria</h3>
        <p class="chart-sub">Participação das categorias no volume total de despesas</p>
        <img src="${categoryChartDataUrl}" alt="Gráfico de Categorias">
      </div>
      <div class="chart-box">
        <h3>Distribuição Anual por Subcategoria</h3>
        <p class="chart-sub">Participação das principais subcategorias nos gastos do ano</p>
        ${subcategoryChartDataUrl
          ? `<img src="${subcategoryChartDataUrl}" alt="Gráfico de Subcategorias">`
          : '<div class="chart-empty">Nenhuma subcategoria informada nas despesas do ano.</div>'}
      </div>
    </div>

    <div class="charts-row avoid-break" style="margin-bottom:24px;">
      <div class="chart-box">
        <h3>Curva de Resultado Líquido Acumulado</h3>
        <p class="chart-sub">Evolução da reserva gerada entre Janeiro e ${escapeHtml(endMonthName)}</p>
        <img src="${cumulativeChartDataUrl}" alt="Gráfico de Saldo Acumulado">
      </div>
      <div class="chart-box">
        <h3>Distribuição das Principais Subcategorias</h3>
        <p class="chart-sub">Ranking anual das subcategorias com maior volume e ticket médio</p>
        ${topSubcategoriesDistributionHtml}
      </div>
    </div>

    <div class="section-block avoid-break">
      <div class="section-title-wrap">
        <h3 class="section-title">📅 Detalhamento Comparativo Mês a Mês</h3>
        <span class="section-sub">Fluxo mensal, variação de gastos (MoM), saldo acumulado e retenção</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Mês</th>
            <th class="ta-right">Receitas</th>
            <th class="ta-right">Despesas</th>
            <th class="ta-right">Var. Gastos</th>
            <th class="ta-right">Saldo do Mês</th>
            <th class="ta-right">Acumulado</th>
            <th class="ta-right">Poupança</th>
          </tr>
        </thead>
        <tbody>
          ${monthlyRowsHtml}
        </tbody>
        <tfoot>
          <tr>
            <td>Total Acumulado (${endMonthNumber}m)</td>
            <td class="ta-right txt-green">${escapeHtml(formatCurrency(totalYearIncome))}</td>
            <td class="ta-right txt-red">${escapeHtml(formatCurrency(totalYearExpense))}</td>
            <td class="ta-right muted">—</td>
            <td class="ta-right" style="color:${totalYearBalance >= 0 ? '#059669' : '#dc2626'};">${escapeHtml(formatCurrency(totalYearBalance))}</td>
            <td class="ta-right" style="color:${totalYearBalance >= 0 ? '#059669' : '#dc2626'};">${escapeHtml(formatCurrency(totalYearBalance))}</td>
            <td class="ta-right">${escapeHtml(savingsRateStr)}</td>
          </tr>
          <tr>
            <td style="font-weight:600; color:#475569;">Média Mensal (${endMonthNumber}m)</td>
            <td class="ta-right" style="font-weight:600;">${escapeHtml(formatCurrency(monthlyAvgIncome))}</td>
            <td class="ta-right" style="font-weight:600;">${escapeHtml(formatCurrency(monthlyAvgExpense))}</td>
            <td class="ta-right muted">—</td>
            <td class="ta-right" style="font-weight:600;">${escapeHtml(formatCurrency(totalYearBalance / endMonthNumber))}</td>
            <td class="ta-right muted">—</td>
            <td class="ta-right muted">—</td>
          </tr>
        </tfoot>
      </table>
    </div>

    ${enrichedCategories.length > 0 ? `
    <div class="section-block">
      <div class="section-title-wrap">
        <h3 class="section-title">📂 Análise Anual por Categoria & Subcategorias</h3>
        <span class="section-sub">Consumo de cada subcategoria na categoria, ticket médio por subcategoria e evolução mensal no ano</span>
      </div>
      <div class="cat-cards-list">
        ${categoryBreakdownCardsHtml}
      </div>
    </div>

    <div class="two-cols avoid-break">
      <div class="panel">
        <h3>🧱 Raio-X por Modalidade & Parcelamento</h3>
        ${installmentVsSpotHtml}
        ${modalityHtml}
      </div>
      <div class="panel">
        <h3>💳 Cartões Definidos no Ano</h3>
        ${cardsHtml}
      </div>
    </div>
    ` : ''}

    ${topExpenses.length > 0 ? `
    <div class="section-block avoid-break">
      <div class="section-title-wrap">
        <h3 class="section-title">🔥 Top ${topExpenses.length} Maiores Despesas do Ano</h3>
        <span class="section-sub">Lançamentos unitários de maior impacto efetivo em ${targetYear}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:88px;">Data</th>
            <th>Descrição</th>
            <th>Categoria › Subcategoria</th>
            <th class="ta-right">Valor Efetivo</th>
            <th class="ta-right">Peso/Ano</th>
            <th>Detalhes</th>
          </tr>
        </thead>
        <tbody>
          ${topExpensesHtml}
        </tbody>
      </table>
    </div>
    ` : ''}

    <div class="footer">
      <span>App de Custos PWA • Retrospectiva Financeira ${targetYear}</span>
      <span>Emitido em ${escapeHtml(generatedStr)}</span>
    </div>
  </div>
</body>
</html>`;
}

export async function exportRetrospectivePdfReport({
  TransactionService,
  getTransactions,
  showNotification,
  isSplitByTwoEnabled = false,
  selectedYear = null,
}) {
  let reportWindow;
  let reportUrl;
  try {
    // Reserve the window during the click; iOS may block a new popup after awaiting data.
    reportWindow = window.open('about:blank', '_blank');
    if (!reportWindow) {
      const message = 'Não foi possível abrir a Retrospectiva. Permita os pop-ups do app e tente novamente.';
      if (showNotification) showNotification(message, 'warning');
      else alert(message);
      return false;
    }
    reportWindow.document.write(
      '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Gerando Retrospectiva</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:90vh;margin:0;background:#f8fafc;color:#334155;}</style></head><body><p role="status">Gerando Retrospectiva Anual… Aguarde.</p></body></html>'
    );
    reportWindow.document.close();
    if (showNotification) showNotification('Gerando Retrospectiva Anual...', 'info');

    let allTransactions = [];
    if (TransactionService && typeof TransactionService.getAllTransactions === 'function') {
      try {
        allTransactions = await TransactionService.getAllTransactions();
      } catch (err) {
        console.warn('Falha ao carregar transações via TransactionService, fallback local:', err);
      }
    }
    if (!allTransactions || allTransactions.length === 0) {
      allTransactions = getTransactions ? getTransactions() : [];
    }

    if (!allTransactions || allTransactions.length === 0) {
      if (!reportWindow.closed) reportWindow.close();
      if (showNotification) showNotification('Nenhuma transação encontrada para gerar a Retrospectiva.', 'warning');
      else alert('Nenhuma transação encontrada para gerar a Retrospectiva.');
      return false;
    }

    if (reportWindow.closed) {
      const message = 'A janela da Retrospectiva foi fechada. Clique em Retrospectiva para tentar novamente.';
      if (showNotification) showNotification(message, 'warning');
      else alert(message);
      return false;
    }

    let resolvedYear = selectedYear;
    if (!Number.isInteger(resolvedYear) && typeof document !== 'undefined') {
      const yearEl = document.getElementById('filter-year');
      const parsedDomYear = yearEl ? parseInt(yearEl.value, 10) : NaN;
      if (!Number.isNaN(parsedDomYear) && parsedDomYear >= 2000 && parsedDomYear <= 2100) {
        resolvedYear = parsedDomYear;
      }
    }

    const analytics = buildRetrospectiveAnalytics({
      allTransactions,
      isSplitByTwoEnabled,
      selectedYear: resolvedYear,
    });

    const html = buildRetrospectivePdfHtml(analytics);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    reportUrl = URL.createObjectURL(blob);
    reportWindow.location.replace(reportUrl);

    if (showNotification) showNotification('Retrospectiva Anual aberta no navegador!', 'success');
    return true;
  } catch (err) {
    if (reportWindow && !reportWindow.closed) reportWindow.close();
    if (reportUrl) URL.revokeObjectURL(reportUrl);
    console.error('Erro ao gerar relatório de Retrospectiva:', err);
    if (showNotification) showNotification('Erro ao gerar Retrospectiva em PDF.', 'error');
    else alert('Erro ao gerar Retrospectiva em PDF.');
    return false;
  }
}
