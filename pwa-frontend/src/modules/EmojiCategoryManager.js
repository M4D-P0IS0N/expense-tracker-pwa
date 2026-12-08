import { FIXED_CATEGORY_EMOJIS, normalizeCategory, normalizeSubcategory } from '../utils/categoryUtils.js';

export function initEmojiCategoryManager({ elements, subcategoryService, showNotification }) {
  const {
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
    savingsIconInput,
    savingsEmojiPicker,
    savingsEmojiList,
  } = elements;

  const defaultEmojis = [
    '🪤', '🆙', '💎', '🚗', '🍕', '🏠', '💻', '🚨', '📝', '💊', '🛒', '🩺', '🐶', '📫', '🎁', '💰', '🎞️',
    '🍔', '🍣', '🛍️', '🚌', '✈️', '🏢', '💡', '💧', '🔥',
    '🏥', '🦷', '🎮', '🎬', '🎵', '⚽', '🏋️', '👕', '👗', '📚', '✏️', '💼',
    '💸', '💳', '📈', '🏷️', '🐱', '🛠️', '❓',
  ];

  defaultEmojis.forEach((emojiCharacter) => {
    const emojiButton = document.createElement('button');
    emojiButton.type = 'button';
    emojiButton.className = 'hover:bg-slate-700 rounded p-1 transition';
    emojiButton.textContent = emojiCharacter;
    emojiButton.addEventListener('click', () => {
      emojiDisplay.textContent = emojiCharacter;
      emojiPicker.classList.add('hidden');
    });
    emojiList.appendChild(emojiButton);
  });

  emojiBtn.addEventListener('click', () => {
    emojiPicker.classList.toggle('hidden');
  });

  if (savingsEmojiList) {
    defaultEmojis.forEach((emojiCharacter) => {
      const emojiButton = document.createElement('button');
      emojiButton.type = 'button';
      emojiButton.className = 'hover:bg-slate-700 rounded p-1 transition';
      emojiButton.textContent = emojiCharacter;
      emojiButton.addEventListener('click', () => {
        savingsIconInput.value = emojiCharacter;
        savingsEmojiPicker.classList.add('hidden');
      });
      savingsEmojiList.appendChild(emojiButton);
    });
  }

  if (savingsIconInput) {
    savingsIconInput.addEventListener('click', () => {
      savingsEmojiPicker.classList.toggle('hidden');
    });
  }

  document.addEventListener('click', (event) => {
    if (emojiBtn && emojiPicker && !emojiBtn.contains(event.target) && !emojiPicker.contains(event.target)) {
      emojiPicker.classList.add('hidden');
    }
    if (savingsIconInput && savingsEmojiPicker && !savingsIconInput.contains(event.target) && !savingsEmojiPicker.contains(event.target)) {
      savingsEmojiPicker.classList.add('hidden');
    }
  });

  function getActiveCategoryName() {
    const selectedValue = categorySelect?.value || '';
    if (selectedValue === 'New') {
      const typedName = customCategoryInput?.value?.trim() || '';
      return typedName ? normalizeCategory(typedName).name : '';
    }
    return normalizeCategory(selectedValue).name;
  }

  function updateSubcategoryActionButtons() {
    if (!subcategorySelect || !deleteSubcategoryBtn) return;
    const currentValue = subcategorySelect.value;
    const isRealSubcategory = Boolean(currentValue && currentValue !== '__new__');
    deleteSubcategoryBtn.classList.toggle('hidden', !isRealSubcategory);
  }

  function hideCustomSubcategoryInput() {
    if (customSubcategoryContainer) {
      customSubcategoryContainer.classList.add('hidden');
    }
    if (customSubcategoryInput) {
      customSubcategoryInput.value = '';
    }
  }

  function showCustomSubcategoryInput() {
    if (customSubcategoryContainer) {
      customSubcategoryContainer.classList.remove('hidden');
    }
    if (deleteSubcategoryBtn) {
      deleteSubcategoryBtn.classList.add('hidden');
    }
    if (customSubcategoryInput) {
      customSubcategoryInput.focus();
    }
  }

  function refreshSubcategoryOptions(selectedSubcategory = '') {
    if (!subcategorySelect) return;

    const categoryName = getActiveCategoryName();
    const savedList = (categoryName && subcategoryService)
      ? subcategoryService.getSubcategoriesForCategory(categoryName)
      : [];

    const normalizedSelected = normalizeSubcategory(selectedSubcategory) || '';
    const optionsList = [...savedList];

    if (
      normalizedSelected &&
      !optionsList.some((item) => item.toLocaleLowerCase('pt-BR') === normalizedSelected.toLocaleLowerCase('pt-BR'))
    ) {
      optionsList.push(normalizedSelected);
      optionsList.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
    }

    subcategorySelect.innerHTML = '';

    const emptyOption = document.createElement('option');
    emptyOption.value = '';
    emptyOption.textContent = optionsList.length > 0
      ? 'Sem subcategoria'
      : 'Sem subcategoria (nenhuma cadastrada ainda)';
    subcategorySelect.appendChild(emptyOption);

    optionsList.forEach((subName) => {
      const optionEl = document.createElement('option');
      optionEl.value = subName;
      optionEl.textContent = subName;
      subcategorySelect.appendChild(optionEl);
    });

    const newOption = document.createElement('option');
    newOption.value = '__new__';
    newOption.textContent = '+ Nova subcategoria...';
    subcategorySelect.appendChild(newOption);

    if (normalizedSelected) {
      const exactMatch = optionsList.find(
        (item) => item.toLocaleLowerCase('pt-BR') === normalizedSelected.toLocaleLowerCase('pt-BR')
      );
      subcategorySelect.value = exactMatch || normalizedSelected;
    } else {
      subcategorySelect.value = '';
    }

    hideCustomSubcategoryInput();
    updateSubcategoryActionButtons();
  }

  async function handleQuickAddSubcategory() {
    if (!customSubcategoryInput || !subcategoryService) return;

    const categoryName = getActiveCategoryName();
    if (!categoryName) {
      if (showNotification) {
        showNotification('Digite o nome da nova categoria antes de adicionar uma subcategoria.', 'warning');
      }
      if (customCategoryInput) customCategoryInput.focus();
      return;
    }

    const rawSubName = customSubcategoryInput.value;
    const normalizedSubName = normalizeSubcategory(rawSubName);
    if (!normalizedSubName) {
      if (showNotification) {
        showNotification('Informe um nome para a nova subcategoria.', 'warning');
      }
      customSubcategoryInput.focus();
      return;
    }

    if (addSubcategoryBtn) addSubcategoryBtn.disabled = true;
    try {
      const result = await subcategoryService.addSubcategory(categoryName, normalizedSubName);
      refreshSubcategoryOptions(result.name || normalizedSubName);
      if (showNotification) {
        const message = result.created
          ? `Subcategoria "${result.name}" adicionada em ${categoryName}.`
          : `Subcategoria "${result.name}" selecionada.`;
        showNotification(message, 'success');
      }
    } catch (err) {
      console.error('Erro ao adicionar subcategoria:', err);
      if (showNotification) {
        showNotification('Não foi possível salvar a subcategoria.', 'error');
      }
    } finally {
      if (addSubcategoryBtn) addSubcategoryBtn.disabled = false;
    }
  }

  async function handleDeleteSubcategory() {
    if (!subcategorySelect || !subcategoryService) return;
    const selectedSub = normalizeSubcategory(subcategorySelect.value);
    const categoryName = getActiveCategoryName();
    if (!selectedSub || !categoryName) return;

    const confirmed = window.confirm(
      `Remover a subcategoria "${selectedSub}" da lista de "${categoryName}"?\n\nAs transações já registradas com essa subcategoria não serão apagadas.`
    );
    if (!confirmed) return;

    try {
      await subcategoryService.deleteSubcategory(categoryName, selectedSub);
      refreshSubcategoryOptions('');
      if (showNotification) {
        showNotification(`Subcategoria "${selectedSub}" removida da lista.`, 'info');
      }
    } catch (err) {
      console.error('Erro ao remover subcategoria:', err);
      if (showNotification) {
        showNotification('Não foi possível remover a subcategoria.', 'error');
      }
    }
  }

  categorySelect.addEventListener('change', (event) => {
    const selectedValue = event.target.value;
    if (selectedValue === 'New') {
      customCategoryContainer.classList.remove('hidden');
      customCategoryInput.required = true;
      emojiDisplay.textContent = '🏷️';
      refreshSubcategoryOptions('');
      return;
    }

    customCategoryContainer.classList.add('hidden');
    customCategoryInput.required = false;
    customCategoryInput.value = '';

    if (FIXED_CATEGORY_EMOJIS[selectedValue]) {
      emojiDisplay.textContent = FIXED_CATEGORY_EMOJIS[selectedValue];
    } else {
      emojiDisplay.textContent = normalizeCategory(selectedValue).emoji;
    }

    refreshSubcategoryOptions('');
  });

  if (customCategoryInput) {
    customCategoryInput.addEventListener('blur', () => {
      if (categorySelect.value === 'New' && subcategorySelect && subcategorySelect.value !== '__new__') {
        refreshSubcategoryOptions(subcategorySelect.value);
      }
    });
  }

  if (subcategorySelect) {
    subcategorySelect.addEventListener('change', (event) => {
      if (event.target.value === '__new__') {
        showCustomSubcategoryInput();
      } else {
        hideCustomSubcategoryInput();
        updateSubcategoryActionButtons();
      }
    });
  }

  if (quickNewSubcategoryBtn) {
    quickNewSubcategoryBtn.addEventListener('click', () => {
      if (subcategorySelect) {
        subcategorySelect.value = '__new__';
      }
      showCustomSubcategoryInput();
    });
  }

  if (addSubcategoryBtn) {
    addSubcategoryBtn.addEventListener('click', handleQuickAddSubcategory);
  }

  if (customSubcategoryInput) {
    customSubcategoryInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        handleQuickAddSubcategory();
      }
    });
  }

  if (deleteSubcategoryBtn) {
    deleteSubcategoryBtn.addEventListener('click', handleDeleteSubcategory);
  }

  refreshSubcategoryOptions('');

  return {
    refreshSubcategoryOptions,
  };
}
