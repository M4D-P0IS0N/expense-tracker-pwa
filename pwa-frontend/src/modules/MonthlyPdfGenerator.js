import { escapeHtml } from '../utils/escapeHtml.js';
import {
  getEffectiveTransactionAmount,
  shouldApplySplitByTwo,
  shouldIgnoreThirdParty,
} from '../utils/splitTransactionAmount.js';
import {
  buildCategoryBreakdownData,
  normalizeCategory,
  normalizeSubcategory,
} from '../utils/categoryUtils.js';

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const CHART_PALETTE = [
  '#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899',
  '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#64748b',
];

function formatCurrency(value) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(value) || 0);
}

function formatCompactCurrency(value) {
  const num = Number(value) || 0;
  if (Math.abs(num) >= 1000) {
    return `R$ ${(num / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k`;
  }
  return `R$ ${Math.round(num).toLocaleString('pt-BR')}`;
}

function formatPct(value, digits = 1) {
  return `${(Number(value) || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

/**
 * Extracts deterministic UTC calendar parts so ISO date strings ("YYYY-MM-DD" or UTC timestamps)
 * never shift backward by 1 day in negative UTC offsets (e.g. America/Sao_Paulo UTC-3).
 */
export function parseReportDateParts(dateInput) {
  if (!dateInput) return null;
  const raw = String(dateInput).trim();
  const isoPrefix = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (isoPrefix) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime()) && raw.length > 10) {
      const year = d.getUTCFullYear();
      const month = d.getUTCMonth() + 1;
      const day = d.getUTCDate();
      return {
        year,
        month,
        day,
        sortKey: d.getTime(),
        formatted: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
      };
    }
    const year = Number(isoPrefix[1]);
    const month = Number(isoPrefix[2]);
    const day = Number(isoPrefix[3]);
    return {
      year,
      month,
      day,
      sortKey: Date.UTC(year, month - 1, day, 12, 0, 0),
      formatted: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
    };
  }

  const fallback = new Date(raw);
  if (Number.isNaN(fallback.getTime())) {
    return { year: 0, month: 0, day: 1, sortKey: 0, formatted: raw };
  }
  const year = fallback.getUTCFullYear();
  const month = fallback.getUTCMonth() + 1;
  const day = fallback.getUTCDate();
  return {
    year,
    month,
    day,
    sortKey: fallback.getTime(),
    formatted: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
  };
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

function consolidateChartSlices(entries, maxSlices = 7) {
  const positive = entries.filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  if (positive.length <= maxSlices) return positive;
  const head = positive.slice(0, maxSlices - 1);
  const tailSum = positive.slice(maxSlices - 1).reduce((acc, item) => acc + item.value, 0);
  return [...head, { label: `Outras (${positive.length - (maxSlices - 1)})`, value: tailSum }];
}

function renderHdDoughnutChart(rawEntries, centerSubtitle = 'Total') {
  const slices = consolidateChartSlices(rawEntries, 7);
  const total = slices.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return '';

  const dpr = 2;
  const width = 420;
  const height = Math.max(210, slices.length * 24 + 36);
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.fillRect !== 'function') return '';
  if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const centerX = 96;
  const centerY = height / 2;
  const outerRadius = 76;
  const innerRadius = 48;

  let angle = -Math.PI / 2;
  slices.forEach((slice, index) => {
    const sliceAngle = (slice.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(centerX, centerY, outerRadius, angle, angle + sliceAngle);
    ctx.arc(centerX, centerY, innerRadius, angle + sliceAngle, angle, true);
    ctx.closePath();
    ctx.fillStyle = CHART_PALETTE[index % CHART_PALETTE.length];
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    angle += sliceAngle;
  });

  // Center summary readout
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#64748b';
  ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(centerSubtitle.toUpperCase(), centerX, centerY - 9);
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(formatCompactCurrency(total), centerX, centerY + 8);

  // Legend on the right
  const legendX = 192;
  const legendBlockHeight = slices.length * 24;
  const startY = Math.max(20, (height - legendBlockHeight) / 2 + 10);

  ctx.textAlign = 'left';
  slices.forEach((slice, index) => {
    const rowY = startY + index * 24;
    const pct = ((slice.value / total) * 100).toFixed(1).replace('.', ',');
    const truncatedLabel = slice.label.length > 20 ? `${slice.label.slice(0, 19)}…` : slice.label;

    ctx.beginPath();
    ctx.arc(legendX + 5, rowY, 5, 0, Math.PI * 2);
    ctx.fillStyle = CHART_PALETTE[index % CHART_PALETTE.length];
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${truncatedLabel} (${pct}%)`, legendX + 16, rowY - 4);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(formatCurrency(slice.value), legendX + 16, rowY + 8);
  });

  return canvas.toDataURL('image/png');
}

function renderWeeklyPacingChart(weeklyBuckets) {
  const total = weeklyBuckets.reduce((sum, b) => sum + b.amount, 0);
  if (total <= 0) return '';

  const dpr = 2;
  const width = 420;
  const height = 210;
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.fillRect !== 'function') return '';
  if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const padLeft = 48;
  const padRight = 16;
  const padTop = 26;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxAmount = Math.max(...weeklyBuckets.map((b) => b.amount), 100) * 1.18;
  const peakAmount = Math.max(...weeklyBuckets.map((b) => b.amount));

  // Horizontal gridlines
  const steps = 3;
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 9.5px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= steps; i++) {
    const val = (maxAmount / steps) * i;
    const y = padTop + plotH - (i / steps) * plotH;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();
    ctx.fillText(formatCompactCurrency(val).replace('R$ ', ''), padLeft - 6, y);
  }

  const slotW = plotW / weeklyBuckets.length;
  const barW = Math.min(42, slotW * 0.56);

  weeklyBuckets.forEach((bucket, idx) => {
    const centerX = padLeft + idx * slotW + slotW / 2;
    const barH = bucket.amount > 0 ? Math.max(4, (bucket.amount / maxAmount) * plotH) : 0;
    const barX = centerX - barW / 2;
    const barY = padTop + plotH - barH;
    const isPeak = bucket.amount > 0 && bucket.amount === peakAmount;

    if (barH > 0) {
      ctx.fillStyle = isPeak ? '#e11d48' : '#4f46e5';
      drawRoundedBar(ctx, barX, barY, barW, barH, 6);

      ctx.fillStyle = isPeak ? '#be123c' : '#334155';
      ctx.font = '700 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(formatCompactCurrency(bucket.amount), centerX, barY - 8);
    }

    ctx.fillStyle = '#334155';
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bucket.shortLabel, centerX, padTop + plotH + 14);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 9px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(bucket.rangeLabel, centerX, padTop + plotH + 27);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Computes rich financial metrics, modality breakdown, weekly pacing, budget adherence,
 * and automated diagnostic insights for a single month's transactions.
 */
export function buildMonthlyReportAnalytics({
  transactions = [],
  month = 1,
  year = new Date().getFullYear(),
  isSplitByTwoEnabled = false,
  budgetService = null,
  notebookNote = '',
  now = new Date(),
}) {
  const parsedMonth = Math.min(12, Math.max(1, parseInt(month, 10) || 1));
  const parsedYear = parseInt(year, 10) || now.getFullYear();
  const monthName = MONTH_NAMES[parsedMonth - 1];
  const daysInMonth = new Date(Date.UTC(parsedYear, parsedMonth, 0)).getUTCDate();
  const isCurrentMonth = now.getFullYear() === parsedYear && now.getMonth() + 1 === parsedMonth;
  const elapsedDays = isCurrentMonth ? Math.min(daysInMonth, Math.max(1, now.getDate())) : daysInMonth;

  let totalIncome = 0;
  let totalExpense = 0;
  let grossExpense = 0;
  let incomeCount = 0;
  let activeExpenseCount = 0;
  let ignoredThirdPartyCount = 0;
  let halvedCount = 0;

  let recurringExpense = 0;
  let recurringCount = 0;
  let installmentExpense = 0;
  let installmentCount = 0;
  let futureInstallmentsCommitment = 0;
  let variableExpense = 0;
  let variableCount = 0;

  let creditExpense = 0;
  let nonCreditExpense = 0;
  const cardsMap = new Map();

  const weeklyBuckets = [
    { shortLabel: 'Sem 1', rangeLabel: '01–07', minDay: 1, maxDay: 7, amount: 0, count: 0 },
    { shortLabel: 'Sem 2', rangeLabel: '08–14', minDay: 8, maxDay: 14, amount: 0, count: 0 },
    { shortLabel: 'Sem 3', rangeLabel: '15–21', minDay: 15, maxDay: 21, amount: 0, count: 0 },
    { shortLabel: 'Sem 4', rangeLabel: '22–28', minDay: 22, maxDay: 28, amount: 0, count: 0 },
  ];
  if (daysInMonth > 28) {
    weeklyBuckets.push({
      shortLabel: 'Sem 5',
      rangeLabel: `29–${daysInMonth}`,
      minDay: 29,
      maxDay: daysInMonth,
      amount: 0,
      count: 0,
    });
  }

  let largestIncome = null;
  const expenseRecords = [];

  const enrichedTransactions = transactions
    .map((tx) => {
      const dateParts = parseReportDateParts(tx.date);
      const rawAmount = Number(tx.amount) || 0;
      const effectiveAmount = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
      const isHalved = shouldApplySplitByTwo(tx, isSplitByTwoEnabled);
      const isIgnoredThirdParty = shouldIgnoreThirdParty(tx, isSplitByTwoEnabled);
      const normalizedCat = normalizeCategory(tx.category);
      const normalizedSub = normalizeSubcategory(tx.subcategory);

      return {
        tx,
        dateParts,
        rawAmount,
        effectiveAmount,
        isHalved,
        isIgnoredThirdParty,
        normalizedCat,
        normalizedSub,
      };
    })
    .sort((a, b) => {
      const diff = (a.dateParts?.sortKey || 0) - (b.dateParts?.sortKey || 0);
      if (diff !== 0) return diff;
      return b.effectiveAmount - a.effectiveAmount;
    });

  let runningBalance = 0;
  enrichedTransactions.forEach((entry) => {
    const { tx, dateParts, rawAmount, effectiveAmount, isHalved, isIgnoredThirdParty } = entry;
    if (tx.type === 'Income') {
      totalIncome += effectiveAmount;
      incomeCount += 1;
      runningBalance += effectiveAmount;
      if (!largestIncome || effectiveAmount > largestIncome.effectiveAmount) {
        largestIncome = entry;
      }
    } else {
      grossExpense += rawAmount;
      totalExpense += effectiveAmount;
      runningBalance -= effectiveAmount;

      if (isHalved) halvedCount += 1;
      if (isIgnoredThirdParty) ignoredThirdPartyCount += 1;
      if (effectiveAmount > 0) {
        activeExpenseCount += 1;
        expenseRecords.push(entry);
      }

      if (tx.is_recurring) {
        recurringExpense += effectiveAmount;
        if (effectiveAmount > 0) recurringCount += 1;
      } else if ((tx.total_installments || 1) > 1) {
        installmentExpense += effectiveAmount;
        if (effectiveAmount > 0) installmentCount += 1;
        const remaining = Math.max(0, (tx.total_installments || 1) - (tx.installment_number || 1));
        futureInstallmentsCommitment += remaining * effectiveAmount;
      } else {
        variableExpense += effectiveAmount;
        if (effectiveAmount > 0) variableCount += 1;
      }

      if (tx.credit_card_name) {
        creditExpense += effectiveAmount;
        const cardKey = tx.credit_card_name.trim();
        if (!cardsMap.has(cardKey)) {
          cardsMap.set(cardKey, {
            name: cardKey,
            amount: 0,
            count: 0,
            installmentAmount: 0,
            spotAmount: 0,
          });
        }
        const cardStat = cardsMap.get(cardKey);
        cardStat.amount += effectiveAmount;
        if (effectiveAmount > 0) cardStat.count += 1;
        if ((tx.total_installments || 1) > 1) {
          cardStat.installmentAmount += effectiveAmount;
        } else {
          cardStat.spotAmount += effectiveAmount;
        }
      } else {
        nonCreditExpense += effectiveAmount;
      }

      const day = dateParts?.day || 1;
      const bucket = weeklyBuckets.find((b) => day >= b.minDay && day <= b.maxDay) || weeklyBuckets[weeklyBuckets.length - 1];
      if (bucket && effectiveAmount > 0) {
        bucket.amount += effectiveAmount;
        bucket.count += 1;
      }
    }
    entry.runningBalance = runningBalance;
  });

  const balance = totalIncome - totalExpense;
  const savingsRatePct = totalIncome > 0 ? ((totalIncome - totalExpense) / totalIncome) * 100 : null;
  const commitmentPct = totalIncome > 0 ? (totalExpense / totalIncome) * 100 : null;
  const dailyAverageExpense = elapsedDays > 0 ? totalExpense / elapsedDays : 0;
  const projectedExpense = isCurrentMonth ? dailyAverageExpense * daysInMonth : totalExpense;
  const averageTicketExpense = activeExpenseCount > 0 ? totalExpense / activeExpenseCount : 0;
  const rigidityPct = totalExpense > 0 ? ((recurringExpense + installmentExpense) / totalExpense) * 100 : 0;
  const creditSharePct = totalExpense > 0 ? (creditExpense / totalExpense) * 100 : 0;
  const sharedReliefAmount = Math.max(0, grossExpense - totalExpense);

  // Category & Subcategory Breakdown + Budgets
  const rawExpenseTxs = transactions.filter((t) => t.type !== 'Income');
  const { categories: categoryBreakdown } = buildCategoryBreakdownData(rawExpenseTxs, isSplitByTwoEnabled);

  const budgetRows = [];
  const enrichedCategories = categoryBreakdown
    .filter((cat) => cat.amount > 0 || (budgetService && budgetService.getBudget(cat.name) > 0))
    .map((cat) => {
      const configuredBudget = budgetService && typeof budgetService.getBudget === 'function'
        ? Number(budgetService.getBudget(cat.name) || 0)
        : 0;
      const activeTxCount = cat.transactions.filter((t) => getEffectiveTransactionAmount(t, isSplitByTwoEnabled) > 0).length;
      const avgCatTicket = activeTxCount > 0 ? cat.amount / activeTxCount : 0;
      const namedSubs = cat.subcategories.filter((s) => !s.isUncategorized && s.amount > 0);

      let budgetStatus = null;
      if (configuredBudget > 0) {
        const usagePct = (cat.amount / configuredBudget) * 100;
        const variance = configuredBudget - cat.amount;
        budgetStatus = {
          categoryLabel: cat.full,
          limit: configuredBudget,
          spent: cat.amount,
          usagePct,
          variance,
          level: usagePct > 100 ? 'over' : usagePct >= 80 ? 'warn' : 'ok',
        };
        budgetRows.push(budgetStatus);
      }

      return {
        ...cat,
        activeTxCount,
        avgCatTicket,
        namedSubs,
        budgetStatus,
      };
    });

  budgetRows.sort((a, b) => b.usagePct - a.usagePct);

  const top3ExpenseSum = enrichedCategories.slice(0, 3).reduce((acc, c) => acc + c.amount, 0);
  const paretoTop3Pct = totalExpense > 0 ? (top3ExpenseSum / totalExpense) * 100 : 0;

  const cardsBreakdown = Array.from(cardsMap.values())
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((card) => ({
      ...card,
      percentOfCredit: creditExpense > 0 ? (card.amount / creditExpense) * 100 : 0,
      percentOfTotal: totalExpense > 0 ? (card.amount / totalExpense) * 100 : 0,
    }));

  const topExpenses = [...expenseRecords]
    .sort((a, b) => b.effectiveAmount - a.effectiveAmount)
    .slice(0, 5);

  const peakWeek = weeklyBuckets.reduce(
    (best, curr) => (curr.amount > best.amount ? curr : best),
    weeklyBuckets[0]
  );

  // Build concise, data-driven diagnostic insights
  const insights = [];
  if (totalIncome > 0 && savingsRatePct !== null) {
    if (balance >= 0) {
      insights.push(
        `Superávit líquido de <strong>${escapeHtml(formatCurrency(balance))}</strong>, retendo <strong>${escapeHtml(formatPct(savingsRatePct))}</strong> das receitas do período.`
      );
    } else {
      insights.push(
        `Déficit de <strong>${escapeHtml(formatCurrency(Math.abs(balance)))}</strong> no período: as despesas superaram as entradas em <strong>${escapeHtml(formatPct(Math.abs(savingsRatePct)))}</strong>.`
      );
    }
  } else if (totalExpense > 0) {
    insights.push(
      `Foram registrados <strong>${escapeHtml(formatCurrency(totalExpense))}</strong> em despesas sem receitas lançadas neste mês.`
    );
  }

  if (isCurrentMonth && totalExpense > 0 && elapsedDays < daysInMonth) {
    insights.push(
      `Mantido o ritmo atual de <strong>${escapeHtml(formatCurrency(dailyAverageExpense))}/dia</strong> (${elapsedDays}/${daysInMonth} dias), o fechamento projetado de saídas é de <strong>${escapeHtml(formatCurrency(projectedExpense))}</strong>.`
    );
  }

  if (enrichedCategories.length > 0 && totalExpense > 0) {
    const leader = enrichedCategories[0];
    const topSubText = leader.namedSubs.length > 0
      ? ` (com destaque para <em>${escapeHtml(leader.namedSubs[0].name)}</em>: ${escapeHtml(formatCurrency(leader.namedSubs[0].amount))})`
      : '';
    insights.push(
      `Maior foco de gastos em <strong>${escapeHtml(leader.full)}</strong> (${escapeHtml(formatCurrency(leader.amount))} • ${leader.percentOfTotal}%)${topSubText}. As 3 categorias líderes concentram <strong>${escapeHtml(formatPct(paretoTop3Pct))}</strong> das saídas.`
    );
  }

  if (totalExpense > 0) {
    const futureText = futureInstallmentsCommitment > 0
      ? ` As parcelas ativas deste mês carregam ainda <strong>${escapeHtml(formatCurrency(futureInstallmentsCommitment))}</strong> para faturas futuras.`
      : '';
    insights.push(
      `Índice de rigidez em <strong>${escapeHtml(formatPct(rigidityPct))}</strong> (fixas + parceladas) e <strong>${escapeHtml(formatPct(creditSharePct))}</strong> das despesas concentradas em cartão de crédito.${futureText}`
    );
  }

  if (budgetRows.length > 0) {
    const overCount = budgetRows.filter((b) => b.level === 'over').length;
    const okCount = budgetRows.length - overCount;
    insights.push(
      overCount > 0
        ? `Atenção aos orçamentos: <strong>${overCount} de ${budgetRows.length}</strong> categorias monitoradas ultrapassaram o teto planejado.`
        : `Disciplina orçamentária: todas as <strong>${okCount} categorias</strong> com meta permaneceram dentro do limite definido.`
    );
  }

  if (sharedReliefAmount > 0) {
    insights.push(
      `O modo compartilhado reduziu o desembolso bruto (${escapeHtml(formatCurrency(grossExpense))}) em <strong>${escapeHtml(formatCurrency(sharedReliefAmount))}</strong> entre divisões por 2 (${halvedCount}) e gastos de terceiros (${ignoredThirdPartyCount}).`
    );
  }

  return {
    parsedMonth,
    parsedYear,
    monthName,
    daysInMonth,
    elapsedDays,
    isCurrentMonth,
    isSplitByTwoEnabled,
    totalIncome,
    totalExpense,
    grossExpense,
    sharedReliefAmount,
    balance,
    savingsRatePct,
    commitmentPct,
    dailyAverageExpense,
    projectedExpense,
    averageTicketExpense,
    rigidityPct,
    creditSharePct,
    incomeCount,
    activeExpenseCount,
    halvedCount,
    ignoredThirdPartyCount,
    recurringExpense,
    recurringCount,
    installmentExpense,
    installmentCount,
    futureInstallmentsCommitment,
    variableExpense,
    variableCount,
    creditExpense,
    nonCreditExpense,
    weeklyBuckets,
    peakWeek,
    enrichedCategories,
    budgetRows,
    paretoTop3Pct,
    cardsBreakdown,
    topExpenses,
    enrichedTransactions,
    largestIncome,
    insights,
    notebookNote: typeof notebookNote === 'string' ? notebookNote.trim() : '',
  };
}

export function buildMonthlyPdfHtml(analytics) {
  const {
    parsedMonth,
    parsedYear,
    monthName,
    daysInMonth,
    elapsedDays,
    isCurrentMonth,
    isSplitByTwoEnabled,
    totalIncome,
    totalExpense,
    grossExpense,
    sharedReliefAmount,
    balance,
    savingsRatePct,
    commitmentPct,
    dailyAverageExpense,
    projectedExpense,
    averageTicketExpense,
    rigidityPct,
    creditSharePct,
    incomeCount,
    activeExpenseCount,
    recurringExpense,
    recurringCount,
    installmentExpense,
    installmentCount,
    futureInstallmentsCommitment,
    variableExpense,
    variableCount,
    creditExpense,
    nonCreditExpense,
    weeklyBuckets,
    peakWeek,
    enrichedCategories,
    budgetRows,
    cardsBreakdown,
    topExpenses,
    enrichedTransactions,
    insights,
    notebookNote,
  } = analytics;

  const hasExpenses = totalExpense > 0;
  const categoryChartUrl = hasExpenses
    ? renderHdDoughnutChart(
        enrichedCategories.map((c) => ({ label: c.name, value: c.amount })),
        'Categorias'
      )
    : '';

  const paymentSlices = [
    ...cardsBreakdown.map((c) => ({ label: `💳 ${c.name}`, value: c.amount })),
    ...(nonCreditExpense > 0 ? [{ label: 'À Vista / Pix / Débito', value: nonCreditExpense }] : []),
  ];
  const paymentChartUrl = hasExpenses ? renderHdDoughnutChart(paymentSlices, 'Pagamentos') : '';
  const weeklyChartUrl = hasExpenses ? renderWeeklyPacingChart(weeklyBuckets) : '';

  const periodCode = `${String(parsedMonth).padStart(2, '0')}/${parsedYear}`;
  const generatedNow = new Date();
  const generatedAtStr = `${generatedNow.toLocaleDateString('pt-BR')} às ${generatedNow.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

  const savingsDisplay = savingsRatePct !== null ? formatPct(savingsRatePct) : '—';
  const savingsColor = savingsRatePct === null ? '#475569' : savingsRatePct >= 15 ? '#059669' : savingsRatePct >= 0 ? '#4f46e5' : '#e11d48';
  const savingsCaption = commitmentPct !== null
    ? `${formatPct(commitmentPct)} da receita consumida`
    : 'Sem receita registrada no mês';

  const categoryRowsHtml = enrichedCategories
    .map((cat, idx) => {
      const color = CHART_PALETTE[idx % CHART_PALETTE.length];
      const subsSummary = cat.namedSubs.length > 0
        ? cat.namedSubs
            .slice(0, 3)
            .map((s) => `${escapeHtml(s.name)} (${escapeHtml(formatCurrency(s.amount))})`)
            .join(' • ')
        : '<span class="muted">Sem subcategorias</span>';

      let budgetBadge = '<span class="muted">—</span>';
      if (cat.budgetStatus) {
        const b = cat.budgetStatus;
        const badgeCls = b.level === 'over' ? 'pill-red' : b.level === 'warn' ? 'pill-amber' : 'pill-green';
        budgetBadge = `<span class="pill ${badgeCls}">${escapeHtml(formatPct(b.usagePct, 0))} de ${escapeHtml(formatCurrency(b.limit))}</span>`;
      }

      return `<tr>
        <td>
          <div class="cat-cell">
            <span class="dot" style="background:${color};"></span>
            <div>
              <div class="fw-700">${escapeHtml(cat.full)}</div>
              <div class="sub-line">${subsSummary}</div>
            </div>
          </div>
        </td>
        <td class="ta-center">${cat.activeTxCount}</td>
        <td class="ta-right">${escapeHtml(formatCurrency(cat.avgCatTicket))}</td>
        <td>${budgetBadge}</td>
        <td class="ta-right fw-700">${escapeHtml(formatCurrency(cat.amount))}</td>
        <td style="width:120px;">
          <div class="bar-row">
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, Math.max(cat.amount > 0 ? 3 : 0, cat.percentOfTotal))}%; background:${color};"></div></div>
            <span class="bar-pct">${cat.percentOfTotal}%</span>
          </div>
        </td>
      </tr>`;
    })
    .join('');

  const budgetSectionHtml = budgetRows.length > 0
    ? `
      <div class="section-block avoid-break">
        <div class="section-header">
          <h2>🎯 Aderência aos Orçamentos Planejados</h2>
          <span class="section-sub">Comparativo entre limites configurados e gastos efetivos</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Categoria</th>
              <th class="ta-right">Meta Mensal</th>
              <th class="ta-right">Realizado</th>
              <th class="ta-right">Folga / Desvio</th>
              <th style="width:170px;">Consumo da Meta</th>
            </tr>
          </thead>
          <tbody>
            ${budgetRows
              .map((b) => {
                const barColor = b.level === 'over' ? '#e11d48' : b.level === 'warn' ? '#d97706' : '#10b981';
                const varianceLabel = b.variance >= 0
                  ? `+${formatCurrency(b.variance)} livre`
                  : `-${formatCurrency(Math.abs(b.variance))} acima`;
                const varianceColor = b.variance >= 0 ? '#059669' : '#e11d48';
                return `<tr>
                  <td class="fw-700">${escapeHtml(b.categoryLabel)}</td>
                  <td class="ta-right">${escapeHtml(formatCurrency(b.limit))}</td>
                  <td class="ta-right fw-700">${escapeHtml(formatCurrency(b.spent))}</td>
                  <td class="ta-right fw-700" style="color:${varianceColor};">${escapeHtml(varianceLabel)}</td>
                  <td>
                    <div class="bar-row">
                      <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, Math.max(3, b.usagePct))}%; background:${barColor};"></div></div>
                      <span class="bar-pct" style="color:${barColor}; font-weight:700;">${escapeHtml(formatPct(b.usagePct, 0))}</span>
                    </div>
                  </td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  const modalityRows = [
    {
      label: '🔁 Fixas / Recorrentes',
      desc: 'Assinaturas e compromissos mensais contínuos',
      count: recurringCount,
      amount: recurringExpense,
      pct: totalExpense > 0 ? (recurringExpense / totalExpense) * 100 : 0,
      color: '#6366f1',
    },
    {
      label: '🔢 Compras Parceladas',
      desc: futureInstallmentsCommitment > 0
        ? `Saldo residual futuro estimado: ${formatCurrency(futureInstallmentsCommitment)}`
        : 'Parcelas ativas na competência atual',
      count: installmentCount,
      amount: installmentExpense,
      pct: totalExpense > 0 ? (installmentExpense / totalExpense) * 100 : 0,
      color: '#f59e0b',
    },
    {
      label: '⚡ Variáveis / Pontuais',
      desc: 'Gastos avulsos do dia a dia com maior margem de ajuste',
      count: variableCount,
      amount: variableExpense,
      pct: totalExpense > 0 ? (variableExpense / totalExpense) * 100 : 0,
      color: '#10b981',
    },
  ];

  const modalityHtml = modalityRows
    .map(
      (m) => `<div class="mini-stat-row">
        <div class="mini-stat-head">
          <div>
            <span class="fw-700">${escapeHtml(m.label)}</span>
            <span class="muted"> (${m.count})</span>
            <div class="sub-line">${escapeHtml(m.desc)}</div>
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

  const cardsListHtml = cardsBreakdown.length > 0
    ? cardsBreakdown
        .map(
          (card) => `<div class="mini-stat-row">
            <div class="mini-stat-head">
              <div>
                <span class="fw-700">💳 ${escapeHtml(card.name)}</span>
                <span class="muted"> (${card.count} lanç.)</span>
                <div class="sub-line">À vista: ${escapeHtml(formatCurrency(card.spotAmount))} • Parcelado: ${escapeHtml(formatCurrency(card.installmentAmount))}</div>
              </div>
              <div class="ta-right">
                <div class="fw-700">${escapeHtml(formatCurrency(card.amount))}</div>
                <div class="sub-line">${escapeHtml(formatPct(card.percentOfTotal))} das saídas</div>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, Math.max(4, card.percentOfCredit))}%; background:#f97316;"></div></div>
          </div>`
        )
        .join('')
    : '<p class="muted" style="margin:8px 0;">Nenhuma despesa vinculada a cartão de crédito neste período.</p>';

  const topExpensesHtml = topExpenses.length > 0
    ? `
      <div class="section-block avoid-break">
        <div class="section-header">
          <h2>🔥 Top ${topExpenses.length} Maiores Despesas Efetivas do Mês</h2>
          <span class="section-sub">Lançamentos individuais de maior peso no orçamento</span>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:92px;">Data</th>
              <th>Descrição</th>
              <th>Categoria</th>
              <th>Modalidade / Cartão</th>
              <th class="ta-right">Valor Efetivo</th>
              <th class="ta-right">Peso no Mês</th>
            </tr>
          </thead>
          <tbody>
            ${topExpenses
              .map((item) => {
                const { tx, dateParts, effectiveAmount, normalizedCat, normalizedSub, isHalved, rawAmount } = item;
                const catLabel = normalizedCat.full + (normalizedSub ? ` › ${normalizedSub}` : '');
                const pct = totalExpense > 0 ? (effectiveAmount / totalExpense) * 100 : 0;
                const meta = [];
                if (tx.credit_card_name) meta.push(`💳 ${tx.credit_card_name}`);
                if ((tx.total_installments || 1) > 1) meta.push(`Parc. ${tx.installment_number}/${tx.total_installments}`);
                else if (tx.is_recurring) meta.push('Fixa recorrente');
                else meta.push('Pontual');
                if (isHalved) meta.push(`1/2 de ${formatCurrency(rawAmount)}`);

                return `<tr>
                  <td class="mono">${escapeHtml(dateParts?.formatted || '')}</td>
                  <td class="fw-700">${escapeHtml(tx.description || 'Sem descrição')}</td>
                  <td>${escapeHtml(catLabel)}</td>
                  <td class="sub-line">${escapeHtml(meta.join(' • '))}</td>
                  <td class="ta-right fw-700 txt-red">${escapeHtml(formatCurrency(effectiveAmount))}</td>
                  <td class="ta-right fw-600">${escapeHtml(formatPct(pct))}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  const statementRowsHtml = enrichedTransactions
    .map((entry) => {
      const { tx, dateParts, rawAmount, effectiveAmount, isHalved, isIgnoredThirdParty, normalizedCat, normalizedSub } = entry;
      const isIncome = tx.type === 'Income';
      const typeBadge = isIncome
        ? '<span class="pill pill-green">Receita</span>'
        : '<span class="pill pill-red">Despesa</span>';

      const catLabel = normalizedCat.full + (normalizedSub ? ` › ${normalizedSub}` : '');
      const badges = [];
      if (tx.credit_card_name) badges.push(`<span class="tag">💳 ${escapeHtml(tx.credit_card_name)}</span>`);
      if ((tx.total_installments || 1) > 1) {
        badges.push(`<span class="tag">🔢 ${escapeHtml(tx.installment_number)}/${escapeHtml(tx.total_installments)}</span>`);
      }
      if (tx.is_recurring) badges.push('<span class="tag">🔁 Fixa</span>');
      if (isHalved) {
        badges.push(`<span class="tag tag-blue">½ Div. 2 (Orig: ${escapeHtml(formatCurrency(rawAmount))})</span>`);
      }
      if (isIgnoredThirdParty) {
        badges.push(`<span class="tag tag-amber">👤 Terceiro Isento (Orig: ${escapeHtml(formatCurrency(rawAmount))})</span>`);
      } else if (tx.is_third_party) {
        badges.push('<span class="tag tag-amber">👤 Terceiros</span>');
      }

      const amountColor = isIgnoredThirdParty ? '#94a3b8' : isIncome ? '#059669' : '#dc2626';
      const amountPrefix = isIgnoredThirdParty ? '' : isIncome ? '+ ' : '- ';

      return `<tr class="${isIgnoredThirdParty ? 'row-muted' : ''}">
        <td class="mono">${escapeHtml(dateParts?.formatted || '')}</td>
        <td>${typeBadge}</td>
        <td class="fw-600">${escapeHtml(tx.description || 'Sem descrição')}</td>
        <td>${escapeHtml(catLabel)}</td>
        <td><div class="tags-wrap">${badges.join('') || '<span class="muted">—</span>'}</div></td>
        <td class="ta-right fw-700 mono" style="color:${amountColor}; white-space:nowrap;">${amountPrefix}${escapeHtml(formatCurrency(effectiveAmount))}</td>
      </tr>`;
    })
    .join('');

  const notebookHtml = notebookNote
    ? `
      <div class="section-block avoid-break">
        <div class="section-header">
          <h2>📝 Notas & Planejamento do Mês</h2>
          <span class="section-sub">Registro salvo no Bloco de Notas de ${escapeHtml(monthName)}/${parsedYear}</span>
        </div>
        <div class="note-box">${escapeHtml(notebookNote).replace(/\n/g, '<br>')}</div>
      </div>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Relatório ${escapeHtml(periodCode)} - App de Custos</title>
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
    .sheet {
      max-width: 920px;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
      padding: 28px 32px;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
    }
    .top-banner {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 18px;
      margin-bottom: 22px;
      border-bottom: 2px solid #e2e8f0;
    }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #4f46e5;
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      padding: 3px 10px;
      border-radius: 999px;
      margin-bottom: 8px;
    }
    .top-banner h1 {
      margin: 0;
      font-size: 24px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.02em;
    }
    .meta-line {
      margin: 6px 0 0 0;
      font-size: 12.5px;
      color: #64748b;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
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
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      margin-bottom: 20px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-top: 3px solid #64748b;
      border-radius: 12px;
      padding: 13px 15px;
      background: #f8fafc;
    }
    .kpi-card.accent-green { border-top-color: #10b981; }
    .kpi-card.accent-red { border-top-color: #ef4444; }
    .kpi-card.accent-indigo { border-top-color: #4f46e5; }
    .kpi-card.accent-amber { border-top-color: #f59e0b; }
    .kpi-card.accent-sky { border-top-color: #0ea5e9; }
    .kpi-label {
      margin: 0 0 4px 0;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #64748b;
    }
    .kpi-value {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
    }
    .kpi-sub {
      margin: 4px 0 0 0;
      font-size: 11px;
      color: #64748b;
    }

    .insights-panel {
      background: linear-gradient(135deg, #eef2ff 0%, #f8fafc 100%);
      border: 1px solid #c7d2fe;
      border-radius: 12px;
      padding: 14px 18px;
      margin-bottom: 22px;
    }
    .insights-title {
      margin: 0 0 8px 0;
      font-size: 12.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #3730a3;
    }
    .insights-list {
      margin: 0;
      padding-left: 18px;
      font-size: 12.5px;
      color: #1e293b;
    }
    .insights-list li { margin-bottom: 5px; }
    .insights-list li:last-child { margin-bottom: 0; }

    .charts-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 14px;
      margin-bottom: 22px;
    }
    .chart-card {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px;
      background: #ffffff;
    }
    .chart-card.span-2 { grid-column: span 2; }
    .chart-card h3 {
      margin: 0 0 4px 0;
      font-size: 13.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .chart-sub {
      margin: 0 0 10px 0;
      font-size: 11px;
      color: #64748b;
    }
    .chart-card img {
      width: 100%;
      max-height: 230px;
      object-fit: contain;
      display: block;
      margin: 0 auto;
    }

    .split-columns {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 22px;
    }
    .panel-box {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px 16px;
      background: #ffffff;
    }
    .panel-box h3 {
      margin: 0 0 10px 0;
      font-size: 14px;
      font-weight: 700;
      color: #0f172a;
    }
    .mini-stat-row {
      padding: 8px 0;
      border-bottom: 1px dashed #e2e8f0;
    }
    .mini-stat-row:last-child { border-bottom: none; padding-bottom: 0; }
    .mini-stat-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 6px;
      font-size: 12.5px;
    }

    .section-block { margin-bottom: 24px; }
    .section-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
      border-left: 4px solid #4f46e5;
      padding-left: 10px;
    }
    .section-header h2 {
      margin: 0;
      font-size: 15.5px;
      font-weight: 800;
      color: #0f172a;
    }
    .section-sub { font-size: 11.5px; color: #64748b; }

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
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
    }
    tbody tr:nth-child(even) { background: #fcfcfd; }
    tfoot td {
      background: #f8fafc;
      border-top: 2px solid #cbd5e1;
      font-weight: 800;
      padding: 10px;
    }
    .row-muted { opacity: 0.68; }

    .cat-cell { display: flex; align-items: flex-start; gap: 8px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; margin-top: 4px; }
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
    .bar-fill { height: 100%; border-radius: 999px; }
    .bar-pct { font-size: 11px; color: #475569; min-width: 34px; text-align: right; }

    .pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      white-space: nowrap;
    }
    .pill-green { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
    .pill-red { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
    .pill-amber { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
    .pill-indigo { background: #eef2ff; color: #4338ca; border: 1px solid #c7d2fe; }

    .tags-wrap { display: flex; flex-wrap: wrap; gap: 4px; }
    .tag {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 5px;
      font-size: 10px;
      font-weight: 600;
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #e2e8f0;
      white-space: nowrap;
    }
    .tag-blue { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .tag-amber { background: #fffbeb; color: #b45309; border-color: #fde68a; }

    .note-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 14px;
      font-size: 12px;
      color: #334155;
    }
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
      .sheet { max-width: 100%; border: none; box-shadow: none; padding: 0; border-radius: 0; }
    }
  </style>
</head>
<body onload="window.print()">
  <div class="sheet">
    <div class="top-banner">
      <div>
        <div class="eyebrow">📊 Dossiê Financeiro Mensal</div>
        <h1>Relatório: ${escapeHtml(monthName)} de ${parsedYear} (${escapeHtml(periodCode)})</h1>
        <p class="meta-line">
          <span>Emitido em ${escapeHtml(generatedAtStr)}</span>
          <span>•</span>
          <span>${enrichedTransactions.length} lançamento(s) (${incomeCount} rec. / ${activeExpenseCount} desp. efetivas)</span>
          <span>•</span>
          <span class="pill ${isSplitByTwoEnabled ? 'pill-indigo' : 'pill-amber'}">${isSplitByTwoEnabled ? '½ Modo Individual (Dividir por 2 Ativo)' : 'Modo Integral (100%)'}</span>
        </p>
      </div>
      <button class="btn-print no-print" onclick="window.print()">🖨️ Imprimir / Salvar PDF</button>
    </div>

    <div class="kpi-grid avoid-break">
      <div class="kpi-card accent-green">
        <p class="kpi-label">Receitas do Mês</p>
        <p class="kpi-value txt-green">${escapeHtml(formatCurrency(totalIncome))}</p>
        <p class="kpi-sub">${incomeCount} entrada(s) registrada(s)</p>
      </div>
      <div class="kpi-card accent-red">
        <p class="kpi-label">Despesas Efetivas</p>
        <p class="kpi-value txt-red">${escapeHtml(formatCurrency(totalExpense))}</p>
        <p class="kpi-sub">${sharedReliefAmount > 0 ? `Bruto: ${escapeHtml(formatCurrency(grossExpense))} (−${escapeHtml(formatCurrency(sharedReliefAmount))})` : `${activeExpenseCount} saída(s) considerada(s)`}</p>
      </div>
      <div class="kpi-card ${balance >= 0 ? 'accent-green' : 'accent-red'}">
        <p class="kpi-label">Balanço Líquido</p>
        <p class="kpi-value" style="color:${balance >= 0 ? '#059669' : '#dc2626'};">${escapeHtml(formatCurrency(balance))}</p>
        <p class="kpi-sub">${balance >= 0 ? 'Superávit no fechamento' : 'Déficit no fechamento'}</p>
      </div>
      <div class="kpi-card accent-indigo">
        <p class="kpi-label">Taxa de Poupança</p>
        <p class="kpi-value" style="color:${savingsColor};">${escapeHtml(savingsDisplay)}</p>
        <p class="kpi-sub">${escapeHtml(savingsCaption)}</p>
      </div>
      <div class="kpi-card accent-sky">
        <p class="kpi-label">Ritmo Diário & Ticket</p>
        <p class="kpi-value" style="color:#0369a1;">${escapeHtml(formatCurrency(dailyAverageExpense))}<span style="font-size:12px; font-weight:600;">/dia</span></p>
        <p class="kpi-sub">${isCurrentMonth ? `Projeção ${daysInMonth}d: ${escapeHtml(formatCurrency(projectedExpense))}` : `Ticket médio: ${escapeHtml(formatCurrency(averageTicketExpense))}`}</p>
      </div>
      <div class="kpi-card accent-amber">
        <p class="kpi-label">Rigidez & Crédito</p>
        <p class="kpi-value" style="color:#b45309;">${escapeHtml(formatPct(rigidityPct))}</p>
        <p class="kpi-sub">Fixas+Parc. • ${escapeHtml(formatPct(creditSharePct))} no crédito</p>
      </div>
    </div>

    ${insights.length > 0 ? `
    <div class="insights-panel avoid-break">
      <p class="insights-title">💡 Diagnóstico & Análises do Período</p>
      <ul class="insights-list">
        ${insights.map((item) => `<li>${item}</li>`).join('')}
      </ul>
    </div>
    ` : ''}

    ${hasExpenses ? `
    <div class="charts-grid avoid-break">
      <div class="chart-card">
        <h3>Distribuição por Categoria</h3>
        <p class="chart-sub">Participação percentual das maiores frentes de consumo</p>
        <img src="${categoryChartUrl}" alt="Gráfico de despesas por categoria">
      </div>
      <div class="chart-card">
        <h3>Meios de Pagamento & Cartões</h3>
        <p class="chart-sub">Crédito (${escapeHtml(formatCurrency(creditExpense))}) vs. À Vista/Pix (${escapeHtml(formatCurrency(nonCreditExpense))})</p>
        <img src="${paymentChartUrl}" alt="Gráfico de despesas por meio de pagamento">
      </div>
      <div class="chart-card span-2">
        <h3>Ritmo Semanal de Desembolso (${escapeHtml(monthName)})</h3>
        <p class="chart-sub">Concentração de gastos por faixa de dias — pico na ${escapeHtml(peakWeek.shortLabel)} (dias ${escapeHtml(peakWeek.rangeLabel)}: ${escapeHtml(formatCurrency(peakWeek.amount))})</p>
        <img src="${weeklyChartUrl}" alt="Gráfico de ritmo semanal de gastos" style="max-height:195px;">
      </div>
    </div>

    <div class="split-columns avoid-break">
      <div class="panel-box">
        <h3>🧱 Estrutura por Modalidade de Gasto</h3>
        ${modalityHtml}
      </div>
      <div class="panel-box">
        <h3>💳 Consolidação de Faturas por Cartão</h3>
        ${cardsListHtml}
      </div>
    </div>

    <div class="section-block avoid-break">
      <div class="section-header">
        <h2>📂 Ranking de Categorias & Subcategorias</h2>
        <span class="section-sub">Detalhamento de volume, frequência, ticket médio e orçamento</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Categoria & Principais Subcategorias</th>
            <th class="ta-center">Itens</th>
            <th class="ta-right">Ticket Médio</th>
            <th>Orçamento</th>
            <th class="ta-right">Total Efetivo</th>
            <th>Participação</th>
          </tr>
        </thead>
        <tbody>
          ${categoryRowsHtml}
        </tbody>
      </table>
    </div>
    ` : ''}

    ${budgetSectionHtml}
    ${topExpensesHtml}
    ${notebookHtml}

    <div class="section-block">
      <div class="section-header">
        <h2>🧾 Extrato Cronológico de Transações</h2>
        <span class="section-sub">${enrichedTransactions.length} registro(s) ordenados por data</span>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:88px;">Data</th>
            <th style="width:76px;">Tipo</th>
            <th>Descrição</th>
            <th>Categoria › Subcategoria</th>
            <th>Detalhes</th>
            <th class="ta-right" style="width:115px;">Valor Efetivo</th>
          </tr>
        </thead>
        <tbody>
          ${statementRowsHtml}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5">Resumo Consolidado (${escapeHtml(periodCode)}) — Receitas: ${escapeHtml(formatCurrency(totalIncome))} | Despesas: ${escapeHtml(formatCurrency(totalExpense))}</td>
            <td class="ta-right mono" style="color:${balance >= 0 ? '#059669' : '#dc2626'};">${escapeHtml(formatCurrency(balance))}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <div class="footer">
      <span>App de Custos PWA • Relatório Financeiro Mensal</span>
      <span>Competência ${escapeHtml(periodCode)} • Gerado em ${escapeHtml(generatedAtStr)}</span>
    </div>
  </div>
</body>
</html>`;
}

export function exportMonthlyPdfReport({
  transactions,
  month,
  year,
  isSplitByTwoEnabled = false,
  budgetService = null,
  notebookService = null,
  showNotification,
}) {
  if (!transactions || transactions.length === 0) {
    const msg = 'Nenhuma transação carregada para exportar.';
    if (showNotification) showNotification(msg, 'warning');
    else if (typeof alert === 'function') alert(msg);
    return false;
  }

  const parsedMonth = parseInt(month, 10) || 1;
  const parsedYear = parseInt(year, 10) || new Date().getFullYear();

  let notebookNote = '';
  if (notebookService && typeof notebookService.getNotes === 'function') {
    try {
      notebookNote = notebookService.getNotes(parsedYear, parsedMonth) || '';
    } catch {
      notebookNote = '';
    }
  }

  const analytics = buildMonthlyReportAnalytics({
    transactions,
    month: parsedMonth,
    year: parsedYear,
    isSplitByTwoEnabled,
    budgetService,
    notebookNote,
  });

  const html = buildMonthlyPdfHtml(analytics);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const reportWindow = window.open(url, '_blank');

  if (!reportWindow) {
    URL.revokeObjectURL(url);
    const blockedMsg = 'Não foi possível abrir o relatório PDF. Permita os pop-ups do app e tente novamente.';
    if (showNotification) showNotification(blockedMsg, 'warning');
    else if (typeof alert === 'function') alert(blockedMsg);
    return false;
  }

  return true;
}
