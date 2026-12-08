import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  clearDemoSessionStorage,
  DEMO_USER_ID,
  isDemoMode,
} from '../src/demo/demoMode.js';
import { buildDemoSeedData } from '../src/demo/demoSeedData.js';
import {
  createDemoSupabaseClient,
  seedDemoAccountStorage,
} from '../src/demo/demoSupabaseClient.js';
import {
  accountStorage,
  migrateLegacyStorage,
  setStorageAccount,
} from '../src/services/accountStorage.js';
import { applyTheme } from '../src/modules/ThemeManager.js';

test('buildDemoSeedData populates all 12 months with incomes, expenses, subcategories, installments, split-by-two, third-party and future projections', () => {
  const refDate = new Date('2026-12-08T12:00:00.000Z');
  const seed = buildDemoSeedData(refDate);
  const txs = seed.tables.transactions;

  assert.ok(txs.length >= 220, `expected rich annual dataset, got ${txs.length}`);

  for (let month = 1; month <= 12; month++) {
    const monthPrefix = `2026-${String(month).padStart(2, '0')}-`;
    const monthRows = txs.filter((tx) => tx.date.startsWith(monthPrefix));
    const incomes = monthRows.filter((tx) => tx.type === 'Income');
    const expenses = monthRows.filter((tx) => tx.type === 'Expense');
    assert.ok(incomes.length >= 1, `month ${month} must have at least 1 income`);
    assert.ok(expenses.length >= 10, `month ${month} must have rich expenses`);
  }

  // Future year installments for Dashboard projection chart
  assert.ok(txs.some((tx) => tx.date.startsWith('2027-01-') && tx.total_installments > 1));
  assert.ok(txs.some((tx) => tx.type === 'Income' && tx.category === '💎 Benefícios, Bônus e 13º'));
  assert.ok(txs.some((tx) => tx.type === 'Income' && tx.category === '📫 Pix e Transferências'));
  assert.ok(txs.some((tx) => tx.is_split_by_2 === true));
  assert.ok(txs.some((tx) => tx.is_third_party === true));
  assert.ok(txs.some((tx) => tx.is_recurring === true));
  assert.ok(txs.some((tx) => Boolean(tx.subcategory)));
  assert.ok(seed.tables.subcategories.length >= 15);
  assert.ok(seed.tables.savings_goals.length >= 3);
  assert.ok(seed.tables.notebook_notes.length >= 2);
  assert.ok(seed.tables.notebook_notes[0].history.length >= 2);
  assert.ok(Object.keys(seed.budgets).length >= 3);
  assert.ok(seed.gamificationProfile.Level >= 10);
});

test('createDemoSupabaseClient supports full CRUD, search, pagination and edit_transaction_series entirely in memory', async () => {
  const seed = buildDemoSeedData(new Date('2026-09-10T12:00:00.000Z'));
  const client = createDemoSupabaseClient(seed);

  const sessionRes = await client.auth.getSession();
  assert.equal(sessionRes.data.session.user.id, DEMO_USER_ID);

  // Count query (head: true)
  const countRes = await client.from('transactions').select('*', { count: 'exact', head: true }).eq('user_id', DEMO_USER_ID);
  assert.equal(countRes.error, null);
  assert.equal(countRes.count, seed.tables.transactions.length);

  // Month range filter
  const sepRes = await client
    .from('transactions')
    .select('*')
    .eq('user_id', DEMO_USER_ID)
    .gte('date', '2026-09-01T00:00:00.000Z')
    .lte('date', '2026-09-30T23:59:59.999Z')
    .order('date', { ascending: false });
  assert.equal(sepRes.error, null);
  assert.ok(sepRes.data.length >= 15);

  // Search via .or()
  const searchRes = await client
    .from('transactions')
    .select('*')
    .eq('user_id', DEMO_USER_ID)
    .or('description.ilike.%Notebook%,category.ilike.%Notebook%,subcategory.ilike.%Notebook%');
  assert.equal(searchRes.error, null);
  assert.equal(searchRes.data.length, 10);

  // Insert & Edit via RPC & Delete
  const insRes = await client
    .from('transactions')
    .insert([{
      user_id: DEMO_USER_ID,
      description: 'Teste Sandbox',
      amount: 123.45,
      type: 'Expense',
      category: '🍕 Comida',
      subcategory: 'Delivery',
      date: '2026-09-15T12:00:00.000Z',
    }])
    .select();
  assert.equal(insRes.error, null);
  const createdId = insRes.data[0].id;
  assert.ok(createdId);

  const rpcRes = await client.rpc('edit_transaction_series', {
    p_id: createdId,
    p_transaction: {
      description: 'Teste Sandbox Editado',
      amount: 200,
      type: 'Expense',
      category: '🍕 Comida',
      subcategory: 'Rua',
      date: '2026-09-15T12:00:00Z',
      total_installments: 1,
      installment_number: 1,
      is_recurring: false,
    },
  });
  assert.equal(rpcRes.error, null);
  assert.equal(rpcRes.data.description, 'Teste Sandbox Editado');
  assert.equal(rpcRes.data.amount, 200);

  const delRes = await client.from('transactions').delete().eq('id', createdId);
  assert.equal(delRes.error, null);

  const afterDel = await client.from('transactions').select('*').eq('id', createdId).maybeSingle();
  assert.equal(afterDel.data, null);
});

test('demo mode isolates accountStorage and ThemeManager inside sessionStorage without touching real localStorage', () => {
  const dom = new JSDOM(`
    <html><body>
      <button class="theme-opt-btn" data-theme-opt="default"><span class="check-icon"></span></button>
      <button class="theme-opt-btn" data-theme-opt="schematic"><span class="check-icon hidden"></span></button>
    </body></html>
  `, { url: 'https://example.test/expense-tracker-pwa/?demo=1' });

  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLocal = globalThis.localStorage;
  const prevSession = globalThis.sessionStorage;

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.sessionStorage = dom.window.sessionStorage;

  try {
    assert.equal(isDemoMode(), true);

    // Pre-existing real account data in localStorage must remain untouched
    dom.window.localStorage.setItem('expense_tracker_design_theme', 'default');
    dom.window.localStorage.setItem('@appdecustos/account/real-user/userDisplayName', 'Conta Real');

    setStorageAccount(DEMO_USER_ID);
    let legacyPrompted = false;
    migrateLegacyStorage(DEMO_USER_ID, () => {
      legacyPrompted = true;
      return true;
    });
    assert.equal(legacyPrompted, false, 'demo mode must never trigger legacy storage migration');

    seedDemoAccountStorage(accountStorage);
    assert.equal(accountStorage.getItem('onboardingCompleted'), 'true');
    assert.equal(accountStorage.getItem('userDisplayName'), 'Portfólio Demo');

    // Theme switch in demo mode writes only to sessionStorage, not real localStorage
    applyTheme('schematic');
    assert.equal(dom.window.document.documentElement.getAttribute('data-theme'), 'schematic');
    assert.equal(dom.window.localStorage.getItem('expense_tracker_design_theme'), 'default');
    assert.equal(dom.window.localStorage.getItem('@appdecustos/account/real-user/userDisplayName'), 'Conta Real');
    assert.equal(accountStorage.getItem('expense_tracker_design_theme'), 'schematic');

    // Resetting demo clears only demo session keys
    dom.window.sessionStorage.setItem('unrelated_key', 'keep');
    clearDemoSessionStorage();
    assert.equal(dom.window.sessionStorage.getItem('unrelated_key'), 'keep');
    assert.equal(accountStorage.getItem('userDisplayName'), null);
    assert.equal(dom.window.localStorage.getItem('@appdecustos/account/real-user/userDisplayName'), 'Conta Real');
  } finally {
    setStorageAccount(null);
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLocal;
    globalThis.sessionStorage = prevSession;
    dom.window.close();
  }
});

test('demo entrypoint redirects cleanly to ?demo=1 and login.html keeps demo link private', () => {
  const demoHtml = fs.readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8');
  const loginHtml = fs.readFileSync(new URL('../login.html', import.meta.url), 'utf8');

  assert.match(demoHtml, /\.\.\/\?demo=1/);
  assert.doesNotMatch(loginHtml, /demo=1|\/demo\//i, 'login.html must not expose a public demo button');
});
