import {
  DEMO_DB_STORAGE_KEY,
  DEMO_SEEDED_FLAG,
  DEMO_USER_EMAIL,
  DEMO_USER_ID,
} from './demoMode.js';
import { buildDemoSeedData } from './demoSeedData.js';
import { addUtcMonthsToParts, parseUtcDateParts } from '../utils/dateUtils.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function compareValues(a, b, ascending = true) {
  if (a === b) return 0;
  if (a === null || a === undefined) return ascending ? 1 : -1;
  if (b === null || b === undefined) return ascending ? -1 : 1;
  if (typeof a === 'number' && typeof b === 'number') {
    return ascending ? a - b : b - a;
  }
  const strA = String(a);
  const strB = String(b);
  const diff = strA.localeCompare(strB);
  return ascending ? diff : -diff;
}

function matchesOrExpression(row, orExpr) {
  if (!orExpr || typeof orExpr !== 'string') return true;
  const clauses = orExpr.split(',').map((part) => part.trim()).filter(Boolean);
  if (clauses.length === 0) return true;

  return clauses.some((clause) => {
    const ilikeMatch = /^([^.]+)\.ilike\.(.+)$/i.exec(clause);
    if (ilikeMatch) {
      const field = ilikeMatch[1];
      const pattern = ilikeMatch[2].replace(/^%|%$/g, '').toLowerCase();
      const val = String(row?.[field] ?? '').toLowerCase();
      return val.includes(pattern);
    }
    const eqMatch = /^([^.]+)\.eq\.(.+)$/i.exec(clause);
    if (eqMatch) {
      return String(row?.[eqMatch[1]] ?? '') === eqMatch[2];
    }
    return false;
  });
}

function loadDemoState() {
  if (typeof sessionStorage !== 'undefined') {
    try {
      const raw = sessionStorage.getItem(DEMO_DB_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.tables && Array.isArray(parsed.tables.transactions)) {
          return parsed;
        }
      }
    } catch {
      // Rebuild fresh seed if corrupted
    }
  }
  const fresh = buildDemoSeedData();
  saveDemoState(fresh);
  return fresh;
}

function saveDemoState(state) {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(DEMO_DB_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Não foi possível persistir estado demo na sessionStorage:', err);
  }
}

export function seedDemoAccountStorage(storage) {
  if (!storage || typeof sessionStorage === 'undefined') return;
  if (sessionStorage.getItem(DEMO_SEEDED_FLAG) === '1') return;

  const state = loadDemoState();

  storage.setItem('onboardingCompleted', 'true');
  storage.setItem('patrimonioCalibrated', 'true');
  storage.setItem('userDisplayName', state.displayName);
  storage.setItem('baseNetWorth', String(state.baseNetWorth));
  storage.setItem('@appdecustos/budgets', JSON.stringify(state.budgets));
  storage.setItem('@appdecustos/savings_goals', JSON.stringify(state.localSavingsGoals));
  storage.setItem('@appdecustos/user_profile', JSON.stringify(state.gamificationProfile));

  const subMap = {};
  (state.tables.subcategories || []).forEach((row) => {
    if (!subMap[row.category_name]) subMap[row.category_name] = [];
    if (!subMap[row.category_name].includes(row.name)) {
      subMap[row.category_name].push(row.name);
    }
  });
  storage.setItem('@appdecustos/subcategories', JSON.stringify(subMap));

  (state.tables.notebook_notes || []).forEach((note) => {
    storage.setItem(
      `@appdecustos/notebook_${note.year}_${note.month}`,
      JSON.stringify({ content: note.content || '', history: note.history || [] })
    );
  });

  sessionStorage.setItem(DEMO_SEEDED_FLAG, '1');
}

export function createDemoSupabaseClient(initialSeed = null) {
  let state = initialSeed ? clone(initialSeed) : loadDemoState();

  function persist() {
    if (!initialSeed) {
      saveDemoState(state);
    }
  }

  function getTable(tableName) {
    if (!state.tables[tableName]) {
      state.tables[tableName] = [];
    }
    return state.tables[tableName];
  }

  function createQueryBuilder(tableName) {
    const query = {
      action: 'select',
      selectOptions: {},
      payload: null,
      upsertOptions: null,
      filters: [],
      orders: [],
      limitCount: null,
      rangeSpec: null,
      singleMode: null,
      returnAfterMutation: false,
    };

    const builder = {
      select(_columns = '*', options = {}) {
        if (query.action === 'select') {
          query.selectOptions = options || {};
        } else {
          query.returnAfterMutation = true;
        }
        return builder;
      },
      insert(rows) {
        query.action = 'insert';
        query.payload = Array.isArray(rows) ? rows : [rows];
        return builder;
      },
      upsert(rows, options = {}) {
        query.action = 'upsert';
        query.payload = Array.isArray(rows) ? rows : [rows];
        query.upsertOptions = options || {};
        return builder;
      },
      update(patch) {
        query.action = 'update';
        query.payload = patch || {};
        return builder;
      },
      delete() {
        query.action = 'delete';
        return builder;
      },
      eq(col, val) {
        query.filters.push((row) => row?.[col] === val);
        return builder;
      },
      in(col, values) {
        const set = new Set(Array.isArray(values) ? values : []);
        query.filters.push((row) => set.has(row?.[col]));
        return builder;
      },
      gte(col, val) {
        query.filters.push((row) => {
          const v = row?.[col];
          if (v === null || v === undefined) return false;
          return v >= val;
        });
        return builder;
      },
      lte(col, val) {
        query.filters.push((row) => {
          const v = row?.[col];
          if (v === null || v === undefined) return false;
          return v <= val;
        });
        return builder;
      },
      or(expr) {
        query.filters.push((row) => matchesOrExpression(row, expr));
        return builder;
      },
      order(col, { ascending = true } = {}) {
        query.orders.push({ col, ascending });
        return builder;
      },
      limit(n) {
        query.limitCount = n;
        return builder;
      },
      range(from, to) {
        query.rangeSpec = { from, to };
        return builder;
      },
      single() {
        query.singleMode = 'single';
        return builder;
      },
      maybeSingle() {
        query.singleMode = 'maybeSingle';
        return builder;
      },
      then(resolve, reject) {
        return Promise.resolve().then(() => execute()).then(resolve, reject);
      },
    };

    function applyFilters(rows) {
      if (query.filters.length === 0) return rows;
      return rows.filter((row) => query.filters.every((fn) => fn(row)));
    }

    function applyOrderAndSlice(rows) {
      let result = [...rows];
      if (query.orders.length > 0) {
        result.sort((a, b) => {
          for (const { col, ascending } of query.orders) {
            const cmp = compareValues(a?.[col], b?.[col], ascending);
            if (cmp !== 0) return cmp;
          }
          return 0;
        });
      }
      if (query.rangeSpec) {
        result = result.slice(query.rangeSpec.from, query.rangeSpec.to + 1);
      }
      if (typeof query.limitCount === 'number') {
        result = result.slice(0, query.limitCount);
      }
      return result;
    }

    function formatSingleResult(rows) {
      if (query.singleMode === 'single') {
        if (rows.length === 0) return { data: null, error: { message: 'Row not found' } };
        return { data: clone(rows[0]), error: null };
      }
      if (query.singleMode === 'maybeSingle') {
        return { data: rows.length > 0 ? clone(rows[0]) : null, error: null };
      }
      return { data: clone(rows), error: null };
    }

    function execute() {
      const table = getTable(tableName);

      if (query.action === 'select') {
        const filtered = applyFilters(table);
        if (query.selectOptions.head) {
          return { data: null, count: filtered.length, error: null };
        }
        const ordered = applyOrderAndSlice(filtered);
        const res = formatSingleResult(ordered);
        if (query.selectOptions.count === 'exact') {
          res.count = filtered.length;
        }
        return res;
      }

      if (query.action === 'insert') {
        const inserted = query.payload.map((item) => {
          const row = {
            ...clone(item),
            id: item.id || generateId(),
            created_at: item.created_at || new Date().toISOString(),
          };
          table.push(row);
          return row;
        });
        persist();
        return formatSingleResult(inserted);
      }

      if (query.action === 'upsert') {
        const conflictCols = String(query.upsertOptions?.onConflict || 'id')
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);

        const touched = query.payload.map((item) => {
          const incoming = clone(item);
          const existingIdx = table.findIndex((existing) =>
            conflictCols.every((col) => incoming[col] !== undefined && existing[col] === incoming[col])
          );
          if (existingIdx !== -1) {
            table[existingIdx] = { ...table[existingIdx], ...incoming };
            return table[existingIdx];
          }
          const created = {
            ...incoming,
            id: incoming.id || generateId(),
            created_at: incoming.created_at || new Date().toISOString(),
          };
          table.push(created);
          return created;
        });
        persist();
        return formatSingleResult(touched);
      }

      if (query.action === 'update') {
        const matched = applyFilters(table);
        matched.forEach((row) => Object.assign(row, clone(query.payload)));
        persist();
        return formatSingleResult(matched);
      }

      if (query.action === 'delete') {
        const remaining = [];
        const deleted = [];
        table.forEach((row) => {
          if (query.filters.every((fn) => fn(row))) {
            deleted.push(row);
          } else {
            remaining.push(row);
          }
        });
        state.tables[tableName] = remaining;
        persist();
        return formatSingleResult(deleted);
      }

      return { data: null, error: null };
    }

    return builder;
  }

  function handleEditTransactionSeries({ p_id, p_transaction }) {
    const table = getTable('transactions');
    const idx = table.findIndex((tx) => tx.id === p_id && tx.user_id === DEMO_USER_ID);
    if (idx === -1) {
      return { data: null, error: { message: 'Transação não encontrada' } };
    }

    const original = { ...table[idx] };
    const total = Number(p_transaction.total_installments) || 1;
    const currentNumber = Number(p_transaction.installment_number) || 1;
    const recurring = Boolean(p_transaction.is_recurring);

    if (total > 1 && recurring) {
      return { data: null, error: { message: 'Escolha parcelas ou recorrência' } };
    }

    let groupId = original.installment_group_id || null;
    if (!groupId && (total > 1 || recurring)) {
      groupId = generateId();
    }

    const edited = {
      ...original,
      description: p_transaction.description,
      amount: Number(p_transaction.amount),
      type: p_transaction.type,
      category: p_transaction.category || 'General',
      subcategory: p_transaction.subcategory ? String(p_transaction.subcategory).trim() : null,
      date: p_transaction.date,
      credit_card_name: p_transaction.credit_card_name || null,
      is_recurring: recurring,
      is_split_by_2: p_transaction.type === 'Expense' && Boolean(p_transaction.is_split_by_2),
      is_third_party: p_transaction.type === 'Expense' && Boolean(p_transaction.is_third_party),
      total_installments: total > 1 ? total : null,
      installment_number: total > 1 ? currentNumber : null,
      installment_group_id: groupId,
    };

    table[idx] = edited;

    if (groupId) {
      table.forEach((row) => {
        if (row.user_id !== DEMO_USER_ID || row.installment_group_id !== groupId || row.id === p_id) {
          return;
        }
        const isFutureInstallment = total > 1 && Number(row.installment_number || 0) > currentNumber;
        const isFutureRecurring = total === 1 && row.date > original.date;
        if (isFutureInstallment || isFutureRecurring) {
          row.description = edited.description;
          row.amount = edited.amount;
          row.type = edited.type;
          row.category = edited.category;
          row.subcategory = edited.subcategory;
          row.credit_card_name = edited.credit_card_name;
          row.is_split_by_2 = edited.is_split_by_2;
          row.is_third_party = edited.is_third_party;
          row.is_recurring = recurring;
        }
        if (total > 1) {
          row.total_installments = total;
        }
      });

      if (total > 1) {
        const baseParts = parseUtcDateParts(edited.date);
        for (let n = currentNumber + 1; n <= total; n++) {
          const exists = table.some(
            (r) => r.user_id === DEMO_USER_ID && r.installment_group_id === groupId && r.installment_number === n
          );
          if (!exists && baseParts) {
            const targetDate = addUtcMonthsToParts(baseParts, n - currentNumber);
            table.push({
              id: generateId(),
              user_id: DEMO_USER_ID,
              description: edited.description,
              amount: edited.amount,
              type: edited.type,
              category: edited.category,
              subcategory: edited.subcategory,
              date: targetDate.isoString,
              credit_card_name: edited.credit_card_name,
              is_recurring: false,
              is_split_by_2: edited.is_split_by_2,
              is_third_party: edited.is_third_party,
              total_installments: total,
              installment_number: n,
              installment_group_id: groupId,
              created_at: new Date().toISOString(),
            });
          }
        }
      }
    }

    persist();
    return { data: clone(edited), error: null };
  }

  const demoSession = {
    access_token: 'demo-local-token',
    user: {
      id: DEMO_USER_ID,
      email: DEMO_USER_EMAIL,
    },
  };

  return {
    __isDemoClient: true,
    auth: {
      async getSession() {
        return { data: { session: clone(demoSession) }, error: null };
      },
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      async signOut() {
        return { error: null };
      },
      async signInWithPassword() {
        return { data: { user: clone(demoSession.user), session: clone(demoSession) }, error: null };
      },
      async signUp() {
        return { data: { user: clone(demoSession.user), session: clone(demoSession) }, error: null };
      },
      async resetPasswordForEmail() {
        return { error: null };
      },
    },
    from(tableName) {
      return createQueryBuilder(tableName);
    },
    async rpc(fnName, params) {
      if (fnName === 'edit_transaction_series') {
        return handleEditTransactionSeries(params || {});
      }
      return { data: null, error: { message: `RPC ${fnName} não suportada no modo demo` } };
    },
  };
}
