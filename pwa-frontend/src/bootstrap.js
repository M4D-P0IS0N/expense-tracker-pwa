import { AuthService } from './services/AuthService.js';
import { supabase } from './services/supabaseClient.js';
import { accountStorage, setStorageAccount, migrateLegacyStorage } from './services/accountStorage.js';
import { DEMO_USER_ID, isDemoMode } from './demo/demoMode.js';
import { seedDemoAccountStorage } from './demo/demoSupabaseClient.js';

async function start() {
  if (isDemoMode()) {
    setStorageAccount(DEMO_USER_ID);
    seedDemoAccountStorage(accountStorage);
    await import('./main.js');
    return;
  }

  const session = await AuthService.getSession();
  const userId = session?.user?.id;
  if (!userId) {
    location.replace(import.meta.env.BASE_URL + 'login.html');
    return;
  }
  setStorageAccount(userId);
  migrateLegacyStorage(userId, () => confirm(
    'Existem dados locais de uma versão antiga sem identificação da conta. Eles pertencem a você? OK: associar à conta atual. Cancelar: manter guardados sem usar.'
  ));
  supabase.auth.onAuthStateChange((_event, nextSession) => {
    if (nextSession?.user?.id !== userId) {
      setStorageAccount(null);
      document.body.replaceChildren();
      location.replace(import.meta.env.BASE_URL + 'login.html');
    }
  });
  await import('./main.js');
}

start().catch(error => {
  console.error('Falha ao iniciar aplicativo:', error);
  document.body.textContent = 'Não foi possível iniciar o aplicativo. Verifique a conexão e recarregue a página.';
});
