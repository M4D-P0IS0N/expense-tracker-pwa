import { DEMO_DISPLAY_NAME, DEMO_USER_ID } from './demoMode.js';

function makeDeterministicUuid(seq) {
  const hex = String(seq).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function isoDate(year, month, day) {
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}T12:00:00.000Z`;
}

function addMonths(year, month, offset) {
  const total = (year * 12) + (month - 1) + offset;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

/**
 * Generates a realistic 12-month dataset (+ future installments into next year)
 * exercising every feature of the app without exposing any real financial data.
 */
export function buildDemoSeedData(referenceDate = new Date()) {
  const year = referenceDate.getFullYear();
  const currentMonth = referenceDate.getMonth() + 1;
  let seq = 1;
  const nextId = () => makeDeterministicUuid(seq++);

  const transactions = [];

  const pushTx = ({
    y = year,
    m,
    d,
    description,
    amount,
    type = 'Expense',
    category,
    subcategory = null,
    credit_card_name = null,
    is_recurring = false,
    is_split_by_2 = false,
    is_third_party = false,
    total_installments = null,
    installment_number = null,
    installment_group_id = null,
  }) => {
    transactions.push({
      id: nextId(),
      user_id: DEMO_USER_ID,
      description,
      amount: Number(amount.toFixed(2)),
      type,
      category,
      subcategory,
      date: isoDate(y, m, d),
      credit_card_name,
      is_recurring,
      is_split_by_2: type === 'Expense' ? Boolean(is_split_by_2) : false,
      is_third_party: type === 'Expense' ? Boolean(is_third_party) : false,
      total_installments,
      installment_number,
      installment_group_id,
      created_at: isoDate(y, m, d),
    });
  };

  // Recurring group IDs so series editing works naturally in the sandbox
  const recGroups = {
    aluguel: nextId(),
    condominio: nextId(),
    internet: nextId(),
    celular: nextId(),
    seguroAuto: nextId(),
    netflix: nextId(),
    spotify: nextId(),
    icloud: nextId(),
    prime: nextId(),
    racao: nextId(),
  };

  // Seasonal variation factors to make monthly charts & insights lively and realistic
  const lightByMonth = [218.4, 232.1, 204.8, 189.5, 174.2, 168.9, 172.3, 181.6, 196.4, 211.8, 224.5, 241.9];
  const waterByMonth = [92.3, 95.8, 88.4, 86.0, 84.5, 82.9, 85.1, 87.4, 91.2, 94.6, 98.1, 102.4];
  const marketMainByMonth = [615.4, 582.9, 648.2, 594.1, 672.8, 628.5, 654.0, 619.7, 684.3, 642.1, 712.6, 785.0];
  const marketFreshByMonth = [214.0, 198.5, 226.4, 205.8, 231.2, 189.9, 218.6, 209.4, 224.8, 238.5, 246.2, 268.9];
  const fuelByMonth = [265.0, 242.8, 288.4, 254.0, 279.5, 294.2, 312.6, 268.9, 275.4, 298.0, 318.5, 342.0];
  const deliveryByMonth = [148.9, 172.4, 134.5, 186.2, 162.8, 214.5, 194.0, 168.3, 182.6, 208.4, 236.9, 274.5];
  const diningByMonth = [164.0, 192.5, 158.0, 215.4, 184.6, 242.0, 226.8, 198.5, 212.0, 248.9, 264.5, 318.0];
  const uberByMonth = [74.5, 62.8, 88.2, 59.4, 82.1, 96.5, 108.4, 71.2, 84.9, 92.6, 114.8, 136.4];

  for (let m = 1; m <= 12; m++) {
    // --- RECEITAS (3 categorias) ---
    const salaryAmount = m >= 5 ? 6250.0 : 5850.0;
    pushTx({
      m, d: 5,
      description: 'Salário Mensal',
      amount: salaryAmount,
      type: 'Income',
      category: '💰 Salário',
    });

    if (m % 2 === 0) {
      pushTx({
        m, d: 14,
        description: 'Cashback Cartão',
        amount: 42.5 + m * 3.2,
        type: 'Income',
        category: '💎 Benefícios, Bônus e 13º',
      });
    }

    if (m === 7) {
      pushTx({
        m, d: 9,
        description: 'Restituição Imposto de Renda',
        amount: 1148.6,
        type: 'Income',
        category: '💎 Benefícios, Bônus e 13º',
      });
    }

    if (m === 8) {
      pushTx({
        m, d: 18,
        description: 'Bônus Trimestral',
        amount: 1450.0,
        type: 'Income',
        category: '💎 Benefícios, Bônus e 13º',
      });
    }

    if (m === 11) {
      pushTx({
        m, d: 28,
        description: '13º Salário - 1ª Parcela',
        amount: 3125.0,
        type: 'Income',
        category: '💎 Benefícios, Bônus e 13º',
      });
    }

    if (m === 12) {
      pushTx({
        m, d: 18,
        description: '13º Salário - 2ª Parcela',
        amount: 2485.4,
        type: 'Income',
        category: '💎 Benefícios, Bônus e 13º',
      });
    }

    if (m === 2 || m === 5 || m === 9 || m === 12) {
      pushTx({
        m, d: 12,
        description: m === 9 ? 'Pix Ana - Rateio Viagem' : 'Pix Lucas - Jantar',
        amount: m === 9 ? 380.0 : 125.0 + m * 12,
        type: 'Income',
        category: '📫 Pix e Transferências',
      });
    }

    // --- CONTAS DE CASA ---
    pushTx({
      m, d: 5,
      description: 'Aluguel Apartamento',
      amount: 1950.0,
      category: '🏠 Contas de casa',
      subcategory: 'Aluguel',
      is_recurring: true,
      is_split_by_2: true,
      installment_group_id: recGroups.aluguel,
    });

    pushTx({
      m, d: 7,
      description: 'Condomínio / Taxa Vila',
      amount: 420.0,
      category: '🏠 Contas de casa',
      subcategory: 'Outros',
      is_recurring: true,
      is_split_by_2: true,
      installment_group_id: recGroups.condominio,
    });

    pushTx({
      m, d: 10,
      description: 'Conta de Luz',
      amount: lightByMonth[m - 1],
      category: '🏠 Contas de casa',
      subcategory: 'Luz',
      is_split_by_2: true,
    });

    pushTx({
      m, d: 11,
      description: 'Conta de Água',
      amount: waterByMonth[m - 1],
      category: '🏠 Contas de casa',
      subcategory: 'Água',
      is_split_by_2: true,
    });

    pushTx({
      m, d: 12,
      description: 'Internet Fibra 500Mb',
      amount: 129.9,
      category: '🏠 Contas de casa',
      subcategory: 'Internet Fixa e Móvel',
      is_recurring: true,
      is_split_by_2: true,
      installment_group_id: recGroups.internet,
    });

    pushTx({
      m, d: 15,
      description: 'Plano Celular 5G',
      amount: 59.9,
      category: '🏠 Contas de casa',
      subcategory: 'Internet Fixa e Móvel',
      credit_card_name: 'Nubank',
      is_recurring: true,
      installment_group_id: recGroups.celular,
    });

    // --- MERCADO ---
    pushTx({
      m, d: 8,
      description: 'Supermercado Zona Sul',
      amount: marketMainByMonth[m - 1],
      category: '🛒 Mercado',
      subcategory: 'Supermercado',
      credit_card_name: 'Itaú Black',
      is_split_by_2: true,
    });

    pushTx({
      m, d: 19,
      description: 'Hortifruti da Semana',
      amount: marketFreshByMonth[m - 1],
      category: '🛒 Mercado',
      subcategory: 'Hortifruti',
      credit_card_name: 'Nubank',
      is_split_by_2: true,
    });

    // --- COMIDA ---
    pushTx({
      m, d: 13,
      description: 'iFood - Jantar',
      amount: deliveryByMonth[m - 1],
      category: '🍕 Comida',
      subcategory: 'Delivery',
      credit_card_name: 'Nubank',
    });

    pushTx({
      m, d: 21,
      description: 'Restaurante & Café',
      amount: diningByMonth[m - 1],
      category: '🍕 Comida',
      subcategory: 'Rua',
      credit_card_name: 'Inter',
    });

    // --- CARRO ---
    pushTx({
      m, d: 9,
      description: 'Combustível Posto Shell',
      amount: fuelByMonth[m - 1],
      category: '🚗 Carro',
      subcategory: 'Combustível',
      credit_card_name: 'Itaú Black',
    });

    pushTx({
      m, d: 16,
      description: 'Uber / 99',
      amount: uberByMonth[m - 1],
      category: '🚗 Carro',
      subcategory: 'Aplicativo',
      credit_card_name: 'Nubank',
    });

    pushTx({
      m, d: 20,
      description: m % 2 === 0 ? 'Estacionamento Shopping' : 'Pedágio Rodovia',
      amount: m % 2 === 0 ? 32.0 : 24.6,
      category: '🚗 Carro',
      subcategory: 'Estacionamento e Pedágio',
      credit_card_name: 'Inter',
    });

    pushTx({
      m, d: 6,
      description: 'Seguro Auto',
      amount: 184.5,
      category: '🚗 Carro',
      subcategory: 'Seguro',
      credit_card_name: 'Itaú Black',
      is_recurring: true,
      installment_group_id: recGroups.seguroAuto,
    });

    // --- ASSINATURAS ---
    pushTx({
      m, d: 4,
      description: 'Netflix Padrão',
      amount: 44.9,
      category: '🎞️ Assinaturas',
      subcategory: 'Streaming',
      credit_card_name: 'Nubank',
      is_recurring: true,
      is_split_by_2: true,
      installment_group_id: recGroups.netflix,
    });

    pushTx({
      m, d: 4,
      description: 'Spotify Duo',
      amount: 27.9,
      category: '🎞️ Assinaturas',
      subcategory: 'Streaming',
      credit_card_name: 'Nubank',
      is_recurring: true,
      is_split_by_2: true,
      installment_group_id: recGroups.spotify,
    });

    pushTx({
      m, d: 8,
      description: 'iCloud+ 200GB',
      amount: 14.9,
      category: '🎞️ Assinaturas',
      subcategory: 'Serviços',
      credit_card_name: 'Itaú Black',
      is_recurring: true,
      installment_group_id: recGroups.icloud,
    });

    pushTx({
      m, d: 10,
      description: 'Amazon Prime',
      amount: 19.9,
      category: '🎞️ Assinaturas',
      subcategory: 'Serviços',
      credit_card_name: 'Inter',
      is_recurring: true,
      installment_group_id: recGroups.prime,
    });

    // --- PET & FARMÁCIA ---
    pushTx({
      m, d: 14,
      description: 'Ração Premium Pet',
      amount: 138.0,
      category: '🐶 Peçanha',
      credit_card_name: 'Inter',
      is_recurring: true,
      installment_group_id: recGroups.racao,
    });

    if (m % 2 === 1 || m === 12) {
      pushTx({
        m, d: 17,
        description: 'Drogaria São Paulo',
        amount: 68.4 + m * 4.5,
        category: '💊 Farmácia',
        subcategory: m % 3 === 0 ? 'Cuidados' : 'Medicamentos',
        credit_card_name: 'Nubank',
      });
    }

    // --- PRESENTES SAZONAIS ---
    if (m === 5 || m === 8 || m === 12) {
      pushTx({
        m, d: 11,
        description: m === 12 ? 'Presentes de Natal' : m === 5 ? 'Presente Dia das Mães' : 'Presente Aniversário',
        amount: m === 12 ? 420.0 : 185.0,
        category: '🎁 Presente',
        credit_card_name: 'Itaú Black',
      });
    }

    // --- DESPESA DE TERCEIROS (para demonstrar o toggle Dividir por 2) ---
    if (m >= 6) {
      pushTx({
        m, d: 22,
        description: m % 2 === 0 ? 'Compra Farmácia (Mãe)' : 'Pedido Mercado Livre (Amigo)',
        amount: m % 2 === 0 ? 118.5 : 164.0,
        category: '🪤 Aleatoriedades',
        credit_card_name: 'Nubank',
        is_third_party: true,
      });
    }
  }

  // --- COMPRAS PARCELADAS (estendendo para o ano seguinte para Projeção Futura) ---
  const addInstallmentSeries = ({
    startYear,
    startMonth,
    day,
    total,
    description,
    amount,
    category,
    subcategory,
    credit_card_name,
    is_split_by_2 = false,
  }) => {
    const groupId = nextId();
    for (let i = 0; i < total; i++) {
      const target = addMonths(startYear, startMonth, i);
      pushTx({
        y: target.year,
        m: target.month,
        d: day,
        description,
        amount,
        category,
        subcategory,
        credit_card_name,
        is_split_by_2,
        total_installments: total,
        installment_number: i + 1,
        installment_group_id: groupId,
      });
    }
  };

  // Notebook Ultrabook 10x (Jun -> Mar do ano seguinte)
  addInstallmentSeries({
    startYear: year,
    startMonth: 6,
    day: 12,
    total: 10,
    description: 'Notebook Ultrabook',
    amount: 349.9,
    category: '💻 Eletrônicos',
    subcategory: 'Gadgets',
    credit_card_name: 'Itaú Black',
  });

  // Fone Bluetooth ANC 6x (Out -> Mar do ano seguinte)
  addInstallmentSeries({
    startYear: year,
    startMonth: 10,
    day: 15,
    total: 6,
    description: 'Fone Bluetooth ANC',
    amount: 124.5,
    category: '💻 Eletrônicos',
    subcategory: 'Gadgets',
    credit_card_name: 'Nubank',
  });

  // Curso Arquitetura Cloud 8x (Set -> Abr do ano seguinte)
  addInstallmentSeries({
    startYear: year,
    startMonth: 9,
    day: 8,
    total: 8,
    description: 'Curso Arquitetura Cloud',
    amount: 149.0,
    category: '📝 Estudos',
    subcategory: 'Cursos',
    credit_card_name: 'Inter',
  });

  // Revisão & Troca de Óleo 3x (Abr -> Jun)
  addInstallmentSeries({
    startYear: year,
    startMonth: 4,
    day: 18,
    total: 3,
    description: 'Revisão & Troca de Óleo',
    amount: 215.0,
    category: '🚗 Carro',
    subcategory: 'Manutenção',
    credit_card_name: 'Itaú Black',
  });

  // --- SUBCATEGORIAS ---
  const subcategoryEntries = [
    ['Assinaturas', 'Serviços'],
    ['Assinaturas', 'Streaming'],
    ['Carro', 'Aplicativo'],
    ['Carro', 'Combustível'],
    ['Carro', 'Estacionamento e Pedágio'],
    ['Carro', 'Manutenção'],
    ['Carro', 'Seguro'],
    ['Comida', 'Delivery'],
    ['Comida', 'Rua'],
    ['Contas de casa', 'Água'],
    ['Contas de casa', 'Aluguel'],
    ['Contas de casa', 'Internet Fixa e Móvel'],
    ['Contas de casa', 'Luz'],
    ['Contas de casa', 'Outros'],
    ['Eletrônicos', 'Gadgets'],
    ['Estudos', 'Cursos'],
    ['Farmácia', 'Cuidados'],
    ['Farmácia', 'Medicamentos'],
    ['Mercado', 'Hortifruti'],
    ['Mercado', 'Supermercado'],
  ];

  const subcategories = subcategoryEntries.map(([category_name, name]) => ({
    id: nextId(),
    user_id: DEMO_USER_ID,
    category_name,
    name,
    created_at: isoDate(year, 1, 2),
    updated_at: isoDate(year, 1, 2),
  }));

  // --- CAIXINHAS DE PROJETOS ---
  const savingsGoals = [
    {
      id: nextId(),
      user_id: DEMO_USER_ID,
      name: 'Reserva de Emergência',
      targetAmount: 20000,
      currentAmount: 12400,
      target_amount: 20000,
      current_amount: 12400,
      icon: '🛡️',
      createdAt: isoDate(year, 1, 10),
      created_at: isoDate(year, 1, 10),
    },
    {
      id: nextId(),
      user_id: DEMO_USER_ID,
      name: 'Viagem Europa',
      targetAmount: 10000,
      currentAmount: 4850,
      target_amount: 10000,
      current_amount: 4850,
      icon: '✈️',
      createdAt: isoDate(year, 2, 15),
      created_at: isoDate(year, 2, 15),
    },
    {
      id: nextId(),
      user_id: DEMO_USER_ID,
      name: 'Setup Home Office',
      targetAmount: 3500,
      currentAmount: 2100,
      target_amount: 3500,
      current_amount: 2100,
      icon: '💻',
      createdAt: isoDate(year, 4, 5),
      created_at: isoDate(year, 4, 5),
    },
  ];

  // --- BLOCO DE NOTAS COM HISTÓRICO (DIFF) ---
  const prevPeriod = addMonths(year, currentMonth, -1);
  const notebookNotes = [
    {
      id: nextId(),
      user_id: DEMO_USER_ID,
      year,
      month: currentMonth,
      content: [
        '- Revisar fatura Itaú Black antes do dia 10',
        '- Separar R$ 800 para a caixinha Viagem Europa',
        '- Conferir reembolso da despesa de terceiros no Nubank',
        '- Comparar gastos de Delivery vs. orçamento mensal',
      ].join('\n'),
      history: [
        {
          id: 'demo_hist_2',
          timestamp: isoDate(year, currentMonth, Math.min(20, Math.max(2, referenceDate.getDate()))),
          added: [
            '- Conferir reembolso da despesa de terceiros no Nubank',
            '- Comparar gastos de Delivery vs. orçamento mensal',
          ],
          removed: ['- Pesquisar seguro residencial anual'],
        },
        {
          id: 'demo_hist_1',
          timestamp: isoDate(year, currentMonth, 1),
          added: [
            '- Revisar fatura Itaú Black antes do dia 10',
            '- Separar R$ 800 para a caixinha Viagem Europa',
            '- Pesquisar seguro residencial anual',
          ],
          removed: [],
        },
      ],
      updated_at: isoDate(year, currentMonth, Math.min(20, Math.max(2, referenceDate.getDate()))),
    },
    {
      id: nextId(),
      user_id: DEMO_USER_ID,
      year: prevPeriod.year,
      month: prevPeriod.month,
      content: [
        '- Fechamento do mês positivo (meta de poupança batida)',
        '- Quitar revisão do carro e acompanhar parcelas do notebook',
      ].join('\n'),
      history: [
        {
          id: 'demo_hist_prev_1',
          timestamp: isoDate(prevPeriod.year, prevPeriod.month, 24),
          added: [
            '- Fechamento do mês positivo (meta de poupança batida)',
            '- Quitar revisão do carro e acompanhar parcelas do notebook',
          ],
          removed: [],
        },
      ],
      updated_at: isoDate(prevPeriod.year, prevPeriod.month, 24),
    },
  ];

  // --- ORÇAMENTOS ---
  const budgets = {
    'Comida': 460,
    'Mercado': 980,
    'Carro': 750,
    'Assinaturas': 150,
  };

  // --- PERFIL RPG EVOLUÍDO ---
  const unlockedAchievements = [
    { Id: 'first_transaction', Name: 'Primeiros Passos', Description: 'Registre sua primeira transação.', UnlockedAt: isoDate(year, 1, 5) },
    { Id: 'tx_50', Name: 'Contabilista Júnior', Description: 'Registre 50 transações.', UnlockedAt: isoDate(year, 3, 18) },
    { Id: 'tx_200', Name: 'Contador Dedicado', Description: 'Registre 200 transações.', UnlockedAt: isoDate(year, 9, 10) },
    { Id: 'level_10', Name: 'Estrela Ascendente', Description: 'Alcance o Nível 10.', UnlockedAt: isoDate(year, 8, 22) },
    { Id: 'streak_7', Name: 'Guerreiro Semanal', Description: 'Abra o app 7 dias seguidos.', UnlockedAt: isoDate(year, 2, 12) },
    { Id: 'savings_first', Name: 'Primeiro Cofre', Description: 'Crie sua primeira caixinha de economia.', UnlockedAt: isoDate(year, 1, 10) },
    { Id: 'category_explorer', Name: 'Mestre da Organização', Description: 'Categorize lançamentos em pelo menos 5 categorias diferentes.', UnlockedAt: isoDate(year, 1, 15) },
    { Id: 'anniversary_6m', Name: 'Meio Ano de Jornada', Description: 'Use o app por 6 meses.', UnlockedAt: isoDate(year, 7, 6) },
    { Id: 'secret_pao_duro', Name: 'Conquista Secreta', Description: '???????', UnlockedAt: isoDate(year, 4, 2) },
  ];

  const gamificationProfile = {
    Level: 15,
    CurrentXP: 420,
    TotalXP: 14420,
    XPToNextLevel: 1000,
    UnlockedAchievements: unlockedAchievements,
    EvolutionStage: 'stage2',
    AvatarGender: 'male',
    totalTransactions: transactions.length,
    loginStreak: 14,
    lastLoginDate: referenceDate.toISOString().split('T')[0],
    daysActive: 245,
    firstLoginDate: `${year}-01-05`,
    surplusMonths: 6,
    budgetWeeks: 4,
    evaluatedClosedMonths: [],
    totalSavingsGoals: savingsGoals.length,
    dataExportsCount: 2,
    earlyBirdCount: 1,
    categoryCount: 11,
    usedCategories: [
      '💰 Salário', '💎 Benefícios, Bônus e 13º', '📫 Pix e Transferências',
      '🏠 Contas de casa', '🛒 Mercado', '🍕 Comida', '🚗 Carro',
      '🎞️ Assinaturas', '💻 Eletrônicos', '📝 Estudos', '💊 Farmácia',
    ],
  };

  const baseNetWorth = 12500;
  const userProfileRow = {
    id: DEMO_USER_ID,
    base_net_worth: baseNetWorth,
    level: gamificationProfile.Level,
    current_xp: gamificationProfile.CurrentXP,
    xp_to_next_level: gamificationProfile.XPToNextLevel,
    last_sync: referenceDate.toISOString(),
    last_updated: referenceDate.toISOString(),
  };

  return {
    displayName: DEMO_DISPLAY_NAME,
    baseNetWorth,
    budgets,
    gamificationProfile,
    tables: {
      transactions,
      subcategories,
      savings_goals: savingsGoals.map((g) => ({
        id: g.id,
        user_id: g.user_id,
        name: g.name,
        target_amount: g.target_amount,
        current_amount: g.current_amount,
        created_at: g.created_at,
      })),
      notebook_notes: notebookNotes,
      month_preferences: [],
      achievements: unlockedAchievements.map((a) => ({
        id: nextId(),
        user_id: DEMO_USER_ID,
        achievement_id: a.Id,
        unlocked_at: a.UnlockedAt,
      })),
      user_profiles: [userProfileRow],
    },
    localSavingsGoals: savingsGoals.map((g) => ({
      id: g.id,
      name: g.name,
      targetAmount: g.targetAmount,
      currentAmount: g.currentAmount,
      icon: g.icon,
      createdAt: g.createdAt,
    })),
  };
}
