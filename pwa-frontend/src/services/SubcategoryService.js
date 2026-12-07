import { accountStorage, getStorageAccount } from './accountStorage.js';
import { supabase } from './supabaseClient.js';
import { AuthService } from './AuthService.js';
import { normalizeCategory, normalizeSubcategory } from '../utils/categoryUtils.js';

function getActiveStorage() {
  if (getStorageAccount()) return accountStorage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

async function getCurrentUserId() {
  try {
    const session = await AuthService.getSession();
    return session?.user?.id || null;
  } catch {
    return null;
  }
}

function sortSubcategoryNames(names) {
  return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
}

function mergeUniqueCaseInsensitive(existingList, newName) {
  const normalizedName = normalizeSubcategory(newName);
  if (!normalizedName) return { list: existingList, resolvedName: null, added: false };

  const match = existingList.find(
    (item) => item.toLocaleLowerCase('pt-BR') === normalizedName.toLocaleLowerCase('pt-BR')
  );
  if (match) {
    return { list: existingList, resolvedName: match, added: false };
  }

  return {
    list: sortSubcategoryNames([...existingList, normalizedName]),
    resolvedName: normalizedName,
    added: true,
  };
}

export class SubcategoryService {
  static storageKey = '@appdecustos/subcategories';

  static getCachedMap() {
    const storage = getActiveStorage();
    if (!storage) return {};
    try {
      const raw = storage.getItem(this.storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (err) {
      console.warn('Erro ao ler subcategorias do cache local:', err);
      return {};
    }
  }

  static saveCachedMap(map) {
    const storage = getActiveStorage();
    if (!storage) return;
    try {
      storage.setItem(this.storageKey, JSON.stringify(map || {}));
    } catch (err) {
      console.warn('Erro ao salvar subcategorias no cache local:', err);
    }
  }

  static getSubcategoriesForCategory(rawCategory) {
    const categoryName = normalizeCategory(rawCategory).name;
    const map = this.getCachedMap();
    const list = Array.isArray(map[categoryName]) ? map[categoryName] : [];
    return sortSubcategoryNames(list);
  }

  static async addSubcategory(rawCategory, rawName) {
    const categoryName = normalizeCategory(rawCategory).name;
    const normalizedName = normalizeSubcategory(rawName);
    if (!normalizedName) {
      return { categoryName, name: null, created: false };
    }

    const map = this.getCachedMap();
    const currentList = Array.isArray(map[categoryName]) ? map[categoryName] : [];
    const { list, resolvedName, added } = mergeUniqueCaseInsensitive(currentList, normalizedName);

    map[categoryName] = list;
    this.saveCachedMap(map);

    const userId = await getCurrentUserId();
    if (userId && supabase) {
      try {
        const { error } = await supabase
          .from('subcategories')
          .upsert(
            {
              user_id: userId,
              category_name: categoryName,
              name: resolvedName,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,category_name,name' }
          );

        if (error) {
          console.error('Erro ao salvar subcategoria no Supabase:', error);
        }
      } catch (err) {
        console.error('Exceção ao salvar subcategoria no Supabase:', err);
      }
    }

    return { categoryName, name: resolvedName, created: added };
  }

  static async deleteSubcategory(rawCategory, rawName) {
    const categoryName = normalizeCategory(rawCategory).name;
    const normalizedName = normalizeSubcategory(rawName);
    if (!normalizedName) return false;

    const map = this.getCachedMap();
    const currentList = Array.isArray(map[categoryName]) ? map[categoryName] : [];
    const nextList = currentList.filter(
      (item) => item.toLocaleLowerCase('pt-BR') !== normalizedName.toLocaleLowerCase('pt-BR')
    );

    if (nextList.length > 0) {
      map[categoryName] = nextList;
    } else {
      delete map[categoryName];
    }
    this.saveCachedMap(map);

    const userId = await getCurrentUserId();
    if (userId && supabase) {
      try {
        const { error } = await supabase
          .from('subcategories')
          .delete()
          .eq('user_id', userId)
          .eq('category_name', categoryName)
          .eq('name', normalizedName);

        if (error) {
          console.error('Erro ao excluir subcategoria no Supabase:', error);
        }
      } catch (err) {
        console.error('Exceção ao excluir subcategoria no Supabase:', err);
      }
    }

    return true;
  }

  static registerFromTransactions(transactions = []) {
    if (!Array.isArray(transactions) || transactions.length === 0) return [];

    const map = this.getCachedMap();
    const newlyDiscovered = [];

    transactions.forEach((tx) => {
      const subName = normalizeSubcategory(tx?.subcategory);
      if (!subName) return;

      const categoryName = normalizeCategory(tx.category).name;
      const currentList = Array.isArray(map[categoryName]) ? map[categoryName] : [];
      const { list, resolvedName, added } = mergeUniqueCaseInsensitive(currentList, subName);
      if (added) {
        map[categoryName] = list;
        newlyDiscovered.push({ category_name: categoryName, name: resolvedName });
      }
    });

    if (newlyDiscovered.length > 0) {
      this.saveCachedMap(map);
    }

    return newlyDiscovered;
  }

  static async syncAllSubcategories(transactions = []) {
    const localMap = this.getCachedMap();
    const userId = await getCurrentUserId();
    if (!userId || !supabase) {
      this.registerFromTransactions(transactions);
      return this.getCachedMap();
    }

    try {
      const { data, error } = await supabase
        .from('subcategories')
        .select('category_name, name')
        .eq('user_id', userId);

      if (error) {
        console.warn('Erro ao sincronizar subcategorias do Supabase:', error);
        return localMap;
      }

      const mergedMap = {};
      const cloudKeySet = new Set();

      (Array.isArray(data) ? data : []).forEach((row) => {
        const categoryName = normalizeCategory(row.category_name).name;
        const subName = normalizeSubcategory(row.name);
        if (!subName) return;

        const currentList = mergedMap[categoryName] || [];
        const { list, resolvedName } = mergeUniqueCaseInsensitive(currentList, subName);
        mergedMap[categoryName] = list;
        cloudKeySet.add(`${categoryName}::${resolvedName.toLocaleLowerCase('pt-BR')}`);
      });

      const pendingUploads = [];

      // Merge local entries not yet in cloud
      Object.entries(localMap).forEach(([rawCat, names]) => {
        if (!Array.isArray(names)) return;
        const categoryName = normalizeCategory(rawCat).name;
        names.forEach((rawName) => {
          const currentList = mergedMap[categoryName] || [];
          const { list, resolvedName } = mergeUniqueCaseInsensitive(currentList, rawName);
          if (!resolvedName) return;
          mergedMap[categoryName] = list;
          const compositeKey = `${categoryName}::${resolvedName.toLocaleLowerCase('pt-BR')}`;
          if (!cloudKeySet.has(compositeKey)) {
            cloudKeySet.add(compositeKey);
            pendingUploads.push({
              user_id: userId,
              category_name: categoryName,
              name: resolvedName,
              updated_at: new Date().toISOString(),
            });
          }
        });
      });

      // Merge subcategories present on transactions
      (Array.isArray(transactions) ? transactions : []).forEach((tx) => {
        const subName = normalizeSubcategory(tx?.subcategory);
        if (!subName) return;
        const categoryName = normalizeCategory(tx.category).name;
        const currentList = mergedMap[categoryName] || [];
        const { list, resolvedName } = mergeUniqueCaseInsensitive(currentList, subName);
        if (!resolvedName) return;
        mergedMap[categoryName] = list;
        const compositeKey = `${categoryName}::${resolvedName.toLocaleLowerCase('pt-BR')}`;
        if (!cloudKeySet.has(compositeKey)) {
          cloudKeySet.add(compositeKey);
          pendingUploads.push({
            user_id: userId,
            category_name: categoryName,
            name: resolvedName,
            updated_at: new Date().toISOString(),
          });
        }
      });

      this.saveCachedMap(mergedMap);

      if (pendingUploads.length > 0) {
        const { error: uploadError } = await supabase
          .from('subcategories')
          .upsert(pendingUploads, { onConflict: 'user_id,category_name,name' });

        if (uploadError) {
          console.warn('Falha ao subir subcategorias locais para o Supabase:', uploadError);
        }
      }

      return mergedMap;
    } catch (err) {
      console.warn('Exceção ao sincronizar subcategorias:', err);
      return localMap;
    }
  }

  static async getAllFromCloud() {
    const userId = await getCurrentUserId();
    if (!userId || !supabase) return [];

    const { data, error } = await supabase
      .from('subcategories')
      .select('*')
      .eq('user_id', userId)
      .order('category_name', { ascending: true })
      .order('name', { ascending: true });

    if (error) {
      console.error('Erro ao buscar subcategorias para backup:', error);
      return [];
    }

    return data || [];
  }

  static async bulkUpsertSubcategories(subcategoriesList) {
    if (!Array.isArray(subcategoriesList) || subcategoriesList.length === 0) return 0;

    const map = this.getCachedMap();
    const cleanedRows = [];

    subcategoriesList.forEach((item) => {
      const categoryName = normalizeCategory(item?.category_name || item?.category).name;
      const subName = normalizeSubcategory(item?.name);
      if (!subName) return;

      const currentList = Array.isArray(map[categoryName]) ? map[categoryName] : [];
      const { list, resolvedName } = mergeUniqueCaseInsensitive(currentList, subName);
      map[categoryName] = list;
      cleanedRows.push({ category_name: categoryName, name: resolvedName });
    });

    this.saveCachedMap(map);

    const userId = await getCurrentUserId();
    if (!userId || !supabase || cleanedRows.length === 0) {
      return cleanedRows.length;
    }

    const payload = cleanedRows.map((row) => ({
      user_id: userId,
      category_name: row.category_name,
      name: row.name,
      updated_at: new Date().toISOString(),
    }));

    const { data, error } = await supabase
      .from('subcategories')
      .upsert(payload, { onConflict: 'user_id,category_name,name' })
      .select('id');

    if (error) {
      console.error('Erro ao importar lote de subcategorias:', error);
      throw error;
    }

    return data ? data.length : payload.length;
  }
}
