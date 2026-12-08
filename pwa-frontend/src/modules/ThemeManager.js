import { accountStorage, getStorageAccount } from '../services/accountStorage.js';
import { isDemoMode } from '../demo/demoMode.js';

/**
 * ThemeManager.js
 * Responsável por gerenciar a seleção, aplicação e persistência de temas visuais do aplicativo,
 * isolando a preferência por conta autenticada com fallback seguro para o navegador local.
 */

const STORAGE_KEY = 'expense_tracker_design_theme';

function readSavedTheme() {
  if (getStorageAccount()) {
    const scopedTheme = accountStorage.getItem(STORAGE_KEY);
    if (scopedTheme) return scopedTheme;
  }
  if (isDemoMode()) return 'default';
  return (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY)) || 'default';
}

function persistTheme(themeName) {
  if (getStorageAccount()) {
    accountStorage.setItem(STORAGE_KEY, themeName);
  }
  if (!isDemoMode() && typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, themeName);
  }
}

export function initThemeManager() {
  const themeSelectorBtn = document.getElementById('theme-selector-btn');
  const themeDropdown = document.getElementById('theme-dropdown');
  const themeOptionBtns = document.querySelectorAll('.theme-opt-btn');

  const savedTheme = readSavedTheme();
  applyTheme(savedTheme);

  if (themeSelectorBtn && themeDropdown) {
    themeSelectorBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      themeDropdown.classList.toggle('hidden');
    });

    document.addEventListener('click', (event) => {
      if (!themeDropdown.contains(event.target) && !themeSelectorBtn.contains(event.target)) {
        themeDropdown.classList.add('hidden');
      }
    });
  }

  themeOptionBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const selectedTheme = btn.getAttribute('data-theme-opt');
      if (selectedTheme) {
        applyTheme(selectedTheme);
        if (themeDropdown) {
          themeDropdown.classList.add('hidden');
        }
      }
    });
  });
}

export function applyTheme(themeName) {
  const normalized = themeName === 'schematic' ? 'schematic' : 'default';
  const rootElement = document.documentElement;
  rootElement.setAttribute('data-theme', normalized);

  persistTheme(normalized);
  updateThemeDropdownUI(normalized);

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    if (typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('app:themechange', { detail: { theme: normalized } }));
    } else if (typeof window.Event === 'function') {
      window.dispatchEvent(new window.Event('app:themechange'));
    }
  }
}

function updateThemeDropdownUI(activeTheme) {
  const themeOptionBtns = document.querySelectorAll('.theme-opt-btn');

  themeOptionBtns.forEach((btn) => {
    const optValue = btn.getAttribute('data-theme-opt');
    const checkIcon = btn.querySelector('.check-icon');

    if (optValue === activeTheme) {
      btn.classList.add('bg-slate-700/80', 'font-bold');
      if (checkIcon) checkIcon.classList.remove('hidden');
    } else {
      btn.classList.remove('bg-slate-700/80', 'font-bold');
      if (checkIcon) checkIcon.classList.add('hidden');
    }
  });
}
