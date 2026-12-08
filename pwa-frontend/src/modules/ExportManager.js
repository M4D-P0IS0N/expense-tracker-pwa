import { fetchAllRows } from '../utils/pagination.js';
import { escapeHtml, csvField } from '../utils/escapeHtml.js';
import { validateBackup } from '../utils/backupValidation.js';
import { isRestorableKey } from '../services/accountStorage.js';
import { accountStorage, assertStorageAccount, getStorageAccount } from '../services/accountStorage.js';
// --- Export & Backup Manager ---
// Handles CSV, PDF, JSON Export, Retrospective Report, and Full Backup Restoration.

import { exportRetrospectivePdfReport } from "./RetrospectivePdfGenerator.js";
import { exportMonthlyPdfReport } from "./MonthlyPdfGenerator.js";
import { BudgetService as DefaultBudgetService } from "../services/BudgetService.js";
import { NotebookService as DefaultNotebookService } from "../services/NotebookService.js";
import { normalizeCategory, normalizeSubcategory } from "../utils/categoryUtils.js";

export function initExportManager(options) {
    const {
        exportPdfBtn,
        exportCsvBtn,
        exportJsonBtn,
        exportRetrospectiveBtn,
        exportFullCsvBtn,
        importBackupBtn,
        importFileInput,
        getTransactions,
        TransactionService,
        SubcategoryService,
        BudgetService = DefaultBudgetService,
        NotebookService = DefaultNotebookService,
        gamificationService,
        updateAvatarUI,
        supabase,
        showNotification,
        reloadData,
        getIsSplitByTwoEnabled,
        isSplitByTwoEnabled
    } = options;

    const notifyExportSuccess = () => {
        if (gamificationService && typeof gamificationService.onDataExported === "function") {
            gamificationService.onDataExported();
        }
        if (updateAvatarUI && typeof updateAvatarUI === "function") {
            updateAvatarUI();
        }
    };

    if (exportRetrospectiveBtn) {
        exportRetrospectiveBtn.addEventListener("click", async () => {
            const isSplitByTwo = typeof getIsSplitByTwoEnabled === "function" ? getIsSplitByTwoEnabled() : Boolean(isSplitByTwoEnabled);
            exportRetrospectiveBtn.disabled = true;
            try {
                const opened = await exportRetrospectivePdfReport({ TransactionService, getTransactions, showNotification, isSplitByTwoEnabled: isSplitByTwo });
                if (opened) notifyExportSuccess();
            } finally {
                exportRetrospectiveBtn.disabled = false;
            }
        });
    }

    if (exportPdfBtn) {
        exportPdfBtn.addEventListener("click", async () => {
            const transactions = getTransactions ? getTransactions() : [];
            const isSplitByTwo = typeof getIsSplitByTwoEnabled === "function" ? getIsSplitByTwoEnabled() : Boolean(isSplitByTwoEnabled);
            const month = document.getElementById("filter-month") ? document.getElementById("filter-month").value : "01";
            const year = document.getElementById("filter-year") ? document.getElementById("filter-year").value : new Date().getFullYear();

            exportPdfBtn.disabled = true;
            try {
                const opened = await exportMonthlyPdfReport({
                    transactions,
                    TransactionService,
                    month,
                    year,
                    isSplitByTwoEnabled: isSplitByTwo,
                    budgetService: BudgetService,
                    showNotification,
                });
                if (opened) notifyExportSuccess();
            } finally {
                exportPdfBtn.disabled = false;
            }
        });
    }

    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            const transactions = getTransactions ? getTransactions() : [];
            if (!transactions || transactions.length === 0) {
                if (showNotification) showNotification("Nenhuma transação carregada para exportar.", "warning");
                else alert("Nenhuma transação carregada para exportar.");
                return;
            }

            const headers = ["Data", "Tipo", "Categoria", "Subcategoria", "Descrição", "Valor (R$)", "Cartão", "Parcelas"];
            const rows = transactions.map(t => [
                t.date,
                t.type,
                t.category || "",
                t.subcategory || "",
                t.description || "",
                t.amount,
                t.credit_card_name || "",
                t.total_installments > 1 ? (t.installment_number + "/" + t.total_installments) : "1/1"
            ]);

            const csvContent = [
                headers.join(","),
                ...rows.map(r => r.map(csvField).join(","))
            ].join("\n");

            const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", "extrato_app_custos_" + (new Date()).toISOString().slice(0, 10) + ".csv");
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            notifyExportSuccess();
        });
    }

    if (exportJsonBtn) {
        exportJsonBtn.addEventListener("click", async () => {
            if (await exportFullJsonBackup({ TransactionService, SubcategoryService, supabase, showNotification })) notifyExportSuccess();
        });
    }

    if (exportFullCsvBtn) {
        exportFullCsvBtn.addEventListener("click", async () => {
            if (await exportFullCsv({ TransactionService, showNotification })) notifyExportSuccess();
        });
    }

    if (importBackupBtn && importFileInput) {
        importBackupBtn.addEventListener("click", () => {
            importFileInput.value = "";
            importFileInput.click();
        });

        importFileInput.addEventListener("change", async (e) => {
            const file = e.target.files[0];
            if (file) {
                await importBackup(file, { TransactionService, SubcategoryService, supabase, showNotification, reloadData,
                    confirmRestore: summary => confirm(summary + '\n\nOs registros serão vinculados à conta atual. Exporte seu backup antes de continuar. Restaurar?') });
            }
        });
    }
}

export async function exportFullJsonBackup({ TransactionService, SubcategoryService, supabase, showNotification }) {
    try {
        if (!TransactionService) throw new Error("TransactionService não configurado.");
        const accountAtStart = getStorageAccount();
        const transactions = await TransactionService.getAllTransactions();
        assertStorageAccount(accountAtStart);

        let userProfile = null;
        let savingsGoals = [];
        let achievements = [];
        let monthPreferences = [];
        let notebookNotes = [];
        let subcategories = [];

        if (supabase) {
            const sessionRes = await supabase.auth.getSession();
            const userId = sessionRes?.data?.session?.user?.id;

            if (userId) {
                const { data: prof, error: profError } = await supabase.from("user_profiles").select("*").eq("id", userId).maybeSingle();
                if (profError) throw profError;
                if (prof) userProfile = prof;

                const { data: sg, error: sgError } = await fetchAllRows(() => supabase.from("savings_goals").select("*").eq("user_id", userId).order("id", { ascending: true }));
                if (sgError) throw sgError;
                if (sg) savingsGoals = sg;

                const { data: ach, error: achError } = await fetchAllRows(() => supabase.from("achievements").select("*").eq("user_id", userId).order("id", { ascending: true }));
                if (achError) throw achError;
                if (ach) achievements = ach;

                const { data: mp, error: mpError } = await fetchAllRows(() => supabase.from("month_preferences").select("*").eq("user_id", userId).order("id", { ascending: true }));
                if (mpError) throw mpError;
                if (mp) monthPreferences = mp;

                const { data: nn, error: nnError } = await fetchAllRows(() => supabase.from("notebook_notes").select("*").eq("user_id", userId).order("id", { ascending: true }));
                if (nnError) throw nnError;
                if (nn) notebookNotes = nn;

                const { data: sc } = await supabase.from("subcategories").select("*").eq("user_id", userId);
                if (sc) subcategories = sc;
            }
        } else if (SubcategoryService && typeof SubcategoryService.getAllFromCloud === "function") {
            subcategories = await SubcategoryService.getAllFromCloud();
        }

        assertStorageAccount(accountAtStart);
        const localStorageData = {};
        for (let i = 0; i < accountStorage.length; i++) {
            const key = accountStorage.key(i);
            if (key && isRestorableKey(key)) {
                localStorageData[key] = accountStorage.getItem(key);
            }
        }

        const backupPayload = {
            version: "1.1",
            exportedAt: new Date().toISOString(),
            appName: "App de Custos PWA",
            data: {
                transactions,
                userProfile,
                savingsGoals,
                achievements,
                monthPreferences,
                notebookNotes,
                subcategories,
                localStorageData
            }
        };

        const blob = new Blob([JSON.stringify(backupPayload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const dateStr = new Date().toISOString().split("T")[0];
        a.href = url;
        a.download = "backup_app_custos_" + dateStr + ".json";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        if (showNotification) showNotification("Backup completo exportado com sucesso (JSON)!", "success");
        return true;
    } catch (err) {
        console.error("Erro ao exportar backup JSON:", err);
        if (showNotification) showNotification("Erro ao exportar backup JSON.", "error");
    }
}

export async function exportFullCsv({ TransactionService, showNotification }) {
    try {
        if (!TransactionService) throw new Error("TransactionService não configurado.");
        const accountAtStart = getStorageAccount();
        const transactions = await TransactionService.getAllTransactions();
        assertStorageAccount(accountAtStart);
        if (!transactions || transactions.length === 0) {
            if (showNotification) showNotification("Nenhuma transação encontrada para exportar.", "warning");
            return;
        }

        const headers = ["ID", "Data", "Tipo", "Categoria", "Subcategoria", "Descrição", "Valor (R$)", "Cartão", "Parcela", "Total Parcelas", "Recorrente", "DivididoPor2", "Terceiro", "GrupoID"];
        const rows = transactions.map(t => [
            t.id || "",
            t.date || "",
            t.type || "",
            t.category || "",
            t.subcategory || "",
            t.description || "",
            t.amount || 0,
            t.credit_card_name || "",
            t.installment_number || 1,
            t.total_installments || 1,
            t.is_recurring ? "Sim" : "Não",
            t.is_split_by_2 ? "Sim" : "Não",
            t.is_third_party ? "Sim" : "Não",
            t.installment_group_id || ""
        ]);

        const csvContent = [
            headers.join(","),
            ...rows.map(r => r.map(csvField).join(","))
        ].join("\n");

        const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const dateStr = new Date().toISOString().split("T")[0];
        link.setAttribute("href", url);
        link.setAttribute("download", "extrato_completo_app_custos_" + dateStr + ".csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        if (showNotification) showNotification("CSV completo de todo o histórico exportado!", "success");
        return true;
    } catch (err) {
        console.error("Erro ao exportar CSV completo:", err);
        if (showNotification) showNotification("Erro ao exportar CSV completo.", "error");
    }
}

export async function importBackup(file, { TransactionService, SubcategoryService, supabase, showNotification, reloadData, confirmRestore }) {
    if (!file) return;
    const completedSections = [];
    const restoreSection = async (label, query) => {
        const { error } = await query;
        if (error) throw error;
        completedSections.push(label);
    };

    try {
        if (file.size > 25 * 1024 * 1024) throw new Error("Backup excede 25 MB.");
        const text = await file.text();
        if (text.length > 25 * 1024 * 1024) throw new Error("Backup excede 25 MB.");
        let backupObj;
        try {
            backupObj = JSON.parse(text);
        } catch (e) {
            throw new Error("Arquivo inválido. Deve ser um arquivo JSON formatado.");
        }

        if (!backupObj || !backupObj.data) {
            throw new Error("Formato de backup não reconhecido.");
        }

        validateBackup(backupObj);
        const { transactions, userProfile, savingsGoals, achievements, monthPreferences, notebookNotes, subcategories, localStorageData } = backupObj.data;
        if (confirmRestore) {
            const summary = `Prévia: ${transactions?.length || 0} transações, ${subcategories?.length || 0} subcategorias, ${savingsGoals?.length || 0} metas na nuvem, ${achievements?.length || 0} conquistas na nuvem, ${monthPreferences?.length || 0} preferências mensais e ${notebookNotes?.length || 0} notas.\nDados locais: ${Object.keys(localStorageData || {}).filter(isRestorableKey).length} seções. Perfil na nuvem: ${userProfile ? 'sim' : 'não'}.`;
            if (!await confirmRestore(summary)) return;
        }

        let userId = null;
        if (supabase) {
            const sessionRes = await supabase.auth.getSession();
            userId = sessionRes?.data?.session?.user?.id;
        }

        if (!userId) throw new Error("Usuário não autenticado.");
        assertStorageAccount(userId);
        let restoredTxCount = 0;

        if (Array.isArray(transactions) && transactions.length > 0 && TransactionService) {
            restoredTxCount = await TransactionService.bulkUpsertTransactions(transactions);
            completedSections.push('transações');
        }

        if (userProfile && userId && supabase) {
            const profileToUpsert = { ...userProfile, id: userId, last_sync: new Date().toISOString() };
            await restoreSection('perfil', supabase.from("user_profiles").upsert(profileToUpsert, { onConflict: "id" }));
        }

        if (Array.isArray(savingsGoals) && savingsGoals.length > 0 && userId && supabase) {
            const goalsToUpsert = savingsGoals.map(g => ({ ...g, user_id: userId }));
            await restoreSection('metas', supabase.from("savings_goals").upsert(goalsToUpsert, { onConflict: "id" }));
        }

        if (Array.isArray(achievements) && achievements.length > 0 && userId && supabase) {
            const achToUpsert = achievements.map(a => ({ ...a, user_id: userId }));
            await restoreSection('conquistas', supabase.from("achievements").upsert(achToUpsert, { onConflict: "id" }));
        }

        if (Array.isArray(monthPreferences) && monthPreferences.length > 0 && userId && supabase) {
            const prefsToUpsert = monthPreferences.map(p => ({
                user_id: userId,
                year: parseInt(p.year, 10),
                month: parseInt(p.month, 10),
                is_split_by_2: Boolean(p.is_split_by_2),
                updated_at: new Date().toISOString()
            }));
            await restoreSection('preferências mensais', supabase.from("month_preferences").upsert(prefsToUpsert, { onConflict: "user_id,year,month" }));
        }

        if (Array.isArray(notebookNotes) && notebookNotes.length > 0 && userId && supabase) {
            const notesToUpsert = notebookNotes.map(n => ({
                user_id: userId,
                year: parseInt(n.year, 10),
                month: parseInt(n.month, 10),
                content: n.content || "",
                history: Array.isArray(n.history) ? n.history : [],
                updated_at: new Date().toISOString()
            }));
            await restoreSection('notas', supabase.from("notebook_notes").upsert(notesToUpsert, { onConflict: "user_id,year,month" }));
        }

        if (Array.isArray(subcategories) && subcategories.length > 0 && userId && supabase) {
            const subcatsToUpsert = subcategories
                .filter(s => s && (s.category_name || s.category) && s.name)
                .map(s => ({
                    user_id: userId,
                    category_name: normalizeCategory(s.category_name || s.category).name,
                    name: normalizeSubcategory(s.name),
                    updated_at: new Date().toISOString()
                }))
                .filter(s => s.name);
            if (subcatsToUpsert.length > 0) {
                await restoreSection('subcategorias', supabase.from("subcategories").upsert(subcatsToUpsert, { onConflict: "user_id,category_name,name" }));
            }
        }

        assertStorageAccount(userId);
        if (SubcategoryService && typeof SubcategoryService.registerFromTransactions === "function" && Array.isArray(transactions)) {
            SubcategoryService.registerFromTransactions(transactions);
        }
        if (localStorageData && typeof localStorageData === "object") {
            Object.keys(localStorageData).forEach(key => {
                if (isRestorableKey(key) && localStorageData[key] !== null && localStorageData[key] !== undefined) {
                    accountStorage.setItem(key, localStorageData[key]);
                }
            });
        }

        if (showNotification) showNotification("Backup restaurado com sucesso! " + restoredTxCount + " transações importadas.", "success");

        if (reloadData && typeof reloadData === "function") {
            await reloadData();
        }
    } catch (err) {
        console.error("Erro ao importar backup:", err);
        if (showNotification) showNotification(`Restauração interrompida; etapas anteriores podem ter sido gravadas. Seções concluídas: ${completedSections.join(', ') || 'nenhuma'}. ${err.message}`, "error");
    }
}
