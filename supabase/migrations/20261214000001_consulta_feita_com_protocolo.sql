-- "Consulta feita" com o protocolo de cada processo (2026-12-14, o usuário viu no CARLOS WILLIAMS: 2 pedidos de aquisição
-- "Aguardando Pagamento" apareciam como 1). Antes as linhas com o mesmo texto (serviço + situação) eram juntadas;
-- agora cada processo tem a sua linha: "Serviço (protocolo): situação". Até 8 linhas.
CREATE OR REPLACE FUNCTION public.pedidos_atualizacao_notificar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE cli record; v_titulo text; v_msg text; resumo text; nid uuid;
BEGIN
  IF NEW.automatico THEN RETURN NULL; END IF; -- consulta do dia: sem notificação por cliente
  SELECT c.nome, c.owner_id INTO cli FROM public.declaracao_clientes c WHERE c.id = NEW.cliente_id;
  IF cli.owner_id IS NULL THEN RETURN NULL; END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.notifications (titulo, mensagem, created_by, target_user_id)
    VALUES ('📲 ' || cli.nome || ' pediu a consulta do processo', '⏳ Na fila, aguardando a consulta no Portal PF.',
            cli.owner_id, cli.owner_id)
    RETURNING id INTO nid;
    UPDATE public.pedidos_atualizacao SET notificacao_id = nid WHERE id = NEW.id;
    RETURN NULL;
  END IF;

  IF NEW.notificacao_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
  IF NEW.status = 'rodando' THEN
    v_titulo := '🔄 Consultando: ' || cli.nome;
    v_msg := 'A Passarinho está consultando o processo no Portal PF.';
  ELSIF NEW.status = 'feito' THEN
    SELECT string_agg(s.txt, ' ‖ ' ORDER BY s.sis)
      INTO resumo
      FROM (
        SELECT g.sis,
               CASE WHEN g.sis = 'sinarm' THEN '🟢 Sinarm CAC: ' ELSE '🔵 Portal PF: ' END
                 || string_agg(g.t, ' · ' ORDER BY g.andamento DESC, g.dt DESC NULLS LAST) AS txt
          FROM (
            SELECT x.sis, x.t, bool_or(x.andamento) AS andamento, max(x.dt) AS dt
              FROM (
                SELECT CASE WHEN p.origem = 'sinarm' THEN 'sinarm' ELSE 'portal' END AS sis,
                       coalesce(nullif(p.servico, ''), 'Processo') || CASE WHEN coalesce(p.protocolo, '') <> '' THEN ' (' || p.protocolo || ')' ELSE '' END || ': ' || p.status AS t,
                       p.status !~* '^(deferid|indeferid|cancelad|arquivad|conclu|finalizad|encerrad|desistid)' AS andamento,
                       CASE WHEN p.data_solicitacao ~ '^\d{2}/\d{2}/\d{4}$' THEN to_date(p.data_solicitacao, 'DD/MM/YYYY') END AS dt
                  FROM public.processos_pf p
                 WHERE p.cliente_id = NEW.cliente_id AND coalesce(p.descricao, '') !~* 'rascunho' AND coalesce(p.status, '') <> ''
              ) x
             GROUP BY x.sis, x.t
             ORDER BY bool_or(x.andamento) DESC, max(x.dt) DESC NULLS LAST
             LIMIT 8
          ) g
         GROUP BY g.sis
      ) s;
    v_titulo := '✅ Consulta feita: ' || cli.nome;
    v_msg := coalesce(resumo, 'Nenhuma solicitação na Polícia Federal.');
  ELSIF NEW.status = 'erro' THEN
    v_titulo := '⚠️ Não deu para consultar: ' || cli.nome;
    v_msg := 'Motivo: ' || coalesce(nullif(NEW.mensagem, ''), 'desconhecido') || '. O cliente pode tentar de novo.';
  ELSE
    RETURN NULL;
  END IF;
  UPDATE public.notifications SET titulo = v_titulo, mensagem = v_msg, created_at = now() WHERE id = NEW.notificacao_id;
  DELETE FROM public.user_notifications WHERE notification_id = NEW.notificacao_id AND user_id = cli.owner_id;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END; $function$
;
REVOKE ALL ON FUNCTION public.pedidos_atualizacao_notificar() FROM public, anon, authenticated;

NOTIFY pgrst, 'reload schema';
