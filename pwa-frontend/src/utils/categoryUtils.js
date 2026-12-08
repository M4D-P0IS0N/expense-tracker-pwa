import { getEffectiveTransactionAmount } from './splitTransactionAmount.js';

export const FIXED_CATEGORY_EMOJIS = {
  'Aleatoriedades': '🪤',
  'Assinaturas': '🎞️',
  'Bem estar/Casa': '🆙',
  'Benefícios, Bônus e 13º': '💎',
  'Carro': '🚗',
  'Comida': '🍕',
  'Contas de casa': '🏠',
  'Eletrônicos': '💻',
  'Emergência': '🚨',
  'Estudos': '📝',
  'Farmácia': '💊',
  'Mercado': '🛒',
  'Médico': '🩺',
  'Peçanha': '🐶',
  'Pix e Transferências': '📫',
  'Presente': '🎁',
  'Salário': '💰',
  'Geral': '🏷️',
};

const CATEGORY_ALIASES = {
  'General': 'Geral',
  'Food': 'Comida',
  'Home': 'Contas de casa',
  'House': 'Contas de casa',
  'Transport': 'Carro',
  'Car': 'Carro',
  'Salary': 'Salário',
  'Saúde': 'Médico',
  'Wellbeing': 'Bem estar/Casa',
  'Streaming': 'Assinaturas',
};

// Regex matching unicode emojis without stripping plain ASCII digits (e.g. "13º")
const EMOJI_REGEX = /(?:[0-9#*]\u{FE0F}?\u{20E3}|\p{Regional_Indicator}{2}|(?:\p{Extended_Pictographic}|\p{Emoji_Presentation})(?:[\u{FE00}-\u{FE0F}\p{Emoji_Modifier}]|\u{200D}(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}))*)+/gu;

const NORMALIZED_CATEGORY_CACHE = new Map();
const MAX_CATEGORY_CACHE_SIZE = 256;

/**
 * Normalizes any category string into clean name, fixed emoji, and standard full label.
 * @param {string} rawCategory - e.g. "Comida 🍕", "Comida 🍔", "🍕 Comida", "Comida", "Food", "General", "🆙 Bem estar/Casa"
 * @param {string} [overrideEmoji] - Optional emoji selected by user
 * @returns {{ name: string, emoji: string, full: string }}
 */
export function normalizeCategory(rawCategory, overrideEmoji = null) {
  if (!rawCategory || typeof rawCategory !== 'string') {
    return { name: 'Geral', emoji: '🏷️', full: '🏷️ Geral' };
  }

  if (!overrideEmoji) {
    const cached = NORMALIZED_CATEGORY_CACHE.get(rawCategory);
    if (cached) return cached;
  }

  // 1. Extract emoji attached to the raw category if present
  const foundEmojis = rawCategory.match(EMOJI_REGEX) || [];
  const existingEmoji = foundEmojis[0] ? foundEmojis[0].trim() : null;

  // 2. Strip emojis and trim clean name
  let cleanName = rawCategory.replace(EMOJI_REGEX, '').trim();
  if (!cleanName) {
    cleanName = rawCategory.trim();
  }

  // 3. Map legacy/English aliases if matched
  if (CATEGORY_ALIASES[cleanName]) {
    cleanName = CATEGORY_ALIASES[cleanName];
  }

  // 4. Determine fixed emoji or fallback
  let finalEmoji = overrideEmoji;
  if (!finalEmoji) {
    if (FIXED_CATEGORY_EMOJIS[cleanName]) {
      finalEmoji = FIXED_CATEGORY_EMOJIS[cleanName];
    } else if (existingEmoji) {
      finalEmoji = existingEmoji;
    } else {
      finalEmoji = '🏷️';
    }
  }

  const full = `${finalEmoji} ${cleanName}`;
  const result = { name: cleanName, emoji: finalEmoji, full };

  if (!overrideEmoji) {
    if (NORMALIZED_CATEGORY_CACHE.size >= MAX_CATEGORY_CACHE_SIZE) {
      NORMALIZED_CATEGORY_CACHE.clear();
    }
    NORMALIZED_CATEGORY_CACHE.set(rawCategory, result);
  }

  return result;
}

/**
 * Normalizes a subcategory string by trimming and collapsing repeated whitespace.
 * Returns null if empty or invalid.
 * @param {string|null|undefined} rawSubcategory
 * @returns {string|null}
 */
export function normalizeSubcategory(rawSubcategory) {
  if (!rawSubcategory || typeof rawSubcategory !== 'string') {
    return null;
  }
  const cleaned = rawSubcategory.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Formats category and optional subcategory into structured display labels.
 * @param {string} rawCategory
 * @param {string|null|undefined} rawSubcategory
 * @returns {{ name: string, emoji: string, full: string, subcategory: string|null, displayLabel: string }}
 */
export function formatCategoryWithSubcategory(rawCategory, rawSubcategory) {
  const normalizedCategory = normalizeCategory(rawCategory);
  const subcategory = normalizeSubcategory(rawSubcategory);
  const displayLabel = subcategory
    ? `${normalizedCategory.name} › ${subcategory}`
    : normalizedCategory.name;

  return {
    ...normalizedCategory,
    subcategory,
    displayLabel,
  };
}

/**
 * Builds structured category + subcategory breakdown data for Dashboard rendering.
 * @param {Array<Object>} expenses
 * @param {boolean} isSplitByTwoEnabled
 */
export function buildCategoryBreakdownData(expenses, isSplitByTwoEnabled = false) {
  const safeExpenses = Array.isArray(expenses) ? expenses : [];
  const totalExpense = safeExpenses.reduce(
    (sum, transaction) => sum + getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled),
    0
  );

  const categoryMap = new Map();

  safeExpenses.forEach((transaction) => {
    const norm = normalizeCategory(transaction.category);
    const subcategoryName = normalizeSubcategory(transaction.subcategory);
    const effectiveAmount = getEffectiveTransactionAmount(transaction, isSplitByTwoEnabled);

    if (!categoryMap.has(norm.name)) {
      categoryMap.set(norm.name, {
        name: norm.name,
        emoji: norm.emoji,
        full: norm.full,
        amount: 0,
        transactions: [],
        subMap: new Map(),
        hasNamedSubcategories: false,
      });
    }

    const entry = categoryMap.get(norm.name);
    entry.amount += effectiveAmount;
    entry.transactions.push(transaction);

    if (subcategoryName) {
      entry.hasNamedSubcategories = true;
    }

    const subKey = subcategoryName || '__uncategorized__';
    if (!entry.subMap.has(subKey)) {
      entry.subMap.set(subKey, {
        name: subcategoryName || 'Sem subcategoria',
        isUncategorized: !subcategoryName,
        amount: 0,
        transactions: [],
      });
    }

    const subEntry = entry.subMap.get(subKey);
    subEntry.amount += effectiveAmount;
    subEntry.transactions.push(transaction);
  });

  const categories = Array.from(categoryMap.values())
    .sort((a, b) => b.amount - a.amount)
    .map((entry) => {
      const sortedTransactions = [...entry.transactions].sort(
        (a, b) => getEffectiveTransactionAmount(b, isSplitByTwoEnabled) - getEffectiveTransactionAmount(a, isSplitByTwoEnabled)
      );

      const subcategories = entry.hasNamedSubcategories
        ? Array.from(entry.subMap.values())
            .sort((a, b) => {
              if (a.isUncategorized !== b.isUncategorized) {
                return a.isUncategorized ? 1 : -1;
              }
              return b.amount - a.amount;
            })
            .map((sub) => ({
              name: sub.name,
              isUncategorized: sub.isUncategorized,
              amount: sub.amount,
              percentOfCategory: entry.amount > 0 ? Math.round((sub.amount / entry.amount) * 100) : 0,
              percentOfTotal: totalExpense > 0 ? Math.round((sub.amount / totalExpense) * 100) : 0,
              transactions: [...sub.transactions].sort(
                (a, b) => getEffectiveTransactionAmount(b, isSplitByTwoEnabled) - getEffectiveTransactionAmount(a, isSplitByTwoEnabled)
              ),
            }))
        : [];

      return {
        name: entry.name,
        emoji: entry.emoji,
        full: entry.full,
        amount: entry.amount,
        percentOfTotal: totalExpense > 0 ? Math.round((entry.amount / totalExpense) * 100) : 0,
        transactions: sortedTransactions,
        hasSubcategories: entry.hasNamedSubcategories,
        subcategories,
      };
    });

  return { totalExpense, categories };
}

/**
 * Builds a flat ranking of all named subcategories across categories for Dashboard ranking view.
 * @param {Array<Object>} expenses
 * @param {boolean} isSplitByTwoEnabled
 */
export function buildSubcategoryRankingData(expenses, isSplitByTwoEnabled = false) {
  const { totalExpense, categories } = buildCategoryBreakdownData(expenses, isSplitByTwoEnabled);

  const items = [];
  let unassignedAmount = 0;
  let unassignedCount = 0;

  categories.forEach((category) => {
    if (!category.hasSubcategories) {
      unassignedAmount += category.amount;
      unassignedCount += category.transactions.length;
      return;
    }

    category.subcategories.forEach((sub) => {
      if (sub.isUncategorized) {
        unassignedAmount += sub.amount;
        unassignedCount += sub.transactions.length;
        return;
      }

      items.push({
        categoryName: category.name,
        categoryEmoji: category.emoji,
        subcategoryName: sub.name,
        amount: sub.amount,
        percentOfCategory: sub.percentOfCategory,
        percentOfTotal: sub.percentOfTotal,
        transactions: sub.transactions,
      });
    });
  });

  items.sort((a, b) => b.amount - a.amount);

  return {
    totalExpense,
    items,
    unassignedAmount,
    unassignedCount,
  };
}
