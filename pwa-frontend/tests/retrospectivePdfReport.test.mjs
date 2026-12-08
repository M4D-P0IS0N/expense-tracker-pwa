import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  exportRetrospectivePdfReport,
  buildRetrospectiveAnalytics,
  buildRetrospectivePdfHtml,
} from '../src/modules/RetrospectivePdfGenerator.js';
import { initExportManager } from '../src/modules/ExportManager.js';

function setup(t) {
  const app = new JSDOM('<button id="retrospective">Retrospectiva</button>');
  const report = new JSDOM('');
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  globalThis.window = app.window;
  globalThis.document = app.window.document;
  t.after(() => {
    app.window.close();
    report.window.close();
    globalThis.window = previousWindow;
    globalThis.document = previousDocument;
  });
  const drawnTexts = [];
  const context = new Proxy({}, {
    get: (_target, prop) => {
      if (prop === 'fillText') {
        return (text, ...rest) => {
          drawnTexts.push(String(text));
          return rest;
        };
      }
      return () => {};
    },
    set: () => true,
  });
  t.mock.method(app.window.HTMLCanvasElement.prototype, 'getContext', () => context);
  t.mock.method(app.window.HTMLCanvasElement.prototype, 'toDataURL', () => 'data:image/png;base64,fixture');
  const notifications = [];
  const opened = [];
  const navigated = [];
  const blobs = [];
  let closed = false;
  let closeCount = 0;
  const popup = {
    document: report.window.document,
    get closed() { return closed; },
    close() { closed = true; closeCount++; },
    location: { replace: url => navigated.push(url) },
  };
  t.mock.method(app.window, 'open', (...args) => { opened.push(args); return popup; });
  t.mock.method(URL, 'createObjectURL', blob => { blobs.push(blob); return 'blob:report'; });
  t.mock.method(URL, 'revokeObjectURL', () => {});
  const transactions = [{
    date: `${new Date().getFullYear()}-01-10`, description: 'Receita de teste',
    type: 'Income', amount: 2000, category: 'Salário',
  }];
  const options = {
    TransactionService: { getAllTransactions: async () => transactions },
    getTransactions: () => transactions,
    showNotification: (message, type) => notifications.push({ message, type }),
  };
  return { app, report, popup, opened, navigated, blobs, notifications, options, drawnTexts,
    get closeCount() { return closeCount; } };
}

test('opens the report during the click, before awaiting transaction data', async t => {
  const fixture = setup(t);
  let resolveTransactions;
  fixture.options.TransactionService.getAllTransactions = () => new Promise(resolve => { resolveTransactions = resolve; });
  const pending = exportRetrospectivePdfReport(fixture.options);
  const openedBeforeData = [...fixture.opened];
  const loadingText = fixture.report.window.document.body.textContent;
  resolveTransactions(fixture.options.getTransactions());
  const result = await pending;

  assert.deepEqual(openedBeforeData, [['about:blank', '_blank']]);
  assert.match(loadingText, /Gerando Retrospectiva/);
  assert.equal(result, true);
  assert.equal(fixture.opened.length, 1, 'uses the reserved window rather than opening another popup');
  assert.deepEqual(fixture.navigated, ['blob:report']);
  assert.equal(fixture.blobs[0].type, 'text/html;charset=utf-8');
  const html = await fixture.blobs[0].text();
  assert.match(html, /Retrospectiva Financeira/);
  assert.match(html, /Imprimir \/ Salvar PDF/);
  assert.match(html, /onload="window.print\(\)"/);
  assert.equal(fixture.notifications.at(-1).type, 'success');
});

test('a blocked popup produces a warning without fetching data or reporting success', async t => {
  const fixture = setup(t);
  t.mock.method(fixture.app.window, 'open', () => null);
  const fetchData = t.mock.method(fixture.options.TransactionService, 'getAllTransactions');
  assert.equal(await exportRetrospectivePdfReport(fixture.options), false);
  assert.equal(fetchData.mock.callCount(), 0);
  assert.equal(fixture.blobs.length, 0);
  assert.equal(fixture.notifications.at(-1).type, 'warning');
  assert.match(fixture.notifications.at(-1).message, /Permita.*pop-ups/);
});

test('closes the loading window when there are no transactions', async t => {
  const fixture = setup(t);
  fixture.options.TransactionService.getAllTransactions = async () => [];
  fixture.options.getTransactions = () => [];
  assert.equal(await exportRetrospectivePdfReport(fixture.options), false);
  assert.equal(fixture.closeCount, 1);
  assert.equal(fixture.blobs.length, 0);
  assert.equal(fixture.notifications.at(-1).type, 'warning');
});

test('does not report success if the loading window was closed while fetching', async t => {
  const fixture = setup(t);
  fixture.options.TransactionService.getAllTransactions = async () => {
    fixture.popup.close();
    return fixture.options.getTransactions();
  };
  assert.equal(await exportRetrospectivePdfReport(fixture.options), false);
  assert.equal(fixture.blobs.length, 0);
  assert.equal(fixture.notifications.at(-1).type, 'warning');
  assert.match(fixture.notifications.at(-1).message, /fechada/);
});

test('closes the loading window and reports a generation error', async t => {
  const fixture = setup(t);
  t.mock.method(console, 'error', () => {});
  t.mock.method(fixture.app.window.HTMLCanvasElement.prototype, 'getContext', () => { throw new Error('Canvas failure'); });
  assert.equal(await exportRetrospectivePdfReport(fixture.options), false);
  assert.equal(fixture.closeCount, 1);
  assert.equal(fixture.notifications.at(-1).type, 'error');
});

test('retains the local fallback when fetching transactions fails', async t => {
  const fixture = setup(t);
  t.mock.method(console, 'warn', () => {});
  fixture.options.TransactionService.getAllTransactions = async () => { throw new Error('Offline'); };
  assert.equal(await exportRetrospectivePdfReport(fixture.options), true);
  assert.deepEqual(fixture.navigated, ['blob:report']);
  assert.equal(fixture.notifications.at(-1).type, 'success');
});

test('the export button awards XP only after opening the generated report', async t => {
  const fixture = setup(t);
  const exportRetrospectiveBtn = fixture.app.window.document.getElementById('retrospective');
  let resolveTransactions;
  fixture.options.TransactionService.getAllTransactions = () => new Promise(resolve => { resolveTransactions = resolve; });
  let rewarded = 0;
  let avatarUpdates = 0;
  initExportManager({ ...fixture.options, exportRetrospectiveBtn,
    gamificationService: { onDataExported: () => rewarded++ },
    updateAvatarUI: () => avatarUpdates++,
  });
  exportRetrospectiveBtn.click();
  const rewardedBeforeData = rewarded;
  const disabledWhileFetching = exportRetrospectiveBtn.disabled;
  resolveTransactions(fixture.options.getTransactions());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rewardedBeforeData, 0);
  assert.equal(disabledWhileFetching, true);
  assert.equal(exportRetrospectiveBtn.disabled, false);
  assert.equal(rewarded, 1);
  assert.equal(avatarUpdates, 1);

  t.mock.method(fixture.app.window, 'open', () => null);
  exportRetrospectiveBtn.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rewarded, 1, 'blocked exports do not award XP');
  assert.equal(avatarUpdates, 1);
});

test('buildRetrospectiveAnalytics computes subcategory tickets, annual subcategory evolution, installment vs spot, Y-axis values, removes deprecated labels and escapes HTML', t => {
  const fixture = setup(t);
  const malicious = '<img src=x onerror=alert(1)>';
  const sampleTxs = [
    { date: '2025-01-10', description: 'Salário Jan', type: 'Income', amount: 5000, category: '💰 Salário' },
    { date: '2025-01-15', description: 'Aluguel Jan', type: 'Expense', amount: 2000, category: '🏠 Contas de casa', subcategory: 'Aluguel', is_recurring: true },
    { date: '2025-01-20', description: 'Uber Jan', type: 'Expense', amount: 100, category: '🚗 Carro', subcategory: 'Aplicativo' },
    { date: '2025-02-10', description: 'Salário Fev', type: 'Income', amount: 5000, category: '💰 Salário' },
    { date: '2025-02-18', description: malicious, type: 'Expense', amount: 3000, category: '💻 Eletrônicos', subcategory: malicious, credit_card_name: 'Nubank', installment_number: 1, total_installments: 3 },
    { date: '2025-03-10', description: 'Salário Mar', type: 'Income', amount: 2000, category: '💰 Salário' },
    { date: '2025-03-20', description: 'Revisão', type: 'Expense', amount: 3000, category: '🚗 Carro', subcategory: 'Manutenção', credit_card_name: 'Nubank' },
    { date: '2025-03-25', description: 'Uber Mar', type: 'Expense', amount: 300, category: '🚗 Carro', subcategory: 'Aplicativo' },
    { date: '2025-03-28', description: 'Uber Mar 2', type: 'Expense', amount: 100, category: '🚗 Carro', subcategory: 'Aplicativo' },
  ];

  const analytics = buildRetrospectiveAnalytics({
    allTransactions: sampleTxs,
    selectedYear: 2025,
    isSplitByTwoEnabled: false,
    now: new Date('2026-07-15T12:00:00Z'),
  });

  // Past year analyzes all 12 months
  assert.equal(analytics.targetYear, 2025);
  assert.equal(analytics.endMonthNumber, 12);
  assert.equal(analytics.totalYearIncome, 12000);
  assert.equal(analytics.totalYearExpense, 8500);
  assert.equal(analytics.totalYearBalance, 3500);
  assert.equal(analytics.activeMonthsCount, 3);
  assert.equal(analytics.surplusMonthsCount, 2);
  assert.equal(analytics.deficitMonthsCount, 1);
  assert.equal(analytics.maxSurplusStreak, 2);

  // Cumulative balance progression: Jan +2900, Feb +4900, Mar +3500
  assert.equal(analytics.monthlyStats[0].cumulativeBalance, 2900);
  assert.equal(analytics.monthlyStats[1].cumulativeBalance, 4900);
  assert.equal(analytics.monthlyStats[2].cumulativeBalance, 3500);

  // Installment vs Spot (all expenses are credit card)
  assert.equal(analytics.installmentTotalExpense, 3000);
  assert.equal(analytics.spotTotalExpense, 5500);
  assert.ok(Math.abs(analytics.installmentSharePct + analytics.spotSharePct - 100) < 0.001);

  // Modalities & cards
  assert.equal(analytics.recurringExpense, 2000);
  assert.equal(analytics.installmentExpense, 3000);
  assert.equal(analytics.variableExpense, 3500);
  assert.equal(analytics.cardsBreakdown[0].name, 'Nubank');
  assert.equal(analytics.cardsBreakdown[0].amount, 6000);

  // Subcategory ticket average & annual evolution inside Carro
  // Aplicativo: Jan=100 (1 tx), Mar=400 (2 txs) => total 500, 3 txs => ticket ~166.67, peak Mar (400), trend +300%
  const carroCat = analytics.enrichedCategories.find(c => c.name === 'Carro');
  assert.ok(carroCat);
  const subApp = carroCat.subcategoriesDetailed.find(s => s.name === 'Aplicativo');
  assert.ok(subApp);
  assert.equal(subApp.activeCount, 3);
  assert.ok(Math.abs(subApp.avgTicket - (500 / 3)) < 0.01);
  assert.equal(subApp.evolution.monthlySeries[0], 100);
  assert.equal(subApp.evolution.monthlySeries[2], 400);
  assert.equal(subApp.evolution.peakMonthName, 'Mar');
  assert.equal(subApp.evolution.peakAmount, 400);
  assert.equal(subApp.evolution.trendDeltaPct, 300);

  const html = buildRetrospectivePdfHtml(analytics);

  // Item 1: Removed tag & launch/active-months subtitle
  assert.equal(html.includes('Dossiê Anual Consolidado'), false);
  assert.equal(html.includes('lançamentos analisados'), false);
  assert.equal(html.includes('meses com movimentação'), false);

  // Item 2: Revised KPI cards & insights (no daily burn, no "% crédito")
  assert.equal(html.includes('Ritmo Diário'), false);
  assert.equal(html.includes('Foco Top 3 & Crédito'), false);
  assert.equal(html.includes('cartões de crédito concentraram'), false);
  assert.match(html, /Parcelado vs\. À Vista/);
  assert.match(html, /Concentração Top 3/);

  // Item 3: Monthly evolution bar chart renders R$ currency Y-axis and exact aligned Rec/Desp values
  assert.ok(fixture.drawnTexts.some(txt => /^R\$ [\d.]+$/.test(txt)), 'Y-axis should draw formatted R$ currency values');
  assert.ok(fixture.drawnTexts.includes('Rec (R$)'));
  assert.ok(fixture.drawnTexts.includes('Desp (R$)'));
  assert.ok(fixture.drawnTexts.includes('5.000'));
  assert.ok(fixture.drawnTexts.includes('3.400'));

  // Item 4 & 5: Subcategory chart, distribution ranking, per-subcategory ticket, category consumption bar & annual evolution sparkline
  assert.match(html, /Retrospectiva Financeira 2025/);
  assert.match(html, /Distribuição Anual por Subcategoria/);
  assert.match(html, /Distribuição das Principais Subcategorias/);
  assert.match(html, /Consumo da Cat\./);
  assert.match(html, /Evolução no Ano/);
  assert.match(html, /<svg[^>]+Evolução mensal ao longo do ano/);
  assert.match(html, /Curva de Resultado Líquido Acumulado/);
  assert.match(html, /Raio-X por Modalidade & Parcelamento/);

  // XSS escaping intact
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});
