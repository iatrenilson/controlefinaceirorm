-- Senha do gov.br recusada uma vez não é tentada de novo, em nenhum computador, até trocarem a senha no cadastro
-- (2026-12-30, o usuário: "cliente que deu senha errada já uma vez, não tenta mais"). Antes ficava só no navegador que tentou.
CREATE TABLE IF NOT EXISTS public.gov_recusas (
  cliente_id uuid PRIMARY KEY REFERENCES public.declaracao_clientes(id) ON DELETE CASCADE,
  motivo text NOT NULL,
  em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gov_recusas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gov_recusas FROM anon;
REVOKE INSERT, UPDATE ON public.gov_recusas FROM authenticated;
GRANT SELECT, DELETE ON public.gov_recusas TO authenticated;
DROP POLICY IF EXISTS gov_recusas_dono ON public.gov_recusas;
CREATE POLICY gov_recusas_dono ON public.gov_recusas FOR ALL TO authenticated USING (
  has_role(auth.uid(), 'admin'::app_role) OR EXISTS (SELECT 1 FROM public.declaracao_clientes c
    WHERE c.id = gov_recusas.cliente_id AND c.owner_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.gov_recusa_do_pedido() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status = 'feito' THEN
    DELETE FROM public.gov_recusas WHERE cliente_id = NEW.cliente_id;
  ELSIF NEW.status = 'erro' AND NEW.mensagem ~ '^(senha do gov\.br|conta gov\.br bloqueada|o gov\.br não deixou entrar)' THEN
    INSERT INTO public.gov_recusas (cliente_id, motivo) VALUES (NEW.cliente_id, NEW.mensagem)
    ON CONFLICT (cliente_id) DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS gov_recusa_do_pedido ON public.pedidos_atualizacao;
CREATE TRIGGER gov_recusa_do_pedido AFTER UPDATE OF status ON public.pedidos_atualizacao
  FOR EACH ROW EXECUTE FUNCTION public.gov_recusa_do_pedido();

CREATE OR REPLACE FUNCTION public.gov_recusa_senha_nova() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  DELETE FROM public.gov_recusas WHERE cliente_id = NEW.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS gov_recusa_senha_nova ON public.declaracao_clientes;
CREATE TRIGGER gov_recusa_senha_nova AFTER UPDATE ON public.declaracao_clientes FOR EACH ROW
  WHEN (OLD.senha_gov IS DISTINCT FROM NEW.senha_gov OR OLD.cpf IS DISTINCT FROM NEW.cpf)
  EXECUTE FUNCTION public.gov_recusa_senha_nova();
REVOKE ALL ON FUNCTION public.gov_recusa_do_pedido(), public.gov_recusa_senha_nova() FROM PUBLIC, anon, authenticated;

-- quem já está recusado hoje (último pedido) e não teve o cadastro mexido depois
INSERT INTO public.gov_recusas (cliente_id, motivo, em)
SELECT u.cliente_id, u.mensagem, u.atualizado_em FROM (
  SELECT DISTINCT ON (cliente_id) * FROM public.pedidos_atualizacao WHERE status IN ('erro', 'feito') ORDER BY cliente_id, atualizado_em DESC) u
JOIN public.declaracao_clientes c ON c.id = u.cliente_id
WHERE u.status = 'erro' AND u.mensagem ~ '^(senha do gov\.br|conta gov\.br bloqueada|o gov\.br não deixou entrar)' AND c.updated_at < u.atualizado_em
ON CONFLICT DO NOTHING;
