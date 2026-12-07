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
