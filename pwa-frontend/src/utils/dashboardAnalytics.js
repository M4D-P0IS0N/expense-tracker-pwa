import { getEffectiveTransactionAmount } from './splitTransactionAmount.js';
import { normalizeCategory } from './categoryUtils.js';
import { addUtcMonthsToParts, parseUtcDateParts } from './dateUtils.js';

const MONTH_SHORT_UPPER = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

/**
 * Returns the { year, month } descriptors for the `count` months immediately preceding (year, month).
 */
export function getPreviousMonthPeriods(year, month, count = 3) {
  const result = [];
  let y = parseInt(year, 10);
  let m = parseInt(month, 10);
  for (let i = 0; i < count; i += 1) {
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    result.push({ year: y, month: m });
  }
  return result;
}

/**
 * Computes a history-aware monthly expense forecast suited for batch expense entry.
 * Detects habitual categories present across previous months (up to 3 months) and estimates
 * remaining pending spend for categories whose current-month total is still below their historical average.
 */
export function computeMonthlyPulse({
  income = 0,
  totalExpense = 0,
  expenses = [],
  historicalMonthsTransactions = [],
  isSplitByTwoEnabled = false,
  selectedMonth,
  selectedYear,
  now = new Date(),
}) {
  const currentNowYear = now.getFullYear();
  const currentNowMonth = now.getMonth() + 1;
  const isClosedPastMonth = selectedYear < currentNowYear || (selectedYear === currentNowYear && selectedMonth < currentNowMonth);
  const isCurrentMonth = selectedMonth === currentNowMonth && selectedYear === currentNowYear;

  let recurringAmount = 0;
  let installmentAmount = 0;
  let activeCount = 0;
  const currentCategoryTotals = {};

  expenses.forEach((tx) => {
    const amt = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
    if (amt > 0) {
      activeCount += 1;
      const norm = normalizeCategory(tx.category);
      currentCategoryTotals[norm.name] = (currentCategoryTotals[norm.name] || 0) + amt;
    }
    if (tx.is_recurring) {
      recurringAmount += amt;
    } else if ((tx.total_installments || 1) > 1) {
      installmentAmount += amt;
    }
  });

  // Analyze up to 3 previous months for habitual category patterns
  const categoryHistory = new Map();
  let activeHistoricalMonthCount = 0;
  let totalHistoricalExpenseSum = 0;

  (Array.isArray(historicalMonthsTransactions) ? historicalMonthsTransactions : []).forEach((monthTxs) => {
    if (!Array.isArray(monthTxs) || monthTxs.length === 0) return;

    const monthCatTotals = new Map();
    let monthTotalExp = 0;

    monthTxs.forEach((tx) => {
      if (tx.type !== 'Expense') return;
      const amt = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
      if (amt <= 0) return;
      monthTotalExp += amt;
      const norm = normalizeCategory(tx.category);
      const prev = monthCatTotals.get(norm.name) || { amount: 0, emoji: norm.emoji };
      prev.amount += amt;
      monthCatTotals.set(norm.name, prev);
    });

    if (monthTotalExp <= 0) return;
    activeHistoricalMonthCount += 1;
    totalHistoricalExpenseSum += monthTotalExp;

    monthCatTotals.forEach((entry, catName) => {
      if (!categoryHistory.has(catName)) {
        categoryHistory.set(catName, { name: catName, emoji: entry.emoji, sum: 0, monthsPresent: 0 });
      }
      const stat = categoryHistory.get(catName);
      stat.sum += entry.amount;
      stat.monthsPresent += 1;
    });
  });

  const historicalMonthlyAvg = activeHistoricalMonthCount > 0
    ? totalHistoricalExpenseSum / activeHistoricalMonthCount
    : 0;

  // A category is habitual if present in >=2 of the active historical months (or in the single available month)
  const minMonthsForHabitual = activeHistoricalMonthCount >= 2 ? 2 : 1;
  const pendingCategories = [];
  let estimatedPendingTotal = 0;

  if (!isClosedPastMonth && activeHistoricalMonthCount > 0) {
    categoryHistory.forEach((stat) => {
      if (stat.monthsPresent < minMonthsForHabitual) return;
      const avgAmount = stat.sum / stat.monthsPresent;
      const currentSpent = currentCategoryTotals[stat.name] || 0;
      const missingEstimate = Math.max(0, avgAmount - currentSpent);
      if (missingEstimate >= 1) {
        estimatedPendingTotal += missingEstimate;
        pendingCategories.push({
          name: stat.name,
          emoji: stat.emoji,
          avgAmount,
          currentSpent,
          missingEstimate,
        });
      }
    });
    pendingCategories.sort((a, b) => b.missingEstimate - a.missingEstimate);
  }

  const forecast = isClosedPastMonth ? totalExpense : totalExpense + estimatedPendingTotal;
  const netBalance = income - totalExpense;
  const savingsRatePct = income > 0 ? ((income - totalExpense) / income) * 100 : null;
  const consumedIncomePct = income > 0 ? (totalExpense / income) * 100 : totalExpense > 0 ? 100 : 0;
  const forecastIncomePct = income > 0 ? (forecast / income) * 100 : forecast > 0 ? 100 : 0;
  const deltaVsAvgPct = historicalMonthlyAvg > 0
    ? ((forecast - historicalMonthlyAvg) / historicalMonthlyAvg) * 100
    : null;

  const rigidityPct = totalExpense > 0 ? ((recurringAmount + installmentAmount) / totalExpense) * 100 : 0;
  const averageTicket = activeCount > 0 ? totalExpense / activeCount : 0;

  let pacingStatus = 'neutral';
  let pacingLabel = 'Sem movimentação';
  if (income > 0 || forecast > 0) {
    if (income <= 0 && forecast > 0) {
      pacingStatus = 'warn';
      pacingLabel = activeHistoricalMonthCount > 0 ? `Base ${activeHistoricalMonthCount}m` : 'Sem receita';
    } else if (forecastIncomePct > 100) {
      pacingStatus = 'over';
      pacingLabel = 'Acima da receita';
    } else if (forecastIncomePct >= 85) {
      pacingStatus = 'warn';
      pacingLabel = 'Atenção ao teto';
    } else if (deltaVsAvgPct !== null && deltaVsAvgPct > 15) {
      pacingStatus = 'hot';
      pacingLabel = 'Acima da média';
    } else {
      pacingStatus = 'good';
      pacingLabel = 'Dentro do previsto';
    }
  }

  return {
    isCurrentMonth,
    isClosedPastMonth,
    forecast,
    registeredExpense: totalExpense,
    estimatedPendingTotal,
    pendingCategories,
    historicalMonthlyAvg,
    activeHistoricalMonthCount,
    deltaVsAvgPct,
    netBalance,
    savingsRatePct,
    consumedIncomePct,
    forecastIncomePct,
    rigidityPct,
    averageTicket,
    activeCount,
    pacingStatus,
    pacingLabel,
  };
}

/**
 * Splits total net worth into free available liquidity vs. funds earmarked in Savings Goals (Caixinhas).
 */
export function computeNetWorthBreakdown(netWorth = 0, savingsGoalsTotal = 0) {
  const safeSaved = Math.max(0, Number(savingsGoalsTotal) || 0);
  const freeBalance = netWorth - safeSaved;
  const positivePool = Math.max(netWorth, safeSaved, 1);
  const goalsPct = netWorth > 0 ? Math.min(100, Math.round((safeSaved / positivePool) * 100)) : safeSaved > 0 ? 100 : 0;
  const freePct = Math.max(0, 100 - goalsPct);

  return {
    netWorth,
    savedInGoals: safeSaved,
    freeBalance,
    goalsPct,
    freePct,
  };
}

/**
 * Builds stacked future expense projections (Recurring Fixed + Active Installments)
 * and identifies the next major "bill relief" milestone when installments finish.
 */
export function computeFutureProjection({
  expenses = [],
  isSplitByTwoEnabled = false,
  selectedMonth,
  selectedYear,
}) {
  const futureMonthsMap = {};
  const endingByMonthKey = {};

  expenses
    .filter((tx) => (tx.total_installments || 1) > 1 && (tx.installment_number || 1) < tx.total_installments)
    .forEach((tx) => {
      const remaining = tx.total_installments - tx.installment_number;
      const effectiveAmt = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
      if (effectiveAmt <= 0) return;

      const baseParts = parseUtcDateParts(tx.date) || {
        year: selectedYear || new Date().getUTCFullYear(),
        month: selectedMonth || (new Date().getUTCMonth() + 1),
        day: 1,
      };

      for (let offset = 1; offset <= remaining; offset += 1) {
        const target = addUtcMonthsToParts(baseParts, offset);
        const monthZeroIdx = target.month - 1;
        const key = `${target.year}-${String(monthZeroIdx).padStart(2, '0')}`;

        if (!futureMonthsMap[key]) {
          futureMonthsMap[key] = {
            key,
            year: target.year,
            month: monthZeroIdx,
            label: `${MONTH_SHORT_UPPER[monthZeroIdx]}/${target.year}`,
            installmentsTotal: 0,
            recurringTotal: 0,
            installmentCount: 0,
            total: 0,
          };
        }
        futureMonthsMap[key].installmentsTotal += effectiveAmt;
        futureMonthsMap[key].installmentCount += 1;

        if (offset === remaining) {
          if (!endingByMonthKey[key]) {
            endingByMonthKey[key] = {
              lastChargeLabel: `${MONTH_SHORT_UPPER[monthZeroIdx]}/${target.year}`,
              reliefStartParts: addUtcMonthsToParts(target, 1),
              freedAmount: 0,
              items: [],
            };
          }
          endingByMonthKey[key].freedAmount += effectiveAmt;
          endingByMonthKey[key].items.push(tx.description || 'Parcela');
        }
      }
    });

  const recurringTotal = expenses
    .filter((tx) => tx.is_recurring)
    .reduce((sum, tx) => sum + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled), 0);

  if (Object.keys(futureMonthsMap).length === 0 && recurringTotal > 0) {
    const anchorParts = {
      year: selectedYear || new Date().getUTCFullYear(),
      month: selectedMonth || (new Date().getUTCMonth() + 1),
      day: 1,
    };
    for (let offset = 1; offset <= 6; offset += 1) {
      const target = addUtcMonthsToParts(anchorParts, offset);
      const monthZeroIdx = target.month - 1;
      const key = `${target.year}-${String(monthZeroIdx).padStart(2, '0')}`;
      futureMonthsMap[key] = {
        key,
        year: target.year,
        month: monthZeroIdx,
        label: `${MONTH_SHORT_UPPER[monthZeroIdx]}/${target.year}`,
        installmentsTotal: 0,
        recurringTotal: 0,
        installmentCount: 0,
        total: 0,
      };
    }
  }

  const months = Object.values(futureMonthsMap).sort((a, b) =>
    a.year === b.year ? a.month - b.month : a.year - b.year
  );

  months.forEach((entry) => {
    entry.recurringTotal = recurringTotal;
    entry.total = entry.installmentsTotal + recurringTotal;
  });

  const endingMilestones = Object.entries(endingByMonthKey)
    .sort(([keyA], [keyB]) => keyA.localeCompare(keyB))
    .map(([, milestone]) => ({
      ...milestone,
      reliefMonthLabel: `${MONTH_SHORT_UPPER[milestone.reliefStartParts.month - 1]}/${milestone.reliefStartParts.year}`,
    }));

  const nextRelief = endingMilestones.length > 0 ? endingMilestones[0] : null;

  return {
    months,
    recurringTotal,
    nextRelief,
  };
}

/**
 * Computes credit-card-only breakdown (comparing credit cards against each other).
 */
export function computePaymentBreakdown(expenses = [], totalExpense = 0, isSplitByTwoEnabled = false) {
  const cardsMap = new Map();
  let creditTotal = 0;

  expenses.forEach((tx) => {
    if (!tx.credit_card_name) return;
    const amt = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
    if (amt <= 0) return;

    const cardName = tx.credit_card_name.trim();
    creditTotal += amt;
    if (!cardsMap.has(cardName)) {
      cardsMap.set(cardName, {
        name: cardName,
        amount: 0,
        count: 0,
        installmentAmount: 0,
        spotAmount: 0,
      });
    }
    const entry = cardsMap.get(cardName);
    entry.amount += amt;
    entry.count += 1;
    if ((tx.total_installments || 1) > 1) {
      entry.installmentAmount += amt;
    } else {
      entry.spotAmount += amt;
    }
  });

  const cards = Array.from(cardsMap.values())
    .sort((a, b) => b.amount - a.amount)
    .map((card) => ({
      ...card,
      percentOfTotal: totalExpense > 0 ? Math.round((card.amount / totalExpense) * 100) : 0,
      percentOfCredit: creditTotal > 0 ? Math.round((card.amount / creditTotal) * 100) : 0,
      installmentSharePct: card.amount > 0 ? Math.round((card.installmentAmount / card.amount) * 100) : 0,
    }));

  return {
    creditTotal,
    cards,
  };
}

/**
 * Computes category MoM variations ranked by material impact so large R$ shifts surface prominently.
 */
export function computeMaterialCategoryVariations(currentExpenses = [], prevExpenses = [], isSplitByTwoEnabled = false) {
  const currentCatTotals = {};
  currentExpenses.forEach((tx) => {
    const cat = normalizeCategory(tx.category).full;
    currentCatTotals[cat] = (currentCatTotals[cat] || 0) + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
  });

  const prevCatTotals = {};
  prevExpenses.forEach((tx) => {
    const cat = normalizeCategory(tx.category).full;
    prevCatTotals[cat] = (prevCatTotals[cat] || 0) + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
  });

  const allCategories = Array.from(new Set([...Object.keys(currentCatTotals), ...Object.keys(prevCatTotals)]));
  const variations = [];

  allCategories.forEach((cat) => {
    const curr = currentCatTotals[cat] || 0;
    const prev = prevCatTotals[cat] || 0;
    const absDelta = curr - prev;

    if (prev === 0 && curr > 0) {
      variations.push({
        category: cat,
        curr,
        prev,
        absDelta,
        pctChange: 100,
        label: 'nova',
        type: 'increased',
      });
    } else if (prev > 0 && curr === 0) {
      variations.push({
        category: cat,
        curr,
        prev,
        absDelta,
        pctChange: -100,
        label: '-100%',
        type: 'decreased',
      });
    } else if (prev > 0 && curr > 0) {
      const pct = ((curr - prev) / prev) * 100;
      variations.push({
        category: cat,
        curr,
        prev,
        absDelta,
        pctChange: pct,
        label: `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`,
        type: pct > 0.5 ? 'increased' : pct < -0.5 ? 'decreased' : 'equal',
      });
    }
  });

  variations.sort((a, b) => {
    const materialDiff = Math.abs(b.absDelta) - Math.abs(a.absDelta);
    if (Math.abs(materialDiff) > 15) return materialDiff;
    return Math.abs(b.pctChange) - Math.abs(a.pctChange);
  });

  return variations;
}
