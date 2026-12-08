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

test('buildMonthlyReportAnalytics computes history-based forecast, installment vs spot, per-subcategory tickets, and alphabetical statement with incomes first', () => {
  // Simulate Dec 8 with batch-entered bills (R$ 2.800 already logged); linear extrapolation would blow up to ~R$ 10.850!
  const decTransactions = [
    { id: '1', description: 'Zebra Estacionamento', type: 'Expense', amount: 100, category: '🚗 Carro', subcategory: 'Aplicativo', date: '2026-12-02' },
    { id: '2', description: 'Uber Trabalho', type: 'Expense', amount: 50, category: '🚗 Carro', subcategory: 'Aplicativo', date: '2026-12-03' },
    { id: '3', description: 'Troca de Óleo', type: 'Expense', amount: 600, category: '🚗 Carro', subcategory: 'Manutenção', credit_card_name: 'Nubank', installment_number: 1, total_installments: 4, date: '2026-12-04' },
    { id: '4', description: 'Aluguel', type: 'Expense', amount: 2050, category: '🏠 Contas de casa', subcategory: 'Moradia', is_recurring: true, date: '2026-12-05' },
    { id: '5', description: 'Salário Mensal', type: 'Income', amount: 8000, category: '💰 Salário', date: '2026-12-05' },
    { id: '6', description: 'Bônus Extra', type: 'Income', amount: 1000, category: '💰 Salário', date: '2026-12-06' },
  ];

  // Historical previous 3 months (Sep, Oct, Nov): ~R$ 3.550/mo (Contas 2050, Carro 500, Comida 1000)
  const makePastMonth = (m) => [
    { id: `p-${m}-1`, description: 'Aluguel', type: 'Expense', amount: 2050, category: '🏠 Contas de casa', subcategory: 'Moradia', date: `2026-${m}-05` },
    { id: `p-${m}-2`, description: 'Carro', type: 'Expense', amount: 500, category: '🚗 Carro', subcategory: 'Aplicativo', date: `2026-${m}-10` },
    { id: `p-${m}-3`, description: 'Mercado/Restaurante', type: 'Expense', amount: 1000, category: '🍕 Comida', subcategory: 'Delivery', date: `2026-${m}-15` },
  ];
  const historicalMonthsTransactions = [makePastMonth('11'), makePastMonth('10'), makePastMonth('09')];

  const budgetService = {
    getBudget: (cat) => (cat === 'Carro' ? 700 : cat === 'Contas de casa' ? 2500 : 0),
  };

  const analytics = buildMonthlyReportAnalytics({
    transactions: decTransactions,
    historicalMonthsTransactions,
    month: 12,
    year: 2026,
    isSplitByTwoEnabled: false,
    budgetService,
    now: new Date('2026-12-08T12:00:00Z'),
  });

  // Total income: 9000; Total expense: 2800
  assert.equal(analytics.totalIncome, 9000);
  assert.equal(analytics.totalExpense, 2800);
  assert.equal(analytics.balance, 6200);

  // Realistic history-based forecast: 2800 launched + 1000 pending habitual Comida = 3800 (NOT ~10.850!)
  assert.equal(analytics.activeHistoricalMonthCount, 3);
  assert.equal(analytics.historicalMonthlyAvg, 3550);
  assert.equal(analytics.estimatedPendingTotal, 1000);
  assert.equal(analytics.projectedExpense, 3800);
  assert.ok(analytics.projectedExpense < 5000, 'forecast must be grounded in prior months, not linear day extrapolation');

  // Installment vs Spot (all expenses are credit card)
  assert.equal(analytics.installmentTotalExpense, 600);
  assert.equal(analytics.spotTotalExpense, 2200);
  assert.ok(Math.abs(analytics.installmentSharePct + analytics.spotSharePct - 100) < 0.001);
  // Future commitment on Nubank: (4 - 1) * 600 = 1800 over 3 remaining months
  assert.equal(analytics.futureInstallmentsCommitment, 1800);
  assert.equal(analytics.cardsBreakdown.length, 1);
  assert.equal(analytics.cardsBreakdown[0].name, 'Nubank');
  assert.equal(analytics.cardsBreakdown[0].futureCommitment, 1800);
  assert.equal(analytics.cardsBreakdown[0].maxRemainingMonths, 3);

  // Per-subcategory ticket average inside Carro:
  // Manutenção: 600 / 1 = 600 (80% of Carro); Aplicativo: 150 / 2 = 75 (20% of Carro)
  const carroCat = analytics.enrichedCategories.find((c) => c.name === 'Carro');
  assert.ok(carroCat);
  const subManut = carroCat.subcategoriesDetailed.find((s) => s.name === 'Manutenção');
  const subApp = carroCat.subcategoriesDetailed.find((s) => s.name === 'Aplicativo');
  assert.equal(subManut.avgTicket, 600);
  assert.equal(Math.round(subManut.exactPercentOfCategory), 80);
  assert.equal(subApp.avgTicket, 75);
  assert.equal(Math.round(subApp.exactPercentOfCategory), 20);

  // Statement ordering: Incomes first alphabetically, then Expenses alphabetically
  const orderedDescriptions = analytics.enrichedTransactions.map((e) => `${e.tx.type}:${e.tx.description}`);
  assert.deepEqual(orderedDescriptions, [
    'Income:Bônus Extra',
    'Income:Salário Mensal',
    'Expense:Aluguel',
    'Expense:Troca de Óleo',
    'Expense:Uber Trabalho',
    'Expense:Zebra Estacionamento',
  ]);
});

test('Monthly PDF HTML applies all visual/content improvements, removes unwanted sections/tags, escapes XSS and handles popup blocking', async (t) => {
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
    {
      id: 'tx-inc',
      description: 'Salário',
      category: '💰 Salário',
      type: 'Income',
      amount: 5000,
      date: '2026-07-05',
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
    NotebookService: { getNotes: () => 'Nota secreta que não deve aparecer' },
    gamificationService: { onDataExported: () => { xpAwards += 1; } },
    showNotification: (message, type) => notifications.push({ message, type }),
  });

  dom.window.document.getElementById('export-pdf-btn').click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(xpAwards, 0);
  assert.equal(notifications.at(-1).type, 'warning');
  assert.match(notifications.at(-1).message, /pop-ups/i);

  // 2) Popup allowed -> awards XP and produces sanitized rich HTML with all requested improvements
  popupAllowed = true;
  dom.window.document.getElementById('export-pdf-btn').click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(xpAwards, 1);

  const html = await blobs.at(-1).text();

  // Removed tags & sections (Items 1, 3, 5, 7)
  assert.equal(html.includes('Dossiê Financeiro Mensal'), false);
  assert.equal(html.includes('Modo Integral (100%)'), false);
  assert.equal(html.includes('desp. efetivas'), false);
  assert.equal(html.includes('Ritmo Semanal'), false);
  assert.equal(html.includes('Notas &amp; Planejamento'), false);
  assert.equal(html.includes('Notas & Planejamento'), false);
  assert.equal(html.includes('Nota secreta que não deve aparecer'), false);
  assert.equal(html.includes('concentradas em cartão de crédito'), false);
  assert.equal(html.includes('no crédito'), false);

  // Included improvements (Items 3, 4, 6, 8)
  assert.match(html, /Parcelado vs\. À Vista/);
  assert.match(html, /Distribuição por Subcategoria/);
  assert.match(html, /Consumo da Categoria/);
  assert.match(html, /Ticket Médio/);
  assert.match(html, /receitas primeiro, em ordem alfabética/);
  assert.match(html, /01\/07\/2026/);
  assert.match(html, /Aderência aos Orçamentos Planejados/);

  // XSS escaping intact
  assert.equal(html.includes('<script>window.pwn=1</script>'), false);
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
  assert.ok(html.includes('&lt;script&gt;window.pwn=1&lt;/script&gt;'));
});

test('exportMonthlyPdfReport reserves popup window before awaiting historical months from TransactionService', async (t) => {
  const dom = new JSDOM('<!DOCTYPE html><body></body>');
  const reportDom = new JSDOM('');
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  t.after(() => {
    dom.window.close();
    reportDom.window.close();
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  });

  const ctxProxy = new Proxy({}, { get: () => () => {}, set: () => true });
  t.mock.method(dom.window.HTMLCanvasElement.prototype, 'getContext', () => ctxProxy);
  t.mock.method(dom.window.HTMLCanvasElement.prototype, 'toDataURL', () => 'data:image/png;base64,chart');

  const opened = [];
  const navigated = [];
  const blobs = [];
  const popup = {
    document: reportDom.window.document,
    closed: false,
    close() { this.closed = true; },
    location: { replace: (url) => navigated.push(url) },
  };
  t.mock.method(dom.window, 'open', (...args) => { opened.push(args); return popup; });
  t.mock.method(URL, 'createObjectURL', (b) => { blobs.push(b); return 'blob:monthly-async'; });
  t.mock.method(URL, 'revokeObjectURL', () => {});

  const fetchedPeriods = [];
  const mockTransactionService = {
    getCachedTransactions: () => null,
    getTransactions: async (y, m) => {
      fetchedPeriods.push(`${y}-${m}`);
      return [{ id: `h-${y}-${m}`, description: 'Mercado', type: 'Expense', amount: 900, category: '🛒 Mercado', date: `${y}-${String(m).padStart(2, '0')}-10` }];
    },
  };

  const result = await exportMonthlyPdfReport({
    transactions: [{ id: '1', description: 'Aluguel', type: 'Expense', amount: 1500, category: '🏠 Contas de casa', date: '2026-12-05' }],
    TransactionService: mockTransactionService,
    month: 12,
    year: 2026,
  });

  assert.equal(result, true);
  assert.deepEqual(opened, [['about:blank', '_blank']]);
  assert.deepEqual(fetchedPeriods, ['2026-11', '2026-10', '2026-9']);
  assert.deepEqual(navigated, ['blob:monthly-async']);
  const html = await blobs[0].text();
  assert.match(html, /Base 3m/);
});
