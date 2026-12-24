-- CR e CRAF entram na carteira com nome simples (2026-12-24, o usuário pediu), sem o protocolo no fim: a tela do processo
-- passa a achar o documento também pelo id guardado em documento_situacao.
CREATE OR REPLACE FUNCTION public.get_acompanhamento_ref(p_ref text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE cid uuid; result json; cart text; cart_id uuid; paga boolean; docs jsonb;
BEGIN
  SELECT c.id INTO cid FROM public.declaracao_clientes c
  WHERE c.codigo_acompanhamento = lower(btrim(p_ref)) OR c.id::text = lower(btrim(p_ref)) LIMIT 1;
  IF cid IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(NULLIF(k.codigo, ''), k.id::text), k.id, COALESCE(k.paga_ate > now(), false) INTO cart, cart_id, paga
  FROM public.declaracao_clientes d JOIN public.carteira_clientes k
    ON k.owner_id = d.owner_id
   AND NULLIF(regexp_replace(COALESCE(k.cpf, ''), '\D', '', 'g'), '') IS NOT NULL
   AND regexp_replace(COALESCE(k.cpf, ''), '\D', '', 'g') = regexp_replace(COALESCE(d.cpf, ''), '\D', '', 'g')
  WHERE d.id = cid LIMIT 1;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('protocolo', p.protocolo, 'tipo', x.tipo, 'em', x.created_at) ORDER BY x.created_at DESC), '[]'::jsonb)
  INTO docs FROM public.processos_pf p JOIN public.carteira_docs x
    ON x.carteira_cliente_id = cart_id AND (right(x.arquivo_nome, length(p.protocolo) + 7) = ' - ' || p.protocolo || '.pdf'
      OR position(x.id::text IN COALESCE(p.documento_situacao, '')) > 0)
  WHERE p.cliente_id = cid AND p.documento_guardado_em IS NOT NULL;
  SELECT (public.get_acompanhamento(cid)::jsonb || jsonb_build_object('id', cid, 'carteira', cart,
    'carteira_paga', COALESCE(paga, false), 'documentos', docs))::json INTO result;
  RETURN result;
END; $function$;
