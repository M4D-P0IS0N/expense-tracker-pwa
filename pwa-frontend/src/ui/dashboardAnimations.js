import { formatAbsoluteCurrencyBRL, formatCurrencyBRL } from '../utils/dateUtils.js';

const activeFrames = new WeakMap();
const previousValues = new WeakMap();

export function isReducedMotionPreferred() {
  if (typeof window === 'undefined') return true;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) {
    return true;
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Smoothly interpolates a numeric currency readout at 60fps using tabular numerals.
 * Falls back synchronously in JSDOM tests or when prefers-reduced-motion is enabled.
 */
export function animateCurrencyValue(element, targetValue, options = {}) {
  if (!element) return;
  const {
    mode = 'signed', // 'signed' (+ R$ / - R$), 'expense' (- R$), 'plain' (R$)
    duration = 380,
  } = options;

  const numericTarget = Number(targetValue) || 0;

  const formatForMode = (val) => {
    if (mode === 'signed') {
      return `${val >= 0 ? '+' : '-'} ${formatAbsoluteCurrencyBRL(val)}`;
    }
    if (mode === 'expense') {
      return `- ${formatAbsoluteCurrencyBRL(val)}`;
    }
    return formatCurrencyBRL(val);
  };

  const existingRaf = activeFrames.get(element);
  if (existingRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(existingRaf);
    activeFrames.delete(element);
  }

  if (
    isReducedMotionPreferred() ||
    typeof requestAnimationFrame !== 'function' ||
    typeof performance === 'undefined' ||
    duration <= 0
  ) {
    previousValues.set(element, numericTarget);
    element.textContent = formatForMode(numericTarget);
    return;
  }

  const startValue = previousValues.has(element) ? previousValues.get(element) : numericTarget * 0.82;
  previousValues.set(element, numericTarget);

  if (Math.abs(numericTarget - startValue) < 0.01) {
    element.textContent = formatForMode(numericTarget);
    return;
  }

  const startTime = performance.now();

  function tick(now) {
    const elapsed = now - startTime;
    const progress = Math.min(1, Math.max(0, elapsed / duration));
    const eased = easeOutCubic(progress);
    const currentVal = startValue + (numericTarget - startValue) * eased;

    element.textContent = formatForMode(currentVal);

    if (progress < 1) {
      const nextId = requestAnimationFrame(tick);
      activeFrames.set(element, nextId);
    } else {
      element.textContent = formatForMode(numericTarget);
      activeFrames.delete(element);
    }
  }

  const firstId = requestAnimationFrame(tick);
  activeFrames.set(element, firstId);
}

/**
 * Triggers a staggered GPU-composited entrance animation across dashboard cards when opening the tab.
 */
export function triggerDashboardStaggerEntrance(dashboardContainer) {
  if (!dashboardContainer || isReducedMotionPreferred()) return;

  const cards = dashboardContainer.querySelectorAll('.dash-bento-card');
  cards.forEach((card, index) => {
    card.style.setProperty('--dash-stagger-delay', `${Math.min(index * 45, 270)}ms`);
    card.classList.remove('dash-stagger-enter');
    // Trigger reflow on individual transform-ready card only when switching tabs
    void card.offsetWidth;
    card.classList.add('dash-stagger-enter');
  });
}

/**
 * Animates horizontal fill bars from their initial scale/width smoothly on data refresh.
 */
export function animateBarsInContainer(container) {
  if (!container) return;
  const bars = container.querySelectorAll('[data-target-width]');
  if (isReducedMotionPreferred() || typeof requestAnimationFrame !== 'function') {
    bars.forEach((bar) => {
      bar.style.width = bar.getAttribute('data-target-width');
    });
    return;
  }

  requestAnimationFrame(() => {
    bars.forEach((bar) => {
      bar.style.width = bar.getAttribute('data-target-width');
    });
  });
}

/**
 * Triggers a subtle cross-fade when switching internal views (e.g. Categorias <-> Subcategorias).
 */
export function triggerContentSwapTransition(container) {
  if (!container || isReducedMotionPreferred()) return;
  container.classList.remove('dash-view-fade');
  void container.offsetWidth;
  container.classList.add('dash-view-fade');
}
