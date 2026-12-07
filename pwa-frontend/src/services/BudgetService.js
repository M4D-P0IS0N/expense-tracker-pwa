import { accountStorage, getStorageAccount } from './accountStorage.js';

let cachedAccount = undefined;
let cachedRawString = undefined;
let cachedBudgetsMap = {};

export class BudgetService {
    static storageKey = '@appdecustos/budgets';

    static getBudgets() {
        const currentAccount = getStorageAccount();
        const raw = accountStorage.getItem(this.storageKey);

        if (currentAccount === cachedAccount && raw === cachedRawString) {
            return cachedBudgetsMap;
        }

        cachedAccount = currentAccount;
        cachedRawString = raw;
        try {
            const parsed = raw ? JSON.parse(raw) : {};
            cachedBudgetsMap = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        } catch {
            cachedBudgetsMap = {};
        }
        return cachedBudgetsMap;
    }

    static getBudget(category) {
        const budgets = this.getBudgets();
        return budgets[category] || 0; // 0 means no budget set
    }

    static setBudget(category, amount) {
        const budgets = { ...this.getBudgets() };
        if (amount <= 0) {
            delete budgets[category];
        } else {
            budgets[category] = amount;
        }
        const serialized = JSON.stringify(budgets);
        accountStorage.setItem(this.storageKey, serialized);
        cachedAccount = getStorageAccount();
        cachedRawString = serialized;
        cachedBudgetsMap = budgets;
    }
}
