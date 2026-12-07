-- Tabela de Perfil de Usuário
CREATE TABLE user_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    level INT NOT NULL DEFAULT 1,
    current_xp INT NOT NULL DEFAULT 0,
    xp_to_next_level INT NOT NULL DEFAULT 1000,
    base_net_worth DECIMAL(12,2) DEFAULT 0.00,
    last_sync TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_updated TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Tabela de Conquistas (Achievements)
CREATE TABLE achievements (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    description TEXT,
    icon_path TEXT,
    unlocked_at TIMESTAMP WITH TIME ZONE,
    is_unlocked BOOLEAN DEFAULT FALSE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
);

-- Tabela de Metas de Economia (Savings Goals)
CREATE TABLE savings_goals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    target_amount DECIMAL(12,2) NOT NULL,
    current_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    deadline TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
);

-- Tabela de Transações (Income/Expense)
CREATE TABLE transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    description TEXT NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    date TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    type TEXT NOT NULL CHECK (type IN ('Income', 'Expense')),
    category TEXT DEFAULT 'General',
    subcategory TEXT,
    installment_number INT,
    total_installments INT,
    credit_card_name TEXT,
    installment_group_id UUID,
    is_recurring BOOLEAN DEFAULT FALSE,
    is_split_by_2 BOOLEAN DEFAULT FALSE,
    is_third_party BOOLEAN DEFAULT FALSE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
);

-- Tabela de Subcategorias por Categoria
CREATE TABLE subcategories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    category_name TEXT NOT NULL CHECK (length(trim(category_name)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT subcategories_user_category_name_key UNIQUE (user_id, category_name, name)
);

CREATE INDEX idx_subcategories_user_category
ON public.subcategories (user_id, category_name);

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own profile"
ON public.user_profiles
FOR SELECT
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = id);

CREATE POLICY "Users can insert own profile"
ON public.user_profiles
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = id);

CREATE POLICY "Users can update own profile"
ON public.user_profiles
FOR UPDATE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = id)
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = id);

CREATE POLICY "Users can delete own profile"
ON public.user_profiles
FOR DELETE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = id);

CREATE POLICY "Users can view own achievements"
ON public.achievements
FOR SELECT
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can insert own achievements"
ON public.achievements
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can update own achievements"
ON public.achievements
FOR UPDATE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can delete own achievements"
ON public.achievements
FOR DELETE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can view own savings goals"
ON public.savings_goals
FOR SELECT
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can insert own savings goals"
ON public.savings_goals
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can update own savings goals"
ON public.savings_goals
FOR UPDATE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can delete own savings goals"
ON public.savings_goals
FOR DELETE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can view own transactions"
ON public.transactions
FOR SELECT
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can insert own transactions"
ON public.transactions
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can update own transactions"
ON public.transactions
FOR UPDATE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can delete own transactions"
ON public.transactions
FOR DELETE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can view own subcategories"
ON public.subcategories
FOR SELECT
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can insert own subcategories"
ON public.subcategories
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can update own subcategories"
ON public.subcategories
FOR UPDATE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can delete own subcategories"
ON public.subcategories
FOR DELETE
TO authenticated
USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

-- Monthly storage and atomic editing (kept in sync with additive migrations).
-- ===========================================================
-- MIGRAÇÃO: Tabelas month_preferences e notebook_notes
-- Sincronização multi-dispositivo de preferências mensais e notas
-- ===========================================================

-- 1. Tabela month_preferences (ex: Dividir por 2 por mês)
CREATE TABLE IF NOT EXISTS public.month_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    is_split_by_2 BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT month_preferences_user_year_month_key UNIQUE (user_id, year, month)
);

ALTER TABLE public.month_preferences ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    DROP POLICY IF EXISTS "Users can view own month preferences" ON public.month_preferences;
    CREATE POLICY "Users can view own month preferences"
    ON public.month_preferences FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can insert own month preferences" ON public.month_preferences;
    CREATE POLICY "Users can insert own month preferences"
    ON public.month_preferences FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can update own month preferences" ON public.month_preferences;
    CREATE POLICY "Users can update own month preferences"
    ON public.month_preferences FOR UPDATE TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can delete own month preferences" ON public.month_preferences;
    CREATE POLICY "Users can delete own month preferences"
    ON public.month_preferences FOR DELETE TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);
END $$;

-- 2. Tabela notebook_notes (Bloco de Notas e Histórico por mês)
CREATE TABLE IF NOT EXISTS public.notebook_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    history JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT notebook_notes_user_year_month_key UNIQUE (user_id, year, month)
);

ALTER TABLE public.notebook_notes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    DROP POLICY IF EXISTS "Users can view own notebook notes" ON public.notebook_notes;
    CREATE POLICY "Users can view own notebook notes"
    ON public.notebook_notes FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can insert own notebook notes" ON public.notebook_notes;
    CREATE POLICY "Users can insert own notebook notes"
    ON public.notebook_notes FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can update own notebook notes" ON public.notebook_notes;
    CREATE POLICY "Users can update own notebook notes"
    ON public.notebook_notes FOR UPDATE TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can delete own notebook notes" ON public.notebook_notes;
    CREATE POLICY "Users can delete own notebook notes"
    ON public.notebook_notes FOR DELETE TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);
END $$;

-- Additive migration: no existing financial rows are rewritten here.
-- SECURITY INVOKER retains the caller's RLS policies.
CREATE OR REPLACE FUNCTION public.edit_transaction_series(p_id uuid, p_transaction jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  owner_id uuid := auth.uid();
  original public.transactions%rowtype;
  edited public.transactions%rowtype;
  group_id uuid;
  member_ids uuid[];
  total integer := coalesce((p_transaction->>'total_installments')::integer, 1);
  current_number integer := coalesce((p_transaction->>'installment_number')::integer, 1);
  recurring boolean := coalesce((p_transaction->>'is_recurring')::boolean, false);
  n integer;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Usuário não autenticado'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  SELECT * INTO original FROM public.transactions WHERE id = p_id AND user_id = owner_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transação não encontrada'; END IF;
  IF total NOT BETWEEN 1 AND 600 OR current_number NOT BETWEEN 1 AND total THEN
    RAISE EXCEPTION 'Número de parcelas inválido';
  END IF;
  IF total > 1 AND recurring THEN RAISE EXCEPTION 'Escolha parcelas ou recorrência'; END IF;
  IF coalesce(length(trim(p_transaction->>'description')), 0) NOT BETWEEN 1 AND 2000
    OR coalesce(p_transaction->>'type', '') NOT IN ('Income', 'Expense')
    OR p_transaction->>'amount' IS NULL
    OR (p_transaction->>'amount')::numeric < 0
    OR (p_transaction->>'amount')::numeric > 9999999999.99
    OR coalesce(p_transaction->>'amount', '') IN ('NaN', 'Infinity', '-Infinity')
    OR p_transaction->>'date' IS NULL
    OR coalesce(length(p_transaction->>'category'), 0) > 200
    OR coalesce(length(p_transaction->>'subcategory'), 0) > 200
    OR coalesce(length(p_transaction->>'credit_card_name'), 0) > 200 THEN
    RAISE EXCEPTION 'Dados da transação inválidos';
  END IF;
  IF coalesce(original.total_installments, 1) > 1 AND current_number <> original.installment_number THEN
    RAISE EXCEPTION 'Não é possível renumerar uma parcela existente';
  END IF;
  IF (original.is_recurring AND total > 1) OR (coalesce(original.total_installments, 1) > 1 AND recurring) THEN
    RAISE EXCEPTION 'Não é possível converter uma série entre parcelas e recorrência';
  END IF;

  group_id := original.installment_group_id;
  IF group_id IS NULL AND coalesce(original.total_installments, 1) > 1 THEN
    SELECT array_agg(t.id) INTO member_ids FROM public.transactions t
    WHERE t.user_id = owner_id AND t.installment_group_id IS NULL
      AND t.description = original.description AND t.type = original.type
      AND t.amount = original.amount AND t.credit_card_name IS NOT DISTINCT FROM original.credit_card_name
      AND t.total_installments = original.total_installments
      AND t.installment_number BETWEEN 1 AND original.total_installments
      AND date_trunc('month', t.date AT TIME ZONE 'UTC') =
        date_trunc('month', original.date AT TIME ZONE 'UTC') + make_interval(months => t.installment_number - original.installment_number);
    IF EXISTS(SELECT 1 FROM public.transactions WHERE id = ANY(member_ids) GROUP BY installment_number HAVING count(*) > 1) THEN
      RAISE EXCEPTION 'Série antiga ambígua: há parcelas duplicadas. Revise antes de editar';
    END IF;
    group_id := gen_random_uuid();
    UPDATE public.transactions SET installment_group_id = group_id WHERE id = ANY(member_ids) AND user_id = owner_id;
  ELSIF group_id IS NULL AND original.is_recurring THEN
    RAISE EXCEPTION 'Recorrência antiga sem grupo: revise os lançamentos antes de editar a série';
  ELSIF group_id IS NULL AND (total > 1 OR recurring) THEN
    group_id := gen_random_uuid();
  END IF;
  IF group_id IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.transactions WHERE user_id = owner_id AND installment_group_id = group_id
      AND installment_number > total
  ) THEN
    RAISE EXCEPTION 'Existem parcelas acima do novo total. Exclua as excedentes explicitamente antes de reduzir';
  END IF;
  IF group_id IS NOT NULL AND EXISTS(
    SELECT 1 FROM public.transactions WHERE user_id = owner_id AND installment_group_id = group_id
      AND installment_number IS NOT NULL GROUP BY installment_number HAVING count(*) > 1
  ) THEN RAISE EXCEPTION 'A série contém parcelas duplicadas. Revise antes de editar'; END IF;

  UPDATE public.transactions SET
    description = p_transaction->>'description',
    amount = (p_transaction->>'amount')::numeric,
    type = p_transaction->>'type',
    category = coalesce(nullif(p_transaction->>'category', ''), 'General'),
    subcategory = nullif(trim(coalesce(p_transaction->>'subcategory', '')), ''),
    date = (p_transaction->>'date')::timestamptz,
    credit_card_name = nullif(p_transaction->>'credit_card_name', ''),
    is_recurring = recurring,
    is_split_by_2 = p_transaction->>'type' = 'Expense' AND coalesce((p_transaction->>'is_split_by_2')::boolean, false),
    is_third_party = p_transaction->>'type' = 'Expense' AND coalesce((p_transaction->>'is_third_party')::boolean, false),
    total_installments = CASE WHEN total > 1 THEN total END,
    installment_number = CASE WHEN total > 1 THEN current_number END,
    installment_group_id = group_id
  WHERE id = p_id AND user_id = owner_id RETURNING * INTO edited;

  IF group_id IS NOT NULL THEN
    UPDATE public.transactions SET
      description = edited.description,
      amount = edited.amount,
      type = edited.type,
      category = edited.category,
      subcategory = edited.subcategory,
      credit_card_name = edited.credit_card_name,
      is_split_by_2 = edited.is_split_by_2,
      is_third_party = edited.is_third_party,
      is_recurring = recurring
    WHERE user_id = owner_id AND installment_group_id = group_id AND id <> p_id
      AND ((total > 1 AND installment_number > current_number) OR (total = 1 AND date > original.date));
    IF total > 1 THEN
      UPDATE public.transactions SET total_installments = total
      WHERE user_id = owner_id AND installment_group_id = group_id;
      FOR n IN current_number+1..total LOOP
        IF NOT EXISTS(SELECT 1 FROM public.transactions WHERE user_id = owner_id AND installment_group_id = group_id AND installment_number = n) THEN
          INSERT INTO public.transactions(user_id, description, amount, type, category, subcategory, date, credit_card_name,
            is_recurring, is_split_by_2, is_third_party, total_installments, installment_number, installment_group_id)
          VALUES(owner_id, edited.description, edited.amount, edited.type, edited.category, edited.subcategory,
            ((edited.date AT TIME ZONE 'UTC') + make_interval(months => n - current_number)) AT TIME ZONE 'UTC',
            edited.credit_card_name, false, edited.is_split_by_2, edited.is_third_party, total, n, group_id);
        END IF;
      END LOOP;
    END IF;
  END IF;
  RETURN to_jsonb(edited);
END;
$$;
REVOKE ALL ON FUNCTION public.edit_transaction_series(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.edit_transaction_series(uuid, jsonb) TO authenticated;
