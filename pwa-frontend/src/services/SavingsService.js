import { accountStorage, assertStorageAccount, getStorageAccount } from './accountStorage.js';
import { supabase } from './supabaseClient.js';
import { AuthService } from './AuthService.js';
import { fetchAllRows } from '../utils/pagination.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cachedAccount = undefined;
let cachedRawGoals = undefined;
let cachedGoalsArray = [];

async function getCurrentUserId() {
    const accountAtStart = getStorageAccount();
    try {
        const session = await AuthService.getSession();
        if (session?.user?.id) {
            assertStorageAccount(accountAtStart);
            if (session.user.id !== accountAtStart) return null;
        }
        return session?.user?.id || null;
    } catch {
        return null;
    }
}

function pushGoalToCloud(goal) {
    if (!goal || !UUID_REGEX.test(String(goal.id || '')) || !supabase) return;
    getCurrentUserId()
        .then(async (userId) => {
            if (!userId) return;
            const payload = {
                id: goal.id,
                user_id: userId,
                name: goal.name,
                target_amount: Number(goal.targetAmount) || 0,
                current_amount: Number(goal.currentAmount) || 0,
                created_at: goal.createdAt || new Date().toISOString(),
            };
            const { error } = await supabase
                .from('savings_goals')
                .upsert(payload, { onConflict: 'id' });
            if (error) {
                console.warn('Erro ao sincronizar caixinha no Supabase:', error);
            }
        })
        .catch((err) => {
            console.warn('Exceção ao sincronizar caixinha no Supabase:', err);
        });
}

function removeGoalFromCloud(goalId) {
    if (!goalId || !UUID_REGEX.test(String(goalId)) || !supabase) return;
    getCurrentUserId()
        .then(async (userId) => {
            if (!userId) return;
            const { error } = await supabase
                .from('savings_goals')
                .delete()
                .eq('id', goalId)
                .eq('user_id', userId);
            if (error) {
                console.warn('Erro ao excluir caixinha no Supabase:', error);
            }
        })
        .catch((err) => {
            console.warn('Exceção ao excluir caixinha no Supabase:', err);
        });
}

export class SavingsService {
    static storageKey = '@appdecustos/savings_goals';

    static getGoals() {
        const currentAccount = getStorageAccount();
        const raw = accountStorage.getItem(this.storageKey);

        if (currentAccount === cachedAccount && raw === cachedRawGoals) {
            return cachedGoalsArray.map((g) => ({ ...g }));
        }

        cachedAccount = currentAccount;
        cachedRawGoals = raw;
        try {
            const parsed = raw ? JSON.parse(raw) : [];
            cachedGoalsArray = Array.isArray(parsed) ? parsed : [];
        } catch {
            cachedGoalsArray = [];
        }
        return cachedGoalsArray.map((g) => ({ ...g }));
    }

    static getGoalById(id) {
        return this.getGoals().find(g => g.id === id);
    }

    static getTotalSaved() {
        const goals = this.getGoals();
        return goals.reduce((sum, goal) => sum + (Number(goal.currentAmount) || 0), 0);
    }

    static saveGoals(goals) {
        const safeGoals = Array.isArray(goals) ? goals : [];
        const serialized = JSON.stringify(safeGoals);
        accountStorage.setItem(this.storageKey, serialized);
        cachedAccount = getStorageAccount();
        cachedRawGoals = serialized;
        cachedGoalsArray = safeGoals.map((g) => ({ ...g }));
    }

    static addGoal(name, targetAmount, icon = '🎯') {
        const goals = this.getGoals();
        const newGoal = {
            id: crypto.randomUUID(),
            name,
            targetAmount: Number(targetAmount),
            currentAmount: 0,
            icon,
            createdAt: new Date().toISOString()
        };
        goals.push(newGoal);
        this.saveGoals(goals);
        pushGoalToCloud(newGoal);
        return newGoal;
    }

    static updateGoal(id, updates) {
        const goals = this.getGoals();
        const index = goals.findIndex(g => g.id === id);
        if (index !== -1) {
            goals[index] = { ...goals[index], ...updates, updatedAt: new Date().toISOString() };
            this.saveGoals(goals);
            pushGoalToCloud(goals[index]);
            return goals[index];
        }
        return null;
    }

    static addFunds(id, amount) {
        const goals = this.getGoals();
        const index = goals.findIndex(g => g.id === id);
        if (index !== -1) {
            goals[index].currentAmount += Number(amount);
            goals[index].updatedAt = new Date().toISOString();
            this.saveGoals(goals);
            pushGoalToCloud(goals[index]);
            return goals[index];
        }
        return null;
    }

    static withdrawFunds(id, amount) {
        const goals = this.getGoals();
        const index = goals.findIndex(g => g.id === id);
        if (index !== -1) {
            goals[index].currentAmount = Math.max(0, goals[index].currentAmount - Number(amount));
            goals[index].updatedAt = new Date().toISOString();
            this.saveGoals(goals);
            pushGoalToCloud(goals[index]);
            return goals[index];
        }
        return null;
    }

    static deleteGoal(id) {
        let goals = this.getGoals();
        goals = goals.filter(g => g.id !== id);
        this.saveGoals(goals);
        removeGoalFromCloud(id);
    }

    /**
     * Synchronizes local savings goals with Supabase `public.savings_goals`,
     * preserving local emoji icons while converging balances across devices.
     */
    static async syncWithCloud() {
        const userId = await getCurrentUserId();
        if (!userId || !supabase) return this.getGoals();

        try {
            const { data, error } = await fetchAllRows(() =>
                supabase
                    .from('savings_goals')
                    .select('*')
                    .eq('user_id', userId)
                    .order('created_at', { ascending: true })
            );

            if (error) {
                console.warn('Erro ao buscar caixinhas do Supabase:', error);
                return this.getGoals();
            }

            assertStorageAccount(userId);
            const localGoals = this.getGoals();
            const localById = new Map(localGoals.map((g) => [g.id, g]));
            const cloudRows = Array.isArray(data) ? data : [];
            const cloudIds = new Set();
            const merged = [];

            cloudRows.forEach((row) => {
                cloudIds.add(row.id);
                const existingLocal = localById.get(row.id);
                merged.push({
                    id: row.id,
                    name: row.name || existingLocal?.name || 'Meta',
                    targetAmount: Number(row.target_amount ?? existingLocal?.targetAmount ?? 0),
                    currentAmount: Number(row.current_amount ?? existingLocal?.currentAmount ?? 0),
                    icon: existingLocal?.icon || '🎯',
                    createdAt: row.created_at || existingLocal?.createdAt || new Date().toISOString(),
                    updatedAt: existingLocal?.updatedAt,
                });
            });

            const pendingUploads = [];
            localGoals.forEach((localGoal) => {
                if (!cloudIds.has(localGoal.id)) {
                    merged.push(localGoal);
                    if (UUID_REGEX.test(String(localGoal.id || ''))) {
                        pendingUploads.push({
                            id: localGoal.id,
                            user_id: userId,
                            name: localGoal.name,
                            target_amount: Number(localGoal.targetAmount) || 0,
                            current_amount: Number(localGoal.currentAmount) || 0,
                            created_at: localGoal.createdAt || new Date().toISOString(),
                        });
                    }
                }
            });

            this.saveGoals(merged);

            if (pendingUploads.length > 0) {
                const { error: uploadErr } = await supabase
                    .from('savings_goals')
                    .upsert(pendingUploads, { onConflict: 'id' });
                if (uploadErr) {
                    console.warn('Falha ao enviar caixinhas locais para o Supabase:', uploadErr);
                }
            }

            return merged;
        } catch (err) {
            console.warn('Exceção ao sincronizar caixinhas com a nuvem:', err);
            return this.getGoals();
        }
    }
}
