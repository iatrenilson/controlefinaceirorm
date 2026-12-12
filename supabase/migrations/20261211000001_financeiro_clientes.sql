-- Financeiro dos clientes do Banco de Dados (o usuário pediu, 2026-12-11): por cliente, o que foi cobrado, o que o
-- cliente pagou e o que o escritório pagou por ele (exame psicológico, clube de tiro, exame de tiro...), para ver o lucro.
-- Cada conta vê e mexe só nos seus lançamentos (o admin também: são as contas dele).
CREATE TABLE IF NOT EXISTS public.cliente_lancamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  cliente_id uuid NOT NULL REFERENCES public.declaracao_clientes(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('cobrado', 'recebido', 'custo')),
  categoria text NOT NULL DEFAULT '',
  descricao text NOT NULL DEFAULT '',
  valor numeric(12,2) NOT NULL CHECK (valor >= 0),
  data date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cliente_lancamentos_owner_data ON public.cliente_lancamentos (owner_id, data);
CREATE INDEX IF NOT EXISTS cliente_lancamentos_cliente ON public.cliente_lancamentos (cliente_id);

ALTER TABLE public.cliente_lancamentos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cliente_lancamentos_dono ON public.cliente_lancamentos;
CREATE POLICY cliente_lancamentos_dono ON public.cliente_lancamentos FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  -- só lança em cliente da própria conta
  WITH CHECK (owner_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.declaracao_clientes c WHERE c.id = cliente_id AND c.owner_id = auth.uid()));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_lancamentos TO authenticated;
