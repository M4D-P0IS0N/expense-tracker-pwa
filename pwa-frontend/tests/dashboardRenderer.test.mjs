import { describe, it } from "node:test";
import assert from "node:assert";
import {
  normalizeCategory,
  buildCategoryBreakdownData,
  buildSubcategoryRankingData,
} from "../src/utils/categoryUtils.js";

describe("Dashboard Renderer Category Grouping", () => {
  it("should group expenses with different emojis under fixed category name", () => {
    const expenses = [
      { category: "Comida 🍔", amount: 50, type: "Expense" },
      { category: "🍕 Comida", amount: 100, type: "Expense" },
      { category: "Comida", amount: 30, type: "Expense" },
      { category: "Carro 🚗", amount: 200, type: "Expense" },
      { category: "🆙 Bem estar/Casa", amount: 80, type: "Expense" },
    ];

    const categoryTotals = {};
    const categoryMeta = {};

    expenses.forEach((transaction) => {
      const norm = normalizeCategory(transaction.category);
      const key = norm.name;
      categoryTotals[key] = (categoryTotals[key] || 0) + transaction.amount;
      if (!categoryMeta[key]) {
        categoryMeta[key] = norm;
      }
    });

    assert.strictEqual(categoryTotals["Comida"], 180);
    assert.strictEqual(categoryMeta["Comida"].emoji, "🍕");

    assert.strictEqual(categoryTotals["Carro"], 200);
    assert.strictEqual(categoryMeta["Carro"].emoji, "🚗");

    assert.strictEqual(categoryTotals["Bem estar/Casa"], 80);
    assert.strictEqual(categoryMeta["Bem estar/Casa"].emoji, "🆙");
  });

  it("should build category breakdown with nested subcategories and uncategorized remainder", () => {
    const expenses = [
      { category: "🍕 Comida", subcategory: "Delivery", amount: 150, type: "Expense", date: "2026-07-10" },
      { category: "🍕 Comida", subcategory: "Delivery", amount: 50, type: "Expense", date: "2026-07-12" },
      { category: "🍕 Comida", subcategory: "Restaurante", amount: 100, type: "Expense", date: "2026-07-15" },
      { category: "🍕 Comida", subcategory: null, amount: 100, type: "Expense", date: "2026-07-16" },
      { category: "🚗 Carro", subcategory: null, amount: 200, type: "Expense", date: "2026-07-18" },
    ];

    const { totalExpense, categories } = buildCategoryBreakdownData(expenses, false);
    assert.strictEqual(totalExpense, 600);
    assert.strictEqual(categories.length, 2);

    const comida = categories[0];
    assert.strictEqual(comida.name, "Comida");
    assert.strictEqual(comida.amount, 400);
    assert.strictEqual(comida.hasSubcategories, true);
    assert.strictEqual(comida.subcategories.length, 3);
    assert.strictEqual(comida.subcategories[0].name, "Delivery");
    assert.strictEqual(comida.subcategories[0].amount, 200);
    assert.strictEqual(comida.subcategories[0].percentOfCategory, 50);
    assert.strictEqual(comida.subcategories[1].name, "Restaurante");
    assert.strictEqual(comida.subcategories[1].amount, 100);
    assert.strictEqual(comida.subcategories[1].percentOfCategory, 25);
    assert.strictEqual(comida.subcategories[2].isUncategorized, true);
    assert.strictEqual(comida.subcategories[2].name, "Sem subcategoria");
    assert.strictEqual(comida.subcategories[2].amount, 100);

    const carro = categories[1];
    assert.strictEqual(carro.name, "Carro");
    assert.strictEqual(carro.hasSubcategories, false);
    assert.strictEqual(carro.subcategories.length, 0);
  });

  it("should build flat subcategory ranking ordered by amount and track unassigned expenses", () => {
    const expenses = [
      { category: "🍕 Comida", subcategory: "Delivery", amount: 120, type: "Expense", date: "2026-07-10" },
      { category: "🚗 Carro", subcategory: "Combustível", amount: 300, type: "Expense", date: "2026-07-11" },
      { category: "🚗 Carro", subcategory: "Estacionamento", amount: 40, type: "Expense", date: "2026-07-12" },
      { category: "🛒 Mercado", subcategory: null, amount: 240, type: "Expense", date: "2026-07-13" },
    ];

    const ranking = buildSubcategoryRankingData(expenses, false);
    assert.strictEqual(ranking.totalExpense, 700);
    assert.strictEqual(ranking.items.length, 3);
    assert.strictEqual(ranking.items[0].subcategoryName, "Combustível");
    assert.strictEqual(ranking.items[0].categoryName, "Carro");
    assert.strictEqual(ranking.items[0].amount, 300);
    assert.strictEqual(ranking.items[1].subcategoryName, "Delivery");
    assert.strictEqual(ranking.items[2].subcategoryName, "Estacionamento");
    assert.strictEqual(ranking.unassignedAmount, 240);
    assert.strictEqual(ranking.unassignedCount, 1);
  });

  it("should respect split-by-two and third-party flags in subcategory aggregations", () => {
    const expenses = [
      { category: "🍕 Comida", subcategory: "Delivery", amount: 200, type: "Expense", date: "2026-07-10", is_split_by_2: true },
      { category: "🍕 Comida", subcategory: "Delivery", amount: 150, type: "Expense", date: "2026-07-11", is_third_party: true },
    ];

    const { totalExpense, categories } = buildCategoryBreakdownData(expenses, true);
    assert.strictEqual(totalExpense, 100);
    assert.strictEqual(categories[0].subcategories[0].amount, 100);
  });
});
