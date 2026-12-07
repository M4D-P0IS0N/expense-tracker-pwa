import { accountStorage, assertStorageAccount, getStorageAccount } from './accountStorage.js';
import { supabase } from './supabaseClient.js';
import { AuthService } from './AuthService.js';
import { MonthPreferencesService } from './MonthPreferencesService.js';
import { getEffectiveTransactionAmount } from '../utils/splitTransactionAmount.js';
import { validateTransaction } from '../utils/backupValidation.js';
import { fetchAllRows } from '../utils/pagination.js';
import { normalizeSubcategory } from '../utils/categoryUtils.js';
import { addUtcMonthsToParts, parseUtcDateParts } from '../utils/dateUtils.js';

let cacheOwnerId = null;
let cacheSupabaseFromRef = null;
const monthTransactionsCache = new Map();
const inFlightMonthRequests = new Map();
let historicalLedgerCache = null;
let inFlightLedgerPromise = null;
let baseNetWorthMemo = undefined;

function resetAllCaches() {
    monthTransactionsCache.clear();
    inFlightMonthRequests.clear();
    historicalLedgerCache = null;
    inFlightLedgerPromise = null;
    baseNetWorthMemo = undefined;
}

function syncCacheScope(userId) {
    const currentFromRef = supabase?.from || null;
    if (cacheOwnerId !== userId || cacheSupabaseFromRef !== currentFromRef) {
        resetAllCaches();
        cacheOwnerId = userId;
        cacheSupabaseFromRef = currentFromRef;
    }
}

function cloneTransactions(list) {
    return Array.isArray(list) ? list.map((tx) => ({ ...tx })) : [];
}

async function getCurrentUserId() {
    const accountAtStart = getStorageAccount();
    const session = await AuthService.getSession();
    if (session?.user?.id) {
        assertStorageAccount(accountAtStart);
        if (session.user.id !== accountAtStart) throw new Error('A conta mudou. Recarregue a página.');
    }
    return session?.user?.id || null;
}

export class TransactionService {
    static invalidateCache() {
        resetAllCaches();
    }

    /**
     * Synchronously returns cached transactions for (year, month) if available for the active account.
     * Automatically disabled if getTransactions is mocked in tests.
     */
    static getCachedTransactions(year, month) {
        if (this.getTransactions !== ORIGINAL_GET_TRANSACTIONS) {
            return null;
        }
        const activeUser = getStorageAccount();
        if (!activeUser || cacheOwnerId !== activeUser || cacheSupabaseFromRef !== (supabase?.from || null)) {
            return null;
        }
        const key = `${parseInt(year, 10)}-${parseInt(month, 10)}`;
        const hit = monthTransactionsCache.get(key);
        return hit ? cloneTransactions(hit) : null;
    }

    static async ensureUserProfile(userId) {
        if (!userId) return null;

        const profilePayload = {
            id: userId,
            last_sync: new Date().toISOString()
        };

        const { data, error } = await supabase
            .from('user_profiles')
            .upsert(profilePayload, { onConflict: 'id' })
            .select('id, base_net_worth')
            .single();

        if (error) {
            console.error("Error ensuring user profile:", error);
            return null;
        }

        return data;
    }

    /**
     * Get all transactions ordered by date descending, filtered by year and month
     * @param {number} year
     * @param {number} month (1-12)
     * @param {{ forceRefresh?: boolean }} [options]
     */
    static async getTransactions(year, month, options = {}) {
        const userId = await getCurrentUserId();
        if (!userId) return [];

        syncCacheScope(userId);
        const parsedYear = parseInt(year, 10);
        const parsedMonth = parseInt(month, 10);
        const cacheKey = `${parsedYear}-${parsedMonth}`;

        if (!options.forceRefresh && monthTransactionsCache.has(cacheKey)) {
            return cloneTransactions(monthTransactionsCache.get(cacheKey));
        }

        if (inFlightMonthRequests.has(cacheKey)) {
            const sharedData = await inFlightMonthRequests.get(cacheKey);
            return cloneTransactions(sharedData);
        }

        const padMonth = String(parsedMonth).padStart(2, '0');
        const startDate = `${parsedYear}-${padMonth}-01T00:00:00.000Z`;
        const lastDay = new Date(Date.UTC(parsedYear, parsedMonth, 0)).getUTCDate();
        const endDate = `${parsedYear}-${padMonth}-${String(lastDay).padStart(2, '0')}T23:59:59.999Z`;

        const requestPromise = (async () => {
            const { data, error } = await fetchAllRows(() => supabase.from('transactions')
                .select('*')
                .eq('user_id', userId)
                .gte('date', startDate)
                .lte('date', endDate)
                .order('date', { ascending: false }).order('id', { ascending: true }));

            if (error) {
                console.error("Error fetching transactions:", error);
                throw error;
            }

            assertStorageAccount(userId);
            const safeRows = Array.isArray(data) ? data : [];
            monthTransactionsCache.set(cacheKey, safeRows);
            return safeRows;
        })();

        inFlightMonthRequests.set(cacheKey, requestPromise);
        try {
            const rows = await requestPromise;
            return cloneTransactions(rows);
        } finally {
            inFlightMonthRequests.delete(cacheKey);
        }
    }

    /**
     * Get the total count of transactions for the current user
     */
    static async getTotalTransactionCount() {
        const userId = await getCurrentUserId();
        if (!userId) return 0;

        const { count, error } = await supabase
            .from('transactions')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', userId);

        if (error) {
            console.error("Error getting transaction count:", error);
            return 0;
        }
        return count || 0;
    }

    /**
     * Get the date of the very first transaction logged by the current user
     */
    static async getFirstTransactionDate() {
        const userId = await getCurrentUserId();
        if (!userId) return null;

        const { data, error } = await supabase
            .from('transactions')
            .select('date')
            .eq('user_id', userId)
            .order('date', { ascending: true })
            .limit(1);

        if (error || !data || data.length === 0) {
            return null;
        }
        return data[0].date;
    }

    /**
     * Search transactions across all time
     */
    static async searchTransactions(query) {
        const userId = await getCurrentUserId();
        if (!userId) return [];

        // Sanitize query: strip PostgREST filter special characters to prevent filter manipulation
        const sanitizedQuery = query.replace(/[,.()"\\]/g, '');
        if (!sanitizedQuery.trim()) return [];

        const { data, error } = await fetchAllRows(() => supabase.from('transactions')
            .select('*')
            .eq('user_id', userId)
            .or(`description.ilike.%${sanitizedQuery}%,category.ilike.%${sanitizedQuery}%,subcategory.ilike.%${sanitizedQuery}%`)
            .order('date', { ascending: false }).order('id', { ascending: true }));

        if (error) {
            console.error("Error searching transactions:", error);
            throw error;
        }
        return data;
    }

    /**
     * Retrieves ONLY the base adjustment value from cloud or local fallback
     */
    static async getBaseNetWorth() {
        const userId = await getCurrentUserId();
        if (!userId) return Number(accountStorage.getItem('baseNetWorth') || 0);

        syncCacheScope(userId);
        if (baseNetWorthMemo !== undefined) {
            return baseNetWorthMemo;
        }

        try {
            const { data, error } = await supabase
                .from('user_profiles')
                .select('base_net_worth')
                .eq('id', userId)
                .maybeSingle();
            assertStorageAccount(userId);

            if (!error && data && data.base_net_worth !== null && data.base_net_worth !== undefined) {
                const base = Number(data.base_net_worth || 0);
                accountStorage.setItem('baseNetWorth', base.toString());
                baseNetWorthMemo = base;
                return base;
            }
        } catch (err) {
            console.error("Error reading baseNetWorth from Supabase:", err);
        }

        const fallback = Number(accountStorage.getItem('baseNetWorth') || 0);
        baseNetWorthMemo = fallback;
        return fallback;
    }

    /**
     * Updates the base net worth on the cloud profile and local cache
     */
    static async updateBaseNetWorth(newBaseAmount) {
        const numericBase = Number(newBaseAmount) || 0;

        if (!Number.isFinite(Number(newBaseAmount))) throw new Error("Saldo inválido.");

        const userId = await getCurrentUserId();
        if (!userId) throw new Error("Usuário não autenticado");

        const { error } = await supabase
            .from('user_profiles')
            .upsert({
                id: userId,
                base_net_worth: numericBase,
                last_sync: new Date().toISOString()
            }, { onConflict: 'id' });

        if (error) {
            console.error("Error updating base net worth in Supabase:", error);
            throw error;
        }
        assertStorageAccount(userId);
        accountStorage.setItem('baseNetWorth', numericBase.toString());
        syncCacheScope(userId);
        baseNetWorthMemo = numericBase;
    }

    /**
     * Fast global sum for Net Worth (Receitas - Despesas) up to the specified month/year.
     * Reuses an account-scoped in-memory ledger across month switches and invalidates on any write.
     */
    static async getNetWorth(year, month, isSplitByTwoEnabled = false) {
        const userId = await getCurrentUserId();
        if (!userId) return Number(accountStorage.getItem('baseNetWorth') || 0);

        syncCacheScope(userId);

        // Ensure historical split-by-two preferences are loaded before summing multi-month history
        await MonthPreferencesService.ensureSynced().catch(() => {});

        const baseNetWorth = await this.getBaseNetWorth();

        const parsedYear = parseInt(year, 10);
        const parsedMonth = parseInt(month, 10);
        const padMonth = String(parsedMonth).padStart(2, '0');
        const lastDay = new Date(Date.UTC(parsedYear, parsedMonth, 0)).getUTCDate();
        const endOfMonthISO = `${parsedYear}-${padMonth}-${String(lastDay).padStart(2, '0')}T23:59:59.999Z`;

        let ledgerRows = historicalLedgerCache;
        if (!ledgerRows) {
            if (!inFlightLedgerPromise) {
                inFlightLedgerPromise = (async () => {
                    const { data, error } = await fetchAllRows(() => supabase.from('transactions')
                        .select('amount, type, date, is_split_by_2, is_third_party')
                        .eq('user_id', userId)
                        .order('id', { ascending: true }));

                    if (error) {
                        console.error("Error fetching net worth:", error);
                        throw error;
                    }
                    assertStorageAccount(userId);
                    const rows = Array.isArray(data) ? data : [];
                    historicalLedgerCache = rows;
                    return rows;
                })();
            }
            try {
                ledgerRows = await inFlightLedgerPromise;
            } finally {
                inFlightLedgerPromise = null;
            }
        }

        const endTimestamp = Date.parse(endOfMonthISO);
        const historicalDiff = ledgerRows.reduce((acc, tx) => {
            if (tx.date) {
                const txTime = Date.parse(tx.date);
                if (!Number.isNaN(txTime) && txTime > endTimestamp) {
                    return acc;
                }
            }
            const effectiveTransactionAmount = getEffectiveTransactionAmount(tx, isSplitByTwoEnabled);
            return tx.type === 'Income' ? acc + effectiveTransactionAmount : acc - effectiveTransactionAmount;
        }, 0);

        return baseNetWorth + historicalDiff;
    }

    /**
     * Gets available years from the database by fetching unique dates
     */
    static async getAvailableYears() {
        const userId = await getCurrentUserId();
        if (!userId) {
            return [new Date().getFullYear()];
        }

        const { data, error } = await fetchAllRows(() => supabase.from('transactions')
            .select('date')
            .eq('user_id', userId).order('id', { ascending: true }));

        if (error) {
            console.error("Error fetching years:", error);
            const currentYear = new Date().getFullYear();
            return [currentYear];
        }

        const years = new Set(data.map(tx => new Date(tx.date).getUTCFullYear()));
        const currentYear = new Date().getFullYear();
        years.add(currentYear); // Always include current year

        return Array.from(years).sort((a, b) => a - b);
    }

    /**
     * Add a new transaction (supports multiple installments and UTC-safe month progression)
     */
    static async addTransaction(transaction) {
        validateTransaction(transaction);
        if (transaction.is_recurring && transaction.total_installments > 1) throw new Error("Escolha parcelas ou recorrência.");
        const userId = await getCurrentUserId();
        if (!userId) throw new Error("Usuário não autenticado");

        const totalInstallments = parseInt(transaction.total_installments, 10) || 1;
        const currentInstallment = parseInt(transaction.installment_number, 10) || 1;
        const installmentGroupId = totalInstallments > 1 ? crypto.randomUUID() : null;
        const isRecurring = Boolean(transaction.is_recurring);
        const recurringGroupId = isRecurring ? crypto.randomUUID() : null;

        const nowUtc = new Date();
        const baseParts = parseUtcDateParts(transaction.date) || {
            year: nowUtc.getUTCFullYear(),
            month: nowUtc.getUTCMonth() + 1,
            day: nowUtc.getUTCDate(),
        };

        const txList = [];
        const installmentsToGenerate = isRecurring ? 12 : (totalInstallments - currentInstallment + 1);

        for (let i = 0; i < installmentsToGenerate; i++) {
            const targetDate = addUtcMonthsToParts(baseParts, i);

            const txToInsert = {
                user_id: userId,
                description: transaction.description,
                amount: transaction.amount,
                type: transaction.type,
                category: transaction.category || 'General',
                subcategory: normalizeSubcategory(transaction.subcategory),
                date: targetDate.isoString,
                is_recurring: isRecurring,
                credit_card_name: transaction.credit_card_name || null,
                is_split_by_2: transaction.type === 'Expense' ? Boolean(transaction.is_split_by_2) : false,
                is_third_party: transaction.type === 'Expense' ? Boolean(transaction.is_third_party) : false
            };

            if (totalInstallments > 1) {
                txToInsert.total_installments = totalInstallments;
                txToInsert.installment_number = currentInstallment + i;
                txToInsert.installment_group_id = installmentGroupId;
            } else if (isRecurring) {
                txToInsert.installment_group_id = recurringGroupId;
            }
            txList.push(txToInsert);
        }

        const { data, error } = await supabase
            .from('transactions')
            .insert(txList)
            .select();

        if (error) {
            console.error("Error adding transaction:", error);
            throw error;
        }
        resetAllCaches();
        return data;
    }

    /**
     * Update an existing transaction and propagate relevant changes to future transactions in the series
     */
    static async updateTransaction(id, transaction) {
        validateTransaction(transaction);
        const userId = await getCurrentUserId();
        if (!userId) throw new Error('Usuário não autenticado');
        const payload = {
            ...transaction,
            subcategory: normalizeSubcategory(transaction.subcategory),
        };
        if (payload.date.length === 10) payload.date += 'T12:00:00Z';
        const { data, error } = await supabase.rpc('edit_transaction_series', { p_id: id, p_transaction: payload });
        if (error) throw error;
        resetAllCaches();
        return data;
    }

    /**
     * Fetch all transactions that belong to the same installment or recurring group
     */
    static async getTransactionsByInstallmentGroup(installmentGroupId) {
        const userId = await getCurrentUserId();
        if (!userId || !installmentGroupId) return [];

        const { data, error } = await fetchAllRows(() => supabase.from('transactions')
            .select('*')
            .eq('user_id', userId)
            .eq('installment_group_id', installmentGroupId)
            .order('date', { ascending: true }).order('id', { ascending: true }));

        if (error) {
            console.error("Error fetching grouped transactions:", error);
            throw error;
        }

        return data || [];
    }

    /**
     * Delete a transaction by ID
     */
    static async deleteTransaction(id) {
        const { error } = await supabase
            .from('transactions')
            .delete()
            .eq('id', id);

        if (error) {
            console.error("Error deleting transaction:", error);
            throw error;
        }
        resetAllCaches();
        return true;
    }

    /**
     * Delete multiple transactions by ID in a single request
     */
    static async deleteTransactions(ids) {
        const validIds = Array.isArray(ids) ? ids.filter(Boolean) : [];
        if (validIds.length === 0) return true;

        const { error } = await supabase
            .from('transactions')
            .delete()
            .in('id', validIds);

        if (error) {
            console.error("Error deleting transactions:", error);
            throw error;
        }
        resetAllCaches();
        return true;
    }

    /**
     * Get all transactions for the current user across all time
     */
    static async getAllTransactions() {
        const userId = await getCurrentUserId();
        if (!userId) return [];

        const { data, error } = await fetchAllRows(() => supabase.from("transactions")
            .select("*")
            .eq("user_id", userId)
            .order("date", { ascending: false }).order('id', { ascending: true }));

        if (error) {
            console.error("Error fetching all transactions for backup:", error);
            throw error;
        }
        return data || [];
    }

    /**
     * Bulk upsert transactions into Supabase for the current user
     * Breaks operations into chunks of 100 to prevent payload limits
     */
    static async bulkUpsertTransactions(rawTransactionsList) {
        const userId = await getCurrentUserId();
        if (!userId) throw new Error("Usuário não autenticado no Supabase");

        if (!Array.isArray(rawTransactionsList) || rawTransactionsList.length === 0) {
            return 0;
        }

        // Sanitize and attach current user_id
        const sanitizedTransactions = rawTransactionsList.map(t => {
            const copy = { ...t };
            copy.user_id = userId;
            if (!copy.description) copy.description = "Sem descrição";
            if (typeof copy.amount !== "number") copy.amount = parseFloat(copy.amount) || 0;
            return copy;
        });

        const chunkSize = 100;
        let totalUpserted = 0;

        for (let i = 0; i < sanitizedTransactions.length; i += chunkSize) {
            assertStorageAccount(userId);
            const chunk = sanitizedTransactions.slice(i, i + chunkSize);
            const { data, error } = await supabase
                .from("transactions")
                .upsert(chunk, { onConflict: "id" })
                .select("id");

            if (error) {
                console.error("Error bulk upserting transaction chunk:", error);
                throw error;
            }

            totalUpserted += (data ? data.length : chunk.length);
        }

        resetAllCaches();
        return totalUpserted;
    }
}

const ORIGINAL_GET_TRANSACTIONS = TransactionService.getTransactions;
