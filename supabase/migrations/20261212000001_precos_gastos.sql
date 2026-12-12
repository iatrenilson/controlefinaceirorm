-- Preço guardado de cada gasto (Exame psicológico, Clube de tiro...) por conta (o usuário pediu, 2026-12-12: "não
-- cadastrou o valor dos gastos"). Antes o preço vinha do último lançamento, e sumia quando o lançamento era apagado.
-- Agora fica guardado aqui: o valor cadastrado num gasto vira o preço dele, até ser trocado.
CREATE TABLE IF NOT EXISTS public.cliente_precos (
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  categoria text NOT NULL,
  valor numeric(12,2) NOT NULL CHECK (valor >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, categoria)
);
ALTER TABLE public.cliente_precos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cliente_precos_dono ON public.cliente_precos;
CREATE POLICY cliente_precos_dono ON public.cliente_precos FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cliente_precos TO authenticated;
