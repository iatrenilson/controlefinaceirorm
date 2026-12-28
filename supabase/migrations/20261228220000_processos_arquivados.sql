-- Lixeirinha do Portal PF (2026-12-28, o usuário: "esse processo vai estar arquivado para mim, é sinal que não é para
-- aparecer para o cliente"). Antes a lixeira só escondia a linha naquele navegador. Agora o protocolo fica aqui, por conta,
-- e o processo vira "rascunho" para o sistema: todas as telas, avisos, WhatsApp, sininho e "Consultar todos" já ignoram
-- rascunho, também com a Passarinho antiga. "Voltar" devolve a descrição que veio da PF.
CREATE TABLE IF NOT EXISTS public.processos_arquivados (
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  protocolo text NOT NULL CHECK (protocolo ~ '^[0-9./-]{6,40}$'),
  em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, protocolo)
);
ALTER TABLE public.processos_arquivados ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS processos_arquivados_dono ON public.processos_arquivados;
CREATE POLICY processos_arquivados_dono ON public.processos_arquivados FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
REVOKE ALL ON public.processos_arquivados FROM anon;
GRANT SELECT, INSERT, DELETE ON public.processos_arquivados TO authenticated;

ALTER TABLE public.processos_pf ADD COLUMN IF NOT EXISTS arquivado_em timestamptz, ADD COLUMN IF NOT EXISTS descricao_original text;

-- vale a cada consulta gravada; no "upsert" a linha nova já chega marcada, e a descrição da PF guardada não se perde
CREATE OR REPLACE FUNCTION public.processos_pf_arquivado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE marca constant text := 'Arquivado pelo escritório (rascunho)';
BEGIN
  IF EXISTS (SELECT 1 FROM processos_arquivados a JOIN declaracao_clientes c ON c.owner_id = a.owner_id
             WHERE c.id = NEW.cliente_id AND a.protocolo = NEW.protocolo) THEN
    IF NEW.descricao IS DISTINCT FROM marca THEN NEW.descricao_original := NEW.descricao; END IF;
    NEW.descricao := marca;
    NEW.arquivado_em := coalesce(NEW.arquivado_em, now());
  ELSIF NEW.arquivado_em IS NOT NULL OR NEW.descricao = marca THEN
    IF NEW.descricao = marca THEN NEW.descricao := coalesce(NEW.descricao_original, ''); END IF;
    NEW.arquivado_em := NULL; NEW.descricao_original := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS processos_pf_arquivado ON public.processos_pf;
CREATE TRIGGER processos_pf_arquivado BEFORE INSERT OR UPDATE ON public.processos_pf
  FOR EACH ROW EXECUTE FUNCTION public.processos_pf_arquivado();

-- arquivou ou voltou: acerta na hora os processos já lidos
CREATE OR REPLACE FUNCTION public.processos_arquivados_mudou() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  UPDATE processos_pf p SET descricao = p.descricao FROM declaracao_clientes c
    WHERE c.id = p.cliente_id AND c.owner_id = r.owner_id AND p.protocolo = r.protocolo;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS processos_arquivados_mudou ON public.processos_arquivados;
CREATE TRIGGER processos_arquivados_mudou AFTER INSERT OR DELETE ON public.processos_arquivados
  FOR EACH ROW EXECUTE FUNCTION public.processos_arquivados_mudou();
REVOKE ALL ON FUNCTION public.processos_pf_arquivado(), public.processos_arquivados_mudou() FROM public, anon, authenticated;

-- a Passarinho manda o que mudou e recebe a lista inteira da conta: { "2026-0000263889": "2026-12-28" }
CREATE OR REPLACE FUNCTION public.processos_arquivar(p_arquivar text[] DEFAULT '{}', p_voltar text[] DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  INSERT INTO processos_arquivados (protocolo) SELECT DISTINCT x FROM unnest(p_arquivar) x WHERE x ~ '^[0-9./-]{6,40}$' ON CONFLICT DO NOTHING;
  DELETE FROM processos_arquivados WHERE owner_id = auth.uid() AND protocolo = ANY (p_voltar);
  RETURN (SELECT coalesce(jsonb_object_agg(protocolo, to_char(em, 'YYYY-MM-DD')), '{}'::jsonb) FROM processos_arquivados WHERE owner_id = auth.uid());
END $$;
REVOKE ALL ON FUNCTION public.processos_arquivar(text[], text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.processos_arquivar(text[], text[]) TO authenticated;

-- página do cliente: o arquivado nem vai (os rascunhos comuns viram "pedido sendo preparado")
CREATE OR REPLACE FUNCTION public.get_acompanhamento(p_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result json;
BEGIN
  SELECT json_build_object(
    'nome',   btrim(regexp_replace(c.nome, '\([^)]*\)', '', 'g')),
    'etapa',  c.status,
    'processos', COALESCE((
      SELECT json_agg(json_build_object(
        'protocolo', p.protocolo, 'servico', p.servico, 'descricao', p.descricao, 'status', p.status,
        'data_solicitacao', p.data_solicitacao, 'status_desde', p.status_desde, 'consultado_em', p.consultado_em,
        'origem', p.origem, 'motivo', p.motivo, 'gru', p.gru, 'posicao_fila', p.posicao_fila
      ) ORDER BY (CASE WHEN p.data_solicitacao ~ '^\d{2}/\d{2}/\d{4}$' THEN to_date(p.data_solicitacao, 'DD/MM/YYYY') END)
                 DESC NULLS LAST, p.protocolo DESC)
      FROM public.processos_pf p WHERE p.cliente_id = c.id AND p.arquivado_em IS NULL
    ), '[]'::json)
  ) INTO result FROM public.declaracao_clientes c WHERE c.id = p_id;
  RETURN result;
END; $function$;
NOTIFY pgrst, 'reload schema';
