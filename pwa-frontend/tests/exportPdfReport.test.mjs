import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  getEffectiveTransactionAmount,
  shouldApplySplitByTwo,
  shouldIgnoreThirdParty,
} from '../src/utils/splitTransactionAmount.js';
import {
  buildMonthlyReportAnalytics,
  buildMonthlyPdfHtml,
  exportMonthlyPdfReport,
  parseReportDateParts,
} from '../src/modules/MonthlyPdfGenerator.js';
import { initExportManager } from '../src/modules/ExportManager.js';

test('PDF Export calculation logic: split-by-two and third party expenses', () => {
  const transactions = [
    {
      id: '1',
      description: 'Salário',
      type: 'Income',
      amount: 5000,
      date: '2026-06-10',
    },
    {
      id: '2',
      description: 'Supermercado Compartilhado',
      type: 'Expense',
      amount: 400,
      is_split_by_2: true,
      date: '2026-06-12',
    },
    {
      id: '3',
      description: 'Conta do Amigo',
      type: 'Expense',
      amount: 150,
      is_third_party: true,
      date: '2026-06-15',
    },
    {
      id: '4',
      description: 'Aluguel Pessoal',
      type: 'Expense',
      amount: 1000,
      date: '2026-06-05',
    },
  ];

  const isSplitByTwoEnabled = true;

  let totalIncome = 0;
  let totalExpense = 0;

  const processedRows = transactions.map((t) => {
    const effectiveAmount = getEffectiveTransactionAmount(t, isSplitByTwoEnabled);
    const isHalved = shouldApplySplitByTwo(t, isSplitByTwoEnabled);
    const isIgnoredThirdParty = shouldIgnoreThirdParty(t, isSplitByTwoEnabled);

    if (t.type === 'Income') {
      totalIncome += effectiveAmount;
    } else if (t.type === 'Expense') {
      totalExpense += effectiveAmount;
    }

    return {
      description: t.description,
      effectiveAmount,
      isHalved,
      isIgnoredThirdParty,
    };
  });

  assert.equal(processedRows[0].effectiveAmount, 5000);
  assert.equal(processedRows[0].isHalved, false);
  assert.equal(processedRows[0].isIgnoredThirdParty, false);

  assert.equal(processedRows[1].effectiveAmount, 200);
  assert.equal(processedRows[1].isHalved, true);

  assert.equal(processedRows[2].effectiveAmount, 0);
  assert.equal(processedRows[2].isIgnoredThirdParty, true);

  assert.equal(processedRows[3].effectiveAmount, 1000);

  assert.equal(totalIncome, 5000);
  assert.equal(totalExpense, 1200);
  assert.equal(totalIncome - totalExpense, 3800);
});

test('parseReportDateParts preserves exact UTC calendar date without day shift', () => {
  const isoOnly = parseReportDateParts('2026-06-01');
  assert.equal(isoOnly.formatted, '01/06/2026');
  assert.equal(isoOnly.day, 1);
  assert.equal(isoOnly.month, 6);

  const utcMidnight = parseReportDateParts('2026-09-01T00:00:00.000Z');
  assert.equal(utcMidnight.formatted, '01/09/2026');
  assert.equal(utcMidnight.day, 1);
  assert.equal(utcMidnight.month, 9);
});

test('buildMonthlyReportAnalytics computes savings rate, rigidity, credit share, budgets and weekly pacing', () => {
  const transactions = [
    { id: '1', description: 'Salário', type: 'Income', amount: 8000, category: '💰 Salário', date: '2026-07-05' },
    { id: '2', description: 'Aluguel', type: 'Expense', amount: 2000, category: '🏠 Contas de casa', subcategory: 'Moradia', is_recurring: true, date: '2026-07-06' },
    { id: '3', description: 'Notebook', type: 'Expense', amount: 500, category: '💻 Eletrônicos', credit_card_name: 'Nubank', installment_number: 2, total_installments: 10, date: '2026-07-14' },
    { id: '4', description: 'iFood Jantar', type: 'Expense', amount: 200, category: '🍕 Comida', subcategory: 'Delivery', credit_card_name: 'Nubank', is_split_by_2: true, date: '2026-07-20' },
    { id: '5', description: 'Compra Amigo', type: 'Expense', amount: 300, category: '🏷️ Geral', credit_card_name: 'Inter', is_third_party: true, date: '2026-07-25' },
  ];

  const budgetService = {
    getBudget: (cat) => (cat === 'Comida' ? 80 : cat === 'Contas de casa' ? 2500 : 0),
  };

  const analytics = buildMonthlyReportAnalytics({
    transactions,
    month: 7,
    year: 2026,
    isSplitByTwoEnabled: true,
    budgetService,
    notebookNote: 'Lembrar de revisar assinaturas',
    now: new Date('2026-08-10T12:00:00Z'),
  });

  // Effective expenses: 2000 + 500 + (200/2 = 100) + 0 = 2600; Gross = 3000 -> Relief = 400
  assert.equal(analytics.totalIncome, 8000);
  assert.equal(analytics.totalExpense, 2600);
  assert.equal(analytics.grossExpense, 3000);
  assert.equal(analytics.sharedReliefAmount, 400);
  assert.equal(analytics.balance, 5400);
  assert.equal(analytics.savingsRatePct, 67.5);

  // Rigidity: recurring (2000) + installment (500) = 2500 / 2600
  assert.equal(analytics.recurringExpense, 2000);
  assert.equal(analytics.installmentExpense, 500);
  assert.equal(analytics.variableExpense, 100);
  // Future remaining installments: (10 - 2) * 500 = 4000
  assert.equal(analytics.futureInstallmentsCommitment, 4000);

  // Credit share: 500 + 100 = 600 on Nubank (Inter had 0 effective)
  assert.equal(analytics.creditExpense, 600);
  assert.equal(analytics.cardsBreakdown.length, 1);
  assert.equal(analytics.cardsBreakdown[0].name, 'Nubank');

  // Budgets: Comida spent 100 against limit 80 -> over; Contas de casa spent 2000 against 2500 -> warn (80%)
  assert.equal(analytics.budgetRows.length, 2);
  assert.equal(analytics.budgetRows[0].level, 'over');
  assert.equal(analytics.budgetRows[1].level, 'warn');

  // Peak week: Sem 1 has 2000 (Aluguel on day 6)
  assert.equal(analytics.peakWeek.shortLabel, 'Sem 1');
  assert.equal(analytics.peakWeek.amount, 2000);
});

test('Monthly PDF HTML escapes XSS payloads and blocks XP award when popup is blocked', async (t) => {
  const dom = new JSDOM(`
    <select id="filter-month"><option value="7" selected>Jul</option></select>
    <select id="filter-year"><option value="2026" selected>2026</option></select>
    <button id="export-pdf-btn">PDF</button>
  `);
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  t.after(() => {
    dom.window.close();
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  });

  const ctxProxy = new Proxy({}, { get: () => () => {}, set: () => true });
  t.mock.method(dom.window.HTMLCanvasElement.prototype, 'getContext', () => ctxProxy);
  t.mock.method(dom.window.HTMLCanvasElement.prototype, 'toDataURL', () => 'data:image/png;base64,chart');

  const blobs = [];
  t.mock.method(URL, 'createObjectURL', (b) => {
    blobs.push(b);
    return 'blob:monthly-pdf';
  });
  t.mock.method(URL, 'revokeObjectURL', () => {});

  const xss = '<script>window.pwn=1</script><img src=x onerror=alert(1)>';
  const transactions = [
    {
      id: 'tx-xss',
      description: xss,
      category: xss,
      subcategory: xss,
      credit_card_name: xss,
      type: 'Expense',
      amount: 120,
      date: '2026-07-01',
    },
  ];

  // 1) Popup blocked -> returns false, shows warning, does not award XP
  let popupAllowed = false;
  t.mock.method(dom.window, 'open', () => (popupAllowed ? {} : null));

  let xpAwards = 0;
  const notifications = [];
  initExportManager({
    exportPdfBtn: dom.window.document.getElementById('export-pdf-btn'),
    getTransactions: () => transactions,
    BudgetService: { getBudget: () => 100 },
    NotebookService: { getNotes: () => xss },
    gamificationService: { onDataExported: () => { xpAwards += 1; } },
    showNotification: (message, type) => notifications.push({ message, type }),
  });

  dom.window.document.getElementById('export-pdf-btn').click();
  assert.equal(xpAwards, 0);
  assert.equal(notifications.at(-1).type, 'warning');
  assert.match(notifications.at(-1).message, /pop-ups/i);

  // 2) Popup allowed -> awards XP and produces sanitized rich HTML
  popupAllowed = true;
  dom.window.document.getElementById('export-pdf-btn').click();
  assert.equal(xpAwards, 1);

  const html = await blobs.at(-1).text();
  assert.match(html, /Dossiê Financeiro Mensal/);
  assert.match(html, /01\/07\/2026/);
  assert.match(html, /Aderência aos Orçamentos Planejados/);
  assert.equal(html.includes('<script>window.pwn=1</script>'), false);
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
  assert.ok(html.includes('&lt;script&gt;window.pwn=1&lt;/script&gt;'));
});
