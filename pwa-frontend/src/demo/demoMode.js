export const DEMO_USER_ID = 'demo-portfolio-user';
export const DEMO_USER_EMAIL = 'visitante@demo.portfolio';
export const DEMO_DISPLAY_NAME = 'Portfólio Demo';
export const DEMO_DB_STORAGE_KEY = '@appdecustos_demo/db_v1';
export const DEMO_ACCOUNT_PREFIX = '@appdecustos_demo/account/';
export const DEMO_SEEDED_FLAG = '@appdecustos_demo/seeded_v1';

/**
 * Returns true strictly when the current URL explicitly activates portfolio demo mode (?demo=1).
 * Keeping detection URL-scoped ensures opening /demo/ in one tab never affects a real account
 * signed in on another tab of the same browser.
 */
export function isDemoMode() {
  if (typeof window === 'undefined' || !window.location) return false;
  try {
    const params = new URLSearchParams(window.location.search || '');
    return params.get('demo') === '1';
  } catch {
    return false;
  }
}

export function clearDemoSessionStorage() {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith('@appdecustos_demo/')) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => sessionStorage.removeItem(key));
  } catch (err) {
    console.warn('Erro ao limpar dados da sessão demo:', err);
  }
}
