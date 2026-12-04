-- Marca por conta (2026-12-04, o usuário vai alugar o sistema: "logo e nome, para chegar tudo completo pro cliente
-- deles"). Cada conta pode ter o próprio nome e logotipo; sem marca cadastrada vale a padrão (Passarinho Assessoria
-- Bélica), que é a do dono do sistema.

CREATE TABLE IF NOT EXISTS public.marca_conta (
  owner_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nome text,
  logo_url text,
  whatsapp text,           -- só números, com DDD (o botão "Dúvidas? WhatsApp" da Carteira do cliente)
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.marca_conta ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS marca_conta_dono ON public.marca_conta;
CREATE POLICY marca_conta_dono ON public.marca_conta FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

-- Logos: pasta pública "marcas", cada conta escreve só na pasta com o próprio id (marcas/<id>/logo.png)
INSERT INTO storage.buckets (id, name, public) VALUES ('marcas', 'marcas', true) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS marcas_ler ON storage.objects;
CREATE POLICY marcas_ler ON storage.objects FOR SELECT USING (bucket_id = 'marcas');
DROP POLICY IF EXISTS marcas_gravar ON storage.objects;
CREATE POLICY marcas_gravar ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'marcas' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS marcas_trocar ON storage.objects;
CREATE POLICY marcas_trocar ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'marcas' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS marcas_apagar ON storage.objects;
CREATE POLICY marcas_apagar ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'marcas' AND (storage.foldername(name))[1] = auth.uid()::text);

-- Marca do escritório de um cliente, para as páginas que o cliente final abre sem login: Acompanhamento do processo
-- (código ou id em declaracao_clientes) e Carteira Digital (código ou id em carteira_clientes). Nulo = marca padrão
CREATE OR REPLACE FUNCTION public.marca_do_cliente(p_ref text)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT json_build_object('nome', m.nome, 'logo_url', m.logo_url, 'whatsapp', m.whatsapp)
  FROM public.marca_conta m
  WHERE m.owner_id = COALESCE(
    (SELECT c.owner_id FROM public.declaracao_clientes c
      WHERE c.codigo_acompanhamento = lower(btrim(p_ref)) OR c.id::text = lower(btrim(p_ref)) LIMIT 1),
    (SELECT k.owner_id FROM public.carteira_clientes k
      WHERE k.codigo = lower(btrim(p_ref)) OR k.id::text = lower(btrim(p_ref)) LIMIT 1))
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.marca_do_cliente(text) FROM public;
GRANT EXECUTE ON FUNCTION public.marca_do_cliente(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
