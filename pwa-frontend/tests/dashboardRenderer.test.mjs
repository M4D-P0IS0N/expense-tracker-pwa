import { describe, it } from "node:test";
import assert from "node:assert";
import { JSDOM } from "jsdom";
import {
  normalizeCategory,
  buildCategoryBreakdownData,
  buildSubcategoryRankingData,
} from "../src/utils/categoryUtils.js";
import { renderDashboardSection } from "../src/modules/DashboardRenderer.js";
import {
  computeFutureProjection,
  computeMonthlyPulse,
  computeNetWorthBreakdown,
  computePaymentBreakdown,
  getPreviousMonthPeriods,
} from "../src/utils/dashboardAnalytics.js";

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

  it("should scope category composition tooltip group strictly to the graphic bar, outside the subcategory toggle button", async () => {
    const dom = new JSDOM(`
      <div id="dash-cat-view-toggle">
        <button class="dash-cat-view-btn" data-cat-view="categories">Categorias</button>
        <button class="dash-cat-view-btn" data-cat-view="subcategories">Subcategorias</button>
      </div>
      <div id="dash-categories"></div>
      <div id="dash-credit-cards"></div>
      <div id="dash-future-expenses"></div>
      <div id="dash-forecast" class="text-white"></div>
      <div id="dash-daily-expense" class="hidden"></div>
      <div id="dash-insights"></div>
      <div id="dash-networth" class="text-white"></div>
      <div id="dash-networth-trend" class="text-accent-green"></div>
      <select id="filter-month"><option value="7" selected>Julho</option></select>
      <select id="filter-year"><option value="2026" selected>2026</option></select>
    `);

    const prevDocument = global.document;
    global.document = dom.window.document;

    try {
      const dashCategories = dom.window.document.getElementById("dash-categories");
      await renderDashboardSection({
        transactions: [
          { description: "Uber", amount: 50, type: "Expense", category: "🚗 Carro", subcategory: "Aplicativo", date: "2026-07-10" },
        ],
        budgetService: { getBudget: () => 0 },
        transactionService: {
          getTransactions: async () => [],
          getNetWorth: async () => 1000,
        },
        renderSavingsGoals: () => {},
        dashCategories,
        dashCreditCards: dom.window.document.getElementById("dash-credit-cards"),
        dashForecast: dom.window.document.getElementById("dash-forecast"),
        dashInsights: dom.window.document.getElementById("dash-insights"),
        dashNetworth: dom.window.document.getElementById("dash-networth"),
        dashNetworthTrend: dom.window.document.getElementById("dash-networth-trend"),
        filterMonthEl: dom.window.document.getElementById("filter-month"),
        filterYearEl: dom.window.document.getElementById("filter-year"),
        isSplitByTwoEnabled: false,
        getElementById: (id) => dom.window.document.getElementById(id),
      });

      const subcatToggle = dashCategories.querySelector(".dash-subcat-toggle");
      const barTrigger = dashCategories.querySelector(".dashboard-bar-trigger");
      const barGroup = barTrigger.closest(".group");

      assert.ok(subcatToggle, "subcategory toggle should be rendered");
      assert.ok(barGroup, "bar trigger should be inside .group");
      assert.strictEqual(subcatToggle.closest(".group"), null, "subcategory toggle must NOT be inside the tooltip .group");
      assert.ok(barGroup.querySelector(".invisible"), "composition tooltip must be inside the bar .group");
    } finally {
      global.document = prevDocument;
    }
  });

  it("should compute history-based monthly forecast, credit-card-only breakdown, exact 1-to-1 SVG donut and opaque composition popover", async () => {
    const prevPeriods = getPreviousMonthPeriods(2026, 1, 3);
    assert.deepStrictEqual(prevPeriods, [
      { year: 2025, month: 12 },
      { year: 2025, month: 11 },
      { year: 2025, month: 10 },
    ]);

    const historicalMonthsTransactions = [
      [
        { amount: 1200, type: "Expense", category: "🏠 Casa" },
        { amount: 400, type: "Expense", category: "🛒 Mercado" },
        { amount: 250, type: "Expense", category: "🎮 Lazer" },
      ],
      [
        { amount: 1400, type: "Expense", category: "🏠 Casa" },
        { amount: 600, type: "Expense", category: "🛒 Mercado" },
      ],
      [
        { amount: 1300, type: "Expense", category: "🏠 Casa" },
        { amount: 500, type: "Expense", category: "🛒 Mercado" },
      ],
    ];

    // Current month: Casa not yet logged (avg 1300), Mercado partially logged (200 vs avg 500 -> 300 pending),
    // Lazer only appeared in 1 of 3 months so it is NOT habitual.
    const pulse = computeMonthlyPulse({
      income: 6000,
      totalExpense: 2400,
      expenses: [
        { amount: 1400, type: "Expense", category: "🚗 Carro", is_recurring: true },
        { amount: 600, type: "Expense", category: "📱 Eletrônicos", total_installments: 5, installment_number: 2 },
        { amount: 200, type: "Expense", category: "🛒 Mercado" },
        { amount: 200, type: "Expense", category: "🍕 Comida" },
      ],
      historicalMonthsTransactions,
      selectedMonth: 7,
      selectedYear: 2026,
      now: new Date("2026-07-15T12:00:00Z"),
    });

    assert.strictEqual(pulse.isCurrentMonth, true);
    assert.strictEqual(pulse.isClosedPastMonth, false);
    assert.strictEqual(pulse.activeHistoricalMonthCount, 3);
    assert.strictEqual(pulse.estimatedPendingTotal, 1600);
    assert.strictEqual(pulse.forecast, 4000);
    assert.strictEqual(pulse.pendingCategories.length, 2);
    assert.strictEqual(pulse.pendingCategories[0].name, "Casa");
    assert.strictEqual(pulse.pendingCategories[0].missingEstimate, 1300);
    assert.strictEqual(pulse.pendingCategories[1].name, "Mercado");
    assert.strictEqual(pulse.pendingCategories[1].missingEstimate, 300);
    assert.strictEqual(pulse.savingsRatePct, 60);
    assert.strictEqual(Math.round(pulse.rigidityPct), 83);

    // Closed past month must NOT add pending historical estimates
    const pastPulse = computeMonthlyPulse({
      income: 6000,
      totalExpense: 1800,
      expenses: [{ amount: 1800, type: "Expense", category: "🚗 Carro" }],
      historicalMonthsTransactions,
      selectedMonth: 5,
      selectedYear: 2026,
      now: new Date("2026-07-15T12:00:00Z"),
    });
    assert.strictEqual(pastPulse.isClosedPastMonth, true);
    assert.strictEqual(pastPulse.estimatedPendingTotal, 0);
    assert.strictEqual(pastPulse.forecast, 1800);

    const split = computeNetWorthBreakdown(10000, 3500);
    assert.strictEqual(split.freeBalance, 6500);
    assert.strictEqual(split.goalsPct, 35);
    assert.strictEqual(split.freePct, 65);

    const future = computeFutureProjection({
      expenses: [
        { description: "Notebook", amount: 500, type: "Expense", total_installments: 3, installment_number: 2, date: "2026-07-10" },
        { description: "Aluguel", amount: 1500, type: "Expense", is_recurring: true, date: "2026-07-05" },
      ],
      selectedMonth: 7,
      selectedYear: 2026,
    });

    assert.strictEqual(future.months.length, 1);
    assert.strictEqual(future.months[0].label, "AGO/2026");
    assert.strictEqual(future.months[0].total, 2000);
    assert.ok(future.nextRelief);
    assert.strictEqual(future.nextRelief.reliefMonthLabel, "SET/2026");
    assert.strictEqual(future.nextRelief.freedAmount, 500);

    // Credit-card-only breakdown (excludes non-credit expenses and compares cards against each other)
    const payments = computePaymentBreakdown(
      [
        { amount: 600, type: "Expense", credit_card_name: "Nubank", total_installments: 3, installment_number: 1 },
        { amount: 200, type: "Expense", credit_card_name: "Itaú" },
        { amount: 400, type: "Expense" },
      ],
      1200,
      false
    );
    assert.strictEqual(payments.creditTotal, 800);
    assert.strictEqual(payments.cards.length, 2);
    assert.strictEqual(payments.cards[0].name, "Nubank");
    assert.strictEqual(payments.cards[0].percentOfCredit, 75);
    assert.strictEqual(payments.cards[0].installmentSharePct, 100);
    assert.strictEqual(payments.cards[1].name, "Itaú");
    assert.strictEqual(payments.cards[1].percentOfCredit, 25);

    const dom = new JSDOM(`
      <div id="dash-cat-view-toggle">
        <span id="dash-cat-seg-pill"></span>
        <button class="dash-cat-view-btn" data-cat-view="categories">Categorias</button>
        <button class="dash-cat-view-btn" data-cat-view="subcategories">Subcategorias</button>
      </div>
      <div id="dash-categories-visual"></div>
      <div id="dash-categories"></div>
      <div id="dash-cards-total-badge"></div>
      <div id="dash-credit-cards"></div>
      <div id="dash-future-expenses"></div>
      <div id="dash-forecast" class="text-white"></div>
      <div id="dash-daily-expense" class="hidden"></div>
      <div id="dash-pacing-badge"></div>
      <div id="dash-burn-fill"></div>
      <div id="dash-burn-pending-fill"></div>
      <div id="dash-burn-caption"></div>
      <div id="dash-safe-allowance"></div>
      <div id="dash-kpi-savings-rate"></div>
      <div id="dash-kpi-rigidity"></div>
      <div id="dash-kpi-ticket"></div>
      <div id="dash-nw-free-bar"></div>
      <div id="dash-nw-goals-bar"></div>
      <div id="dash-nw-free-label"></div>
      <div id="dash-nw-goals-label"></div>
      <div id="dash-insights"></div>
      <div id="dash-networth" class="text-white"></div>
      <div id="dash-networth-trend" class="text-accent-green"></div>
      <select id="filter-month"><option value="7" selected>Julho</option></select>
      <select id="filter-year"><option value="2026" selected>2026</option></select>
    `, { url: "https://example.test/" });

    const prevDoc = global.document;
    const prevWin = global.window;
    global.document = dom.window.document;
    global.window = dom.window;

    try {
      let clickedCard = null;
      // 8 distinct categories to verify 1-to-1 donut parity (zero hidden "Outras" slice)
      await renderDashboardSection({
        transactions: [
          { description: "Salário", amount: 5000, type: "Income", category: "💰 Salário", date: "2026-07-05" },
          { description: "Uber", amount: 300, type: "Expense", category: "🚗 Carro", subcategory: "App", credit_card_name: "Nubank", date: "2026-07-10" },
          { description: "Aluguel", amount: 250, type: "Expense", category: "🏠 Casa", date: "2026-07-02" },
          { description: "Mercado", amount: 200, type: "Expense", category: "🛒 Mercado", credit_card_name: "Itaú", date: "2026-07-03" },
          { description: "Almoço", amount: 150, type: "Expense", category: "🍕 Comida", date: "2026-07-04" },
          { description: "Farmácia", amount: 120, type: "Expense", category: "💊 Saúde", date: "2026-07-06" },
          { description: "Cinema", amount: 90, type: "Expense", category: "🎮 Lazer", date: "2026-07-07" },
          { description: "Curso", amount: 70, type: "Expense", category: "📚 Educação", date: "2026-07-08" },
          { description: "Petshop", amount: 50, type: "Expense", category: "🐾 Pet", date: "2026-07-09" },
        ],
        budgetService: { getBudget: (c) => (c === "Carro" ? 100 : 0) },
        transactionService: { getTransactions: async () => [], getNetWorth: async () => 4000 },
        savingsService: { getTotalSaved: () => 1000 },
        renderSavingsGoals: () => {},
        dashCategories: dom.window.document.getElementById("dash-categories"),
        dashCreditCards: dom.window.document.getElementById("dash-credit-cards"),
        dashForecast: dom.window.document.getElementById("dash-forecast"),
        dashInsights: dom.window.document.getElementById("dash-insights"),
        dashNetworth: dom.window.document.getElementById("dash-networth"),
        dashNetworthTrend: dom.window.document.getElementById("dash-networth-trend"),
        filterMonthEl: dom.window.document.getElementById("filter-month"),
        filterYearEl: dom.window.document.getElementById("filter-year"),
        isSplitByTwoEnabled: false,
        getElementById: (id) => dom.window.document.getElementById(id),
        onSelectCardFilter: (card) => { clickedCard = card; },
      });

      // Exact SVG <path> Donut segments match legend pills and category rows 1-to-1 (all 8, no "Outras")
      const donutSegments = dom.window.document.querySelectorAll("path.dash-donut-segment");
      const legendPills = dom.window.document.querySelectorAll("[data-donut-legend]");
      const categoryRows = dom.window.document.querySelectorAll(".dash-category-item");
      assert.strictEqual(donutSegments.length, 8);
      assert.strictEqual(legendPills.length, 8);
      assert.strictEqual(categoryRows.length, 8);
      assert.strictEqual(dom.window.document.querySelector('[data-donut-cat="Outras"]'), null);

      // Opaque popover class present inside bar .group
      const popover = dom.window.document.querySelector(".group .dash-composition-popover.invisible");
      assert.ok(popover, "opaque composition popover should be rendered inside bar .group");

      // Accordion toggles .is-open cleanly
      const toggleBtn = dom.window.document.querySelector(".dash-subcat-toggle");
      const collapseEl = dom.window.document.querySelector(".dash-subcat-collapse");
      assert.strictEqual(collapseEl.classList.contains("is-open"), false);
      toggleBtn.click();
      assert.strictEqual(collapseEl.classList.contains("is-open"), true);

      // Credit-card-only panel shows total credit badge (300 + 200 = 500), compares cards to each other (60% / 40%) and omits Pix/Débito bar
      assert.match(dom.window.document.getElementById("dash-cards-total-badge").textContent, /500,00/);
      const cardsText = dom.window.document.getElementById("dash-credit-cards").textContent;
      assert.doesNotMatch(cardsText, /Pix|Débito/i);
      assert.match(cardsText, /\(60%\)/);
      assert.match(cardsText, /\(40%\)/);

      // Card jump callback triggers on click
      const cardRow = dom.window.document.querySelector("[data-card-jump='Nubank']");
      assert.ok(cardRow);
      cardRow.click();
      assert.strictEqual(clickedCard, "Nubank");

      // Net worth liquidity split rendered
      assert.match(dom.window.document.getElementById("dash-nw-free-label").textContent, /3\.000,00/);
      assert.match(dom.window.document.getElementById("dash-nw-goals-label").textContent, /1\.000,00/);
    } finally {
      global.document = prevDoc;
      global.window = prevWin;
      dom.window.close();
    }
  });
});
