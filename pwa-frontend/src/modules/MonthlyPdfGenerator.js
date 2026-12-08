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
import {
  computeMonthlyPulse,
  getPreviousMonthPeriods,
} from '../utils/dashboardAnalytics.js';

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const CHART_PALETTE = [
  '#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899',
  '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#64748b',
];

const SUB_PALETTE = [
  '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899',
  '#8b5cf6', '#14b8a6', '#f97316', '#64748b',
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
  const width = 430;
  const height = Math.max(216, slices.length * 26 + 36);
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.fillRect !== 'function') return '';
  if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const centerX = 94;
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
  ctx.font = '600 9.5px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(centerSubtitle.toUpperCase(), centerX, centerY - 9);
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(formatCompactCurrency(total), centerX, centerY + 8);

  // Legend on the right
  const legendX = 188;
  const legendBlockHeight = slices.length * 26;
  const startY = Math.max(20, (height - legendBlockHeight) / 2 + 10);

  ctx.textAlign = 'left';
  slices.forEach((slice, index) => {
    const rowY = startY + index * 26;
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
    ctx.font = '500 9.5px "Segoe UI", system-ui, sans-serif';
    const metaSuffix = slice.meta ? ` • ${slice.meta.length > 15 ? `${slice.meta.slice(0, 14)}…` : slice.meta}` : '';
    ctx.fillText(`${formatCurrency(slice.value)}${metaSuffix}`, legendX + 16, rowY + 8);
  });

  return canvas.toDataURL('image/png');
}

/**
 * Computes financial metrics, history-based closing projection, installment vs spot split,
 * subcategory-level breakdown with per-subcategory ticket average, budget adherence,
 * and automated diagnostic insights for a single month's transactions.
 */
export function buildMonthlyReportAnalytics({
  transactions = [],
  historicalMonthsTransactions = [],
  month = 1,
  year = new Date().getFullYear(),
  isSplitByTwoEnabled = false,
  budgetService = null,
  now = new Date(),
}) {
  const parsedMonth = Math.min(12, Math.max(1, parseInt(month, 10) || 1));
  const parsedYear = parseInt(year, 10) || now.getFullYear();
  const monthName = MONTH_NAMES[parsedMonth - 1];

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

  // Payment profile: all expenses are credit card; compare Parceladas vs À Vista
  let installmentTotalExpense = 0;
  let installmentTotalCount = 0;
  let spotTotalExpense = 0;
  let spotTotalCount = 0;

  let definedCardsExpense = 0;
  const cardsMap = new Map();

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
      // Incomes always first, then Expenses
      const aIsIncome = a.tx.type === 'Income' ? 0 : 1;
      const bIsIncome = b.tx.type === 'Income' ? 0 : 1;
      if (aIsIncome !== bIsIncome) return aIsIncome - bIsIncome;

      // Alphabetical order by description within each group
      const aDesc = String(a.tx.description || '').trim();
      const bDesc = String(b.tx.description || '').trim();
      const alphaDiff = aDesc.localeCompare(bDesc, 'pt-BR', { sensitivity: 'base', numeric: true });
      if (alphaDiff !== 0) return alphaDiff;

      const dateDiff = (a.dateParts?.sortKey || 0) - (b.dateParts?.sortKey || 0);
      if (dateDiff !== 0) return dateDiff;
      return b.effectiveAmount - a.effectiveAmount;
    });

  enrichedTransactions.forEach((entry) => {
    const { tx, rawAmount, effectiveAmount, isHalved, isIgnoredThirdParty } = entry;
    if (tx.type === 'Income') {
      totalIncome += effectiveAmount;
      incomeCount += 1;
      if (!largestIncome || effectiveAmount > largestIncome.effectiveAmount) {
        largestIncome = entry;
      }
    } else {
      grossExpense += rawAmount;
      totalExpense += effectiveAmount;

      if (isHalved) halvedCount += 1;
      if (isIgnoredThirdParty) ignoredThirdPartyCount += 1;
      if (effectiveAmount > 0) {
        activeExpenseCount += 1;
        expenseRecords.push(entry);
      }

      const isInstallment = (tx.total_installments || 1) > 1;
      const remainingInstallments = isInstallment
        ? Math.max(0, (tx.total_installments || 1) - (tx.installment_number || 1))
        : 0;
      const remainingAmount = remainingInstallments * effectiveAmount;

      if (isInstallment) {
        installmentTotalExpense += effectiveAmount;
        if (effectiveAmount > 0) installmentTotalCount += 1;
        futureInstallmentsCommitment += remainingAmount;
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
            futureCommitment: 0,
            maxRemainingMonths: 0,
            activeInstallmentsCount: 0,
          });
        }
        const cardStat = cardsMap.get(cardKey);
        cardStat.amount += effectiveAmount;
        if (effectiveAmount > 0) cardStat.count += 1;
        if (isInstallment) {
          cardStat.installmentAmount += effectiveAmount;
          if (effectiveAmount > 0 && remainingInstallments > 0) {
            cardStat.futureCommitment += remainingAmount;
            cardStat.activeInstallmentsCount += 1;
            if (remainingInstallments > cardStat.maxRemainingMonths) {
              cardStat.maxRemainingMonths = remainingInstallments;
            }
          }
        } else {
          cardStat.spotAmount += effectiveAmount;
        }
      }
    }
  });

  const rawExpenseTxs = transactions.filter((t) => t.type !== 'Income');

  // History-aware closing forecast using up to 3 previous months (same model as Dashboard)
  const pulse = computeMonthlyPulse({
    income: totalIncome,
    totalExpense,
    expenses: rawExpenseTxs,
    historicalMonthsTransactions,
    isSplitByTwoEnabled,
    selectedMonth: parsedMonth,
    selectedYear: parsedYear,
    now,
  });

  const balance = totalIncome - totalExpense;
  const savingsRatePct = totalIncome > 0 ? ((totalIncome - totalExpense) / totalIncome) * 100 : null;
  const commitmentPct = totalIncome > 0 ? (totalExpense / totalIncome) * 100 : null;
  const projectedExpense = pulse.forecast;
  const estimatedPendingTotal = pulse.estimatedPendingTotal;
  const historicalMonthlyAvg = pulse.historicalMonthlyAvg;
  const activeHistoricalMonthCount = pulse.activeHistoricalMonthCount;
  const deltaVsAvgPct = pulse.deltaVsAvgPct;
  const isCurrentMonth = pulse.isCurrentMonth;
  const isClosedPastMonth = pulse.isClosedPastMonth;

  const rigidityPct = totalExpense > 0 ? ((recurringExpense + installmentExpense) / totalExpense) * 100 : 0;
  const installmentSharePct = totalExpense > 0 ? (installmentTotalExpense / totalExpense) * 100 : 0;
  const spotSharePct = totalExpense > 0 ? (spotTotalExpense / totalExpense) * 100 : 0;
  const sharedReliefAmount = Math.max(0, grossExpense - totalExpense);

  // Category & Subcategory Breakdown + Budgets
  const { categories: categoryBreakdown } = buildCategoryBreakdownData(rawExpenseTxs, isSplitByTwoEnabled);
  const subcategoryRanking = buildSubcategoryRankingData(rawExpenseTxs, isSplitByTwoEnabled);

  const budgetRows = [];
  const enrichedCategories = categoryBreakdown
    .filter((cat) => cat.amount > 0 || (budgetService && budgetService.getBudget(cat.name) > 0))
    .map((cat) => {
      const configuredBudget = budgetService && typeof budgetService.getBudget === 'function'
        ? Number(budgetService.getBudget(cat.name) || 0)
        : 0;
      const activeTxCount = cat.transactions.filter((t) => getEffectiveTransactionAmount(t, isSplitByTwoEnabled) > 0).length;
      const avgCatTicket = activeTxCount > 0 ? cat.amount / activeTxCount : 0;

      const subcategoriesDetailed = (cat.subcategories || [])
        .filter((s) => s.amount > 0)
        .map((s) => {
          const subActiveCount = s.transactions.filter(
            (t) => getEffectiveTransactionAmount(t, isSplitByTwoEnabled) > 0
          ).length;
          const avgTicket = subActiveCount > 0 ? s.amount / subActiveCount : 0;
          const exactPercentOfCategory = cat.amount > 0 ? (s.amount / cat.amount) * 100 : 0;
          const exactPercentOfTotal = totalExpense > 0 ? (s.amount / totalExpense) * 100 : 0;
          return {
            ...s,
            activeTxCount: subActiveCount,
            avgTicket,
            exactPercentOfCategory,
            exactPercentOfTotal,
          };
        });

      const namedSubs = subcategoriesDetailed.filter((s) => !s.isUncategorized);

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
        subcategoriesDetailed,
        namedSubs,
        budgetStatus,
      };
    });

  budgetRows.sort((a, b) => b.usagePct - a.usagePct);

  const enrichedSubcategories = subcategoryRanking.items
    .filter((item) => item.amount > 0)
    .map((item) => {
      const subActiveCount = item.transactions.filter(
        (t) => getEffectiveTransactionAmount(t, isSplitByTwoEnabled) > 0
      ).length;
      return {
        ...item,
        activeTxCount: subActiveCount,
        avgTicket: subActiveCount > 0 ? item.amount / subActiveCount : 0,
      };
    });

  const top3ExpenseSum = enrichedCategories.slice(0, 3).reduce((acc, c) => acc + c.amount, 0);
  const paretoTop3Pct = totalExpense > 0 ? (top3ExpenseSum / totalExpense) * 100 : 0;

  const cardsBreakdown = Array.from(cardsMap.values())
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((card) => ({
      ...card,
      percentOfDefinedCards: definedCardsExpense > 0 ? (card.amount / definedCardsExpense) * 100 : 0,
      percentOfTotal: totalExpense > 0 ? (card.amount / totalExpense) * 100 : 0,
      installmentSharePct: card.amount > 0 ? (card.installmentAmount / card.amount) * 100 : 0,
    }));

  const topExpenses = [...expenseRecords]
    .sort((a, b) => b.effectiveAmount - a.effectiveAmount)
    .slice(0, 5);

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

  if (totalExpense > 0 && activeHistoricalMonthCount > 0) {
    if (!isClosedPastMonth) {
      if (estimatedPendingTotal > 0) {
        insights.push(
          `Com base nos últimos <strong>${activeHistoricalMonthCount} meses</strong> (média de <strong>${escapeHtml(formatCurrency(historicalMonthlyAvg))}</strong>), o fechamento projetado é de <strong>${escapeHtml(formatCurrency(projectedExpense))}</strong> (lançado: ${escapeHtml(formatCurrency(totalExpense))} + ${escapeHtml(formatCurrency(estimatedPendingTotal))} estimado em categorias habituais pendentes).`
        );
      } else {
        const cmpText = deltaVsAvgPct !== null
          ? ` (${deltaVsAvgPct >= 0 ? '+' : ''}${formatPct(deltaVsAvgPct)} frente à média de ${formatCurrency(historicalMonthlyAvg)})`
          : '';
        insights.push(
          `Todas as categorias habituais dos últimos <strong>${activeHistoricalMonthCount} meses</strong> já atingiram seu patamar médio — fechamento projetado em <strong>${escapeHtml(formatCurrency(projectedExpense))}</strong>${escapeHtml(cmpText)}.`
        );
      }
    } else if (deltaVsAvgPct !== null) {
      const cmpLabel = deltaVsAvgPct > 0.5
        ? `<strong>+${escapeHtml(formatPct(deltaVsAvgPct))}</strong> acima`
        : deltaVsAvgPct < -0.5
          ? `<strong>${escapeHtml(formatPct(Math.abs(deltaVsAvgPct)))}</strong> abaixo`
          : 'em linha com';
      insights.push(
        `Frente à média dos <strong>${activeHistoricalMonthCount} meses anteriores</strong> (${escapeHtml(formatCurrency(historicalMonthlyAvg))}), o fechamento deste mês ficou ${cmpLabel} do histórico recente.`
      );
    }
  }

  if (enrichedCategories.length > 0 && totalExpense > 0) {
    const leader = enrichedCategories[0];
    const topSubText = leader.namedSubs.length > 0
      ? ` (com destaque para <em>${escapeHtml(leader.namedSubs[0].name)}</em>: ${escapeHtml(formatCurrency(leader.namedSubs[0].amount))} • ${escapeHtml(formatPct(leader.namedSubs[0].exactPercentOfCategory, 0))} da categoria)`
      : '';
    insights.push(
      `Maior foco de gastos em <strong>${escapeHtml(leader.full)}</strong> (${escapeHtml(formatCurrency(leader.amount))} • ${leader.percentOfTotal}%)${topSubText}. As 3 categorias líderes concentram <strong>${escapeHtml(formatPct(paretoTop3Pct))}</strong> das saídas.`
    );
  }

  if (totalExpense > 0) {
    const futureText = futureInstallmentsCommitment > 0
      ? ` As parcelas ativas deste mês comprometem ainda <strong>${escapeHtml(formatCurrency(futureInstallmentsCommitment))}</strong> em faturas futuras.`
      : '';
    insights.push(
      `Perfil de compras: <strong>${escapeHtml(formatPct(installmentSharePct))}</strong> parceladas (${escapeHtml(formatCurrency(installmentTotalExpense))}) e <strong>${escapeHtml(formatPct(spotSharePct))}</strong> à vista (${escapeHtml(formatCurrency(spotTotalExpense))}), com índice de rigidez em <strong>${escapeHtml(formatPct(rigidityPct))}</strong>.${futureText}`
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
    isCurrentMonth,
    isClosedPastMonth,
    isSplitByTwoEnabled,
    totalIncome,
    totalExpense,
    grossExpense,
    sharedReliefAmount,
    balance,
    savingsRatePct,
    commitmentPct,
    projectedExpense,
    estimatedPendingTotal,
    pendingCategories: pulse.pendingCategories,
    historicalMonthlyAvg,
    activeHistoricalMonthCount,
    deltaVsAvgPct,
    rigidityPct,
    installmentSharePct,
    spotSharePct,
    installmentTotalExpense,
    installmentTotalCount,
    spotTotalExpense,
    spotTotalCount,
    definedCardsExpense,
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
    enrichedCategories,
    enrichedSubcategories,
    unassignedSubcategoryAmount: subcategoryRanking.unassignedAmount,
    budgetRows,
    paretoTop3Pct,
    cardsBreakdown,
    topExpenses,
    enrichedTransactions,
    largestIncome,
    insights,
  };
}

export function buildMonthlyPdfHtml(analytics) {
  const {
    parsedMonth,
    parsedYear,
    monthName,
    isClosedPastMonth,
    isSplitByTwoEnabled,
    totalIncome,
    totalExpense,
    grossExpense,
    sharedReliefAmount,
    balance,
    savingsRatePct,
    commitmentPct,
    projectedExpense,
    estimatedPendingTotal,
    historicalMonthlyAvg,
    activeHistoricalMonthCount,
    deltaVsAvgPct,
    rigidityPct,
    installmentSharePct,
    spotSharePct,
    installmentTotalExpense,
    installmentTotalCount,
    spotTotalExpense,
    spotTotalCount,
    incomeCount,
    activeExpenseCount,
    recurringExpense,
    recurringCount,
    installmentExpense,
    installmentCount,
    futureInstallmentsCommitment,
    variableExpense,
    variableCount,
    enrichedCategories,
    enrichedSubcategories,
    unassignedSubcategoryAmount,
    budgetRows,
    cardsBreakdown,
    topExpenses,
    enrichedTransactions,
    insights,
  } = analytics;

  const hasExpenses = totalExpense > 0;
  const categoryChartUrl = hasExpenses
    ? renderHdDoughnutChart(
        enrichedCategories.map((c) => ({ label: c.name, value: c.amount })),
        'Categorias'
      )
    : '';

  const subcategorySlices = [
    ...enrichedSubcategories.map((s) => ({
      label: s.subcategoryName,
      value: s.amount,
      meta: s.categoryName,
    })),
    ...(enrichedSubcategories.length > 0 && unassignedSubcategoryAmount > 0
      ? [{ label: 'Sem subcategoria', value: unassignedSubcategoryAmount, meta: 'Não classificado' }]
      : []),
  ];
  const subcategoryChartUrl = hasExpenses && subcategorySlices.length > 0
    ? renderHdDoughnutChart(subcategorySlices, 'Subcategorias')
    : '';

  const periodCode = `${String(parsedMonth).padStart(2, '0')}/${parsedYear}`;
  const generatedNow = new Date();
  const generatedAtStr = `${generatedNow.toLocaleDateString('pt-BR')} às ${generatedNow.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

  const savingsDisplay = savingsRatePct !== null ? formatPct(savingsRatePct) : '—';
  const savingsColor = savingsRatePct === null ? '#475569' : savingsRatePct >= 15 ? '#059669' : savingsRatePct >= 0 ? '#4f46e5' : '#e11d48';
  const savingsCaption = commitmentPct !== null
    ? `${formatPct(commitmentPct)} da receita consumida`
    : 'Sem receita registrada no mês';

  // KPI Card 5: History-aware closing forecast (no unrealistic daily linear extrapolation)
  let forecastCardLabel = 'Fechamento Projetado';
  let forecastCardValue = formatCurrency(projectedExpense);
  let forecastCardSub = 'Sem histórico anterior para projeção';
  if (!isClosedPastMonth) {
    if (activeHistoricalMonthCount > 0) {
      forecastCardSub = estimatedPendingTotal > 0
        ? `Base ${activeHistoricalMonthCount}m • +${formatCurrency(estimatedPendingTotal)} est.`
        : `Média ${activeHistoricalMonthCount}m: ${formatCurrency(historicalMonthlyAvg)}`;
    }
  } else if (historicalMonthlyAvg > 0) {
    forecastCardLabel = `Média Histórica (${activeHistoricalMonthCount}m)`;
    forecastCardValue = formatCurrency(historicalMonthlyAvg);
    const deltaSign = deltaVsAvgPct !== null && deltaVsAvgPct >= 0 ? '+' : '';
    forecastCardSub = deltaVsAvgPct !== null
      ? `Mês ${deltaSign}${formatPct(deltaVsAvgPct)} frente à média`
      : 'Comparativo dos meses anteriores';
  } else {
    forecastCardLabel = 'Fechamento do Mês';
    forecastCardValue = formatCurrency(totalExpense);
    forecastCardSub = 'Mês encerrado (sem histórico anterior)';
  }

  // Prominent Category & Subcategory Breakdown Cards (Item 6)
  const categoryBreakdownCardsHtml = enrichedCategories
    .map((cat, idx) => {
      const catColor = CHART_PALETTE[idx % CHART_PALETTE.length];

      let budgetBadge = '';
      if (cat.budgetStatus) {
        const b = cat.budgetStatus;
        const badgeCls = b.level === 'over' ? 'pill-red' : b.level === 'warn' ? 'pill-amber' : 'pill-green';
        budgetBadge = `<span class="pill ${badgeCls}">Meta: ${escapeHtml(formatPct(b.usagePct, 0))} de ${escapeHtml(formatCurrency(b.limit))}</span>`;
      }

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
                <th class="ta-center" style="width:58px;">Itens</th>
                <th class="ta-right" style="width:110px;">Ticket Médio</th>
                <th class="ta-right" style="width:110px;">Total Efetivo</th>
                <th style="width:190px;">Consumo da Categoria</th>
              </tr>
            </thead>
            <tbody>
              ${cat.subcategoriesDetailed
                .map((sub, subIdx) => {
                  const subColor = sub.isUncategorized ? '#94a3b8' : SUB_PALETTE[subIdx % SUB_PALETTE.length];
                  const fillW = Math.min(100, Math.max(sub.amount > 0 ? 4 : 0, sub.exactPercentOfCategory));
                  return `<tr>
                    <td>
                      <div class="sub-name-cell">
                        <span class="sub-dot" style="background:${subColor};"></span>
                        <div>
                          <span class="${sub.isUncategorized ? 'muted fw-600' : 'fw-700'}" style="${sub.isUncategorized ? '' : 'color:#0f172a;'}">${escapeHtml(sub.name)}</span>
                          <span class="sub-month-tag">${escapeHtml(formatPct(sub.exactPercentOfTotal))} do mês</span>
                        </div>
                      </div>
                    </td>
                    <td class="ta-center">${sub.activeTxCount}</td>
                    <td class="ta-right fw-600" style="color:#334155;">${escapeHtml(formatCurrency(sub.avgTicket))}</td>
                    <td class="ta-right fw-700">${escapeHtml(formatCurrency(sub.amount))}</td>
                    <td>
                      <div class="bar-row">
                        <div class="bar-track bar-track-lg"><div class="bar-fill" style="width:${fillW.toFixed(1)}%; background:${subColor};"></div></div>
                        <span class="bar-pct fw-700" style="color:${subColor};">${escapeHtml(formatPct(sub.exactPercentOfCategory, 0))}</span>
                      </div>
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`
        : `<div class="cat-nosub-strip">
            <span class="muted">Sem subcategorias definidas nesta categoria</span>
            <span><strong>${cat.activeTxCount}</strong> item(ns) • Ticket médio da categoria: <strong>${escapeHtml(formatCurrency(cat.avgCatTicket))}</strong></span>
          </div>`;

      return `<div class="cat-card avoid-break">
        <div class="cat-card-head">
          <div class="cat-card-title-wrap">
            <span class="dot" style="background:${catColor};"></span>
            <span class="cat-card-title">${escapeHtml(cat.full)}</span>
            <span class="muted">(${cat.activeTxCount} ${cat.activeTxCount === 1 ? 'item' : 'itens'})</span>
            ${budgetBadge}
          </div>
          <div class="cat-card-totals">
            <span class="cat-card-amount">${escapeHtml(formatCurrency(cat.amount))}</span>
            <span class="cat-card-share" style="background:${catColor}18; color:${catColor}; border-color:${catColor}40;">${cat.percentOfTotal}% do mês</span>
          </div>
        </div>
        ${stackedBarHtml}
        ${subRowsHtml}
      </div>`;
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
      desc: 'Gastos avulsos à vista com maior margem de ajuste',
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
        .map((card) => {
          const futureLine = card.futureCommitment > 0
            ? `Parcelas futuras: ${formatCurrency(card.futureCommitment)} (até ${card.maxRemainingMonths} ${card.maxRemainingMonths === 1 ? 'mês' : 'meses'})`
            : 'Sem parcelas futuras vinculadas';
          return `<div class="mini-stat-row">
            <div class="mini-stat-head">
              <div>
                <span class="fw-700">💳 ${escapeHtml(card.name)}</span>
                <span class="muted"> (${card.count} lanç.)</span>
                <div class="sub-line">À vista: ${escapeHtml(formatCurrency(card.spotAmount))} • Parcelado: ${escapeHtml(formatCurrency(card.installmentAmount))}</div>
                <div class="sub-line" style="color:${card.futureCommitment > 0 ? '#b45309' : '#64748b'}; font-weight:${card.futureCommitment > 0 ? '600' : '500'};">${escapeHtml(futureLine)}</div>
              </div>
              <div class="ta-right">
                <div class="fw-700">${escapeHtml(formatCurrency(card.amount))}</div>
                <div class="sub-line">${escapeHtml(formatPct(card.percentOfTotal))} das saídas</div>
              </div>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, Math.max(4, card.percentOfDefinedCards))}%; background:#f97316;"></div></div>
          </div>`;
        })
        .join('')
    : '<p class="muted" style="margin:8px 0;">Nenhum cartão específico atribuído às despesas deste período.</p>';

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
                else meta.push('À vista');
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
      max-height: 235px;
      object-fit: contain;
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
      padding: 6px 12px;
      font-size: 10px;
      color: #64748b;
    }
    .sub-table td {
      padding: 7px 12px;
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
    .sub-month-tag {
      display: inline-block;
      margin-left: 6px;
      font-size: 10px;
      color: #64748b;
      background: #f1f5f9;
      padding: 1px 6px;
      border-radius: 999px;
    }
    .cat-nosub-strip {
      display: flex;
      justify-content: space-between;
      align-items: center;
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
        <h1>Relatório: ${escapeHtml(monthName)} de ${parsedYear} (${escapeHtml(periodCode)})</h1>
        <p class="meta-line">
          <span>Emitido em ${escapeHtml(generatedAtStr)}</span>
          ${isSplitByTwoEnabled ? '<span>•</span><span class="pill pill-indigo">½ Modo Individual (Dividir por 2 Ativo)</span>' : ''}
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
        <p class="kpi-label">${escapeHtml(forecastCardLabel)}</p>
        <p class="kpi-value" style="color:#0369a1;">${escapeHtml(forecastCardValue)}</p>
        <p class="kpi-sub">${escapeHtml(forecastCardSub)}</p>
      </div>
      <div class="kpi-card accent-amber">
        <p class="kpi-label">Parcelado vs. À Vista</p>
        <p class="kpi-value" style="color:#b45309;">${escapeHtml(formatPct(installmentSharePct))} <span style="font-size:12px; font-weight:600;">parc.</span></p>
        <p class="kpi-sub">À vista: ${escapeHtml(formatPct(spotSharePct))} • Rigidez: ${escapeHtml(formatPct(rigidityPct))}</p>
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
        <h3>Distribuição por Subcategoria</h3>
        <p class="chart-sub">Detalhamento das subcategorias de maior impacto no mês</p>
        ${subcategoryChartUrl
          ? `<img src="${subcategoryChartUrl}" alt="Gráfico de despesas por subcategoria">`
          : '<div class="chart-empty">Nenhuma subcategoria informada nas despesas deste período.</div>'}
      </div>
    </div>

    <div class="split-columns avoid-break">
      <div class="panel-box">
        <h3>🧱 Parcelado vs. À Vista & Modalidades</h3>
        ${installmentVsSpotHtml}
        ${modalityHtml}
      </div>
      <div class="panel-box">
        <h3>💳 Cartões Definidos & Comprometimento</h3>
        ${cardsListHtml}
      </div>
    </div>

    <div class="section-block">
      <div class="section-header">
        <h2>📂 Ranking de Categorias & Subcategorias</h2>
        <span class="section-sub">Consumo de cada subcategoria dentro da categoria e ticket médio por subcategoria</span>
      </div>
      <div class="cat-cards-list">
        ${categoryBreakdownCardsHtml}
      </div>
    </div>
    ` : ''}

    ${budgetSectionHtml}
    ${topExpensesHtml}

    <div class="section-block">
      <div class="section-header">
        <h2>🧾 Extrato de Transações</h2>
        <span class="section-sub">${enrichedTransactions.length} registro(s) — receitas primeiro, em ordem alfabética</span>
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

export async function exportMonthlyPdfReport({
  transactions,
  historicalMonthsTransactions = null,
  TransactionService = null,
  month,
  year,
  isSplitByTwoEnabled = false,
  budgetService = null,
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

  let resolvedHistory = Array.isArray(historicalMonthsTransactions) ? historicalMonthsTransactions : null;
  const prevPeriods = getPreviousMonthPeriods(parsedYear, parsedMonth, 3);

  // Try synchronous cache lookup first so cached months open immediately without loading flicker
  if (!resolvedHistory && TransactionService && typeof TransactionService.getCachedTransactions === 'function') {
    const cached = prevPeriods.map(({ year: y, month: m }) => TransactionService.getCachedTransactions(y, m));
    if (cached.every((rows) => Array.isArray(rows))) {
      resolvedHistory = cached;
    }
  }

  const needsAsyncHistoryFetch = !resolvedHistory
    && TransactionService
    && typeof TransactionService.getTransactions === 'function';

  let reportWindow = null;
  let reportUrl = null;

  try {
    if (needsAsyncHistoryFetch) {
      // Reserve window synchronously during click so iOS/mobile browsers do not block the popup
      reportWindow = window.open('about:blank', '_blank');
      if (!reportWindow) {
        const blockedMsg = 'Não foi possível abrir o relatório PDF. Permita os pop-ups do app e tente novamente.';
        if (showNotification) showNotification(blockedMsg, 'warning');
        else if (typeof alert === 'function') alert(blockedMsg);
        return false;
      }

      if (reportWindow.document && typeof reportWindow.document.write === 'function') {
        reportWindow.document.write(
          '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Gerando Relatório</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:90vh;margin:0;background:#f8fafc;color:#334155;}</style></head><body><p role="status">Gerando Relatório Mensal… Aguarde.</p></body></html>'
        );
        reportWindow.document.close();
      }

      resolvedHistory = await Promise.all(
        prevPeriods.map(async ({ year: y, month: m }) => {
          try {
            const rows = await TransactionService.getTransactions(y, m);
            return Array.isArray(rows) ? rows : [];
          } catch (err) {
            console.warn(`Falha ao carregar histórico de ${m}/${y} para o PDF:`, err);
            return [];
          }
        })
      );

      if (reportWindow.closed) {
        const closedMsg = 'A janela do relatório foi fechada. Clique em PDF para tentar novamente.';
        if (showNotification) showNotification(closedMsg, 'warning');
        else if (typeof alert === 'function') alert(closedMsg);
        return false;
      }
    }

    const analytics = buildMonthlyReportAnalytics({
      transactions,
      historicalMonthsTransactions: resolvedHistory || [],
      month: parsedMonth,
      year: parsedYear,
      isSplitByTwoEnabled,
      budgetService,
    });

    const html = buildMonthlyPdfHtml(analytics);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    reportUrl = URL.createObjectURL(blob);

    if (reportWindow) {
      reportWindow.location.replace(reportUrl);
      return true;
    }

    reportWindow = window.open(reportUrl, '_blank');
    if (!reportWindow) {
      URL.revokeObjectURL(reportUrl);
      const blockedMsg = 'Não foi possível abrir o relatório PDF. Permita os pop-ups do app e tente novamente.';
      if (showNotification) showNotification(blockedMsg, 'warning');
      else if (typeof alert === 'function') alert(blockedMsg);
      return false;
    }

    return true;
  } catch (err) {
    if (reportWindow && !reportWindow.closed && typeof reportWindow.close === 'function') {
      reportWindow.close();
    }
    if (reportUrl) URL.revokeObjectURL(reportUrl);
    console.error('Erro ao gerar relatório mensal em PDF:', err);
    const errMsg = 'Erro ao gerar relatório mensal em PDF.';
    if (showNotification) showNotification(errMsg, 'error');
    else if (typeof alert === 'function') alert(errMsg);
    return false;
  }
}
