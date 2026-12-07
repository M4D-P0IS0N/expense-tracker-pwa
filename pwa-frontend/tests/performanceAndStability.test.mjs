import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  addUtcMonthsToParts,
  formatDateBR,
  parseUtcDateParts,
} from '../src/utils/dateUtils.js';
import { AuthService } from '../src/services/AuthService.js';
import { TransactionService } from '../src/services/TransactionService.js';
import { SavingsService } from '../src/services/SavingsService.js';
import { GamificationService } from '../src/services/GamificationService.js';
import { supabase } from '../src/services/supabaseClient.js';
import { accountStorage, setStorageAccount } from '../src/services/accountStorage.js';
import { applyTheme, initThemeManager } from '../src/modules/ThemeManager.js';
import { renderDashboardSection } from '../src/modules/DashboardRenderer.js';

test('dateUtils handles ISO dates and full UTC timestamps without day shift or NaN', () => {
  assert.equal(formatDateBR('2026-07-01'), '01/07/2026');
  assert.equal(formatDateBR('2026-07-10T12:00:00.000Z'), '10/07/2026');
  assert.equal(formatDateBR('2026-09-01T00:00:00.000Z'), '01/09/2026');
  assert.equal(formatDateBR(null), '--/--/----');

  const jan31 = parseUtcDateParts('2026-01-31');
  const feb = addUtcMonthsToParts(jan31, 1);
  assert.equal(feb.year, 2026);
  assert.equal(feb.month, 2);
  assert.equal(feb.day, 28);
  assert.equal(feb.isoString, '2026-02-28T12:00:00.000Z');
});

test('AuthService.getSession deduplicates concurrent in-flight session requests', async (t) => {
  AuthService.clearSessionCache();
  let underlyingCalls = 0;
  t.mock.method(supabase.auth, 'getSession', async () => {
    underlyingCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return { data: { session: { user: { id: 'u-concurrent' } } }, error: null };
  });

  const results = await Promise.all([
    AuthService.getSession(),
    AuthService.getSession(),
    AuthService.getSession(),
    AuthService.getSession(),
  ]);

  assert.equal(underlyingCalls, 1);
  results.forEach((res) => assert.equal(res.user.id, 'u-concurrent'));
  AuthService.clearSessionCache();
});

test('TransactionService caches visited months for instant switching and invalidates on write', async (t) => {
  const dom = new JSDOM('', { url: 'https://example.test/' });
  globalThis.localStorage = dom.window.localStorage;
  setStorageAccount('user-cache');
  TransactionService.invalidateCache();

  t.mock.method(AuthService, 'getSession', async () => ({ user: { id: 'user-cache' } }));

  let dbReads = 0;
  const rows = [
    { id: '11111111-1111-4111-8111-111111111111', description: 'Café', amount: 15, type: 'Expense', category: 'Comida', date: '2026-08-10T12:00:00.000Z' },
  ];

  t.mock.method(supabase, 'from', (table) => {
    if (table === 'transactions') {
      const chain = {
        select: () => chain,
        eq: () => chain,
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        range: async (from) => {
          if (from === 0) dbReads += 1;
          return { data: from === 0 ? rows : [], error: null };
        },
        delete: () => ({ eq: async () => ({ error: null }) }),
      };
      return chain;
    }
    return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
  });

  const first = await TransactionService.getTransactions(2026, 8);
  assert.equal(first.length, 1);
  assert.equal(dbReads, 1);

  // Instant memory cache hit
  const syncHit = TransactionService.getCachedTransactions(2026, 8);
  assert.equal(syncHit.length, 1);

  const second = await TransactionService.getTransactions(2026, 8);
  assert.equal(second.length, 1);
  assert.equal(dbReads, 1, 'second month switch must reuse memory cache without hitting network');

  // Mutation invalidates cache
  await TransactionService.deleteTransaction('11111111-1111-4111-8111-111111111111');
  assert.equal(TransactionService.getCachedTransactions(2026, 8), null);

  await TransactionService.getTransactions(2026, 8);
  assert.equal(dbReads, 2, 'after mutation, next read fetches fresh data');
  dom.window.close();
});

test('ThemeManager scopes theme preference per authenticated account', () => {
  const dom = new JSDOM(`
    <button id="theme-selector-btn"></button>
    <div id="theme-dropdown" class="hidden">
      <button class="theme-opt-btn" data-theme-opt="default"><span class="check-icon"></span></button>
      <button class="theme-opt-btn" data-theme-opt="schematic"><span class="check-icon hidden"></span></button>
    </div>
  `, { url: 'https://example.test/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.CustomEvent = dom.window.CustomEvent;

  setStorageAccount('acc-1');
  applyTheme('schematic');
  assert.equal(accountStorage.getItem('expense_tracker_design_theme'), 'schematic');

  setStorageAccount('acc-2');
  applyTheme('default');
  assert.equal(accountStorage.getItem('expense_tracker_design_theme'), 'default');

  setStorageAccount('acc-1');
  initThemeManager();
  assert.equal(dom.window.document.documentElement.getAttribute('data-theme'), 'schematic');
  dom.window.close();
});

test('SavingsService syncWithCloud merges cloud rows while preserving local emoji icons', async (t) => {
  const dom = new JSDOM('', { url: 'https://example.test/' });
  globalThis.localStorage = dom.window.localStorage;
  setStorageAccount('acc-savings');
  t.mock.method(AuthService, 'getSession', async () => ({ user: { id: 'acc-savings' } }));

  const goalId = '22222222-2222-4222-8222-222222222222';
  SavingsService.saveGoals([
    { id: goalId, name: 'Reserva', targetAmount: 5000, currentAmount: 1000, icon: '🛡️', createdAt: '2026-01-01T00:00:00Z' },
  ]);

  t.mock.method(supabase, 'from', () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      range: async (from) => ({
        data: from === 0
          ? [{ id: goalId, user_id: 'acc-savings', name: 'Reserva Atualizada', target_amount: 6000, current_amount: 2500, created_at: '2026-01-01T00:00:00Z' }]
          : [],
        error: null,
      }),
      upsert: async () => ({ error: null }),
    };
    return chain;
  });

  const merged = await SavingsService.syncWithCloud();
  assert.equal(merged.length, 1);
  assert.equal(merged[0].currentAmount, 2500);
  assert.equal(merged[0].targetAmount, 6000);
  assert.equal(merged[0].icon, '🛡️');
  dom.window.close();
});

test('Dashboard projects recurring fixed expenses even when no installments are active', async () => {
  const dom = new JSDOM(`
    <div id="dash-categories"></div>
    <div id="dash-credit-cards"></div>
    <div id="dash-future-expenses"></div>
    <div id="dash-forecast" class="text-white"></div>
    <div id="dash-daily-expense" class="hidden"></div>
    <div id="dash-insights"></div>
    <div id="dash-networth" class="text-white"></div>
    <div id="dash-networth-trend" class="text-accent-green"></div>
    <select id="filter-month"><option value="7" selected>Jul</option></select>
    <select id="filter-year"><option value="2026" selected>2026</option></select>
  `);
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;

  try {
    await renderDashboardSection({
      transactions: [
        { description: 'Internet Fibra', amount: 150, type: 'Expense', category: '🏠 Contas de casa', is_recurring: true, date: '2026-07-10T12:00:00.000Z' },
      ],
      budgetService: { getBudget: () => 0 },
      transactionService: { getTransactions: async () => [], getNetWorth: async () => 500 },
      renderSavingsGoals: () => {},
      dashCategories: dom.window.document.getElementById('dash-categories'),
      dashCreditCards: dom.window.document.getElementById('dash-credit-cards'),
      dashForecast: dom.window.document.getElementById('dash-forecast'),
      dashInsights: dom.window.document.getElementById('dash-insights'),
      dashNetworth: dom.window.document.getElementById('dash-networth'),
      dashNetworthTrend: dom.window.document.getElementById('dash-networth-trend'),
      filterMonthEl: dom.window.document.getElementById('filter-month'),
      filterYearEl: dom.window.document.getElementById('filter-year'),
      isSplitByTwoEnabled: false,
      getElementById: (id) => dom.window.document.getElementById(id),
    });

    const futureText = dom.window.document.getElementById('dash-future-expenses').textContent;
    assert.match(futureText, /AGO\/2026/);
    assert.match(futureText, /150,00/);

    const tooltipText = dom.window.document.getElementById('dash-categories').textContent;
    assert.match(tooltipText, /10\/07\/2026/);
  } finally {
    globalThis.document = prevDoc;
    dom.window.close();
  }
});

test('GamificationService evaluates closed past surplus months once without double counting', () => {
  const dom = new JSDOM('', { url: 'https://example.test/' });
  globalThis.localStorage = dom.window.localStorage;
  setStorageAccount('acc-rpg-discipline');

  GamificationService.evaluateClosedMonthDiscipline({ year: 2025, month: 1, income: 5000, totalExpense: 3000 });
  GamificationService.evaluateClosedMonthDiscipline({ year: 2025, month: 1, income: 5000, totalExpense: 3000 }); // duplicate ignored
  GamificationService.evaluateClosedMonthDiscipline({ year: 2025, month: 2, income: 5000, totalExpense: 3200 });
  GamificationService.evaluateClosedMonthDiscipline({ year: 2025, month: 3, income: 5000, totalExpense: 2800 });

  const profile = GamificationService.getProfile();
  assert.equal(profile.surplusMonths, 3);
  assert.ok(profile.UnlockedAchievements.some((a) => a.Id === 'secret_pao_duro'));
  dom.window.close();
});
