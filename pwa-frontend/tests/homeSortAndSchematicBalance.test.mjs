import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { renderTransactionList } from '../src/modules/TransactionListRenderer.js';
import { initNeuralBorder } from '../src/modules/NeuralBorderAnimation.js';

function createListDom() {
  const dom = new JSDOM(`
    <span id="total-balance"></span>
    <span id="total-income"></span>
    <span id="total-expense"></span>
    <select id="filter-card"></select>
    <div id="transactions-list"></div>
    <div id="empty-state" style="display:none"></div>
  `, { url: 'https://example.test/' });
  return dom;
}

test('alpha-income-first lists incomes first in pt-BR alphabetical order, then expenses alphabetically, keeping ignored third-party expenses last', () => {
  const dom = createListDom();
  const prevDoc = globalThis.document;
  globalThis.document = dom.window.document;

  try {
    const id = (name) => dom.window.document.getElementById(name);
    const transactions = [
      { id: '1', description: 'Mercado', amount: 250, type: 'Expense', category: '🛒 Mercado', date: '2026-09-10T12:00:00.000Z' },
      { id: '2', description: 'Salário', amount: 5000, type: 'Income', category: '💰 Salário', date: '2026-09-05T12:00:00.000Z' },
      { id: '3', description: 'Água', amount: 80, type: 'Expense', category: '🏠 Contas de casa', date: '2026-09-12T12:00:00.000Z' },
      { id: '4', description: 'Bônus', amount: 600, type: 'Income', category: '💰 Salário', date: '2026-09-02T12:00:00.000Z' },
      { id: '5', description: 'Aluguel', amount: 1200, type: 'Expense', category: '🏠 Contas de casa', date: '2026-09-01T12:00:00.000Z' },
      { id: '6', description: 'Ação de Terceiro', amount: 100, type: 'Expense', category: '📦 Outros', date: '2026-09-15T12:00:00.000Z', is_third_party: true },
      { id: '7', description: 'aluguel extra', amount: 200, type: 'Income', category: '💰 Salário', date: '2026-09-03T12:00:00.000Z' },
    ];

    renderTransactionList({
      appElements: {
        balanceEl: id('total-balance'),
        incomeEl: id('total-income'),
        expenseEl: id('total-expense'),
        listEl: id('transactions-list'),
        emptyEl: id('empty-state'),
        filterCardEl: id('filter-card'),
      },
      transactions,
      currentTab: 'All',
      currentCardFilter: 'All',
      currentQuickFilter: null,
      currentSort: 'alpha-income-first',
      currentSearchQuery: '',
      isSplitByTwoEnabled: true,
      budgetService: { getBudget: () => 0 },
      openContextMenu: () => {},
    });

    const renderedTitles = Array.from(id('transactions-list').querySelectorAll('h4')).map((el) => el.textContent);
    assert.deepEqual(renderedTitles, [
      'aluguel extra',
      'Bônus',
      'Salário',
      'Água',
      'Aluguel',
      'Mercado',
      'Ação de Terceiro',
    ]);
  } finally {
    globalThis.document = prevDoc;
    dom.window.close();
  }
});

test('index.html defaults sort-transactions to alpha-income-first and style.css hides purple balance glows in schematic theme', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const dom = new JSDOM(html, { url: 'https://example.test/' });

  const sortSelect = dom.window.document.getElementById('sort-transactions');
  assert.ok(sortSelect, 'sort-transactions select must exist');
  assert.equal(sortSelect.value, 'alpha-income-first');
  assert.equal(sortSelect.options[0].value, 'alpha-income-first');

  assert.ok(dom.window.document.getElementById('total-balance-aura'), 'total-balance-aura element must exist');
  assert.ok(dom.window.document.getElementById('total-balance-glow'), 'total-balance-glow element must exist');
  assert.match(css, /\[data-theme="schematic"\]\s+#total-balance-aura,\s*\[data-theme="schematic"\]\s+#total-balance-glow\s*\{[^}]*display:\s*none\s*!important/s);

  dom.window.close();
});

test('initNeuralBorder animates schematic drafting sketches without purple tones and respects theme switch and reduced motion', () => {
  const dom = new JSDOM(`
    <html data-theme="schematic">
      <body>
        <div id="total-balance-card">
          <canvas id="neural-border-canvas"></canvas>
        </div>
      </body>
    </html>
  `, { url: 'https://example.test/' });

  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const strokes = [];
  const usedColors = [];
  let clearCount = 0;
  let queuedCallback = null;
  let rafCounter = 0;
  let reducedMotionMatches = false;
  let reducedMotionListener = null;

  const mockCtx = {
    clearRect: () => { clearCount += 1; },
    setTransform: () => {},
    save: () => {},
    restore: () => {},
    setLineDash: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    stroke: () => { strokes.push(mockCtx.strokeStyle); },
    fill: () => { usedColors.push(mockCtx.fillStyle); },
    fillRect: () => {},
    strokeRect: () => { strokes.push(mockCtx.strokeStyle); },
    fillText: () => {},
    strokeStyle: '',
    fillStyle: '',
    shadowColor: '',
    shadowBlur: 0,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
  };

  const card = dom.window.document.getElementById('total-balance-card');
  Object.defineProperty(card, 'offsetWidth', { value: 520, configurable: true });
  Object.defineProperty(card, 'offsetHeight', { value: 120, configurable: true });
  let isDocHidden = false;
  Object.defineProperty(dom.window.document, 'hidden', {
    get: () => isDocHidden,
    configurable: true,
  });

  const canvas = dom.window.document.getElementById('neural-border-canvas');
  canvas.getContext = () => mockCtx;

  dom.window.matchMedia = () => ({
    get matches() { return reducedMotionMatches; },
    addEventListener: (_evt, cb) => { reducedMotionListener = cb; },
  });

  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.requestAnimationFrame = (cb) => {
    queuedCallback = cb;
    return ++rafCounter;
  };
  globalThis.cancelAnimationFrame = () => {
    queuedCallback = null;
  };

  try {
    initNeuralBorder();
    assert.ok(queuedCallback, 'schematic theme should schedule drafting animation loop');

    // Run several frames across drawing and erasing cycles
    for (let i = 1; i <= 10; i++) {
      queuedCallback(i * 40);
    }

    assert.ok(clearCount >= 10, 'canvas should clear on each rendered schematic frame');
    assert.ok(strokes.length > 0, 'schematic drafting animation should draw lines/sketches');
    assert.equal(
      strokes.some((c) => typeof c === 'string' && /#b300ff|purple|179,\s*0,\s*255/i.test(c)),
      false,
      'schematic mode must never stroke purple colors'
    );

    // Switching to default theme switches to neural border animation without error
    dom.window.document.documentElement.setAttribute('data-theme', 'default');
    dom.window.dispatchEvent(new dom.window.Event('app:themechange'));
    queuedCallback(500);
    assert.ok(strokes.some((c) => c === '#00ff80' || c === '#00f2ff' || c === '#b300ff'), 'default theme should render neural border');

    // Switching back to schematic theme clears and resumes schematic drafting
    dom.window.document.documentElement.setAttribute('data-theme', 'schematic');
    dom.window.dispatchEvent(new dom.window.Event('app:themechange'));
    const strokesBeforeSchematicResume = strokes.length;
    queuedCallback(600);
    assert.ok(strokes.length > strokesBeforeSchematicResume, 'returning to schematic should resume drafting lines');

    // Hiding the tab pauses animation loop
    isDocHidden = true;
    dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
    assert.equal(queuedCallback, null, 'hidden tab must pause animation loop');
    isDocHidden = false;
    dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'));
    assert.ok(queuedCallback, 'visible tab should resume animation loop');

    // Enabling reduced motion stops the loop and renders calm static drafting guides
    const strokesBeforeReduced = strokes.length;
    reducedMotionMatches = true;
    reducedMotionListener();
    assert.equal(queuedCallback, null, 'reduced motion must stop animation loop');
    assert.ok(strokes.length > strokesBeforeReduced, 'reduced motion in schematic should draw static drafting guides');
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
    dom.window.close();
  }
});
