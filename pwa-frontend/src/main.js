import { supabase } from './services/supabaseClient.js';
import './style.css';
import { TransactionService } from './services/TransactionService.js';
import { BudgetService } from './services/BudgetService.js';
import { TrashService } from './services/TrashService.js';
import { NotebookService } from './services/NotebookService.js';
import { GamificationService } from './services/GamificationService.js';
import { SavingsService } from './services/SavingsService.js';
import { AuthService } from './services/AuthService.js';
import { MonthPreferencesService } from './services/MonthPreferencesService.js';
import { SubcategoryService } from './services/SubcategoryService.js';
import { initContextMenuManager } from './modules/ContextMenuManager.js';
import { initNeuralBorder } from './modules/NeuralBorderAnimation.js';
import { initPullToRefresh } from './modules/PullToRefresh.js';
import { renderDashboardSection } from './modules/DashboardRenderer.js';
import { initBudgetNotebookManager } from './modules/BudgetNotebookManager.js';
import { initEmojiCategoryManager } from './modules/EmojiCategoryManager.js';
import { initExportManager } from './modules/ExportManager.js';
import { initNavigationFilters } from './modules/NavigationFiltersManager.js';
import { initProfileOnboardingManager } from './modules/ProfileOnboardingManager.js';
import { initSavingsFlow } from './modules/SavingsFlowManager.js';
import { initTransactionModal } from './modules/TransactionModalManager.js';
import { initKeyboardShortcuts } from './modules/KeyboardShortcutsManager.js';
import { renderTransactionList } from './modules/TransactionListRenderer.js';
import { initTransactionForm } from './modules/TransactionFormManager.js';
import { initNetworthCalibrationManager } from './modules/NetworthCalibrationManager.js';
import { selectGroupedTransactionsForDeletion } from './utils/installmentDeletion.js';
import { parseBrazilianCurrency } from './utils/currencyParser.js';
import { showNotification } from './ui/notificationToast.js';
import { initThemeManager } from './modules/ThemeManager.js';
import { accountStorage } from './services/accountStorage.js';
import { clearDemoSessionStorage, DEMO_DISPLAY_NAME, isDemoMode } from './demo/demoMode.js';

import { normalizeCategory } from './utils/categoryUtils.js';

// --- State ---
let transactions = [];
let currentSearchQuery = '';
let currentQuickFilter = null;
let currentCardFilter = 'All';
let currentSort = 'alpha-income-first';
let currentTab = 'All';
let isSplitByTwoEnabled = false;
let currentCalculatedNetWorth = 0;
let activeLoadSeq = 0;
let activeDashboardSeq = 0;

// --- DOM Elements ---
const balanceEl = document.getElementById('total-balance');
const incomeEl = document.getElementById('total-income');
const expenseEl = document.getElementById('total-expense');
const listEl = document.getElementById('transactions-list');
const emptyEl = document.getElementById('empty-state');
const tabAll = document.getElementById('tab-all');
const tabIncome = document.getElementById('tab-income');
const tabExpense = document.getElementById('tab-expense');
const tabDashboard = document.getElementById('tab-dashboard');
const dashboardView = document.getElementById('dashboard-view');
const filterMonthEl = document.getElementById('filter-month');
const filterYearEl = document.getElementById('filter-year');

// Dashboard Elements
const dashForecast = document.getElementById('dash-forecast');
const dashNetworthCard = document.getElementById('dash-networth-card');
const dashNetworth = document.getElementById('dash-networth');
const dashNetworthTrend = document.getElementById('dash-networth-trend');
const dashInsights = document.getElementById('dash-insights');
const dashCategories = document.getElementById('dash-categories');
const dashCreditCards = document.getElementById('dash-credit-cards');

// Calibration Modal Elements
const calibrateNetworthModal = document.getElementById('calibrate-networth-modal');
const calibrateNetworthOverlay = document.getElementById('calibrate-networth-overlay');
const calibrateNetworthContent = document.getElementById('calibrate-networth-content');
const calibrateCurrentNetworth = document.getElementById('calibrate-current-networth');
const calibrateNetworthInput = document.getElementById('calibrate-networth-input');
const closeCalibrateNetworthBtn = document.getElementById('close-calibrate-networth-btn');
const cancelCalibrateNetworthBtn = document.getElementById('cancel-calibrate-networth-btn');
const saveCalibrateNetworthBtn = document.getElementById('save-calibrate-networth-btn');
const saveCalibrateNetworthText = document.getElementById('save-calibrate-networth-text');
// Savings Elements
const addSavingsBtn = document.getElementById('add-savings-btn');
const savingsList = document.getElementById('savings-list');
const savingsTotal = document.getElementById('savings-total');
const savingsModal = document.getElementById('savings-modal');
const savingsModalContent = document.getElementById('savings-modal-content');
const closeSavingsBtn = document.getElementById('close-savings-btn');
const savingsForm = document.getElementById('savings-form');
const savingsId = document.getElementById('savings-id');
const savingsName = document.getElementById('savings-name');
const savingsTarget = document.getElementById('savings-target');
const savingsIcon = document.getElementById('savings-icon');
const savingsManageFunds = document.getElementById('savings-manage-funds');
const savingsFundAmount = document.getElementById('savings-fund-amount');
const savingsAddFundBtn = document.getElementById('savings-add-fund-btn');
const savingsWithdrawFundBtn = document.getElementById('savings-withdraw-fund-btn');
const savingsDeleteBtn = document.getElementById('savings-delete-btn');
const savingsModalTitle = document.getElementById('savings-modal-title');

// Search & Filter Elements
const searchInput = document.getElementById('search-input');
const filterCardEl = document.getElementById('filter-card');
const sortTransactionsEl = document.getElementById('sort-transactions');
const filterSplitByTwoEl = document.getElementById('filter-split-by-two');
const filterChips = document.querySelectorAll('.filter-chip');

// Budget Tools
const configBudgetsBtn = document.getElementById('config-budgets-btn');
const budgetModal = document.getElementById('budget-modal');
const budgetOverlay = document.getElementById('budget-overlay');
const closeBudgetBtn = document.getElementById('close-budget-btn');
const saveBudgetsBtn = document.getElementById('save-budgets-btn');
const budgetListEl = document.getElementById('budget-list');

// Context Menu Elements
const contextMenuModal = document.getElementById('context-menu-modal');
const contextOverlay = document.getElementById('context-overlay');
const contextSheet = document.getElementById('context-sheet');
const ctxIcon = document.getElementById('ctx-icon');
const ctxTitle = document.getElementById('ctx-title');
const ctxAmount = document.getElementById('ctx-amount');
const ctxEditBtn = document.getElementById('ctx-edit-btn');
const ctxDeleteBtn = document.getElementById('ctx-delete-btn');
const ctxCancelBtn = document.getElementById('ctx-cancel-btn');

// Notebook Elements
const notesBtn = document.getElementById('notes-btn');
const notesModal = document.getElementById('notes-modal');
const notesOverlay = document.getElementById('notes-overlay');
const closeNotesBtn = document.getElementById('close-notes-btn');
const saveNotesBtn = document.getElementById('save-notes-btn');
const notesTextarea = document.getElementById('notes-textarea');
const notesMonthBadge = document.getElementById('notes-month-badge');
const notesHistoryList = document.getElementById('notes-history-list');
const notesHistoryCount = document.getElementById('notes-history-count');

// Export Elements
const exportCsvBtn = document.getElementById('export-csv-btn');
const exportPdfBtn = document.getElementById('export-pdf-btn');
const exportJsonBtn = document.getElementById('export-json-btn');
const exportRetrospectiveBtn = document.getElementById('export-retrospective-btn');
const exportFullCsvBtn = document.getElementById('export-full-csv-btn');
const importBackupBtn = document.getElementById('import-backup-btn');
const importFileInput = document.getElementById('import-backup-file-input');

const avatarControl = document.getElementById('avatar-control');
const avatarImg = document.getElementById('avatar-img');
const avatarLevelBadge = document.getElementById('avatar-level-badge');
const avatarStageName = document.getElementById('avatar-stage-name');
const rpgModal = document.getElementById('rpg-modal');
const rpgOverlay = document.getElementById('rpg-overlay');
const closeRpgBtn = document.getElementById('close-rpg-btn');
const rpgLargeAvatar = document.getElementById('rpg-large-avatar');
const rpgStageTitle = document.getElementById('rpg-stage-title');
const rpgLevelText = document.getElementById('rpg-level-text');
const rpgXpText = document.getElementById('rpg-xp-text');
const rpgXpBar = document.getElementById('rpg-xp-bar');
const achievementsGrid = document.getElementById('achievements-grid');
const helpModal = document.getElementById('help-modal');
const closeHelpBtn = document.getElementById('close-help-btn');
const helpOverlay = document.getElementById('help-overlay');
const onboardingModal = document.getElementById('onboarding-modal');
const onbStep1 = document.getElementById('onb-step-1');
const onbStep2 = document.getElementById('onb-step-2');
const onbDot1 = document.getElementById('onb-dot-1');
const onbDot2 = document.getElementById('onb-dot-2');
const onbNameInput = document.getElementById('onb-name');
const onbAvatarChosen = document.getElementById('onb-avatar-chosen');
const onbAvatarMale = document.getElementById('onb-avatar-male');
const onbAvatarFemale = document.getElementById('onb-avatar-female');
const onbNext1 = document.getElementById('onb-next-1');
const onbFinish = document.getElementById('onb-finish');
const patrimonioReminder = document.getElementById('patrimonio-reminder');
const dismissPatrimonioReminder = document.getElementById('dismiss-patrimonio-reminder');
const userDisplayNameEl = document.getElementById('user-display-name');
let renderSavingsGoals = () => {};
let updateAvatarUI = () => {};
let checkPatrimonioReminder = () => {};
let markPatrimonioCalibrated = () => {};

const modal = document.getElementById('add-modal');
const modalContent = document.getElementById('modal-content');
const addBtn = document.getElementById('add-btn');
const closeBtn = document.getElementById('close-modal-btn');
const form = document.getElementById('transaction-form');

const typeRadios = document.querySelectorAll('input[name="type"]');
const toggleAdvancedBtn = document.getElementById('toggle-advanced-btn');
const advancedFields = document.getElementById('advanced-fields');
const advancedIcon = document.getElementById('advanced-icon');
const txAmountInput = document.getElementById('tx-amount');
const txDescriptionInput = document.getElementById('tx-description');
const txDateInput = document.getElementById('tx-date');
const txCategorySelect = document.getElementById('tx-category');
const txEmojiDisplay = document.getElementById('tx-emoji-display');
const txCustomCategoryContainer = document.getElementById('tx-custom-category-container');
const txCardInput = document.getElementById('tx-card');
const txInstallNumberInput = document.getElementById('tx-install-number');
const txInstallTotalInput = document.getElementById('tx-install-total');
const txRecurringInput = document.getElementById('tx-recurring');
const txSplitByTwoInput = document.getElementById('tx-split-by-two');
const txThirdPartyInput = document.getElementById('tx-third-party');
const modalTitleElement = document.querySelector('#modal-content h3');
const modalSubmitButton = document.querySelector('#transaction-form button[type="submit"]');
const emojiBtn = document.getElementById('tx-emoji-btn');
const emojiDisplay = document.getElementById('tx-emoji-display');
const emojiPicker = document.getElementById('emoji-picker');
const emojiList = document.getElementById('emoji-list');
const categorySelect = document.getElementById('tx-category');
const customCategoryContainer = document.getElementById('tx-custom-category-container');
const customCategoryInput = document.getElementById('tx-custom-category');
const subcategorySelect = document.getElementById('tx-subcategory');
const customSubcategoryContainer = document.getElementById('tx-custom-subcategory-container');
const customSubcategoryInput = document.getElementById('tx-custom-subcategory');
const addSubcategoryBtn = document.getElementById('tx-add-subcategory-btn');
const quickNewSubcategoryBtn = document.getElementById('tx-quick-new-subcategory-btn');
const deleteSubcategoryBtn = document.getElementById('tx-delete-subcategory-btn');
const savingsEmojiPicker = document.getElementById('savings-emoji-picker');
const savingsEmojiList = document.getElementById('savings-emoji-list');

const transactionListElements = {
  balanceEl,
  incomeEl,
  expenseEl,
  listEl,
  emptyEl,
  filterCardEl,
  filterChips,
  typeRadios,
  amountInput: txAmountInput,
  descriptionInput: txDescriptionInput,
  dateInput: txDateInput,
  categorySelect: txCategorySelect,
  emojiDisplay: txEmojiDisplay,
  customCategoryContainer: txCustomCategoryContainer,
  cardInput: txCardInput,
  installmentTotalInput: txInstallTotalInput,
  recurringInput: txRecurringInput,
  splitByTwoInput: txSplitByTwoInput,
  thirdPartyInput: txThirdPartyInput,
  modalTitleElement,
  modalSubmitButton,
  parseBrazilianCurrency,
};

function mountDemoPortfolioBanner() {
  if (document.getElementById('demo-portfolio-banner')) return;
  const headerEl = document.querySelector('header');
  if (!headerEl || !headerEl.parentElement) return;

  const banner = document.createElement('div');
  banner.id = 'demo-portfolio-banner';
  banner.setAttribute('role', 'status');
  banner.className = 'w-full z-30 border-b border-indigo-400/25 bg-indigo-950/90 text-indigo-100 backdrop-blur-md';
  banner.innerHTML = `
    <div class="max-w-3xl mx-auto px-4 py-2 flex items-center justify-between gap-2 text-xs">
      <div class="flex items-center gap-2 min-w-0">
        <span class="material-symbols-outlined text-indigo-300 shrink-0" style="font-size: 16px;">science</span>
        <span class="truncate">
          <strong class="font-bold">Modo Portfólio</strong>
          <span class="text-indigo-200/90"> • Dados fictícios — explore, edite e teste à vontade</span>
        </span>
      </div>
      <button type="button" id="demo-reset-btn"
        class="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-500/25 hover:bg-indigo-500/40 text-white border border-indigo-400/40 transition flex items-center gap-1"
        title="Restaurar dados fictícios iniciais">
        <span class="material-symbols-outlined" style="font-size: 14px;">restart_alt</span>
        Resetar
      </button>
    </div>
  `;

  headerEl.parentElement.insertBefore(banner, headerEl);

  const syncLabel = document.querySelector('#total-balance-card .text-accent-green:last-child');
  if (syncLabel && syncLabel.textContent.trim() === 'Sync') {
    syncLabel.textContent = 'Demo';
  }

  const resetBtn = document.getElementById('demo-reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      clearDemoSessionStorage();
      window.location.reload();
    });
  }
}

// --- Initialization ---
async function initializeApp() {

  // --- AUTH GUARD ---
  const session = await AuthService.getSession();
  if (!session) {
    window.location.replace(import.meta.env.BASE_URL + "login.html");
    return;
  }

  // --- Populate user display name ---
  if (userDisplayNameEl && session.user) {
    const savedDisplayName = accountStorage.getItem('userDisplayName');
    const emailPrefix = session.user.email?.split('@')[0] || 'Meu Perfil';
    userDisplayNameEl.textContent = savedDisplayName || (isDemoMode() ? DEMO_DISPLAY_NAME : emailPrefix);
  }

  // --- Portfolio Demo Banner (strictly in ?demo=1 mode) ---
  if (isDemoMode()) {
    mountDemoPortfolioBanner();
  }

  // Set default date
  document.getElementById('tx-date').valueAsDate = new Date();

  // Load Years and set default selectors
  await initTemporalNav();
  initFilters();

  // Init neural border
  initNeuralBorder();

  // Sincronização em segundo plano das preferências mensais, caixinhas e bloco de notas
  MonthPreferencesService.syncAllPreferences().catch((err) => {
    console.warn('Erro ao sincronizar preferências no carregamento:', err);
  });
  NotebookService.syncAllNotes().catch((err) => {
    console.warn('Erro ao sincronizar notas no carregamento:', err);
  });
  SavingsService.syncWithCloud()
    .then(() => {
      if (currentTab === 'Dashboard') {
        renderSavingsGoals();
      }
    })
    .catch((err) => {
      console.warn('Erro ao sincronizar caixinhas no carregamento:', err);
    });
  SubcategoryService.syncAllSubcategories()
    .then(() => {
      if (typeof refreshSubcategoryOptions === 'function') {
        refreshSubcategoryOptions(subcategorySelect ? subcategorySelect.value : '');
      }
    })
    .catch((err) => {
      console.warn('Erro ao sincronizar subcategorias no carregamento:', err);
    });
}

const { initTemporalNav, initFilters, setActiveTab } = initNavigationFilters({
  transactionService: TransactionService,
  subcategoryService: SubcategoryService,
  gamificationService: GamificationService,
  monthPreferencesService: MonthPreferencesService,
  showNotification,
  loadData,
  updateUI,
  renderDashboard,
  elements: {
    filterMonthEl,
    filterYearEl,
    searchInput,
    filterCardEl,
    sortTransactionsEl,
    filterSplitByTwoEl,
    filterChips,
    tabAll,
    tabIncome,
    tabExpense,
    tabDashboard,
    listEl,
    dashboardView,
    emptyEl,
  },
  getCurrentSearchQuery: () => currentSearchQuery,
  setCurrentSearchQuery: (value) => { currentSearchQuery = value; },
  getCurrentQuickFilter: () => currentQuickFilter,
  setCurrentQuickFilter: (value) => { currentQuickFilter = value; },
  getCurrentCardFilter: () => currentCardFilter,
  setCurrentCardFilter: (value) => { currentCardFilter = value; },
  getCurrentSort: () => currentSort,
  setCurrentSort: (value) => { currentSort = value; },
  getCurrentTab: () => currentTab,
  setCurrentTab: (value) => { currentTab = value; },
  setSplitByTwoEnabled: (value) => { isSplitByTwoEnabled = value; },
});

let editTransactionId = null;
let refreshSubcategoryOptions = () => {};

// --- UI Logic: Modal & Interactions ---
const { closeModal, openAddModal } = initTransactionModal({
  addButton: addBtn,
  closeButton: closeBtn,
  formElement: form,
  modalElement: modal,
  modalContentElement: modalContent,
  filterMonthEl,
  filterYearEl,
  typeRadios,
  toggleAdvancedButton: toggleAdvancedBtn,
  advancedFields,
  getElementById: (elementId) => document.getElementById(elementId),
  getTransactions: () => transactions,
  clearEditTransactionId: () => {
    editTransactionId = null;
  },
  refreshSubcategoryOptions: (selectedSubcategory) => refreshSubcategoryOptions(selectedSubcategory),
});

initKeyboardShortcuts({
  openAddModal,
  closeModal,
  filterMonthEl,
  getModalsToClose: () => [
    { element: budgetModal, close: () => closeBudgetBtn && closeBudgetBtn.click() },
    { element: notesModal, close: () => closeNotesBtn && closeNotesBtn.click() },
    { element: contextMenuModal, close: () => ctxCancelBtn && ctxCancelBtn.click() },
    { element: rpgModal, close: () => closeRpgBtn && closeRpgBtn.click() },
    { element: helpModal, close: () => closeHelpBtn && closeHelpBtn.click() },
    { element: savingsModal, close: () => closeSavingsBtn && closeSavingsBtn.click() },
    { element: calibrateNetworthModal, close: () => cancelCalibrateNetworthBtn && cancelCalibrateNetworthBtn.click() },
  ],
});

initBudgetNotebookManager({
  budgetService: BudgetService,
  notebookService: NotebookService,
  parseBrazilianCurrency,
  renderDashboard,
  updateUI,
  getTransactions: () => transactions,
  getCurrentTab: () => currentTab,
  elements: {
    configBudgetsBtn,
    budgetModal,
    budgetOverlay,
    closeBudgetBtn,
    saveBudgetsBtn,
    budgetListEl,
    notesBtn,
    notesModal,
    notesOverlay,
    closeNotesBtn,
    saveNotesBtn,
    notesTextarea,
    filterMonthEl,
    filterYearEl,
    notesMonthBadge,
    notesHistoryList,
    notesHistoryCount,
  },
});

// --- UI Logic: Exports (delegated to ExportManager module) ---
initExportManager({
  exportPdfBtn,
  exportCsvBtn,
  exportJsonBtn,
  exportRetrospectiveBtn,
  exportFullCsvBtn,
  importBackupBtn,
  importFileInput,
  getTransactions: () => transactions,
  TransactionService,
  SubcategoryService,
  BudgetService,
  NotebookService,
  gamificationService: GamificationService,
  updateAvatarUI: () => updateAvatarUI && updateAvatarUI(),
  supabase,
  showNotification,
  getIsSplitByTwoEnabled: () => isSplitByTwoEnabled,
  reloadData: loadData
});


// --- Business Logic ---
async function loadData(options = {}) {
  const requestSeq = ++activeLoadSeq;
  const isSearching = currentSearchQuery.length > 0;
  const selectedMonth = parseInt(filterMonthEl.value, 10);
  const selectedYear = parseInt(filterYearEl.value, 10);

  // Instant render from memory cache when switching back to an already-visited month
  const cachedMonthRows = (!isSearching && !options.forceRefresh && typeof TransactionService.getCachedTransactions === 'function')
    ? TransactionService.getCachedTransactions(selectedYear, selectedMonth)
    : null;

  if (cachedMonthRows) {
    transactions = cachedMonthRows;
    transactions.forEach((tx) => {
      const norm = normalizeCategory(tx.category);
      if (tx.category !== norm.full) tx.category = norm.full;
    });
    updateUI();
    if (currentTab === 'Dashboard') {
      renderDashboard();
    }
    return;
  }

  emptyEl.style.display = 'none';
  if (listEl.children.length === 0 || (listEl.children.length === 1 && listEl.firstElementChild === emptyEl)) {
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'text-center text-slate-400 py-8';
    loadingDiv.textContent = 'Carregando...';
    listEl.replaceChildren(loadingDiv);
  } else {
    listEl.classList.add('opacity-60', 'pointer-events-none', 'transition-opacity', 'duration-150');
  }

  try {
    const pendingDeletedIds = TrashService.getDeletedIds();
    if (pendingDeletedIds.length > 0) {
      await TransactionService.deleteTransactions(pendingDeletedIds);
      TrashService.clearTrash();
    }

    let fetchedTransactions;
    if (isSearching) {
      fetchedTransactions = await TransactionService.searchTransactions(currentSearchQuery);
    } else {
      fetchedTransactions = await TransactionService.getTransactions(selectedYear, selectedMonth, options);
    }

    // Discard stale out-of-order responses when the user changed months rapidly
    if (requestSeq !== activeLoadSeq) {
      return;
    }

    transactions = Array.isArray(fetchedTransactions) ? fetchedTransactions : [];
    transactions.forEach((tx) => {
      const norm = normalizeCategory(tx.category);
      if (tx.category !== norm.full) {
        tx.category = norm.full;
      }
    });

    SubcategoryService.registerFromTransactions(transactions);
    listEl.classList.remove('opacity-60', 'pointer-events-none');

    updateUI();
    if (currentTab === 'Dashboard') {
      renderDashboard();
    }

    if (!isSearching && transactions.length > 0 && typeof GamificationService.evaluateClosedMonthDiscipline === 'function') {
      let monthIncome = 0;
      let monthExpense = 0;
      const catTotals = {};
      transactions.forEach((tx) => {
        if (tx.type === 'Income') monthIncome += Number(tx.amount) || 0;
        else {
          const amt = Number(tx.amount) || 0;
          monthExpense += amt;
          const cName = normalizeCategory(tx.category).name;
          catTotals[cName] = (catTotals[cName] || 0) + amt;
        }
      });
      const budgets = BudgetService.getBudgets();
      const budgetKeys = Object.keys(budgets).filter((k) => budgets[k] > 0);
      const allRespected = budgetKeys.length > 0 && budgetKeys.every((k) => (catTotals[k] || 0) <= budgets[k]);
      GamificationService.evaluateClosedMonthDiscipline({
        year: selectedYear,
        month: selectedMonth,
        income: monthIncome,
        totalExpense: monthExpense,
        hasBudgetsConfigured: budgetKeys.length > 0,
        allBudgetsRespected: allRespected,
      });
      updateAvatarUI();
    }

    checkPatrimonioReminder();
  } catch (e) {
    if (requestSeq !== activeLoadSeq) return;
    listEl.classList.remove('opacity-60', 'pointer-events-none');
    console.error("Failed to load transactions", e);
    const errDiv = document.createElement('div');
    errDiv.className = 'text-center text-red-400 py-8';
    errDiv.textContent = 'Erro ao carregar dados.';
    listEl.replaceChildren(errDiv);
  }
}

async function renderDashboard() {
  const dashSeq = ++activeDashboardSeq;
  try {
    await renderDashboardSection({
      transactions,
      budgetService: BudgetService,
      transactionService: TransactionService,
      savingsService: SavingsService,
      parseBrazilianCurrency,
      markPatrimonioCalibrated,
      patrimonioReminder,
      renderDashboard,
      renderSavingsGoals,
      dashCategories,
      dashCreditCards,
      dashForecast,
      dashInsights,
      dashNetworth,
      dashNetworthTrend,
      filterMonthEl,
      filterYearEl,
      isSplitByTwoEnabled,
      isCancelled: () => dashSeq !== activeDashboardSeq,
      getElementById: (elementId) => document.getElementById(elementId),
      onNetWorthCalculated: (netWorthValue) => {
        if (dashSeq === activeDashboardSeq) {
          currentCalculatedNetWorth = netWorthValue;
        }
      },
      onSelectCardFilter: (cardName) => {
        if (!cardName) return;
        currentCardFilter = cardName;
        if (filterCardEl) {
          filterCardEl.value = cardName;
        }
        setActiveTab('tab-expense', 'Expense');
      },
    });
  } catch (error) {
    if (dashSeq !== activeDashboardSeq) return;
    console.error('Erro ao carregar dashboard:', error);
    dashNetworth.textContent = 'Indisponível';
    dashNetworthTrend.textContent = 'Verifique a conexão';
    showNotification('Não foi possível atualizar o dashboard. Tente novamente.', 'error');
  }
}

function updateUI() {
  renderTransactionList({
    appElements: transactionListElements,
    transactions,
    currentTab,
    currentCardFilter,
    currentQuickFilter,
    currentSort,
    currentSearchQuery,
    isSplitByTwoEnabled,
    budgetService: BudgetService,
    openContextMenu: contextMenuManager.openContextMenu,
  });

  if (!filterCardEl.value) {
    currentCardFilter = 'All';
  } else {
    currentCardFilter = filterCardEl.value;
  }
}

// Form Submission
initTransactionForm({
  formElement: form,
  getElementById: (elementId) => document.getElementById(elementId),
  parseBrazilianCurrency,
  showNotification,
  transactionService: TransactionService,
  subcategoryService: SubcategoryService,
  gamificationService: GamificationService,
  updateAvatarUI: () => updateAvatarUI && updateAvatarUI(),
  loadData,
  closeModal,
  getEditTransactionId: () => editTransactionId,
});

const contextMenuManager = initContextMenuManager({
  transactionService: TransactionService,
  selectGroupedTransactionsForDeletion,
  showNotification,
  loadData,
  setEditTransactionId: (value) => {
    editTransactionId = value;
  },
  openTransactionModal: () => {
    modal.classList.remove('hidden');
    setTimeout(() => {
      modalContent.classList.remove('translate-y-full');
    }, 10);
  },
  refreshSubcategoryOptions: (selectedSubcategory) => refreshSubcategoryOptions(selectedSubcategory),
  elements: {
    contextMenuModal,
    contextOverlay,
    contextSheet,
    ctxIcon,
    ctxTitle,
    ctxAmount,
    ctxEditBtn,
    ctxDeleteBtn,
    ctxCancelBtn,
    typeRadios,
    amountInput: txAmountInput,
    descriptionInput: txDescriptionInput,
    dateInput: txDateInput,
    categorySelect: txCategorySelect,
    emojiDisplay: txEmojiDisplay,
    customCategoryContainer: txCustomCategoryContainer,
    cardInput: txCardInput,
    installmentNumberInput: txInstallNumberInput,
    installmentTotalInput: txInstallTotalInput,
    recurringInput: txRecurringInput,
    splitByTwoInput: txSplitByTwoInput,
    thirdPartyInput: txThirdPartyInput,
    advancedFields,
    advancedIcon,
    modalTitleElement,
    modalSubmitButton,
  },
});

const emojiCategoryManager = initEmojiCategoryManager({
  subcategoryService: SubcategoryService,
  showNotification,
  elements: {
    emojiBtn,
    emojiDisplay,
    emojiPicker,
    emojiList,
    categorySelect,
    customCategoryContainer,
    customCategoryInput,
    subcategorySelect,
    customSubcategoryContainer,
    customSubcategoryInput,
    addSubcategoryBtn,
    quickNewSubcategoryBtn,
    deleteSubcategoryBtn,
    savingsIconInput: savingsIcon,
    savingsEmojiPicker,
    savingsEmojiList,
  },
});
refreshSubcategoryOptions = emojiCategoryManager.refreshSubcategoryOptions;

const profileOnboardingManager = initProfileOnboardingManager({
  gamificationService: GamificationService,
  authService: AuthService,
  showNotification,
  getTransactions: () => transactions,
  elements: {
    avatarControl,
    avatarImg,
    avatarLevelBadge,
    avatarStageName,
    avatarPlaceholder: document.getElementById('avatar-placeholder'),
    rpgModal,
    rpgOverlay,
    closeRpgBtn,
    rpgLargeAvatar,
    rpgStageTitle,
    rpgLevelText,
    rpgXpText,
    rpgXpBar,
    achievementsGrid,
    helpModal,
    closeHelpBtn,
    helpOverlay,
    onboardingModal,
    onbStep1,
    onbStep2,
    onbDot1,
    onbDot2,
    onbNameInput,
    onbAvatarChosen,
    onbAvatarMale,
    onbAvatarFemale,
    onbNext1,
    onbFinish,
    userDisplayNameEl,
    patrimonioReminder,
    dismissPatrimonioReminder,
  },
});

updateAvatarUI = profileOnboardingManager.updateAvatarUI;
checkPatrimonioReminder = profileOnboardingManager.checkPatrimonioReminder;
markPatrimonioCalibrated = profileOnboardingManager.markPatrimonioCalibrated;

const savingsFlow = initSavingsFlow({
  savingsService: SavingsService,
  gamificationService: GamificationService,
  parseBrazilianCurrency,
  showNotification,
  renderDashboard,
  updateAvatarUI,
  elements: {
    addSavingsBtn,
    savingsList,
    savingsTotal,
    savingsModal,
    savingsModalContent,
    closeSavingsBtn,
    savingsForm,
    savingsId,
    savingsName,
    savingsTarget,
    savingsIcon,
    savingsManageFunds,
    savingsFundAmount,
    savingsAddFundBtn,
    savingsWithdrawFundBtn,
    savingsDeleteBtn,
    savingsModalTitle,
  },
});

renderSavingsGoals = savingsFlow.renderSavingsGoals;

// Net Worth Calibration Modal Manager
initNetworthCalibrationManager({
  dashNetworthCard,
  calibrateNetworthModal,
  calibrateNetworthOverlay,
  calibrateNetworthContent,
  calibrateCurrentNetworth,
  calibrateNetworthInput,
  closeCalibrateNetworthBtn,
  cancelCalibrateNetworthBtn,
  saveCalibrateNetworthBtn,
  saveCalibrateNetworthText,
  patrimonioReminder,
  markPatrimonioCalibrated: () => markPatrimonioCalibrated(),
  transactionService: TransactionService,
  parseBrazilianCurrency,
  getCurrentNetWorth: () => TransactionService.getNetWorth(Number(filterYearEl.value), Number(filterMonthEl.value), isSplitByTwoEnabled),
  renderDashboard,
});

// Neural Border Animation -> ./modules/NeuralBorderAnimation.js
// initNeuralBorder() is imported and called from DOMContentLoaded

// Pull-to-Refresh -> ./modules/PullToRefresh.js
initPullToRefresh({
  onRefresh: async () => {
    TransactionService.invalidateCache();
    await Promise.all([
      loadData({ forceRefresh: true }),
      MonthPreferencesService.syncAllPreferences().catch(() => {}),
      SavingsService.syncWithCloud().catch(() => {}),
      NotebookService.syncAllNotes().catch(() => {}),
    ]);
  },
});

// Theme Manager -> ./modules/ThemeManager.js
initThemeManager();


initializeApp().catch(error => { console.error(error); showNotification("Não foi possível carregar os dados. Verifique sua conexão e recarregue.", "error"); });
