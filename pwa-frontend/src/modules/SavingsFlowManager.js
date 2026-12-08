import { escapeHtml } from '../utils/escapeHtml.js';
import { formatCurrencyBRL } from '../utils/dateUtils.js';

export function initSavingsFlow({
  savingsService,
  gamificationService,
  parseBrazilianCurrency,
  showNotification,
  renderDashboard,
  updateAvatarUI,
  elements,
}) {
  const {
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
  } = elements;

  let currentSavingsId = null;

  function renderSavingsGoals() {
    const goals = savingsService.getGoals();
    const totalSavedAmount = savingsService.getTotalSaved();

    savingsTotal.textContent = formatCurrencyBRL(totalSavedAmount);

    if (goals.length === 0) {
      savingsList.innerHTML = '<div class="text-center text-slate-500 text-xs py-4 w-full">Nenhuma caixinha criada. Toque em "+ Novo" para iniciar uma meta!</div>';
      return;
    }

    const ringRadius = 15;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const fragment = document.createDocumentFragment();

    goals.forEach((goal) => {
      const completionPercentage = goal.targetAmount > 0
        ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))
        : 0;
      const remainingAmount = Math.max(0, goal.targetAmount - goal.currentAmount);
      const isCompleted = completionPercentage >= 100;
      const dashOffset = ringCircumference - (completionPercentage / 100) * ringCircumference;
      const strokeColor = isCompleted ? '#10b981' : '#818cf8';

      const goalCardElement = document.createElement('div');
      goalCardElement.setAttribute('role', 'button');
      goalCardElement.tabIndex = 0;
      goalCardElement.className = `dash-savings-card snap-start flex-shrink-0 w-48 bg-slate-800/55 rounded-xl p-3 border ${isCompleted ? 'border-emerald-500/45' : 'border-slate-700'} cursor-pointer hover:bg-slate-800 hover:-translate-y-0.5 active:scale-[0.98] transition-all duration-200 group`;
      goalCardElement.onclick = () => openSavingsModal(goal.id);
      goalCardElement.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openSavingsModal(goal.id);
        }
      };

      const subtitleText = isCompleted
        ? '🎉 Meta concluída!'
        : `Faltam ${formatCurrencyBRL(remainingAmount)}`;

      goalCardElement.innerHTML = `
        <div class="flex items-center justify-between mb-2">
          <span class="text-2xl leading-none">${escapeHtml(goal.icon)}</span>
          <div class="relative w-9 h-9 flex items-center justify-center">
            <svg viewBox="0 0 36 36" class="w-9 h-9 -rotate-90">
              <circle cx="18" cy="18" r="${ringRadius}" fill="transparent" stroke="rgba(148,163,184,0.18)" stroke-width="3.2" class="dash-goal-ring-track" />
              <circle cx="18" cy="18" r="${ringRadius}" fill="transparent" stroke="${strokeColor}" stroke-width="3.2"
                stroke-linecap="round"
                stroke-dasharray="${ringCircumference.toFixed(2)}"
                stroke-dashoffset="${dashOffset.toFixed(2)}"
                class="dash-goal-ring-fill" />
            </svg>
            <span class="dash-tabular absolute text-[9px] font-extrabold ${isCompleted ? 'text-emerald-300' : 'text-slate-200'}">${completionPercentage}%</span>
          </div>
        </div>
        <h5 class="text-xs font-bold text-white truncate mb-0.5">${escapeHtml(goal.name)}</h5>
        <p class="dash-tabular text-[11px] font-semibold text-slate-300 truncate">${escapeHtml(formatCurrencyBRL(goal.currentAmount))} <span class="text-[10px] text-slate-500 font-normal">/ ${escapeHtml(formatCurrencyBRL(goal.targetAmount))}</span></p>
        <p class="dash-tabular text-[10px] ${isCompleted ? 'text-emerald-400 font-bold' : 'text-slate-400'} mt-1 truncate">${escapeHtml(subtitleText)}</p>
      `;
      fragment.appendChild(goalCardElement);
    });

    savingsList.replaceChildren(fragment);
  }

  function openSavingsModal(id = null) {
    currentSavingsId = id;
    savingsManageFunds.classList.add('hidden');
    savingsDeleteBtn.classList.add('hidden');

    if (id) {
      const selectedGoal = savingsService.getGoalById(id);
      if (selectedGoal) {
        savingsId.value = selectedGoal.id;
        savingsName.value = selectedGoal.name;
        savingsTarget.value = selectedGoal.targetAmount;
        savingsIcon.value = selectedGoal.icon;

        savingsManageFunds.classList.remove('hidden');
        savingsDeleteBtn.classList.remove('hidden');
        savingsModalTitle.innerHTML = '<span class="material-symbols-outlined text-primary">savings</span> Editar Caixinha';
      }
    } else {
      savingsForm.reset();
      savingsId.value = '';
      savingsIcon.value = '🎯';
      savingsModalTitle.innerHTML = '<span class="material-symbols-outlined text-primary">savings</span> Nova Caixinha';
    }

    savingsModal.classList.remove('hidden');
    setTimeout(() => {
      savingsModalContent.classList.remove('scale-95');
    }, 10);
  }

  function closeSavingsModal() {
    savingsModalContent.classList.add('scale-95');
    setTimeout(() => {
      savingsModal.classList.add('hidden');
    }, 300);
  }

  closeSavingsBtn.addEventListener('click', closeSavingsModal);
  savingsModal.addEventListener('click', (event) => {
    if (event.target === savingsModal) {
      closeSavingsModal();
    }
  });

  addSavingsBtn.addEventListener('click', () => openSavingsModal());

  savingsForm.addEventListener('submit', (event) => {
    event.preventDefault();

    const goalId = savingsId.value;
    const goalName = savingsName.value.trim();
    const goalTargetAmount = parseBrazilianCurrency(savingsTarget.value);
    const goalIcon = savingsIcon.value.trim() || '🎯';

    if (goalId) {
      savingsService.updateGoal(goalId, {
        name: goalName,
        targetAmount: goalTargetAmount,
        icon: goalIcon,
      });
    } else {
      savingsService.addGoal(goalName, goalTargetAmount, goalIcon);
      if (gamificationService && typeof gamificationService.onSavingsGoalCreated === 'function') {
        gamificationService.onSavingsGoalCreated();
      }
      if (updateAvatarUI && typeof updateAvatarUI === 'function') {
        updateAvatarUI();
      }
    }

    closeSavingsModal();
    renderDashboard();
  });

  savingsAddFundBtn.addEventListener('click', () => {
    if (!currentSavingsId) {
      return;
    }

    const fundAmount = parseBrazilianCurrency(savingsFundAmount.value);
    if (Number.isNaN(fundAmount) || fundAmount <= 0) {
      showNotification('Valor inválido', 'error');
      return;
    }

    const updatedGoal = savingsService.addFunds(currentSavingsId, fundAmount);
    savingsFundAmount.value = '';
    if (gamificationService) {
      gamificationService.onTransactionLogged();
      if (updatedGoal && updatedGoal.targetAmount > 0 && updatedGoal.currentAmount >= updatedGoal.targetAmount) {
        gamificationService.onSavingsGoalCompleted();
      }
    }
    if (updateAvatarUI && typeof updateAvatarUI === 'function') {
      updateAvatarUI();
    }
    renderDashboard();
    closeSavingsModal();
  });

  savingsWithdrawFundBtn.addEventListener('click', () => {
    if (!currentSavingsId) {
      return;
    }

    const fundAmount = parseBrazilianCurrency(savingsFundAmount.value);
    if (Number.isNaN(fundAmount) || fundAmount <= 0) {
      showNotification('Valor inválido', 'error');
      return;
    }

    savingsService.withdrawFunds(currentSavingsId, fundAmount);
    savingsFundAmount.value = '';
    renderDashboard();
    closeSavingsModal();
  });

  savingsDeleteBtn.addEventListener('click', () => {
    if (!currentSavingsId) {
      return;
    }

    const shouldDeleteGoal = confirm('Tem certeza que deseja excluir esta caixinha? O saldo voltará para o patrimônio livre.');
    if (!shouldDeleteGoal) {
      return;
    }

    savingsService.deleteGoal(currentSavingsId);
    closeSavingsModal();
    renderDashboard();
  });

  return {
    renderSavingsGoals,
    openSavingsModal,
    closeSavingsModal,
  };
}
