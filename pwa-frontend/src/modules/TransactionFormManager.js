import { normalizeCategory, normalizeSubcategory } from '../utils/categoryUtils.js';

export function initTransactionForm({
  formElement,
  getElementById,
  parseBrazilianCurrency,
  showNotification,
  transactionService,
  subcategoryService,
  gamificationService,
  updateAvatarUI,
  loadData,
  closeModal,
  getEditTransactionId,
}) {
  formElement.addEventListener('submit', async (event) => {
    event.preventDefault();

    const submitButton = formElement.querySelector('button[type="submit"]');
    const originalButtonText = submitButton.textContent;
    submitButton.textContent = 'Salvando...';
    submitButton.disabled = true;

    try {
      const transactionType = document.querySelector('input[name="type"]:checked').value;
      const selectedCategoryValue = getElementById('tx-category').value;
      const selectedEmoji = getElementById('tx-emoji-display').textContent;
      const customCategoryValue = getElementById('tx-custom-category').value;
      const rawCategoryName = selectedCategoryValue === 'New' ? customCategoryValue : selectedCategoryValue;
      const normalizedCategory = normalizeCategory(rawCategoryName, selectedEmoji);
      const finalCategoryLabel = normalizedCategory.full;

      const subcategorySelectEl = getElementById('tx-subcategory');
      const customSubcategoryEl = getElementById('tx-custom-subcategory');
      const selectedSubcategoryValue = subcategorySelectEl ? subcategorySelectEl.value : '';
      let finalSubcategory = null;

      if (selectedSubcategoryValue === '__new__') {
        const typedSubcategory = normalizeSubcategory(customSubcategoryEl ? customSubcategoryEl.value : '');
        if (typedSubcategory) {
          if (subcategoryService) {
            const added = await subcategoryService.addSubcategory(normalizedCategory.name, typedSubcategory);
            finalSubcategory = added.name || typedSubcategory;
          } else {
            finalSubcategory = typedSubcategory;
          }
        }
      } else {
        finalSubcategory = normalizeSubcategory(selectedSubcategoryValue);
        if (finalSubcategory && subcategoryService) {
          await subcategoryService.addSubcategory(normalizedCategory.name, finalSubcategory);
        }
      }

      const transactionDescription = getElementById('tx-description').value;
      const parsedAmount = parseBrazilianCurrency(getElementById('tx-amount').value);
      if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
        showNotification('Por favor, informe um valor válido acima de zero.', 'error');
        return;
      }

      let parsedTotalInstallments = parseInt(getElementById('tx-install-total').value, 10) || 1;
      let parsedInstallmentNumber = parseInt(getElementById('tx-install-number').value, 10) || 1;

      if (parsedInstallmentNumber > parsedTotalInstallments) {
        parsedTotalInstallments = parsedInstallmentNumber;
      }

      const transactionPayload = {
        description: transactionDescription,
        amount: parsedAmount,
        type: transactionType,
        category: finalCategoryLabel,
        subcategory: finalSubcategory,
        date: getElementById('tx-date').value,
        credit_card_name: getElementById('tx-card').value || null,
        total_installments: parsedTotalInstallments,
        installment_number: parsedInstallmentNumber,
        is_recurring: getElementById('tx-recurring').checked,
        is_split_by_2: transactionType === 'Expense' && getElementById('tx-split-by-two').checked,
        is_third_party: transactionType === 'Expense' && getElementById('tx-third-party').checked,
      };

      const editingTransactionId = getEditTransactionId();
      if (editingTransactionId) {
        await transactionService.updateTransaction(editingTransactionId, transactionPayload);
      } else {
        await transactionService.addTransaction(transactionPayload);
        if (gamificationService) {
          gamificationService.onTransactionLogged(transactionPayload);
        }
        if (updateAvatarUI && typeof updateAvatarUI === 'function') {
          updateAvatarUI();
        }
      }

      await loadData();
      closeModal();
    } catch (error) {
      const message = error.code === 'P0001' || error instanceof Error
        ? error.message : 'Não foi possível salvar. Verifique a conexão e tente novamente.';
      showNotification(message, 'error');
      console.error(error);
    } finally {
      submitButton.textContent = originalButtonText;
      submitButton.disabled = false;
    }
  });
}

