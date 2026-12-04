-- "Acompanhar processo" da Carteira Digital: o cliente de Clientes Armas com o mesmo CPF agora tem que ser da MESMA conta
-- dona da carteira (2026-12-04: a carteira de um cliente da JB abria o processo de um cliente do admin com o mesmo CPF,
-- com a logo da Passarinho; com o sistema alugado, um escritório veria o processo de cliente de outro)
CREATE OR REPLACE FUNCTION public.get_carteira_v2(p_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result JSON; acomp uuid;
BEGIN
  SELECT dc.id INTO acomp FROM public.carteira_clientes c, public.declaracao_clientes dc
  WHERE c.id = p_id
    AND dc.owner_id = c.owner_id
    AND NULLIF(regexp_replace(COALESCE(c.cpf, ''), '\D', '', 'g'), '') IS NOT NULL
    AND regexp_replace(COALESCE(dc.cpf, ''), '\D', '', 'g') = regexp_replace(c.cpf, '\D', '', 'g')
  LIMIT 1;
  SELECT json_build_object(
    'id',   c.id, 'nome', c.nome, 'cpf',  c.cpf,
    'acompanhamento', acomp,
    'deferidos', COALESCE((
      SELECT json_agg(json_build_object('id', p.id, 'servico', p.servico, 'quando', p.status_mudou_em) ORDER BY p.status_mudou_em DESC)
      FROM public.processos_pf p
      WHERE acomp IS NOT NULL AND p.cliente_id = acomp AND p.status ILIKE 'deferid%'
        AND p.status_mudou_em > now() - interval '2 days' AND COALESCE(p.descricao, '') NOT ILIKE '%rascunho%'
    ), '[]'::json),
    'docs', COALESCE((
      SELECT json_agg(json_build_object(
        'id',d.id,'tipo',d.tipo,'arquivo_path',d.arquivo_path,'arquivo_nome',d.arquivo_nome,
        'data_expedicao',d.data_expedicao,'data_validade',d.data_validade,
        'numero_serie',d.numero_serie,'nome_arma',d.nome_arma,'sort_order',d.sort_order
      ) ORDER BY d.sort_order NULLS LAST, d.tipo)
      FROM public.carteira_docs d WHERE d.carteira_cliente_id = c.id
    ),'[]'::json)
  ) INTO result FROM public.carteira_clientes c WHERE c.id = p_id;
  RETURN result;
END; $function$;

-- Link antigo de acompanhamento que leva para a carteira do cliente: também só a carteira da mesma conta
CREATE OR REPLACE FUNCTION public.get_acompanhamento_ref(p_ref text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE cid uuid; result json; cart text;
BEGIN
  SELECT c.id INTO cid FROM public.declaracao_clientes c
  WHERE c.codigo_acompanhamento = lower(btrim(p_ref)) OR c.id::text = lower(btrim(p_ref)) LIMIT 1;
  IF cid IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(NULLIF(k.codigo, ''), k.id::text) INTO cart
  FROM public.declaracao_clientes d JOIN public.carteira_clientes k
    ON k.owner_id = d.owner_id
   AND NULLIF(regexp_replace(COALESCE(k.cpf, ''), '\D', '', 'g'), '') IS NOT NULL
   AND regexp_replace(COALESCE(k.cpf, ''), '\D', '', 'g') = regexp_replace(COALESCE(d.cpf, ''), '\D', '', 'g')
  WHERE d.id = cid LIMIT 1;
  SELECT (public.get_acompanhamento(cid)::jsonb || jsonb_build_object('id', cid, 'carteira', cart))::json INTO result;
  RETURN result;
END; $function$;
