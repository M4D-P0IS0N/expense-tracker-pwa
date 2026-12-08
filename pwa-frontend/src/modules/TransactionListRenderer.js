import { escapeHtml } from '../utils/escapeHtml.js';
import { getEffectiveTransactionAmount, shouldApplySplitByTwo, shouldIgnoreThirdParty } from '../utils/splitTransactionAmount.js';
import { formatCategoryWithSubcategory } from '../utils/categoryUtils.js';
import {
  formatAbsoluteCurrencyBRL,
  formatCurrencyBRL,
  formatProjectedMonthYearUTC,
  formatShortDayMonthUTC,
  parseUtcDateParts,
} from '../utils/dateUtils.js';

let lastRenderedCardsSignature = '';

function createListDivider(label) {
  const dividerElement = document.createElement('div');
  dividerElement.className = 'text-[10px] text-slate-500 font-bold mt-4 mb-1 uppercase tracking-wider border-b border-slate-700/50 pb-1 px-1';
  dividerElement.textContent = label;
  return dividerElement;
}

function createTransactionCard({
  item,
  categoryTotalsByMonth,
  budgetService,
  openContextMenu,
}) {
  const {
    transaction,
    isIncomeTransaction,
    effectiveAmount,
    isHalved,
    isThirdPartyIgnored,
    formattedCat,
  } = item;

  const transactionSignal = isIncomeTransaction ? '+' : '-';
  const transactionDateLabel = formatShortDayMonthUTC(transaction.date);
  const amountColorClass = isIncomeTransaction
    ? 'text-accent-green'
    : 'text-accent-red drop-shadow-[0_0_8px_rgba(250,101,56,0.8)]';
  const iconBackgroundClass = isIncomeTransaction
    ? 'bg-accent-green/10 border-accent-green/20 text-accent-green'
    : 'bg-red-500/10 border-red-500/20 text-red-400';

  const categoryNameLabel = formattedCat.name;
  const categoryMetaHtml = formattedCat.subcategory
    ? `${escapeHtml(formattedCat.name)} <span class="text-slate-500">›</span> <span class="tx-subcategory-label text-slate-300 font-medium">${escapeHtml(formattedCat.subcategory)}</span>`
    : escapeHtml(formattedCat.name);
  const iconHtml = `<span style="font-size: 24px;">${escapeHtml(formattedCat.emoji)}</span>`;

  let tagsHtml = '';

  if (!isIncomeTransaction) {
    const configuredBudget = budgetService.getBudget(categoryNameLabel);
    if (configuredBudget > 0 && (categoryTotalsByMonth[categoryNameLabel] || 0) >= configuredBudget) {
      tagsHtml += '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/20 mr-1 shadow-glow-red">Orçamento Estourado</span>';
    }
  }

  if (transaction.credit_card_name) {
    tagsHtml += `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-700 text-slate-300 mr-1">${escapeHtml(transaction.credit_card_name)}</span>`;
  }

  if (transaction.total_installments > 1) {
    const remainingInstallments = (Number(transaction.total_installments) || 1) - (Number(transaction.installment_number) || 1);
    const finishDateLabel = formatProjectedMonthYearUTC(transaction.date, Math.max(0, remainingInstallments));
    const basicInstallmentLabel = `Parc. ${transaction.installment_number}/${transaction.total_installments}`;
    const expandedInstallmentLabel = `Fim: ${finishDateLabel}`;

    tagsHtml += `<span title="Finaliza em: ${escapeHtml(finishDateLabel)}" data-installment-toggle data-basic="${escapeHtml(basicInstallmentLabel)}" data-expanded="${escapeHtml(expandedInstallmentLabel)}" class="text-[10px] cursor-help font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/20 hover:bg-purple-500/40 transition active:scale-95 inline-block mr-1">${escapeHtml(basicInstallmentLabel)}</span>`;
  }

  if (!isIncomeTransaction && transaction.is_recurring) {
    tagsHtml += '<span title="Despesa Recorrente" class="text-[12px] cursor-help font-extrabold px-2 py-0 rounded bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 hover:bg-yellow-500/40 transition inline-block shadow-[0_0_8px_rgba(250,204,21,0.5)]">🔄</span>';
  }

  if (!isIncomeTransaction && transaction.is_split_by_2) {
    const splitByTwoTitle = isHalved
      ? 'Valor exibido dividido por 2'
      : 'Despesa marcada como divisível por 2';
    tagsHtml += `<span title="${splitByTwoTitle}" class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/20 inline-block ml-1">½</span>`;
  }

  if (!isIncomeTransaction && transaction.is_third_party) {
    tagsHtml += '<span title="Despesa de Terceiros" class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/20 inline-block ml-1">👤 Terceiros</span>';
  }

  const transactionCard = document.createElement('div');
  transactionCard.className = `glass-card glass-card-hover rounded-xl p-3 flex items-center gap-4 transition-all duration-200 select-none ${isThirdPartyIgnored ? 'opacity-40' : ''}`;
  transactionCard.innerHTML = `
    <div class="h-12 w-12 rounded-xl border flex items-center justify-center shrink-0 ${iconBackgroundClass} ${isThirdPartyIgnored ? 'opacity-50' : ''}">
      ${iconHtml}
    </div>
    <div class="flex-1 min-w-0">
      <div class="flex justify-between items-center gap-3 mb-0.5">
        <h4 class="text-white font-semibold truncate ${isThirdPartyIgnored ? 'line-through text-slate-500' : ''}">${escapeHtml(transaction.description)}</h4>
        <span class="${amountColorClass} font-bold whitespace-nowrap ${isThirdPartyIgnored ? 'line-through text-slate-500' : ''}">${transactionSignal}${formatAbsoluteCurrencyBRL(effectiveAmount)}</span>
      </div>
      <div class="flex justify-between items-center gap-2 mt-1">
        <p class="text-xs text-slate-400 truncate ${isThirdPartyIgnored ? 'line-through text-slate-600' : ''}">${categoryMetaHtml} • ${escapeHtml(transactionDateLabel)}</p>
        <div class="flex items-center justify-end flex-wrap gap-1">${tagsHtml}</div>
      </div>
    </div>
  `;

  transactionCard.tabIndex = 0;
  transactionCard.setAttribute('role', 'button');
  transactionCard.setAttribute('aria-label', `Opções: ${transaction.description}`);
  transactionCard.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openContextMenu(transaction);
    }
  });
  const toggle = transactionCard.querySelector('[data-installment-toggle]');
  toggle?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggle.textContent = toggle.textContent === toggle.dataset.basic ? toggle.dataset.expanded : toggle.dataset.basic;
  });

  let pressTimer;
  const cancelPress = () => clearTimeout(pressTimer);

  transactionCard.addEventListener('touchstart', () => {
    pressTimer = setTimeout(() => {
      if (navigator.vibrate) navigator.vibrate(50);
      openContextMenu(transaction);
    }, 500);
  }, { passive: true });

  transactionCard.addEventListener('touchend', cancelPress);
  transactionCard.addEventListener('touchmove', cancelPress);
  transactionCard.addEventListener('touchcancel', cancelPress);

  transactionCard.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    pressTimer = setTimeout(() => {
      openContextMenu(transaction);
    }, 500);
  });
  transactionCard.addEventListener('mouseup', cancelPress);
  transactionCard.addEventListener('mouseleave', cancelPress);

  transactionCard.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openContextMenu(transaction);
  });

  return transactionCard;
}

export function renderTransactionList({
  appElements,
  transactions,
  currentTab,
  currentCardFilter,
  currentQuickFilter,
  currentSort,
  currentSearchQuery,
  isSplitByTwoEnabled,
  budgetService,
  openContextMenu,
}) {
  let totalIncome = 0;
  let totalExpense = 0;
  const categoryTotalsByMonth = {};
  const uniqueCardsSet = new Set();

  // Single O(N) pre-computation pass: avoids redundant localStorage, Date, and Regex calls in filter/sort/render
  const preparedItems = transactions.map((transaction) => {
    const isIncomeTransaction = transaction.type === 'Income';
    const effectiveAmount = getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled);
    const isHalved = !isIncomeTransaction && shouldApplySplitByTwo(transaction, isSplitByTwoEnabled);
    const isThirdPartyIgnored = !isIncomeTransaction && shouldIgnoreThirdParty(transaction, isSplitByTwoEnabled);
    const formattedCat = formatCategoryWithSubcategory(transaction.category, transaction.subcategory);
    const dateParts = parseUtcDateParts(transaction.date);
    const timestampMs = dateParts ? dateParts.timestampMs : 0;

    if (isIncomeTransaction) {
      totalIncome += effectiveAmount;
    } else {
      totalExpense += effectiveAmount;
      categoryTotalsByMonth[formattedCat.name] = (categoryTotalsByMonth[formattedCat.name] || 0) + effectiveAmount;
    }

    if (transaction.credit_card_name) {
      uniqueCardsSet.add(transaction.credit_card_name);
    }

    return {
      transaction,
      isIncomeTransaction,
      effectiveAmount,
      isHalved,
      isThirdPartyIgnored,
      formattedCat,
      dateParts,
      timestampMs,
    };
  });

  const totalBalance = totalIncome - totalExpense;
  appElements.balanceEl.textContent = formatCurrencyBRL(totalBalance);
  appElements.incomeEl.textContent = formatCurrencyBRL(totalIncome);
  appElements.expenseEl.textContent = formatCurrencyBRL(totalExpense);

  // Only rebuild credit card <select> DOM options if card list actually changed
  const uniqueCards = Array.from(uniqueCardsSet);
  const cardsSignature = uniqueCards.join('\u0000');
  if (appElements.filterCardEl && (cardsSignature !== lastRenderedCardsSignature || appElements.filterCardEl.options.length === 0)) {
    lastRenderedCardsSignature = cardsSignature;
    const previousCardValue = appElements.filterCardEl.value;
    appElements.filterCardEl.innerHTML = '<option value="All">💳 Todos (Cartões)</option>';
    const optionsFrag = document.createDocumentFragment();
    uniqueCards.forEach((cardName) => {
      const optionElement = document.createElement('option');
      optionElement.value = cardName;
      optionElement.textContent = `💳 ${cardName} `;
      optionsFrag.appendChild(optionElement);
    });
    appElements.filterCardEl.appendChild(optionsFrag);
    if (uniqueCards.includes(previousCardValue)) {
      appElements.filterCardEl.value = previousCardValue;
    }
  }

  const now = new Date();
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const todayUtcNoon = Date.UTC(todayYear, todayMonth - 1, todayDay, 12, 0, 0);
  const weekAgoUtcNoon = todayUtcNoon - (7 * 24 * 60 * 60 * 1000);

  const filteredItems = preparedItems.filter((item) => {
    const { transaction, dateParts } = item;
    if (currentTab !== 'All' && transaction.type !== currentTab) return false;
    if (currentCardFilter !== 'All' && transaction.credit_card_name !== currentCardFilter) return false;

    if (currentSort === 'shared') {
      if (transaction.type !== 'Expense' || !transaction.is_split_by_2) return false;
    }

    if (currentQuickFilter) {
      const itemUtcNoon = dateParts
        ? Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day, 12, 0, 0)
        : 0;

      switch (currentQuickFilter) {
        case 'Today':
          if (!dateParts || dateParts.year !== todayYear || dateParts.month !== todayMonth || dateParts.day !== todayDay) {
            return false;
          }
          break;
        case 'Week':
          if (!dateParts || itemUtcNoon < weekAgoUtcNoon || itemUtcNoon > todayUtcNoon) return false;
          break;
        case 'Fixed':
          if (!transaction.is_recurring) return false;
          break;
        case 'Install':
          if (!transaction.total_installments || transaction.total_installments <= 1) return false;
          break;
      }
    }

    return true;
  });

  const compareDescriptions = (itemA, itemB) => {
    const descA = String(itemA.transaction.description || '').trim();
    const descB = String(itemB.transaction.description || '').trim();
    return descA.localeCompare(descB, 'pt-BR', { sensitivity: 'base', numeric: true });
  };

  filteredItems.sort((itemA, itemB) => {
    if (itemA.isThirdPartyIgnored !== itemB.isThirdPartyIgnored) {
      return itemA.isThirdPartyIgnored ? 1 : -1;
    }

    if (currentSort === 'alpha-income-first') {
      if (itemA.isIncomeTransaction !== itemB.isIncomeTransaction) {
        return itemA.isIncomeTransaction ? -1 : 1;
      }
      const alphaDiff = compareDescriptions(itemA, itemB);
      if (alphaDiff !== 0) return alphaDiff;
      return itemB.timestampMs - itemA.timestampMs;
    }

    if (currentSort === 'date-desc' || currentSort === 'shared') return itemB.timestampMs - itemA.timestampMs;
    if (currentSort === 'date-asc') return itemA.timestampMs - itemB.timestampMs;
    if (currentSort === 'value-desc') return itemB.effectiveAmount - itemA.effectiveAmount;
    if (currentSort === 'value-asc') return itemA.effectiveAmount - itemB.effectiveAmount;
    if (currentSort === 'alpha-asc') {
      const alphaDiff = compareDescriptions(itemA, itemB);
      if (alphaDiff !== 0) return alphaDiff;
      return itemB.timestampMs - itemA.timestampMs;
    }
    if (currentSort === 'alpha-desc') {
      const alphaDiff = compareDescriptions(itemB, itemA);
      if (alphaDiff !== 0) return alphaDiff;
      return itemB.timestampMs - itemA.timestampMs;
    }
    return 0;
  });

  if (filteredItems.length === 0) {
    appElements.emptyEl.style.display = 'block';
    appElements.listEl.replaceChildren(appElements.emptyEl);
    return;
  }

  appElements.emptyEl.style.display = 'none';
  const fragment = document.createDocumentFragment();

  const appendCardToFragment = (item) => {
    fragment.appendChild(createTransactionCard({
      item,
      categoryTotalsByMonth,
      budgetService,
      openContextMenu,
    }));
  };

  if (currentSearchQuery.length > 0) {
    const currentMatches = [];
    const futureMatches = [];
    const pastMatches = [];

    filteredItems.forEach((item) => {
      const dp = item.dateParts;
      if (dp && dp.year === todayYear && dp.month === todayMonth) {
        currentMatches.push(item);
      } else if (item.timestampMs > todayUtcNoon) {
        futureMatches.push(item);
      } else {
        pastMatches.push(item);
      }
    });

    if (currentMatches.length > 0) {
      fragment.appendChild(createListDivider('Mês Atual'));
      currentMatches.forEach(appendCardToFragment);
    }
    if (futureMatches.length > 0) {
      fragment.appendChild(createListDivider('Futuras'));
      futureMatches.forEach(appendCardToFragment);
    }
    if (pastMatches.length > 0) {
      fragment.appendChild(createListDivider('Passadas'));
      pastMatches.forEach(appendCardToFragment);
    }
  } else {
    filteredItems.forEach(appendCardToFragment);
  }

  appElements.listEl.replaceChildren(fragment);
}
