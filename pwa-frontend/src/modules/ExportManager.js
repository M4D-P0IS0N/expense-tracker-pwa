import { fetchAllRows } from '../utils/pagination.js';
import { escapeHtml, csvField } from '../utils/escapeHtml.js';
import { validateBackup } from '../utils/backupValidation.js';
import { isRestorableKey } from '../services/accountStorage.js';
import { accountStorage, assertStorageAccount, getStorageAccount } from '../services/accountStorage.js';
// --- Export & Backup Manager ---
// Handles CSV, PDF, JSON Export, Retrospective Report, and Full Backup Restoration.

import { exportRetrospectivePdfReport } from "./RetrospectivePdfGenerator.js";
import { getEffectiveTransactionAmount, shouldApplySplitByTwo, shouldIgnoreThirdParty } from "../utils/splitTransactionAmount.js";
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
        exportPdfBtn.addEventListener("click", () => {
            const transactions = getTransactions ? getTransactions() : [];
            if (!transactions || transactions.length === 0) {
                if (showNotification) showNotification("Nenhuma transação carregada para exportar.", "warning");
                else alert("Nenhuma transação carregada para exportar.");
                return;
            }

            const isSplitByTwo = typeof getIsSplitByTwoEnabled === "function" ? getIsSplitByTwoEnabled() : Boolean(isSplitByTwoEnabled);

            const month = document.getElementById("filter-month") ? document.getElementById("filter-month").value : "01";
            const year = document.getElementById("filter-year") ? document.getElementById("filter-year").value : new Date().getFullYear();

            let totalIncome = 0;
            let totalExpense = 0;
            const expensesByCategory = {};
            const expensesByCard = {};

            const rowsHtml = transactions.map(t => {
                const effectiveAmount = getEffectiveTransactionAmount(t, isSplitByTwo);
                const isHalved = shouldApplySplitByTwo(t, isSplitByTwo);
                const isIgnoredThirdParty = shouldIgnoreThirdParty(t, isSplitByTwo);

                let displayAmount = t.amount;
                let splitTag = "";

                if (isIgnoredThirdParty) {
                    splitTag = ' <span style="font-size:10px; color:#d97706; font-weight:600;">(Terceiro/Isento)</span>';
                } else if (isHalved) {
                    displayAmount = effectiveAmount;
                    splitTag = ' <span style="font-size:10px; color:#2563eb; font-weight:600;">(1/2)</span>';
                }

                if (t.type === "Income") {
                    totalIncome += effectiveAmount;
                } else {
                    totalExpense += effectiveAmount;
                    const normalized = normalizeCategory(t.category);
                    const catName = normalized.name;
                    expensesByCategory[catName] = (expensesByCategory[catName] || 0) + effectiveAmount;

                    const cardName = t.credit_card_name || "Sem Cartão";
                    expensesByCard[cardName] = (expensesByCard[cardName] || 0) + effectiveAmount;
                }

                const d = new Date(t.date);
                const dateStr = !isNaN(d.getTime()) ? d.toLocaleDateString("pt-BR") : t.date;
                const formattedVal = "R$ " + Number(displayAmount).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                const typeColor = t.type === "Income" ? "#16a34a" : "#dc2626";

                let details = "";
                if (t.credit_card_name) details += "💳 " + t.credit_card_name + " ";
                if (t.total_installments > 1) details += "🔢 Parcela " + t.installment_number + "/" + t.total_installments + " ";
                if (t.is_recurring) details += "🔁 Recorrente ";

                const normalizedSub = normalizeSubcategory(t.subcategory);
                const categoryDisplay = (t.category || "Geral") + (normalizedSub ? (" › " + normalizedSub) : "");

                return '<tr>' +
          '<td style="white-space:nowrap;">' + escapeHtml(dateStr) + '</td>' +
          '<td style="color:' + typeColor + '; font-weight:600;">' + (t.type === "Income" ? "Receita" : "Despesa") + '</td>' +
          '<td>' + escapeHtml(t.description) + '</td>' +
          '<td>' + escapeHtml(categoryDisplay) + '</td>' +
          '<td style="font-weight:600; text-align:right; white-space:nowrap;">' + formattedVal + splitTag + '</td>' +
          '<td style="font-size:11px; color:#666;">' + escapeHtml(details) + '</td>' +
        '</tr>';
            }).join("");

            const balance = totalIncome - totalExpense;
            const formatCur = (val) => "R$ " + Number(val).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const hasExpenses = totalExpense > 0;

            const PALETTE = [
                "#3b82f6", "#ef4444", "#10b981", "#f59e0b", "#8b5cf6",
                "#ec4899", "#06b6d4", "#14b8a6", "#f97316", "#6366f1",
                "#84cc16", "#eab308", "#a855f7", "#d946ef", "#64748b"
            ];

            function renderDoughnutToDataUrl(labels, values) {
                const total = values.reduce((sum, current) => sum + current, 0);
                if (total <= 0) return "";

                const canvas = document.createElement("canvas");
                const canvasWidth = 380;
                const canvasHeight = Math.max(220, labels.length * 20 + 40);
                canvas.width = canvasWidth;
                canvas.height = canvasHeight;
                const ctx = canvas.getContext("2d");

                ctx.fillStyle = "#fafafa";
                ctx.fillRect(0, 0, canvasWidth, canvasHeight);

                const chartCenterX = 90;
                const chartCenterY = 110;
                const outerRadius = 75;
                const innerRadius = 45;

                let currentAngle = -Math.PI / 2;

                values.forEach((value, index) => {
                    const sliceAngle = (value / total) * 2 * Math.PI;
                    ctx.beginPath();
                    ctx.arc(chartCenterX, chartCenterY, outerRadius, currentAngle, currentAngle + sliceAngle);
                    ctx.arc(chartCenterX, chartCenterY, innerRadius, currentAngle + sliceAngle, currentAngle, true);
                    ctx.closePath();
                    ctx.fillStyle = PALETTE[index % PALETTE.length];
                    ctx.fill();
                    currentAngle += sliceAngle;
                });

                const legendLeftPadding = 185;
                let legendTopOffset = 20;
                ctx.font = "11px Segoe UI, sans-serif";
                ctx.textAlign = "left";

                labels.forEach((label, index) => {
                    const value = values[index];
                    const percentage = ((value / total) * 100).toFixed(1);
                    const formattedValue = "R$ " + Number(value).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    const itemY = legendTopOffset + (index * 20);

                    ctx.fillStyle = PALETTE[index % PALETTE.length];
                    ctx.fillRect(legendLeftPadding, itemY, 10, 10);

                    ctx.fillStyle = "#333333";
                    ctx.fillText(label + " (" + percentage + "%) - " + formattedValue, legendLeftPadding + 18, itemY + 9);
                });

                return canvas.toDataURL("image/png");
            }

            let categoryChartDataUrl = "";
            let cardChartDataUrl = "";

            function sortedEntriesDescending(dataObject) {
                const sortedPairs = Object.entries(dataObject).sort((a, b) => b[1] - a[1]);
                return { labels: sortedPairs.map(p => p[0]), values: sortedPairs.map(p => p[1]) };
            }

            if (hasExpenses) {
                const sortedCategoryData = sortedEntriesDescending(expensesByCategory);
                categoryChartDataUrl = renderDoughnutToDataUrl(
                    sortedCategoryData.labels,
                    sortedCategoryData.values
                );

                delete expensesByCard["Sem Cartão"];

                if (Object.keys(expensesByCard).length > 0) {
                    const sortedCardData = sortedEntriesDescending(expensesByCard);
                    cardChartDataUrl = renderDoughnutToDataUrl(
                        sortedCardData.labels,
                        sortedCardData.values
                    );
                }
            }

            const hasCardChartData = cardChartDataUrl !== "";

            const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Relatório - App de Custos</title>' +
      '<style>body { font-family: "Segoe UI", system-ui, sans-serif; padding: 20px; color: #1a1a2e; } .container { max-width: 850px; margin: 0 auto; padding: 24px; } .summary-cards { display: flex; gap: 16px; margin-bottom: 24px; } .card { border: 1px solid #e0e0e0; padding: 16px; border-radius: 8px; flex: 1; text-align: center; background: #fafafa; } .card h3 { margin: 0 0 8px 0; color: #666; font-size: 14px; } .card p { margin: 0; font-weight: 700; font-size: 22px; } .charts-section { display: flex; gap: 24px; margin: 28px 0; page-break-inside: avoid; } .chart-box { flex: 1; border: 1px solid #e0e0e0; border-radius: 8px; padding: 16px; background: #fafafa; text-align: center; } .chart-box h3 { margin: 0 0 12px 0; font-size: 15px; font-weight: 600; color: #333; } .chart-box img { width: 100%; height: auto; display: block; margin: 0 auto; } table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 13px; } th, td { border: 1px solid #e0e0e0; padding: 8px 10px; text-align: left; } th { background-color: #f5f5f5; font-weight: 600; color: #444; } tr:nth-child(even) { background-color: #fafafa; } @media print { .no-print { display: none; } body { padding: 0; } } </style></head><body onload="window.print()"><div class="container">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 8px;"><h1 style="margin:0; font-size: 24px; color: #1a1a2e;">Relatório: ' + String(month).padStart(2, "0") + '/' + year + '</h1><button class="no-print" onclick="window.print()" style="padding:10px 20px; font-size:14px; cursor:pointer; border:1px solid #ccc; border-radius:6px; background:#f5f5f5;">🖨️ Imprimir / Salvar PDF</button></div>' +
      '<div class="summary-cards"><div class="card"><h3>Receitas</h3><p style="color:#16a34a;">' + formatCur(totalIncome) + '</p></div><div class="card"><h3>Despesas</h3><p style="color:#dc2626;">' + formatCur(totalExpense) + '</p></div><div class="card"><h3>Balanço</h3><p style="color:' + (balance >= 0 ? "#16a34a" : "#dc2626") + ';">' + formatCur(balance) + '</p></div></div>' +
      (hasExpenses ? ('<div class="charts-section"><div class="chart-box"><h3>Despesas por Categoria</h3><img src="' + categoryChartDataUrl + '" alt="Gráfico de despesas por categoria"></div>' + (hasCardChartData ? ('<div class="chart-box"><h3>Despesas por Cartão</h3><img src="' + cardChartDataUrl + '" alt="Gráfico de despesas por cartão"></div>') : "") + '</div>') : "") +
      '<h2 style="font-size: 18px; color: #333; margin-top: 28px;">Transações</h2><table><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Categoria</th><th>Valor</th><th>Detalhes</th></tr></thead><tbody>' + rowsHtml + '</tbody></table><p style="margin-top:40px; font-size:11px; color:#aaa;"><i>Gerado automaticamente por App de Custos PWA</i></p></div></body></html>';

            const blob = new Blob([html], { type: "text/html;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            window.open(url, "_blank");
            notifyExportSuccess();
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
