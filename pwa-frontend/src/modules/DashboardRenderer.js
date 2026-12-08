import { escapeHtml } from '../utils/escapeHtml.js';
import { getEffectiveTransactionAmount } from '../utils/splitTransactionAmount.js';
import {
  buildCategoryBreakdownData,
  buildSubcategoryRankingData,
  normalizeSubcategory,
} from '../utils/categoryUtils.js';
import {
  formatAbsoluteCurrencyBRL,
  formatCurrencyBRL,
  formatDateBR,
} from '../utils/dateUtils.js';
import {
  computeFutureProjection,
  computeMaterialCategoryVariations,
  computeMonthlyPulse,
  computeNetWorthBreakdown,
  computePaymentBreakdown,
  getPreviousMonthPeriods,
} from '../utils/dashboardAnalytics.js';
import {
  animateBarsInContainer,
  animateCurrencyValue,
  triggerContentSwapTransition,
} from '../ui/dashboardAnimations.js';

let currentCategoryViewMode = 'categories';
const expandedCategories = new Set();

const DONUT_COLORS = [
  '#6366f1', '#a855f7', '#ec4899', '#06b6d4', '#10b981', '#f59e0b',
  '#f97316', '#3b82f6', '#ef4444', '#14b8a6', '#84cc16', '#8b5cf6',
];

const monthNamesList = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function formatAbsoluteCurrency(value) {
  return formatAbsoluteCurrencyBRL(value);
}

function formatTooltipDate(dateString) {
  return formatDateBR(dateString, '--/--/----');
}

/**
 * Generates an exact closed SVG annular sector <path> so pointer hit-testing is pixel-accurate
 * with zero overlap or dasharray hit-box artifacts.
 */
function describeDonutSectorPath(cx, cy, outerR, innerR, startDeg, endDeg) {
  const sweep = endDeg - startDeg;
  if (sweep >= 359.5) {
    // Full 360-degree ring using two 180-degree arcs (outer CW, inner CCW)
    return [
      `M ${cx} ${(cy - outerR).toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${(cy + outerR).toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${(cy - outerR).toFixed(2)} Z`,
      `M ${cx} ${(cy - innerR).toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${(cy + innerR).toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${(cy - innerR).toFixed(2)} Z`,
    ].join(' ');
  }

  const r0 = (startDeg * Math.PI) / 180;
  const r1 = (endDeg * Math.PI) / 180;

  const ox0 = cx + outerR * Math.cos(r0);
  const oy0 = cy + outerR * Math.sin(r0);
  const ox1 = cx + outerR * Math.cos(r1);
  const oy1 = cy + outerR * Math.sin(r1);

  const ix1 = cx + innerR * Math.cos(r1);
  const iy1 = cy + innerR * Math.sin(r1);
  const ix0 = cx + innerR * Math.cos(r0);
  const iy0 = cy + innerR * Math.sin(r0);

  const largeArc = sweep > 180 ? 1 : 0;

  return [
    `M ${ox0.toFixed(2)} ${oy0.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix0.toFixed(2)} ${iy0.toFixed(2)}`,
    'Z',
  ].join(' ');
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
          <p class="dash-tabular shrink-0 text-[11px] font-bold text-accent-red">${formatAbsoluteCurrency(getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled))}</p>
        </div>
      `;
    })
    .join('');
}

function renderCategoriesInteractiveDonut({ visualContainer, categories, totalExpense, dashCategories, categoryColorMap }) {
  if (!visualContainer) return;

  const positiveCategories = categories.filter((c) => c.amount > 0);
  if (totalExpense <= 0 || positiveCategories.length === 0) {
    visualContainer.classList.add('hidden');
    visualContainer.innerHTML = '';
    return;
  }

  visualContainer.classList.remove('hidden');

  const cx = 56;
  const cy = 56;
  const outerR = 49;
  const innerR = 35;

  let currentAngleDeg = -90;
  const pathsSvg = positiveCategories
    .map((slice, idx) => {
      const fraction = totalExpense > 0 ? slice.amount / totalExpense : 0;
      const sweepDeg = fraction * 360;
      const gapDeg = positiveCategories.length > 1 ? Math.min(1.6, sweepDeg * 0.25) : 0;
      const startDeg = currentAngleDeg + gapDeg / 2;
      const endDeg = currentAngleDeg + sweepDeg - gapDeg / 2;
      currentAngleDeg += sweepDeg;

      const fillColor = categoryColorMap.get(slice.name) || DONUT_COLORS[idx % DONUT_COLORS.length];
      const pathD = describeDonutSectorPath(cx, cy, outerR, innerR, startDeg, Math.max(startDeg + 0.4, endDeg));

      return `<path
        class="dash-donut-segment"
        data-donut-cat="${escapeHtml(slice.name)}"
        data-donut-emoji="${escapeHtml(slice.emoji)}"
        data-donut-amount="${escapeHtml(formatCurrencyBRL(slice.amount))}"
        data-donut-pct="${slice.percentOfTotal}%"
        d="${pathD}"
        fill="${fillColor}"
        fill-rule="evenodd"
      />`;
    })
    .join('');

  const top3Sum = positiveCategories.slice(0, 3).reduce((acc, c) => acc + c.amount, 0);
  const top3Pct = totalExpense > 0 ? Math.round((top3Sum / totalExpense) * 100) : 0;

  // 1-to-1 parity: EVERY active category in the ring appears in the legend beside it
  const legendPillsHtml = positiveCategories
    .map((slice, idx) => {
      const color = categoryColorMap.get(slice.name) || DONUT_COLORS[idx % DONUT_COLORS.length];
      return `
        <button type="button"
          data-donut-legend="${escapeHtml(slice.name)}"
          class="dash-donut-pill flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700/70 text-left transition">
          <span class="flex items-center gap-1.5 min-w-0 truncate text-[11px] font-semibold text-slate-200">
            <span class="dash-donut-swatch w-2 h-2 rounded-full shrink-0" style="background:${color}"></span>
            <span class="truncate">${escapeHtml(slice.emoji)} ${escapeHtml(slice.name)}</span>
          </span>
          <span class="dash-tabular text-[10px] font-bold text-slate-300 shrink-0">${slice.percentOfTotal}%</span>
        </button>
      `;
    })
    .join('');

  visualContainer.innerHTML = `
    <div class="flex flex-col sm:flex-row items-center gap-4">
      <div class="relative w-28 h-28 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 112 112" class="w-28 h-28 overflow-visible" role="img" aria-label="Gráfico de distribuição de despesas por categoria">
          <circle cx="${cx}" cy="${cy}" r="${(outerR + innerR) / 2}" fill="none" stroke="rgba(148,163,184,0.14)" stroke-width="${outerR - innerR}" class="dash-donut-track" />
          ${pathsSvg}
        </svg>
        <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-2 pointer-events-none">
          <span id="dash-donut-center-label" class="text-[9px] font-bold uppercase tracking-wider text-slate-400 truncate max-w-[66px]">Total</span>
          <span id="dash-donut-center-val" class="dash-tabular text-[10.5px] font-extrabold text-white leading-tight mt-0.5">${escapeHtml(formatCurrencyBRL(totalExpense))}</span>
        </div>
      </div>

      <div class="flex-1 w-full min-w-0 space-y-2">
        <div class="flex items-center justify-between text-[11px] text-slate-400">
          <span><strong class="text-white">${positiveCategories.length}</strong> ${positiveCategories.length === 1 ? 'categoria ativa' : 'categorias ativas'}</span>
          <span>Top 3 concentram <strong class="text-white">${top3Pct}%</strong></span>
        </div>
        <div class="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
          ${legendPillsHtml}
        </div>
      </div>
    </div>
  `;

  const centerLabelEl = visualContainer.querySelector('#dash-donut-center-label');
  const centerValEl = visualContainer.querySelector('#dash-donut-center-val');
  const defaultTotalStr = formatCurrencyBRL(totalExpense);

  const highlightCategory = (catName) => {
    visualContainer.querySelectorAll('.dash-donut-segment').forEach((seg) => {
      const isMatch = !catName || seg.getAttribute('data-donut-cat') === catName;
      seg.classList.toggle('is-dimmed', Boolean(catName && !isMatch));
      seg.classList.toggle('is-highlighted', Boolean(catName && isMatch));
      if (catName && isMatch && centerLabelEl && centerValEl) {
        centerLabelEl.textContent = `${seg.getAttribute('data-donut-emoji')} ${seg.getAttribute('data-donut-pct')}`;
        centerValEl.textContent = seg.getAttribute('data-donut-amount');
      }
    });

    visualContainer.querySelectorAll('[data-donut-legend]').forEach((pill) => {
      const pillCat = pill.getAttribute('data-donut-legend');
      pill.classList.toggle('is-pill-highlighted', Boolean(catName && pillCat === catName));
    });

    if (!catName && centerLabelEl && centerValEl) {
      centerLabelEl.textContent = 'Total';
      centerValEl.textContent = defaultTotalStr;
    }

    if (dashCategories) {
      dashCategories.querySelectorAll('.dash-category-item').forEach((row) => {
        const rowCat = row.getAttribute('data-category-row');
        row.classList.toggle('is-row-highlighted', Boolean(catName && rowCat === catName));
      });
    }
  };

  visualContainer.querySelectorAll('.dash-donut-segment').forEach((seg) => {
    const cat = seg.getAttribute('data-donut-cat');
    seg.addEventListener('pointerenter', () => highlightCategory(cat));
    seg.addEventListener('pointerleave', () => highlightCategory(null));
    seg.addEventListener('click', () => highlightCategory(cat));
  });

  visualContainer.querySelectorAll('[data-donut-legend]').forEach((pill) => {
    const cat = pill.getAttribute('data-donut-legend');
    pill.addEventListener('mouseenter', () => highlightCategory(cat));
    pill.addEventListener('mouseleave', () => highlightCategory(null));
    pill.addEventListener('focus', () => highlightCategory(cat));
    pill.addEventListener('blur', () => highlightCategory(null));
  });

  visualContainer._highlightCategory = highlightCategory;
}

function renderSubcategoryRankingView({ dashCategories, visualContainer, expenses, isSplitByTwoEnabled }) {
  if (visualContainer) {
    visualContainer.classList.add('hidden');
  }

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
      const targetWidth = `${Math.max(item.percentOfTotal, 2)}%`;

      return `
        <div class="dash-ranking-row relative p-2.5 rounded-xl bg-slate-800/35 border border-slate-700/50 transition-colors">
          <div class="flex items-center justify-between gap-2 mb-1.5">
            <span class="text-xs font-bold text-slate-300 flex items-center gap-1 min-w-0 truncate">
              <span class="text-[10px] font-mono text-slate-500 mr-0.5">#${itemIndex + 1}</span>
              <span>${escapeHtml(item.categoryEmoji)}</span>
              <span class="text-slate-400 font-medium truncate">${escapeHtml(item.categoryName)}</span>
              <span class="text-slate-500">›</span>
              <span class="text-white truncate">${escapeHtml(item.subcategoryName)}</span>
            </span>
            <span class="dash-tabular text-xs font-bold text-white shrink-0">
              ${escapeHtml(formatCurrencyBRL(item.amount))}
              <span class="text-slate-400 font-normal">(${item.percentOfTotal}%)</span>
            </span>
          </div>
          <div class="group relative">
            <button type="button" tabindex="0" aria-label="${accessibilityLabel}" class="dashboard-bar-trigger relative z-10 block w-full cursor-help rounded-full border-0 bg-transparent p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
              <div class="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                <div class="dash-anim-bar h-full bg-indigo-400 subcategory-ranking-bar rounded-full" data-target-width="${targetWidth}" style="width: 0%"></div>
              </div>
            </button>
            <div class="dash-composition-popover invisible pointer-events-none absolute left-0 ${tooltipPositionClass} z-50 w-[min(22rem,calc(100vw-3rem))] max-w-sm rounded-2xl border border-slate-600 bg-slate-900 p-3 opacity-0 shadow-2xl transition-all duration-150 group-hover:visible group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 group-focus-within:visible group-focus-within:pointer-events-auto group-focus-within:scale-100 group-focus-within:opacity-100 scale-95">
              <div class="mb-2 flex items-center justify-between gap-3">
                <p class="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Composição da subcategoria</p>
                <p class="dash-tabular text-[11px] font-bold text-white">${formatAbsoluteCurrency(item.amount)}</p>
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
        <span class="dash-tabular font-semibold text-slate-300">${formatAbsoluteCurrency(unassignedAmount)} (${unassignedPercent}%)</span>
      </div>
    `
    : '';

  dashCategories.innerHTML = fragmentHtml + unassignedFooterHtml;
  animateBarsInContainer(dashCategories);
}

function renderCategoryBreakdown({
  dashCategories,
  visualContainer,
  expenses,
  totalExpense,
  isSplitByTwoEnabled,
  budgetService,
}) {
  if (currentCategoryViewMode === 'subcategories') {
    renderSubcategoryRankingView({ dashCategories, visualContainer, expenses, isSplitByTwoEnabled });
    return;
  }

  const { categories } = buildCategoryBreakdownData(expenses, isSplitByTwoEnabled);
  dashCategories.innerHTML = '';

  if (categories.length === 0) {
    if (visualContainer) {
      visualContainer.classList.add('hidden');
      visualContainer.innerHTML = '';
    }
    dashCategories.innerHTML = '<div class="text-center text-slate-500 text-xs py-4">Nenhuma despesa no período.</div>';
    return;
  }

  // Assign deterministic 1-to-1 swatch colors shared across Donut, Legend, and Category List
  const categoryColorMap = new Map();
  let colorIdx = 0;
  categories.forEach((cat) => {
    if (cat.amount > 0) {
      categoryColorMap.set(cat.name, DONUT_COLORS[colorIdx % DONUT_COLORS.length]);
      colorIdx += 1;
    }
  });

  renderCategoriesInteractiveDonut({
    visualContainer,
    categories,
    totalExpense,
    dashCategories,
    categoryColorMap,
  });

  const listFragment = document.createDocumentFragment();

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

    const swatchColor = categoryColorMap.get(normalizedCategoryName);
    const swatchDotHtml = swatchColor
      ? `<span class="dash-donut-swatch w-2 h-2 rounded-full shrink-0 mr-1.5 inline-block" style="background:${swatchColor}"></span>`
      : '';

    const configuredBudget = budgetService.getBudget(normalizedCategoryName);
    let budgetWarning = '';
    let budgetSubMeta = '';
    let barColor = 'bg-primary';

    if (configuredBudget > 0) {
      const budgetRatio = amount / configuredBudget;
      const pctUsed = Math.round(budgetRatio * 100);
      if (budgetRatio >= 1.0) {
        budgetWarning = `<span class="dash-budget-badge is-over text-[10px] text-accent-red bg-accent-red/10 border border-accent-red/35 px-1.5 py-0.2 rounded-md ml-1.5 font-bold uppercase inline-flex items-center gap-0.5">🚨 ${pctUsed}%</span>`;
        barColor = 'bg-accent-red drop-shadow-[0_0_5px_rgba(250,101,56,0.5)]';
        budgetSubMeta = `<p class="dash-tabular text-[10px] text-accent-red/90 mt-1">Meta: ${escapeHtml(formatCurrencyBRL(configuredBudget))} • Excedeu ${escapeHtml(formatCurrencyBRL(amount - configuredBudget))}</p>`;
      } else if (budgetRatio >= 0.8) {
        budgetWarning = `<span class="dash-budget-badge is-warn text-[10px] text-yellow-300 bg-yellow-500/10 border border-yellow-400/35 px-1.5 py-0.2 rounded-md ml-1.5 font-bold uppercase inline-flex items-center gap-0.5">⚠️ ${pctUsed}%</span>`;
        barColor = 'bg-yellow-500';
        budgetSubMeta = `<p class="dash-tabular text-[10px] text-yellow-300/90 mt-1">Meta: ${escapeHtml(formatCurrencyBRL(configuredBudget))} • Restam ${escapeHtml(formatCurrencyBRL(configuredBudget - amount))}</p>`;
      } else {
        budgetSubMeta = `<p class="dash-tabular text-[10px] text-slate-400 mt-1">Meta: ${escapeHtml(formatCurrencyBRL(configuredBudget))} (${pctUsed}% usado • Livre ${escapeHtml(formatCurrencyBRL(configuredBudget - amount))})</p>`;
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
        <div class="dash-subcat-collapse ${isExpanded ? 'is-open' : ''}">
          <div class="dash-subcat-collapse-inner">
            <div class="dash-subcat-panel mt-2.5 ml-2 pl-3 border-l-2 border-primary/40 space-y-2" data-category-panel="${escapeHtml(normalizedCategoryName)}">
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
                        <span class="dash-tabular text-slate-200 font-semibold shrink-0">
                          ${escapeHtml(formatCurrencyBRL(sub.amount))}
                          <span class="text-slate-500 font-normal">(${sub.percentOfCategory}%)</span>
                        </span>
                      </div>
                      <div class="dash-subcat-track h-1.5 w-full bg-slate-800/80 rounded-full overflow-hidden">
                        <div class="dash-subcat-bar dash-anim-bar h-full ${subBarColor} rounded-full" data-target-width="${Math.max(sub.percentOfCategory, 2)}%" style="width: 0%"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        </div>
      `
      : '';

    const wrapper = document.createElement('div');
    wrapper.className = 'dash-category-item relative p-2.5 rounded-xl bg-slate-800/30 border border-slate-700/45 transition-colors duration-200';
    wrapper.setAttribute('data-category-row', normalizedCategoryName);
    wrapper.innerHTML = `
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <div class="text-xs font-bold text-slate-200 flex items-center flex-wrap gap-y-1 min-w-0">
          ${swatchDotHtml}
          <span class="truncate">${escapeHtml(iconLabel)} ${escapeHtml(normalizedCategoryName)}</span>
          <span class="text-[10px] font-normal text-slate-500 ml-1.5">(${categoryTransactions.length}x)</span>
          ${budgetWarning}
          ${expandTriggerMarkup}
        </div>
        <span class="dash-tabular text-xs font-bold text-white shrink-0">
          ${escapeHtml(formatCurrencyBRL(amount))}
          <span class="text-slate-400 font-normal">(${progressPercent}%)</span>
        </span>
      </div>
      <div class="group relative">
        <button type="button" tabindex="0" aria-label="${accessibilityLabel}" class="dashboard-bar-trigger relative z-10 block w-full cursor-help rounded-full border-0 bg-transparent p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
          <div class="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
            <div class="dash-anim-bar h-full ${barColor} rounded-full" data-target-width="${Math.max(progressPercent, amount > 0 ? 2 : 0)}%" style="width: 0%"></div>
          </div>
        </button>
        <div class="dash-composition-popover invisible pointer-events-none absolute left-0 ${tooltipPositionClass} z-50 w-[min(22rem,calc(100vw-3rem))] max-w-sm rounded-2xl border border-slate-600 bg-slate-900 p-3 opacity-0 shadow-2xl transition-all duration-150 group-hover:visible group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 group-focus-within:visible group-focus-within:pointer-events-auto group-focus-within:scale-100 group-focus-within:opacity-100 scale-95">
          <div class="mb-2 flex items-center justify-between gap-3">
            <p class="text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">Composição da categoria</p>
            <p class="dash-tabular text-[11px] font-bold text-white">${formatAbsoluteCurrency(amount)}</p>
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
      ${budgetSubMeta}
      ${subcategoriesPanelMarkup}
    `;

    if (visualContainer && typeof visualContainer._highlightCategory === 'function') {
      wrapper.addEventListener('mouseenter', () => visualContainer._highlightCategory(normalizedCategoryName));
      wrapper.addEventListener('mouseleave', () => visualContainer._highlightCategory(null));
    }

    listFragment.appendChild(wrapper);
  });

  dashCategories.appendChild(listFragment);
  animateBarsInContainer(dashCategories);

  // Bind fluid CSS-Grid accordion toggle buttons
  dashCategories.querySelectorAll('.dash-subcat-toggle').forEach((toggleBtn) => {
    toggleBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      if (document.activeElement && document.activeElement.classList?.contains('dashboard-bar-trigger')) {
        document.activeElement.blur();
      }
      const catName = toggleBtn.getAttribute('data-category-toggle');
      const itemContainer = toggleBtn.closest('.dash-category-item');
      const collapseWrap = itemContainer ? itemContainer.querySelector('.dash-subcat-collapse') : null;
      const chevron = toggleBtn.querySelector('.dash-subcat-chevron');
      if (!collapseWrap) return;

      const willExpand = !collapseWrap.classList.contains('is-open');
      collapseWrap.classList.toggle('is-open', willExpand);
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
  const pill = toggleContainer.querySelector('#dash-cat-seg-pill');

  const updateButtons = () => {
    const isSub = currentCategoryViewMode === 'subcategories';
    if (pill) {
      pill.style.transform = isSub ? 'translateX(100%)' : 'translateX(0%)';
    }
    buttons.forEach((btn) => {
      const mode = btn.getAttribute('data-cat-view');
      const isActive = mode === currentCategoryViewMode;
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      btn.classList.toggle('is-active', isActive);
      if (!pill) {
        btn.classList.toggle('bg-primary/30', isActive);
      }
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

function renderCreditCardBreakdown({
  dashCreditCards,
  cardsTotalBadge,
  expenses,
  totalExpense,
  isSplitByTwoEnabled,
  onSelectCardFilter,
}) {
  const { creditTotal, cards } = computePaymentBreakdown(
    expenses,
    totalExpense,
    isSplitByTwoEnabled
  );

  if (cardsTotalBadge) {
    if (creditTotal > 0) {
      cardsTotalBadge.textContent = formatCurrencyBRL(creditTotal);
      cardsTotalBadge.classList.remove('hidden');
    } else {
      cardsTotalBadge.classList.add('hidden');
    }
  }

  dashCreditCards.innerHTML = '';

  if (cards.length === 0) {
    dashCreditCards.innerHTML = '<div class="text-center text-slate-500 text-xs py-4">Nenhuma despesa no cartão de crédito neste mês.</div>';
    return;
  }

  const cardsHtml = cards
    .map((card) => {
      const clickableAttr = typeof onSelectCardFilter === 'function'
        ? `data-card-jump="${escapeHtml(card.name)}" role="button" tabindex="0" title="Ver lançamentos do cartão ${escapeHtml(card.name)}"`
        : '';
      const interactiveClass = typeof onSelectCardFilter === 'function'
        ? 'cursor-pointer hover:bg-slate-800/75 hover:border-orange-400/40 active:scale-[0.99]'
        : '';

      return `
        <div ${clickableAttr} class="dash-card-row p-2.5 rounded-xl bg-slate-800/35 border border-slate-700/50 transition-all duration-200 ${interactiveClass}">
          <div class="flex items-center justify-between gap-2 mb-1">
            <span class="text-xs font-bold text-slate-200 flex items-center gap-1.5 min-w-0 truncate">
              <span class="material-symbols-outlined text-[15px] text-orange-400 shrink-0">credit_card</span>
              <span class="truncate">${escapeHtml(card.name)}</span>
              <span class="text-[10px] font-normal text-slate-400 shrink-0">(${card.count}x)</span>
            </span>
            <span class="dash-tabular text-xs font-bold text-white shrink-0">
              ${escapeHtml(formatCurrencyBRL(card.amount))}
              <span class="text-slate-400 font-normal">(${card.percentOfCredit}%)</span>
            </span>
          </div>
          <div class="h-2 w-full bg-slate-800 rounded-full overflow-hidden mb-1.5">
            <div class="dash-anim-bar h-full bg-orange-500 rounded-full" data-target-width="${Math.max(card.percentOfCredit, 3)}%" style="width: 0%"></div>
          </div>
          <div class="flex items-center justify-between text-[10px] text-slate-400">
            <span class="dash-tabular">À vista: ${escapeHtml(formatCurrencyBRL(card.spotAmount))} • Parc.: ${escapeHtml(formatCurrencyBRL(card.installmentAmount))} (${card.installmentSharePct}%)</span>
            ${typeof onSelectCardFilter === 'function' ? '<span class="text-orange-300 font-semibold shrink-0 ml-2">Filtrar →</span>' : ''}
          </div>
        </div>
      `;
    })
    .join('');

  dashCreditCards.innerHTML = cardsHtml;
  animateBarsInContainer(dashCreditCards);

  if (typeof onSelectCardFilter === 'function') {
    dashCreditCards.querySelectorAll('[data-card-jump]').forEach((cardRow) => {
      const triggerJump = () => {
        const chosenCard = cardRow.getAttribute('data-card-jump');
        if (chosenCard) onSelectCardFilter(chosenCard);
      };
      cardRow.addEventListener('click', triggerJump);
      cardRow.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerJump();
        }
      });
    });
  }
}

function renderFutureExpenses({
  dashFutureExpenses,
  expenses,
  totalExpense,
  isSplitByTwoEnabled,
  selectedMonth,
  selectedYear,
}) {
  if (!dashFutureExpenses) return;

  const { months, recurringTotal, nextRelief } = computeFutureProjection({
    expenses,
    isSplitByTwoEnabled,
    selectedMonth,
    selectedYear,
  });

  dashFutureExpenses.innerHTML = '';
  if (months.length === 0) {
    dashFutureExpenses.innerHTML = '<div class="text-center text-slate-500 text-xs py-4">Nenhuma parcela ou recorrência ativa encontrada.</div>';
    return;
  }

  const reliefBannerHtml = nextRelief
    ? `
      <div class="dash-relief-banner flex items-start gap-2.5 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 mb-1">
        <span class="material-symbols-outlined text-emerald-400 text-[17px] shrink-0 mt-0.5">event_available</span>
        <div class="leading-snug">
          <span class="font-bold text-emerald-300">Próximo alívio em ${escapeHtml(nextRelief.reliefMonthLabel)}:</span>
          libera <strong class="dash-tabular text-white">${escapeHtml(formatCurrencyBRL(nextRelief.freedAmount))}/mês</strong> após o término de
          <em>${escapeHtml(nextRelief.items.slice(0, 2).join(', '))}${nextRelief.items.length > 2 ? ` (+${nextRelief.items.length - 2})` : ''}</em> em ${escapeHtml(nextRelief.lastChargeLabel)}.
        </div>
      </div>
    `
    : '';

  const legendHtml = `
    <div class="flex items-center justify-between text-[10px] text-slate-400 px-0.5 mb-0.5">
      <div class="flex items-center gap-3">
        <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-sm bg-indigo-500 inline-block"></span> Fixas (${escapeHtml(formatCurrencyBRL(recurringTotal))})</span>
        <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-sm bg-sky-400 inline-block"></span> Parcelas</span>
      </div>
      <span>Escala proporcional ao pico</span>
    </div>
  `;

  const highestFutureExpense = Math.max(...months.map((m) => m.total), 1);

  const rowsHtml = months
    .map((entry) => {
      const totalWidthPct = Math.max(Math.round((entry.total / highestFutureExpense) * 100), 12);
      const recurringPartPct = entry.total > 0 ? Math.round((entry.recurringTotal / entry.total) * 100) : 0;
      const installPartPct = Math.max(0, 100 - recurringPartPct);

      let severityBadgeClass = 'text-slate-300';
      let installBarColor = 'bg-sky-400';
      if (totalExpense > 0 && entry.total >= totalExpense * 0.8) {
        severityBadgeClass = 'text-accent-red';
        installBarColor = 'bg-accent-red';
      } else if (totalExpense > 0 && entry.total >= totalExpense * 0.5) {
        severityBadgeClass = 'text-yellow-300';
        installBarColor = 'bg-yellow-500';
      }

      const parcBadge = entry.installmentCount > 0
        ? `<span class="text-[9px] text-slate-500 font-medium">${entry.installmentCount} parc.</span>`
        : '<span class="text-[9px] text-slate-500 font-medium">só fixas</span>';

      return `
        <div class="dash-future-row space-y-1">
          <div class="flex items-center justify-between text-[11px]">
            <div class="flex items-center gap-2">
              <span class="font-mono font-bold text-slate-300 w-16">${escapeHtml(entry.label)}</span>
              ${parcBadge}
            </div>
            <span class="dash-tabular font-bold ${severityBadgeClass}">${escapeHtml(formatCurrencyBRL(entry.total))}</span>
          </div>
          <div class="h-3.5 w-full bg-slate-800/90 rounded-full overflow-hidden">
            <div class="dash-anim-bar h-full rounded-full overflow-hidden flex" data-target-width="${totalWidthPct}%" style="width: 0%">
              ${recurringPartPct > 0 ? `<div class="h-full bg-indigo-500" style="width: ${recurringPartPct}%" title="Fixas: ${escapeHtml(formatCurrencyBRL(entry.recurringTotal))}"></div>` : ''}
              ${installPartPct > 0 ? `<div class="h-full ${installBarColor}" style="width: ${installPartPct}%" title="Parcelas: ${escapeHtml(formatCurrencyBRL(entry.installmentsTotal))}"></div>` : ''}
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  dashFutureExpenses.innerHTML = reliefBannerHtml + legendHtml + rowsHtml;
  animateBarsInContainer(dashFutureExpenses);
}

function renderExecutivePulse({
  dashForecast,
  dashDailyExpense,
  getElementById,
  expenses,
  historicalMonthsTransactions,
  totalExpense,
  income,
  isSplitByTwoEnabled,
  selectedMonth,
  selectedYear,
}) {
  const pulse = computeMonthlyPulse({
    income,
    totalExpense,
    expenses,
    historicalMonthsTransactions,
    isSplitByTwoEnabled,
    selectedMonth,
    selectedYear,
  });

  if (dashDailyExpense) {
    if (!pulse.isClosedPastMonth && pulse.estimatedPendingTotal > 0) {
      dashDailyExpense.textContent = `Lançado: ${formatAbsoluteCurrency(pulse.registeredExpense)} • +${formatAbsoluteCurrency(pulse.estimatedPendingTotal)} est.`;
      dashDailyExpense.classList.remove('hidden');
    } else if (pulse.historicalMonthlyAvg > 0) {
      dashDailyExpense.textContent = `Média ${pulse.activeHistoricalMonthCount}m: ${formatAbsoluteCurrency(pulse.historicalMonthlyAvg)}`;
      dashDailyExpense.classList.remove('hidden');
    } else {
      dashDailyExpense.classList.add('hidden');
    }
  }

  if (dashForecast) {
    animateCurrencyValue(dashForecast, pulse.forecast, { mode: 'expense' });
    if (pulse.forecast > income && income > 0) {
      dashForecast.classList.remove('text-white');
      dashForecast.classList.add('text-accent-red');
    } else {
      dashForecast.classList.remove('text-accent-red');
      dashForecast.classList.add('text-white');
    }
  }

  if (typeof getElementById !== 'function') return;

  const pacingBadge = getElementById('dash-pacing-badge');
  if (pacingBadge) {
    pacingBadge.textContent = pulse.pacingLabel;
    const statusStyles = {
      good: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      hot: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
      warn: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/35',
      over: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      neutral: 'bg-slate-800 text-slate-400 border-slate-700',
    };
    pacingBadge.className = `dash-status-pill text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusStyles[pulse.pacingStatus] || statusStyles.neutral}`;
  }

  const burnFill = getElementById('dash-burn-fill');
  const pendingFill = getElementById('dash-burn-pending-fill');
  const denominator = income > 0 ? income : Math.max(pulse.forecast, pulse.historicalMonthlyAvg, 1);

  if (burnFill) {
    const regPct = Math.min(100, Math.max(0, Math.round((pulse.registeredExpense / denominator) * 100)));
    burnFill.style.width = `${regPct}%`;
    if (pulse.pacingStatus === 'over') {
      burnFill.className = 'dash-anim-bar h-full bg-accent-red';
    } else if (pulse.pacingStatus === 'hot' || pulse.pacingStatus === 'warn') {
      burnFill.className = 'dash-anim-bar h-full bg-amber-400';
    } else {
      burnFill.className = 'dash-anim-bar h-full bg-gradient-to-r from-primary to-emerald-400';
    }

    if (pendingFill) {
      const totalBarPct = Math.min(100, Math.max(regPct, Math.round((pulse.forecast / denominator) * 100)));
      const pendingBarPct = Math.max(0, totalBarPct - regPct);
      pendingFill.style.width = `${pendingBarPct}%`;
    }
  }

  const burnCaption = getElementById('dash-burn-caption');
  if (burnCaption) {
    if (income > 0) {
      burnCaption.textContent = `${Math.round(pulse.forecastIncomePct)}% da receita prevista`;
    } else if (pulse.forecast > 0) {
      burnCaption.textContent = pulse.activeHistoricalMonthCount > 0
        ? `Base: últimos ${pulse.activeHistoricalMonthCount} meses`
        : 'Sem receita registrada';
    } else {
      burnCaption.textContent = 'Sem lançamentos';
    }
  }

  const pendingHintEl = getElementById('dash-safe-allowance');
  if (pendingHintEl) {
    if (!pulse.isClosedPastMonth && pulse.pendingCategories.length > 0) {
      const names = pulse.pendingCategories.slice(0, 2).map((c) => c.name).join(', ');
      const extra = pulse.pendingCategories.length > 2 ? ` +${pulse.pendingCategories.length - 2}` : '';
      pendingHintEl.textContent = `Faltam: ${names}${extra}`;
      pendingHintEl.title = pulse.pendingCategories
        .map((c) => `${c.emoji} ${c.name}: ~${formatCurrencyBRL(c.missingEstimate)} pendente`)
        .join('\n');
    } else if (!pulse.isClosedPastMonth && pulse.activeHistoricalMonthCount > 0) {
      pendingHintEl.textContent = 'Cat. habituais lançadas ✓';
      pendingHintEl.title = 'Todas as categorias habituais dos últimos meses já atingiram a média.';
    } else if (pulse.deltaVsAvgPct !== null) {
      const sign = pulse.deltaVsAvgPct >= 0 ? '+' : '';
      pendingHintEl.textContent = `${sign}${pulse.deltaVsAvgPct.toFixed(0)}% vs média ${pulse.activeHistoricalMonthCount}m`;
      pendingHintEl.title = '';
    } else {
      pendingHintEl.textContent = 'Sem histórico anterior';
      pendingHintEl.title = '';
    }
  }

  const kpiSavings = getElementById('dash-kpi-savings-rate');
  if (kpiSavings) {
    if (pulse.savingsRatePct === null) {
      kpiSavings.textContent = '—';
      kpiSavings.className = 'dash-tabular text-sm font-extrabold text-slate-400 mt-0.5';
    } else {
      const sign = pulse.savingsRatePct > 0 ? '+' : '';
      kpiSavings.textContent = `${sign}${pulse.savingsRatePct.toFixed(1).replace('.', ',')}%`;
      kpiSavings.className = `dash-tabular text-sm font-extrabold mt-0.5 ${pulse.savingsRatePct >= 0 ? 'text-accent-green' : 'text-accent-red'}`;
    }
  }

  const kpiRigidity = getElementById('dash-kpi-rigidity');
  if (kpiRigidity) {
    kpiRigidity.textContent = `${Math.round(pulse.rigidityPct)}%`;
  }

  const kpiTicket = getElementById('dash-kpi-ticket');
  if (kpiTicket) {
    kpiTicket.textContent = formatCurrencyBRL(pulse.averageTicket);
  }
}

function renderNetWorthLiquiditySplit({ getElementById, netWorth, savingsService }) {
  if (typeof getElementById !== 'function') return;
  const savedTotal = savingsService && typeof savingsService.getTotalSaved === 'function'
    ? savingsService.getTotalSaved()
    : 0;

  const split = computeNetWorthBreakdown(netWorth, savedTotal);
  const freeBar = getElementById('dash-nw-free-bar');
  const goalsBar = getElementById('dash-nw-goals-bar');
  const freeLabel = getElementById('dash-nw-free-label');
  const goalsLabel = getElementById('dash-nw-goals-label');

  if (freeBar) freeBar.style.width = `${split.freePct}%`;
  if (goalsBar) goalsBar.style.width = `${split.goalsPct}%`;
  if (freeLabel) {
    freeLabel.textContent = `Livre: ${split.freeBalance < 0 ? '-' : ''}${formatAbsoluteCurrencyBRL(split.freeBalance)}`;
  }
  if (goalsLabel) {
    goalsLabel.textContent = `Caixinhas: ${formatCurrencyBRL(split.savedInGoals)}`;
  }
}

function renderInsights({
  dashInsights,
  transactions,
  prevTransactions,
  totalExpense,
  income,
  selectedMonth,
  isSplitByTwoEnabled,
}) {
  if (!dashInsights) return;

  let statusIcon = 'check_circle';
  let statusTone = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200';
  let generalInsight = '';

  if (income === 0 && totalExpense === 0) {
    statusIcon = 'auto_awesome';
    statusTone = 'border-slate-700 bg-slate-800/60 text-slate-300';
    generalInsight = 'Nenhuma movimentação neste mês. Registre suas receitas e despesas para destravar o diagnóstico comparativo.';
  } else if (income === 0) {
    statusIcon = 'warning';
    statusTone = 'border-amber-500/30 bg-amber-500/10 text-amber-200';
    generalInsight = 'Você possui despesas lançadas, mas nenhuma receita registrada neste mês. Monitore a reserva disponível.';
  } else {
    const spentPercent = (totalExpense / income) * 100;
    if (spentPercent < 50) {
      statusIcon = 'savings';
      statusTone = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200';
      generalInsight = `Excelente margem! Apenas <strong>${spentPercent.toFixed(1)}%</strong> da receita foi consumida — ótima janela para reforçar suas Caixinhas.`;
    } else if (spentPercent < 80) {
      statusIcon = 'verified';
      statusTone = 'border-indigo-500/30 bg-indigo-500/10 text-indigo-200';
      generalInsight = `Consumo saudável em <strong>${spentPercent.toFixed(1)}%</strong> da receita. Mantenha esse ritmo equilibrado até a virada do mês.`;
    } else if (spentPercent <= 100) {
      statusIcon = 'priority_high';
      statusTone = 'border-amber-500/35 bg-amber-500/10 text-amber-200';
      generalInsight = `Atenção amarela: <strong>${spentPercent.toFixed(1)}%</strong> da receita já comprometida. Priorize apenas gastos essenciais.`;
    } else {
      statusIcon = 'crisis_alert';
      statusTone = 'border-rose-500/35 bg-rose-500/10 text-rose-200';
      generalInsight = `Alerta de déficit: as saídas superaram a receita em <strong>${Math.abs(100 - spentPercent).toFixed(1)}%</strong>. Revise despesas variáveis e parcelamentos.`;
    }
  }

  const prevMonth = selectedMonth === 1 ? 12 : selectedMonth - 1;
  const prevMonthName = monthNamesList[prevMonth - 1];

  const currentNet = income - totalExpense;
  const currentExpenses = transactions.filter((tx) => tx.type === 'Expense');
  const prevExpenses = (prevTransactions || []).filter((tx) => tx.type === 'Expense');
  const prevTotalExpense = prevExpenses.reduce((sum, tx) => sum + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled), 0);
  const prevIncome = (prevTransactions || [])
    .filter((tx) => tx.type === 'Income')
    .reduce((sum, tx) => sum + getEffectiveTransactionAmount(tx, isSplitByTwoEnabled), 0);
  const prevNet = prevIncome - prevTotalExpense;

  let balanceInsightHtml = '';
  if (!prevTransactions || prevTransactions.length === 0) {
    balanceInsightHtml = `<div class="text-xs text-slate-400 px-1">Sem histórico em ${escapeHtml(prevMonthName)} para comparação mensal.</div>`;
  } else {
    const diffNet = currentNet - prevNet;
    const formattedDiff = formatAbsoluteCurrency(Math.abs(diffNet));
    const formattedCurrentNet = formatAbsoluteCurrency(Math.abs(currentNet));
    const formattedPrevNet = formatAbsoluteCurrency(Math.abs(prevNet));

    let netMessage = currentNet >= 0
      ? `Saldo parcial positivo de <strong class="dash-tabular">${formattedCurrentNet}</strong>. `
      : `Déficit parcial de <strong class="dash-tabular">${formattedCurrentNet}</strong>. `;

    let netIcon = 'horizontal_rule';
    let badgeClass = 'bg-blue-500/10 text-blue-200 border-blue-500/30';

    if (diffNet > 0) {
      netMessage += `Resultado <strong class="dash-tabular">${formattedDiff} melhor</strong> que em ${escapeHtml(prevMonthName)} (${prevNet >= 0 ? 'sobra de' : 'déficit de'} ${formattedPrevNet}).`;
      netIcon = 'trending_up';
      badgeClass = 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    } else if (diffNet < 0) {
      netMessage += `Resultado <strong class="dash-tabular">${formattedDiff} menor</strong> que em ${escapeHtml(prevMonthName)} (${prevNet >= 0 ? 'sobra de' : 'déficit de'} ${formattedPrevNet}).`;
      netIcon = 'trending_down';
      badgeClass = 'bg-rose-500/10 text-rose-300 border-rose-500/30';
    } else {
      netMessage += `Saldo idêntico ao fechamento de ${escapeHtml(prevMonthName)}.`;
    }

    balanceInsightHtml = `
      <div class="flex items-start gap-2.5 p-2.5 rounded-xl border ${badgeClass} text-xs leading-relaxed">
        <span class="material-symbols-outlined shrink-0 text-base mt-0.5">${netIcon}</span>
        <div>${netMessage}</div>
      </div>
    `;
  }

  const categoryVariations = computeMaterialCategoryVariations(currentExpenses, prevExpenses, isSplitByTwoEnabled);

  let categoriesHtml = '';
  if (prevTransactions && prevTransactions.length > 0 && categoryVariations.length > 0) {
    const chipsHtml = categoryVariations
      .slice(0, 6)
      .map((item) => {
        let colorClass = 'bg-slate-800 text-slate-300 border-slate-700';
        let arrow = '•';

        if (item.type === 'increased') {
          colorClass = 'bg-rose-500/10 text-rose-300 border-rose-500/30';
          arrow = '↑';
        } else if (item.type === 'decreased') {
          colorClass = 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
          arrow = '↓';
        }

        const deltaSign = item.absDelta > 0 ? '+' : '-';
        const deltaStr = formatAbsoluteCurrency(Math.abs(item.absDelta));

        return `
          <span class="dash-tabular inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${colorClass}">
            <span>${escapeHtml(item.category)}</span>
            <span class="font-bold">${arrow} ${escapeHtml(item.label)}</span>
            <span class="opacity-75 text-[10px]">(${deltaSign}${escapeHtml(deltaStr)})</span>
          </span>
        `;
      })
      .join('');

    categoriesHtml = `
      <div class="space-y-1.5 pt-0.5">
        <span class="text-[11px] font-bold text-slate-400 block">Maiores Movimentações vs. ${escapeHtml(prevMonthName)}:</span>
        <div class="flex flex-wrap gap-1.5">
          ${chipsHtml}
        </div>
      </div>
    `;
  }

  dashInsights.innerHTML = `
    <div class="space-y-2.5 dash-view-fade">
      <div class="flex items-start gap-2.5 p-2.5 rounded-xl border ${statusTone} text-xs leading-relaxed">
        <span class="material-symbols-outlined shrink-0 text-base mt-0.5">${statusIcon}</span>
        <div>${generalInsight}</div>
      </div>
      ${balanceInsightHtml}
      ${categoriesHtml}
    </div>
  `;
}

export async function renderDashboardSection({
  transactions,
  budgetService,
  transactionService,
  savingsService,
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
  onSelectCardFilter,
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
  const visualContainer = typeof getElementById === 'function' ? getElementById('dash-categories-visual') : null;
  const cardsTotalBadge = typeof getElementById === 'function' ? getElementById('dash-cards-total-badge') : null;

  syncCategoryViewToggleUI(catViewToggle, () => {
    triggerContentSwapTransition(dashCategories);
    renderCategoryBreakdown({
      dashCategories,
      visualContainer,
      expenses,
      totalExpense,
      isSplitByTwoEnabled,
      budgetService,
    });
  });

  renderCategoryBreakdown({
    dashCategories,
    visualContainer,
    expenses,
    totalExpense,
    isSplitByTwoEnabled,
    budgetService,
  });

  renderCreditCardBreakdown({
    dashCreditCards,
    cardsTotalBadge,
    expenses,
    totalExpense,
    isSplitByTwoEnabled,
    onSelectCardFilter,
  });

  renderFutureExpenses({
    dashFutureExpenses: typeof getElementById === 'function' ? getElementById('dash-future-expenses') : null,
    expenses,
    totalExpense,
    isSplitByTwoEnabled,
    selectedMonth,
    selectedYear,
  });

  // Render immediate baseline pulse before async historical months resolve
  renderExecutivePulse({
    dashForecast,
    dashDailyExpense: typeof getElementById === 'function' ? getElementById('dash-daily-expense') : null,
    getElementById,
    expenses,
    historicalMonthsTransactions: [],
    totalExpense,
    income,
    isSplitByTwoEnabled,
    selectedMonth,
    selectedYear,
  });

  renderSavingsGoals();

  if (!dashNetworth.dataset.hasRendered) {
    dashNetworth.textContent = 'Calculando...';
  } else {
    dashNetworth.classList.add('opacity-75');
  }

  // Fetch the 3 previous months (cached in TransactionService) + Net Worth in parallel
  const prevPeriods = getPreviousMonthPeriods(selectedYear, selectedMonth, 3);
  const fetchMonthSafe = async ({ year, month }) => {
    if (!transactionService || typeof transactionService.getTransactions !== 'function') return [];
    try {
      const rows = await transactionService.getTransactions(year, month);
      return Array.isArray(rows) ? rows : [];
    } catch (err) {
      console.warn(`Erro ao carregar histórico de ${month}/${year}:`, err);
      return [];
    }
  };

  const [historicalMonthsTransactions, netWorth] = await Promise.all([
    Promise.all(prevPeriods.map(fetchMonthSafe)),
    transactionService.getNetWorth(selectedYear, selectedMonth, isSplitByTwoEnabled),
  ]);

  if (checkCancelled()) return;

  // Update historical forecast & insights with real 3-month history
  renderExecutivePulse({
    dashForecast,
    dashDailyExpense: typeof getElementById === 'function' ? getElementById('dash-daily-expense') : null,
    getElementById,
    expenses,
    historicalMonthsTransactions,
    totalExpense,
    income,
    isSplitByTwoEnabled,
    selectedMonth,
    selectedYear,
  });

  renderInsights({
    dashInsights,
    transactions,
    prevTransactions: historicalMonthsTransactions[0] || [],
    totalExpense,
    income,
    selectedMonth,
    isSplitByTwoEnabled,
  });

  dashNetworth.dataset.hasRendered = 'true';
  dashNetworth.classList.remove('opacity-75');

  if (typeof onNetWorthCalculated === 'function') {
    onNetWorthCalculated(netWorth);
  }

  animateCurrencyValue(dashNetworth, netWorth, { mode: 'signed' });
  renderNetWorthLiquiditySplit({ getElementById, netWorth, savingsService });

  if (netWorth >= 0) {
    dashNetworth.classList.remove('text-accent-red');
    dashNetworth.classList.add('text-white');
    dashNetworthTrend.textContent = '📈 Saldos Positivos';
    dashNetworthTrend.classList.remove('text-accent-red');
    dashNetworthTrend.classList.add('text-accent-green');
  } else {
    dashNetworth.classList.add('text-accent-red');
    dashNetworthTrend.textContent = '📉 Saldos Negativos';
    dashNetworthTrend.classList.remove('text-accent-green');
    dashNetworthTrend.classList.add('text-accent-red');
  }
}
