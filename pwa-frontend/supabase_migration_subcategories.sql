-- ===========================================================
-- MIGRAÇÃO: Suporte a Subcategorias (transactions.subcategory e tabela subcategories)
-- Permite organizar despesas/receitas em subcategorias vinculadas a uma categoria
-- ===========================================================

-- 1. Adicionar coluna opcional subcategory na tabela transactions
ALTER TABLE public.transactions
ADD COLUMN IF NOT EXISTS subcategory TEXT;

-- 2. Criar tabela subcategories para catálogo personalizado por usuário e categoria
CREATE TABLE IF NOT EXISTS public.subcategories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    category_name TEXT NOT NULL CHECK (length(trim(category_name)) > 0),
    name TEXT NOT NULL CHECK (length(trim(name)) > 0),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT subcategories_user_category_name_key UNIQUE (user_id, category_name, name)
);

CREATE INDEX IF NOT EXISTS idx_subcategories_user_category
ON public.subcategories (user_id, category_name);

ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    DROP POLICY IF EXISTS "Users can view own subcategories" ON public.subcategories;
    CREATE POLICY "Users can view own subcategories"
    ON public.subcategories FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can insert own subcategories" ON public.subcategories;
    CREATE POLICY "Users can insert own subcategories"
    ON public.subcategories FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can update own subcategories" ON public.subcategories;
    CREATE POLICY "Users can update own subcategories"
    ON public.subcategories FOR UPDATE TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

    DROP POLICY IF EXISTS "Users can delete own subcategories" ON public.subcategories;
    CREATE POLICY "Users can delete own subcategories"
    ON public.subcategories FOR DELETE TO authenticated
    USING (auth.uid() IS NOT NULL AND auth.uid() = user_id);
END $$;

-- 3. Atualizar função atômica edit_transaction_series para suportar e propagar subcategory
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
