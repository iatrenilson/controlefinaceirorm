-- gov.br recusou a entrada (senha trocada, conta bloqueada), pediu confirmação ou código de duas etapas: não refaz o pedido sozinho (2026-12-29, o usuário:
-- "nem tenta mais, porque não vai ter como entrar"). O resto é igual a 20261229000000 (espera de 2 minutos).
CREATE OR REPLACE FUNCTION public.pedir_atualizacao(p_ref text, p_so_ver boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE cid uuid; dono uuid; ult public.pedidos_atualizacao%ROWTYPE; erros int; online boolean; espera int := 0;
BEGIN
  SELECT c.id, c.owner_id INTO cid, dono FROM public.declaracao_clientes c
  WHERE c.codigo_acompanhamento = lower(btrim(p_ref)) OR c.id::text = lower(btrim(p_ref)) LIMIT 1;
  IF cid IS NULL THEN RETURN NULL; END IF;

  online := EXISTS (SELECT 1 FROM public.passarinho_computadores pc
                    WHERE pc.owner_id = dono AND pc.atende AND pc.visto_em > now() - interval '90 seconds');

  UPDATE public.pedidos_atualizacao SET status = 'erro', mensagem = 'sem resposta', atualizado_em = now()
  WHERE cliente_id = cid AND ((status = 'rodando' AND atualizado_em < now() - interval '10 minutes')
                           OR (status = 'pendente' AND pedido_em < now() - interval '3 days'));

  SELECT count(*) INTO erros FROM public.pedidos_atualizacao p
  WHERE p.cliente_id = cid AND p.status = 'erro' AND p.pedido_em > now() - interval '24 hours'
    AND p.pedido_em > COALESCE((SELECT max(f.pedido_em) FROM public.pedidos_atualizacao f
                                WHERE f.cliente_id = cid AND f.status = 'feito'), '-infinity');

  SELECT * INTO ult FROM public.pedidos_atualizacao WHERE cliente_id = cid ORDER BY pedido_em DESC LIMIT 1;
  -- Tenta de novo sozinho (2026-12-26, o usuário): última deu erro, ainda não bateu o limite do dia e já passou a folga →
  -- refaz o pedido automaticamente (o escritório pega na próxima volta). Folga de 3 min e até 5 erros por dia por cliente.
  IF ult.id IS NOT NULL AND ult.status = 'erro' AND erros < 5 AND ult.atualizado_em < now() - interval '3 minutes'
     AND COALESCE(ult.mensagem, '') !~* 'captcha|duas etapas|pediu confirma|senha|bloquead' THEN
    INSERT INTO public.pedidos_atualizacao (cliente_id) VALUES (cid) RETURNING * INTO ult;
    RETURN json_build_object('status', 'pendente', 'pedido_em', ult.pedido_em, 'atualizado_em', ult.atualizado_em,
                             'mensagem', '', 'novo', true, 'erros', erros, 'online', online);
  END IF;
  IF ult.id IS NOT NULL AND ult.status = 'feito' THEN
    espera := greatest(0, ceil(120 - extract(epoch FROM now() - COALESCE(ult.atualizado_em, ult.pedido_em))))::int;
  END IF;
  IF p_so_ver OR (ult.id IS NOT NULL AND (ult.status IN ('pendente', 'rodando')
                  OR espera > 0)) THEN
    IF ult.id IS NULL THEN RETURN json_build_object('status', 'nenhum', 'erros', erros, 'online', online); END IF;
    RETURN json_build_object('status', ult.status, 'pedido_em', ult.pedido_em, 'atualizado_em', ult.atualizado_em,
                             'mensagem', ult.mensagem, 'novo', false, 'erros', erros, 'online', online, 'espera', espera);
  END IF;

  INSERT INTO public.pedidos_atualizacao (cliente_id) VALUES (cid) RETURNING * INTO ult;
  RETURN json_build_object('status', 'pendente', 'pedido_em', ult.pedido_em, 'atualizado_em', ult.atualizado_em,
                           'mensagem', '', 'novo', true, 'erros', erros, 'online', online);
END; $function$

;
