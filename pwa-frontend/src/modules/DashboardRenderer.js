import { escapeHtml } from '../utils/escapeHtml.js';
import { getEffectiveTransactionAmount } from '../utils/splitTransactionAmount.js';
import {
  buildCategoryBreakdownData,
  buildSubcategoryRankingData,
  normalizeCategory,
  normalizeSubcategory,
} from '../utils/categoryUtils.js';
import {
  addUtcMonthsToParts,
  formatAbsoluteCurrencyBRL,
  formatDateBR,
  parseUtcDateParts,
} from '../utils/dateUtils.js';

let currentCategoryViewMode = 'categories';
const expandedCategories = new Set();

function formatAbsoluteCurrency(value) {
  return formatAbsoluteCurrencyBRL(value);
}

function formatTooltipDate(dateString) {
  return formatDateBR(dateString, '--/--/----');
}

function buildCategoryTooltipMarkup(categoryTransactions, isSplitByTwoEnabled) {
  return categoryTransactions
    .map((transaction) => {
      const descriptionLabel = transaction.description?.trim() || 'Sem descrição';
      const installmentLabel = transaction.total_installments > 1
        ? ` <span class="text-[9px] font-bold text-amber-300">#${escapeHtml(transaction.installment_number)}/${escapeHtml(transaction.total_installments)}</span>`
        : '';
      const subcategoryName = normalizeSubcategory(transaction.subcategory);
      const subcategoryBadge = subcategoryName
        ? ` <span class="text-slate-500">•</span> <span class="tooltip-subcategory-tag text-primary font-medium">${escapeHtml(subcategoryName)}</span>`
        : '';

      return `
        <div class="flex items-start justify-between gap-3 border-b border-slate-700/70 pb-2 last:border-b-0 last:pb-0">
          <div class="min-w-0">
            <p class="truncate text-[11px] font-semibold text-white">${escapeHtml(descriptionLabel)}${installmentLabel}</p>
            <p class="text-[10px] text-slate-400">${formatTooltipDate(transaction.date)}${subcategoryBadge}</p>
          </div>
          <p class="shrink-0 text-[11px] font-bold text-accent-red">${formatAbsoluteCurrency(getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled))}</p>
        </div>
      `;
    })
    .join('');
}

function renderSubcategoryRankingView({ dashCategories, expenses, isSplitByTwoEnabled }) {
  const { totalExpense, items, unassignedAmount, unassignedCount } = buildSubcategoryRankingData(
    expenses,
    isSplitByTwoEnabled
  );

  dashCategories.innerHTML = '';

  if (totalExpense <= 0) {
    dashCategories.innerHTML = '<div class="text-center text-slate-500 text-xs py-4">Nenhuma despesa no período.</div>';
    return;
  }

  if (items.length === 0) {
    dashCategories.innerHTML = `
      <div class="text-center text-slate-400 text-xs py-4 px-2 space-y-1">
        <p class="font-semibold text-slate-300">Nenhuma subcategoria registrada neste mês.</p>
        <p class="text-[11px] text-slate-500">Adicione subcategorias ao cadastrar ou editar uma transação para ver o ranking detalhado aqui.</p>
      </div>
    `;
    return;
  }

  const fragmentHtml = items
    .map((item, itemIndex) => {
      const tooltipMarkup = buildCategoryTooltipMarkup(item.transactions, isSplitByTwoEnabled);
      const accessibilityLabel = escapeHtml(
        `Ver detalhes da subcategoria ${item.subcategoryName} em ${item.categoryName}`
      );
      const shouldRenderTooltipAbove = itemIndex >= Math.max(items.length - 2, 1);
      const tooltipPositionClass = shouldRenderTooltipAbove
        ? 'bottom-full mb-2 origin-bottom'
        : 'top-full mt-2 origin-top';

      return `
        <div class="mb-3">
          <div class="flex items-center justify-between gap-2 mb-1">
            <span class="text-xs font-bold text-slate-300 flex items-center gap-1 min-w-0 truncate">
              <span>${escapeHtml(item.categoryEmoji)}</span>
              <span class="text-slate-400 font-medium truncate">${escapeHtml(item.categoryName)}</span>
              <span class="text-slate-500">›</span>
              <span class="text-white truncate">${escapeHtml(item.subcategoryName)}</span>
            </span>
            <span class="text-xs font-bold text-white shrink-0">
              R$ ${item.amount.toFixed(2)}
              <span class="text-slate-500 font-normal">(${item.percentOfTotal}%)</span>
            </span>
          </div>
          <div class="group relative">
            <button type="button" tabindex="0" aria-label="${accessibilityLabel}" class="dashboard-bar-trigger relative z-10 block w-full cursor-help rounded-full border-0 bg-transparent p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
              <div class="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                <div class="h-full bg-indigo-400 subcategory-ranking-bar rounded-full transition-all duration-700" style="width: ${Math.max(item.percentOfTotal, 2)}%"></div>
              </div>
            </button>
            <div class="invisible pointer-events-none absolute left-0 ${tooltipPositionClass} z-30 w-[min(22rem,calc(100vw-3rem))] max-w-sm rounded-2xl border border-slate-700 bg-slate-900/95 p-3 opacity-0 shadow-2xl transition-all duration-150 group-hover:visible group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 group-focus-within:visible group-focus-within:pointer-events-auto group-focus-within:scale-100 group-focus-within:opacity-100 scale-95">
              <div class="mb-2 flex items-center justify-between gap-3">
                <p class="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Composição da subcategoria</p>
                <p class="text-[11px] font-bold text-white">${formatAbsoluteCurrency(item.amount)}</p>
              </div>
              <div class="mb-2 flex items-center justify-between gap-3">
                <p class="truncate text-xs font-semibold text-slate-200">${escapeHtml(item.categoryEmoji)} ${escapeHtml(item.categoryName)} › ${escapeHtml(item.subcategoryName)}</p>
                <p class="text-[10px] text-slate-400">${item.percentOfCategory}% da cat. • ${item.transactions.length} item(ns)</p>
              </div>
              <div class="max-h-52 space-y-2 overflow-y-auto pr-1">
                ${tooltipMarkup}
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const unassignedPercent = totalExpense > 0 ? Math.round((unassignedAmount / totalExpense) * 100) : 0;
  const unassignedFooterHtml = unassignedCount > 0
    ? `
      <div class="dash-unassigned-note mt-1 pt-2 border-t border-slate-700/60 flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>Sem subcategoria (${unassignedCount} ${unassignedCount === 1 ? 'item' : 'itens'})</span>
        <span class="font-semibold text-slate-300">${formatAbsoluteCurrency(unassignedAmount)} (${unassignedPercent}%)</span>
      </div>
    `
    : '';

  dashCategories.innerHTML = fragmentHtml + unassignedFooterHtml;
}

function renderCategoryBreakdown({ dashCategories, expenses, totalExpense, isSplitByTwoEnabled, budgetService }) {
  if (currentCategoryViewMode === 'subcategories') {
    renderSubcategoryRankingView({ dashCategories, expenses, isSplitByTwoEnabled });
    return;
  }

  const { categories } = buildCategoryBreakdownData(expenses, isSplitByTwoEnabled);
  dashCategories.innerHTML = '';

  if (categories.length === 0) {
    dashCategories.innerHTML = '<div class="text-center text-slate-500 text-xs py-4">Nenhuma despesa no período.</div>';
    return;
  }

  categories.forEach((category, categoryIndex) => {
    const {
      name: normalizedCategoryName,
      emoji: iconLabel,
      amount,
      percentOfTotal: progressPercent,
      transactions: categoryTransactions,
      hasSubcategories,
      subcategories,
    } = category;

    const configuredBudget = budgetService.getBudget(normalizedCategoryName);
    let budgetWarning = '';
    let barColor = 'bg-primary';

    if (configuredBudget > 0) {
      const budgetPercent = amount / configuredBudget;
      if (budgetPercent >= 1.0) {
        budgetWarning = '<span class="text-[10px] text-accent-red border border-accent-red/30 px-1 rounded-sm ml-2 font-bold uppercase hidden sm:inline-block">🚨 Estourou!</span>';
        barColor = 'bg-accent-red drop-shadow-[0_0_5px_rgba(250,101,56,0.6)]';
      } else if (budgetPercent >= 0.8) {
        budgetWarning = `<span class="text-[10px] text-yellow-400 border border-yellow-400/30 px-1 rounded-sm ml-2 font-bold uppercase hidden sm:inline-block">⚠️ ${Math.round(budgetPercent * 100)}%</span>`;
        barColor = 'bg-yellow-500';
      }
    }

    const categoryTooltipMarkup = buildCategoryTooltipMarkup(categoryTransactions, isSplitByTwoEnabled);
    const accessibilityLabel = escapeHtml(`Ver detalhes da categoria ${normalizedCategoryName}`);
    const shouldRenderTooltipAbove = categoryIndex >= Math.max(categories.length - 2, 1);
    const tooltipPositionClass = shouldRenderTooltipAbove
      ? 'bottom-full mb-2 origin-bottom'
      : 'top-full mt-2 origin-top';

    const namedSubCount = subcategories.filter((s) => !s.isUncategorized).length;
    const isExpanded = hasSubcategories && expandedCategories.has(normalizedCategoryName);

    const expandTriggerMarkup = hasSubcategories
      ? `
        <button type="button"
          class="dash-subcat-toggle inline-flex items-center gap-0.5 ml-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/80 transition"
          data-category-toggle="${escapeHtml(normalizedCategoryName)}"
          aria-expanded="${isExpanded ? 'true' : 'false'}"
          title="Ver subcategorias de ${escapeHtml(normalizedCategoryName)}">
          <span>${namedSubCount} sub</span>
          <span class="dash-subcat-chevron material-symbols-outlined text-[13px] transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}">expand_more</span>
        </button>
      `
      : '';

    const subcategoriesPanelMarkup = hasSubcategories
      ? `
        <div class="dash-subcat-panel ${isExpanded ? '' : 'hidden'} mt-2 ml-2 pl-3 border-l-2 border-primary/40 space-y-2" data-category-panel="${escapeHtml(normalizedCategoryName)}">
          ${subcategories
            .map((sub) => {
              const subBarColor = sub.isUncategorized ? 'bg-slate-500/70' : 'bg-indigo-400';
              const subTextClass = sub.isUncategorized ? 'text-slate-400 italic' : 'text-slate-200 font-medium';
              return `
                <div class="dash-subcat-row">
                  <div class="flex items-center justify-between gap-2 text-[11px] mb-0.5">
                    <span class="${subTextClass} truncate">
                      ${escapeHtml(sub.name)}
                      <span class="text-[10px] text-slate-500 not-italic font-normal ml-1">(${sub.transactions.length}x)</span>
                    </span>
                    <span class="text-slate-200 font-semibold shrink-0">
                      R$ ${sub.amount.toFixed(2)}
                      <span class="text-slate-500 font-normal">(${sub.percentOfCategory}%)</span>
                    </span>
                  </div>
                  <div class="dash-subcat-track h-1.5 w-full bg-slate-800/80 rounded-full overflow-hidden">
                    <div class="dash-subcat-bar h-full ${subBarColor} rounded-full transition-all duration-500" style="width: ${Math.max(sub.percentOfCategory, 2)}%"></div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
      : '';

    const wrapper = document.createElement('div');
    wrapper.className = 'dash-category-item mb-3';
    wrapper.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1">
        <div class="text-xs font-bold text-slate-300 flex items-center flex-wrap gap-y-0.5 min-w-0">
          <span class="truncate">${escapeHtml(iconLabel)} ${escapeHtml(normalizedCategoryName)}</span>
          ${budgetWarning}
          ${expandTriggerMarkup}
        </div>
        <span class="text-xs font-bold text-white shrink-0">R$ ${amount.toFixed(2)} <span class="text-slate-500 font-normal">(${progressPercent}%)</span></span>
      </div>
      <div class="group relative">
        <button type="button" tabindex="0" aria-label="${accessibilityLabel}" class="dashboard-bar-trigger relative z-10 block w-full cursor-help rounded-full border-0 bg-transparent p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
          <div class="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
            <div class="h-full ${barColor} rounded-full transition-all duration-1000" style="width: ${progressPercent}%"></div>
          </div>
        </button>
        <div class="invisible pointer-events-none absolute left-0 ${tooltipPositionClass} z-30 w-[min(22rem,calc(100vw-3rem))] max-w-sm rounded-2xl border border-slate-700 bg-slate-900/95 p-3 opacity-0 shadow-2xl transition-all duration-150 group-hover:visible group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 group-focus-within:visible group-focus-within:pointer-events-auto group-focus-within:scale-100 group-focus-within:opacity-100 scale-95">
          <div class="mb-2 flex items-center justify-between gap-3">
            <p class="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Composição da categoria</p>
            <p class="text-[11px] font-bold text-white">${formatAbsoluteCurrency(amount)}</p>
          </div>
          <div class="mb-2 flex items-center justify-between gap-3">
            <p class="truncate text-xs font-semibold text-slate-200">${escapeHtml(iconLabel)} ${escapeHtml(normalizedCategoryName)}</p>
            <p class="text-[10px] text-slate-400">${categoryTransactions.length} item(ns)</p>
          </div>
          <div class="max-h-52 space-y-2 overflow-y-auto pr-1">
            ${categoryTooltipMarkup}
          </div>
        </div>
      </div>
      ${subcategoriesPanelMarkup}
    `;

    dashCategories.appendChild(wrapper);
  });

  // Bind accordion toggle buttons
  dashCategories.querySelectorAll('.dash-subcat-toggle').forEach((toggleBtn) => {
    toggleBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      if (document.activeElement && document.activeElement.classList?.contains('dashboard-bar-trigger')) {
        document.activeElement.blur();
      }
      const catName = toggleBtn.getAttribute('data-category-toggle');
      const itemContainer = toggleBtn.closest('.dash-category-item');
      const panel = itemContainer ? itemContainer.querySelector('.dash-subcat-panel') : null;
      const chevron = toggleBtn.querySelector('.dash-subcat-chevron');
      if (!panel) return;

      const willExpand = panel.classList.contains('hidden');
      panel.classList.toggle('hidden', !willExpand);
      toggleBtn.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
      if (chevron) chevron.classList.toggle('rotate-180', willExpand);

      if (willExpand) {
        expandedCategories.add(catName);
      } else {
        expandedCategories.delete(catName);
      }
    });
  });
}

function syncCategoryViewToggleUI(toggleContainer, onModeChange) {
  if (!toggleContainer) return;

  const buttons = toggleContainer.querySelectorAll('.dash-cat-view-btn');
  const updateButtons = () => {
    buttons.forEach((btn) => {
      const mode = btn.getAttribute('data-cat-view');
      const isActive = mode === currentCategoryViewMode;
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.classList.toggle('is-active', isActive);
      btn.classList.toggle('bg-primary/30', isActive);
      btn.classList.toggle('text-white', isActive);
      btn.classList.toggle('text-slate-400', !isActive);
    });
  };

  if (!toggleContainer.dataset.bound) {
    toggleContainer.dataset.bound = 'true';
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-cat-view');
        if (!nextMode || nextMode === currentCategoryViewMode) return;
        currentCategoryViewMode = nextMode;
        updateButtons();
        if (typeof toggleContainer._onModeChange === 'function') {
          toggleContainer._onModeChange();
        }
      });
    });
  }

  toggleContainer._onModeChange = onModeChange;
  updateButtons();
}

function renderCreditCardBreakdown({ dashCreditCards, expenses, totalExpense, isSplitByTwoEnabled }) {
  const cardTotals = {};
  expenses.forEach((transaction) => {
    if (transaction.credit_card_name) {
      cardTotals[transaction.credit_card_name] = (cardTotals[transaction.credit_card_name] || 0) + getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled);
    }
  });

  const sortedCards = Object.entries(cardTotals).sort((cardA, cardB) => cardB[1] - cardA[1]);
  dashCreditCards.innerHTML = '';

  if (sortedCards.length === 0) {
    dashCreditCards.innerHTML = '<div class="text-center text-slate-500 text-xs py-4">Nenhuma despesa no crédito.</div>';
    return;
  }

  sortedCards.forEach(([cardName, amount]) => {
    const progressPercent = totalExpense > 0 ? Math.round((amount / totalExpense) * 100) : 0;
    dashCreditCards.innerHTML += `
      <div class="flex items-center justify-between mb-1">
        <span class="text-xs font-bold text-slate-300 flex items-center"><span class="material-symbols-outlined text-[14px] text-slate-400 mr-1">credit_card</span> ${escapeHtml(cardName)}</span>
        <span class="text-xs font-bold text-white">R$ ${amount.toFixed(2)} <span class="text-slate-500 font-normal">(${progressPercent}%)</span></span>
      </div>
      <div class="h-2 w-full bg-slate-800 rounded-full overflow-hidden mb-3">
        <div class="h-full bg-orange-500 rounded-full transition-all duration-1000" style="width: ${progressPercent}%"></div>
      </div>
    `;
  });
}

function renderFutureExpenses({ dashFutureExpenses, expenses, totalExpense, isSplitByTwoEnabled, selectedMonth, selectedYear }) {
  const monthNames = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  const futureMonthsMap = {};

  expenses
    .filter((transaction) => transaction.total_installments > 1 && transaction.installment_number < transaction.total_installments)
    .forEach((transaction) => {
      const remainingInstallments = transaction.total_installments - transaction.installment_number;
      const baseParts = parseUtcDateParts(transaction.date) || {
        year: selectedYear || new Date().getUTCFullYear(),
        month: selectedMonth || (new Date().getUTCMonth() + 1),
        day: 1,
      };

      for (let index = 1; index <= remainingInstallments; index += 1) {
        const target = addUtcMonthsToParts(baseParts, index);
        const normalizedMonth = target.month - 1;
        const lookupKey = `${target.year}-${String(normalizedMonth).padStart(2, '0')}`;

        if (!futureMonthsMap[lookupKey]) {
          futureMonthsMap[lookupKey] = { year: target.year, month: normalizedMonth, total: 0 };
        }
        futureMonthsMap[lookupKey].total += getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled);
      }
    });

  const recurringTotal = expenses
    .filter((transaction) => transaction.is_recurring)
    .reduce((sum, transaction) => sum + getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled), 0);

  // If there are recurring fixed expenses even without active installments, project the next 6 months
  if (Object.keys(futureMonthsMap).length === 0 && recurringTotal > 0) {
    const anchorParts = {
      year: selectedYear || new Date().getUTCFullYear(),
      month: selectedMonth || (new Date().getUTCMonth() + 1),
      day: 1,
    };
    for (let index = 1; index <= 6; index += 1) {
      const target = addUtcMonthsToParts(anchorParts, index);
      const normalizedMonth = target.month - 1;
      const lookupKey = `${target.year}-${String(normalizedMonth).padStart(2, '0')}`;
      futureMonthsMap[lookupKey] = { year: target.year, month: normalizedMonth, total: 0 };
    }
  }

  const sortedFutureMonths = Object.values(futureMonthsMap).sort((monthA, monthB) => (
    monthA.year === monthB.year ? monthA.month - monthB.month : monthA.year - monthB.year
  ));
  sortedFutureMonths.forEach((monthEntry) => {
    monthEntry.total += recurringTotal;
  });

  dashFutureExpenses.innerHTML = '';
  if (sortedFutureMonths.length === 0) {
    dashFutureExpenses.innerHTML = '<div class="text-center text-slate-500 text-xs py-4">Nenhuma parcela ou recorrência ativa encontrada.</div>';
    return;
  }

  const highestFutureExpense = Math.max(...sortedFutureMonths.map((monthEntry) => monthEntry.total));
  sortedFutureMonths.forEach((monthEntry) => {
    const progressPercent = highestFutureExpense > 0 ? Math.round((monthEntry.total / highestFutureExpense) * 100) : 0;
    const label = `${monthNames[monthEntry.month]}/${monthEntry.year}`;
    const formattedValue = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(monthEntry.total);

    let barColor = 'bg-blue-500';
    if (monthEntry.total >= totalExpense * 0.8) barColor = 'bg-accent-red';
    else if (monthEntry.total >= totalExpense * 0.5) barColor = 'bg-yellow-500';
    else if (monthEntry.total >= totalExpense * 0.3) barColor = 'bg-blue-400';
    else barColor = 'bg-accent-green';

    dashFutureExpenses.innerHTML += `
      <div class="flex items-center gap-3">
        <span class="text-[10px] font-bold text-slate-400 w-16 shrink-0 text-right">${label}</span>
        <div class="flex-1 h-5 bg-slate-800 rounded-full overflow-hidden relative">
          <div class="h-full ${barColor} rounded-full transition-all duration-1000 flex items-center justify-end pr-2" style="width: ${Math.max(progressPercent, 8)}%">
            <span class="text-[9px] font-bold text-white drop-shadow-sm whitespace-nowrap">${formattedValue}</span>
          </div>
        </div>
      </div>
    `;
  });
}

function renderForecastSection({ dashForecast, dashDailyExpense, totalExpense, income, selectedMonth, selectedYear }) {
  const today = new Date();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const currentDay = today.getDate();
  let forecast = totalExpense;

  dashDailyExpense.classList.add('hidden');
  if (selectedMonth === today.getMonth() + 1 && selectedYear === today.getFullYear()) {
    forecast = (totalExpense / currentDay) * daysInMonth;
    const dailyAverage = totalExpense / currentDay;
    if (dailyAverage > 0) {
      dashDailyExpense.textContent = `Gasto diário de ${formatAbsoluteCurrency(dailyAverage)}`;
      dashDailyExpense.classList.remove('hidden');
    }
  }

  dashForecast.textContent = `- ${formatAbsoluteCurrency(forecast)}`;
  if (forecast > income && income > 0) {
    dashForecast.classList.replace('text-white', 'text-accent-red');
  } else {
    dashForecast.classList.replace('text-accent-red', 'text-white');
  }
}

const monthNamesList = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

async function renderInsights({
  dashInsights,
  transactions,
  totalExpense,
  income,
  selectedMonth,
  selectedYear,
  isSplitByTwoEnabled,
  transactionService,
}) {
  if (!dashInsights) return;

  // 1. Visão geral do comportamento financeiro
  let generalInsight = "";
  if (income === 0 && totalExpense === 0) {
    generalInsight = "Nenhuma movimentação neste mês. Que tal registrar ou planejar suas despesas?";
  } else if (income === 0) {
    generalInsight = "Atenção: Você tem despesas registradas, mas nenhuma receita neste mês. Acompanhe de perto as suas reservas financeiras.";
  } else {
    const spentPercent = (totalExpense / income) * 100;
    if (spentPercent < 50) {
      generalInsight = `Excelente! Você gastou apenas ${spentPercent.toFixed(1)}% da sua receita. Uma ótima janela para poupar ou investir.`;
    } else if (spentPercent < 80) {
      generalInsight = `Tudo caminhando. O grau de consumo está em ${spentPercent.toFixed(1)}%. Mantenha esse ritmo seguro até a virada do mês.`;
    } else if (spentPercent <= 100) {
      generalInsight = `⚠️ Risco Amarelo. Você já consumiu ${spentPercent.toFixed(1)}% do orçamento. Trave saídas desnecessárias para não fechar no déficit.`;
    } else {
      generalInsight = `🚨 Cuidado! O volume gasto excedeu sua receita em ${Math.abs(100 - spentPercent).toFixed(1)}%. Repense passivos e despesas não essenciais.`;
    }
  }

  // Buscar transações do mês anterior
  const prevMonth = selectedMonth === 1 ? 12 : selectedMonth - 1;
  const prevYear = selectedMonth === 1 ? selectedYear - 1 : selectedYear;
  const prevMonthName = monthNamesList[prevMonth - 1];

  let prevTransactions = [];
  try {
    if (transactionService && typeof transactionService.getTransactions === "function") {
      prevTransactions = await transactionService.getTransactions(prevYear, prevMonth);
    }
  } catch (err) {
    console.error("Error fetching previous month transactions for insights:", err);
  }

  // 2. Comparativo de Saldo / Sobra do Mês
  const currentNet = income - totalExpense;

  const prevExpenses = prevTransactions.filter((tx) => tx.type === "Expense");
  const prevTotalExpense = prevExpenses.reduce((sum, tx) => sum + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled), 0);
  const prevIncome = prevTransactions
    .filter((tx) => tx.type === "Income")
    .reduce((sum, tx) => sum + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled), 0);
  const prevNet = prevIncome - prevTotalExpense;

  let balanceInsightHtml = "";
  if (!prevTransactions || prevTransactions.length === 0) {
    balanceInsightHtml = `<div class="text-xs text-slate-400">Sem dados registrados em ${prevMonthName} para comparação de saldo.</div>`;
  } else {
    const diffNet = currentNet - prevNet;
    const absDiff = Math.abs(diffNet);
    const formattedDiff = formatAbsoluteCurrency(absDiff);
    const formattedCurrentNet = formatAbsoluteCurrency(Math.abs(currentNet));
    const formattedPrevNet = formatAbsoluteCurrency(Math.abs(prevNet));

    let netMessage = "";
    let netIcon = "";
    let badgeClass = "";

    if (currentNet >= 0) {
      netMessage = `Sobrou <strong>${formattedCurrentNet}</strong> neste mês. `;
    } else {
      netMessage = `Você fechou com um déficit de <strong>${formattedCurrentNet}</strong> neste mês. `;
    }

    if (diffNet > 0) {
      netMessage += `Seu resultado é <strong>${formattedDiff} melhor</strong> do que em ${prevMonthName} (quando ${prevNet >= 0 ? "sobrou" : "ficou no déficit de"} ${formattedPrevNet}).`;
      netIcon = "trending_up";
      badgeClass = "bg-emerald-500/10 text-emerald-300 border-emerald-500/30";
    } else if (diffNet < 0) {
      netMessage += `Seu resultado ficou <strong>${formattedDiff} menor</strong> em comparação a ${prevMonthName} (quando ${prevNet >= 0 ? "sobrou" : "ficou no déficit de"} ${formattedPrevNet}).`;
      netIcon = "trending_down";
      badgeClass = "bg-rose-500/10 text-rose-300 border-rose-500/30";
    } else {
      netMessage += `Seu saldo final é idêntico ao de ${prevMonthName}.`;
      netIcon = "horizontal_rule";
      badgeClass = "bg-blue-500/10 text-blue-300 border-blue-500/30";
    }

    balanceInsightHtml = `
      <div class="flex items-start gap-2 p-2.5 rounded-xl border ${badgeClass} text-xs leading-relaxed">
        <span class="material-symbols-outlined shrink-0 text-base mt-0.5">${netIcon}</span>
        <div>${netMessage}</div>
      </div>
    `;
  }

  // 3. Variações percentuais por Categoria (% MoM)
  const currentCatTotals = {};
  transactions
    .filter((tx) => tx.type === "Expense")
    .forEach((tx) => {
      const cat = normalizeCategory(tx.category).full;
      currentCatTotals[cat] = (currentCatTotals[cat] || 0) + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
    });

  const prevCatTotals = {};
  prevExpenses.forEach((tx) => {
    const cat = normalizeCategory(tx.category).full;
    prevCatTotals[cat] = (prevCatTotals[cat] || 0) + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
  });

  const allCategories = Array.from(new Set([...Object.keys(currentCatTotals), ...Object.keys(prevCatTotals)]));

  const categoryVariations = [];
  allCategories.forEach((cat) => {
    const curr = currentCatTotals[cat] || 0;
    const prev = prevCatTotals[cat] || 0;

    if (prev === 0 && curr > 0) {
      categoryVariations.push({
        category: cat,
        curr,
        prev,
        pctChange: 100,
        label: "+100% (nova)",
        type: "increased",
      });
    } else if (prev > 0 && curr === 0) {
      categoryVariations.push({
        category: cat,
        curr,
        prev,
        pctChange: -100,
        label: "-100%",
        type: "decreased",
      });
    } else if (prev > 0 && curr > 0) {
      const pct = ((curr - prev) / prev) * 100;
      categoryVariations.push({
        category: cat,
        curr,
        prev,
        pctChange: pct,
        label: `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`,
        type: pct > 0 ? "increased" : pct < 0 ? "decreased" : "equal",
      });
    }
  });

  categoryVariations.sort((a, b) => Math.abs(b.pctChange) - Math.abs(a.pctChange));

  let categoriesHtml = "";
  if (!prevTransactions || prevTransactions.length === 0) {
    categoriesHtml = "";
  } else if (categoryVariations.length === 0) {
    categoriesHtml = `<div class="text-xs text-slate-400">Nenhuma despesa registrada no período para comparar por categoria.</div>`;
  } else {
    const chipsHtml = categoryVariations
      .slice(0, 6)
      .map((item) => {
        let colorClass = "bg-slate-800 text-slate-300 border-slate-700";
        let arrow = "•";

        if (item.type === "increased") {
          colorClass = "bg-rose-500/10 text-rose-300 border-rose-500/30";
          arrow = "↑";
        } else if (item.type === "decreased") {
          colorClass = "bg-emerald-500/10 text-emerald-300 border-emerald-500/30";
          arrow = "↓";
        }

        return `
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${colorClass}">
            <span>${item.category}</span>
            <span class="font-bold">${arrow} ${item.label}</span>
          </span>
        `;
      })
      .join("");

    categoriesHtml = `
      <div class="space-y-1.5 pt-1">
        <span class="text-[11px] font-bold text-slate-400 block">Variação por Categoria (em relação a ${prevMonthName}):</span>
        <div class="flex flex-wrap gap-1.5">
          ${chipsHtml}
        </div>
      </div>
    `;
  }

  dashInsights.innerHTML = `
    <div class="space-y-3">
      <p class="text-slate-200 text-sm leading-relaxed">${generalInsight}</p>
      ${balanceInsightHtml}
      ${categoriesHtml}
    </div>
  `;
}

export async function renderDashboardSection({
  transactions,
  budgetService,
  transactionService,
  parseBrazilianCurrency,
  markPatrimonioCalibrated,
  patrimonioReminder,
  renderDashboard,
  renderSavingsGoals,
  dashCategories,
  dashCreditCards,
  dashForecast,
  dashInsights,
  dashNetworth,
  dashNetworthTrend,
  filterMonthEl,
  filterYearEl,
  isSplitByTwoEnabled,
  isCancelled,
  getElementById,
  onNetWorthCalculated,
}) {
  const checkCancelled = () => typeof isCancelled === 'function' && isCancelled();
  const selectedMonth = parseInt(filterMonthEl.value, 10);
  const selectedYear = parseInt(filterYearEl.value, 10);

  const expenses = transactions.filter((transaction) => transaction.type === 'Expense');
  const totalExpense = expenses.reduce((sum, transaction) => sum + getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled), 0);
  const income = transactions
    .filter((transaction) => transaction.type === 'Income')
    .reduce((sum, transaction) => sum + getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled), 0);

  const catViewToggle = typeof getElementById === 'function' ? getElementById('dash-cat-view-toggle') : null;
  syncCategoryViewToggleUI(catViewToggle, () => {
    renderCategoryBreakdown({ dashCategories, expenses, totalExpense, isSplitByTwoEnabled, budgetService });
  });
  renderCategoryBreakdown({ dashCategories, expenses, totalExpense, isSplitByTwoEnabled, budgetService });
  renderCreditCardBreakdown({ dashCreditCards, expenses, totalExpense, isSplitByTwoEnabled });
  renderFutureExpenses({
    dashFutureExpenses: getElementById('dash-future-expenses'),
    expenses,
    totalExpense,
    isSplitByTwoEnabled,
    selectedMonth,
    selectedYear,
  });

  renderForecastSection({
    dashForecast,
    dashDailyExpense: getElementById('dash-daily-expense'),
    totalExpense,
    income,
    selectedMonth,
    selectedYear,
  });

  renderSavingsGoals();
  dashNetworth.textContent = 'Calculando...';

  const [, netWorth] = await Promise.all([
    renderInsights({ dashInsights, transactions, totalExpense, income, selectedMonth, selectedYear, isSplitByTwoEnabled, transactionService }),
    transactionService.getNetWorth(selectedYear, selectedMonth, isSplitByTwoEnabled),
  ]);

  if (checkCancelled()) return;

  if (typeof onNetWorthCalculated === 'function') {
    onNetWorthCalculated(netWorth);
  }

  dashNetworth.textContent = `${netWorth >= 0 ? '+' : '-'} ${formatAbsoluteCurrency(netWorth)}`;
  if (netWorth >= 0) {
    dashNetworth.classList.replace('text-accent-red', 'text-white');
    dashNetworthTrend.textContent = '📈 Saldos Positivos';
    dashNetworthTrend.classList.replace('text-accent-red', 'text-accent-green');
  } else {
    dashNetworth.classList.add('text-accent-red');
    dashNetworthTrend.textContent = '📉 Saldos Negativos';
    dashNetworthTrend.classList.replace('text-accent-green', 'text-accent-red');
  }
}
