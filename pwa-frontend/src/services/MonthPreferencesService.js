import { accountStorage, assertStorageAccount, getStorageAccount } from './accountStorage.js';
import { supabase } from './supabaseClient.js';
import { AuthService } from './AuthService.js';

let syncedAccountId = null;
let syncedSupabaseFromRef = null;
let inFlightSyncPromise = null;

async function getCurrentUserId() {
    const accountAtStart = getStorageAccount();
    try {
        const session = await AuthService.getSession();
        if (session?.user?.id) {
            assertStorageAccount(accountAtStart);
            if (session.user.id !== accountAtStart) throw new Error('A conta mudou. Recarregue a página.');
        }
        return session?.user?.id || null;
    } catch {
        return null;
    }
}

export class MonthPreferencesService {
    static getStorageKey(year, month) {
        const parsedMonth = parseInt(month, 10).toString();
        const parsedYear = parseInt(year, 10).toString();
        return `split_by_two_${parsedYear}_${parsedMonth}`;
    }

    static getSplitByTwoFromCache(year, month) {
        if (typeof localStorage === 'undefined') return false;
        const storageKey = this.getStorageKey(year, month);
        return accountStorage.getItem(storageKey) === 'true';
    }

    static isAccountSynced() {
        const currentAccount = getStorageAccount();
        return Boolean(
            currentAccount &&
            syncedAccountId === currentAccount &&
            syncedSupabaseFromRef === (supabase?.from || null)
        );
    }

    static async ensureSynced() {
        if (this.isAccountSynced()) return;
        if (inFlightSyncPromise) {
            await inFlightSyncPromise;
            return;
        }
        await this.syncAllPreferences();
    }

    static async getSplitByTwo(year, month, { forceCloud = false } = {}) {
        const parsedYear = parseInt(year, 10);
        const parsedMonth = parseInt(month, 10);
        const cachedValue = this.getSplitByTwoFromCache(parsedYear, parsedMonth);

        // Se todas as preferências desta conta já foram sincronizadas nesta sessão, evita roundtrip extra na troca de mês
        if (!forceCloud && this.isAccountSynced()) {
            return cachedValue;
        }

        const userId = await getCurrentUserId();
        if (!userId || !supabase) {
            return cachedValue;
        }

        try {
            const { data, error } = await supabase
                .from('month_preferences')
                .select('is_split_by_2')
                .eq('user_id', userId)
                .eq('year', parsedYear)
                .eq('month', parsedMonth)
                .maybeSingle();
            assertStorageAccount(userId);

            if (error) {
                console.warn('Erro ao carregar preferência de mês do Supabase:', error);
                return cachedValue;
            }

            if (data) {
                const isEnabled = Boolean(data.is_split_by_2);
                if (typeof localStorage !== 'undefined') {
                    const storageKey = this.getStorageKey(parsedYear, parsedMonth);
                    if (isEnabled) {
                        accountStorage.setItem(storageKey, 'true');
                    } else {
                        accountStorage.removeItem(storageKey);
                    }
                }
                return isEnabled;
            } else if (cachedValue) {
                // Auto-migração: Se existia apenas no localStorage, sobe para o Supabase
                this.setSplitByTwo(parsedYear, parsedMonth, true).catch(err => {
                    console.warn('Falha na auto-migração de preferência local para Supabase:', err);
                });
                return true;
            }

            return false;
        } catch (err) {
            console.warn('Exceção ao obter preferência do Supabase:', err);
            return cachedValue;
        }
    }

    static async setSplitByTwo(year, month, isEnabled) {
        const parsedYear = parseInt(year, 10);
        const parsedMonth = parseInt(month, 10);
        const booleanValue = Boolean(isEnabled);

        if (typeof localStorage !== 'undefined') {
            const storageKey = this.getStorageKey(parsedYear, parsedMonth);
            if (booleanValue) {
                accountStorage.setItem(storageKey, 'true');
            } else {
                accountStorage.removeItem(storageKey);
            }
        }

        const userId = await getCurrentUserId();
        if (!userId || !supabase) {
            return booleanValue;
        }

        try {
            const { error } = await supabase
                .from('month_preferences')
                .upsert({
                    user_id: userId,
                    year: parsedYear,
                    month: parsedMonth,
                    is_split_by_2: booleanValue,
                    updated_at: new Date().toISOString()
                }, { onConflict: 'user_id,year,month' });

            if (error) {
                console.error('Erro ao salvar preferência de mês no Supabase:', error);
            }
        } catch (err) {
            console.error('Exceção ao salvar preferência no Supabase:', err);
        }

        return booleanValue;
    }

    static async syncAllPreferences() {
        if (inFlightSyncPromise) {
            return await inFlightSyncPromise;
        }

        inFlightSyncPromise = (async () => {
            const userId = await getCurrentUserId();
            if (!userId || !supabase) return [];

            try {
                const currentFromRef = supabase.from;
                const { data, error } = await supabase
                    .from('month_preferences')
                    .select('*')
                    .eq('user_id', userId);

                if (error) {
                    console.warn('Erro ao sincronizar todas as preferências do Supabase:', error);
                    return [];
                }

                assertStorageAccount(userId);
                const cloudMap = new Map();
                if (Array.isArray(data)) {
                    data.forEach(item => {
                        const key = `${item.year}_${item.month}`;
                        cloudMap.set(key, item);
                        if (typeof localStorage !== 'undefined') {
                            const storageKey = this.getStorageKey(item.year, item.month);
                            if (item.is_split_by_2) {
                                accountStorage.setItem(storageKey, 'true');
                            } else {
                                accountStorage.removeItem(storageKey);
                            }
                        }
                    });
                }

                // Sobe configurações locais que ainda não estão na nuvem
                if (typeof localStorage !== 'undefined') {
                    for (let i = 0; i < accountStorage.length; i++) {
                        const key = accountStorage.key(i);
                        if (key && key.startsWith('split_by_two_')) {
                            const match = /^split_by_two_(\d{4})_([1-9]|1[0-2])$/.exec(key);
                            const y = Number(match?.[1]);
                            const m = Number(match?.[2]);

                            if (y && m && accountStorage.getItem(key) === 'true') {
                                const cloudKey = `${y}_${m}`;
                                if (!cloudMap.has(cloudKey)) {
                                    await this.setSplitByTwo(y, m, true);
                                }
                            }
                        }
                    }
                }

                syncedAccountId = userId;
                syncedSupabaseFromRef = currentFromRef;
                return data || [];
            } catch (err) {
                console.warn('Exceção ao sincronizar preferências:', err);
                return [];
            }
        })();

        try {
            return await inFlightSyncPromise;
        } finally {
            inFlightSyncPromise = null;
        }
    }

    static async getAllPreferences() {
        const userId = await getCurrentUserId();
        if (!userId || !supabase) return [];

        const { data, error } = await supabase
            .from('month_preferences')
            .select('*')
            .eq('user_id', userId)
            .order('year', { ascending: true })
            .order('month', { ascending: true });

        if (error) {
            console.error('Erro ao buscar todas as preferências:', error);
            return [];
        }
        return data || [];
    }

    static async bulkUpsertPreferences(preferencesList) {
        const userId = await getCurrentUserId();
        if (!userId || !supabase) return 0;
        if (!Array.isArray(preferencesList) || preferencesList.length === 0) return 0;

        const payload = preferencesList.map(pref => ({
            user_id: userId,
            year: parseInt(pref.year, 10),
            month: parseInt(pref.month, 10),
            is_split_by_2: Boolean(pref.is_split_by_2),
            updated_at: new Date().toISOString()
        }));

        const { data, error } = await supabase
            .from('month_preferences')
            .upsert(payload, { onConflict: 'user_id,year,month' })
            .select('id');

        if (error) {
            console.error('Erro ao importar lote de preferências:', error);
            throw error;
        }

        syncedAccountId = null;
        return data ? data.length : payload.length;
    }
}
