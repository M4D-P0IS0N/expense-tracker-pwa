import { getEffectiveTransactionAmount } from './splitTransactionAmount.js';
import { normalizeCategory } from './categoryUtils.js';
import { addUtcMonthsToParts, parseUtcDateParts } from './dateUtils.js';

const MONTH_SHORT_UPPER = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

/**
 * Computes executive pulse metrics: burn-rate thermometer, projected close, safe daily allowance,
 * savings rate, average ticket, and budget rigidity.
 */
export function computeMonthlyPulse({
  income = 0,
  totalExpense = 0,
  expenses = [],
  isSplitByTwoEnabled = false,
  selectedMonth,
  selectedYear,
  now = new Date(),
}) {
  const daysInMonth = new Date(Date.UTC(selectedYear, selectedMonth, 0)).getUTCDate();
  const isCurrentMonth = selectedMonth === now.getMonth() + 1 && selectedYear === now.getFullYear();
  const currentDay = isCurrentMonth ? Math.min(daysInMonth, Math.max(1, now.getDate())) : daysInMonth;
  const remainingDays = isCurrentMonth ? Math.max(0, daysInMonth - currentDay) : 0;
  const monthProgressPct = daysInMonth > 0 ? Math.round((currentDay / daysInMonth) * 100) : 100;

  const dailyAverage = currentDay > 0 ? totalExpense / currentDay : 0;
  const forecast = isCurrentMonth ? dailyAverage * daysInMonth : totalExpense;
  const netBalance = income - totalExpense;
  const savingsRatePct = income > 0 ? ((income - totalExpense) / income) * 100 : null;
  const consumedIncomePct = income > 0 ? (totalExpense / income) * 100 : totalExpense > 0 ? 100 : 0;

  const safeDailyAllowance = isCurrentMonth && remainingDays > 0 && income > totalExpense
    ? (income - totalExpense) / remainingDays
    : isCurrentMonth && remainingDays > 0 && income > 0
      ? 0
      : null;

  let recurringAmount = 0;
  let installmentAmount = 0;
  let activeCount = 0;

  expenses.forEach((tx) => {
    const amt = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
    if (amt > 0) activeCount += 1;
    if (tx.is_recurring) {
      recurringAmount += amt;
    } else if ((tx.total_installments || 1) > 1) {
      installmentAmount += amt;
    }
  });

  const rigidityPct = totalExpense > 0 ? ((recurringAmount + installmentAmount) / totalExpense) * 100 : 0;
  const averageTicket = activeCount > 0 ? totalExpense / activeCount : 0;

  let pacingStatus = 'neutral';
  let pacingLabel = 'Sem movimentação';
  if (income > 0 || totalExpense > 0) {
    if (income <= 0 && totalExpense > 0) {
      pacingStatus = 'warn';
      pacingLabel = 'Sem receita lançada';
    } else if (consumedIncomePct > 100) {
      pacingStatus = 'over';
      pacingLabel = 'Acima da receita';
    } else if (isCurrentMonth && consumedIncomePct > monthProgressPct + 12) {
      pacingStatus = 'hot';
      pacingLabel = 'Ritmo acelerado';
    } else if (consumedIncomePct <= 75) {
      pacingStatus = 'good';
      pacingLabel = 'Ritmo controlado';
    } else {
      pacingStatus = 'warn';
      pacingLabel = 'Atenção ao teto';
    }
  }

  return {
    daysInMonth,
    isCurrentMonth,
    currentDay,
    remainingDays,
    monthProgressPct,
    dailyAverage,
    forecast,
    netBalance,
    savingsRatePct,
    consumedIncomePct,
    safeDailyAllowance,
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
 * Computes credit card vs. direct (Pix/Debit/Cash) breakdown and per-card spot vs. installment split.
 */
export function computePaymentBreakdown(expenses = [], totalExpense = 0, isSplitByTwoEnabled = false) {
  const cardsMap = new Map();
  let creditTotal = 0;
  let directTotal = 0;

  expenses.forEach((tx) => {
    const amt = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
    if (amt <= 0) return;

    if (tx.credit_card_name) {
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
    } else {
      directTotal += amt;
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

  const creditSharePct = totalExpense > 0 ? Math.round((creditTotal / totalExpense) * 100) : 0;
  const directSharePct = totalExpense > 0 ? Math.max(0, 100 - creditSharePct) : 0;

  return {
    creditTotal,
    directTotal,
    creditSharePct,
    directSharePct,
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

  // Sort by material R$ change first (ignoring tiny R$ noise), tie-breaking by % change
  variations.sort((a, b) => {
    const materialDiff = Math.abs(b.absDelta) - Math.abs(a.absDelta);
    if (Math.abs(materialDiff) > 15) return materialDiff;
    return Math.abs(b.pctChange) - Math.abs(a.pctChange);
  });

  return variations;
}
