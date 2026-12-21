-- Carteira CAC paga por mês (2026-12-20, o usuário: R$ 29,99/mês, "Pode, bloquear já").
-- Sem pagar, a carteira mostra só a consulta do processo; os documentos não saem do banco.
alter table public.carteira_clientes
  add column if not exists paga_ate timestamptz,
  add column if not exists pagamentos text[] not null default '{}';

-- libera dias (Pix aprovado no Mercado Pago). O mesmo pagamento nunca conta duas vezes.
create or replace function public.liberar_carteira(p_id uuid, p_pagamento text, p_dias int default 30)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare novo timestamptz;
begin
  update public.carteira_clientes
     set paga_ate = greatest(coalesce(paga_ate, now()), now()) + make_interval(days => p_dias),
         pagamentos = array_append(pagamentos, p_pagamento)
   where id = p_id and not (p_pagamento = any(pagamentos))
  returning paga_ate into novo;
  if novo is null then select paga_ate into novo from public.carteira_clientes where id = p_id; end if;
  return novo;
end $$;
revoke all on function public.liberar_carteira(uuid, text, int) from public, anon, authenticated;

create or replace function public.get_carteira_v2(p_id uuid)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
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
    'pago', COALESCE(c.paga_ate > now(), false),
    'paga_ate', c.paga_ate,
    'deferidos', COALESCE((
      SELECT json_agg(json_build_object('id', p.id, 'servico', p.servico, 'quando', p.status_mudou_em) ORDER BY p.status_mudou_em DESC)
      FROM public.processos_pf p
      WHERE acomp IS NOT NULL AND p.cliente_id = acomp AND p.status ILIKE 'deferid%'
        AND p.status_mudou_em > now() - interval '2 days' AND COALESCE(p.descricao, '') NOT ILIKE '%rascunho%'
    ), '[]'::json),
    -- documentos só para carteira paga
    'docs', CASE WHEN COALESCE(c.paga_ate > now(), false) THEN COALESCE((
      SELECT json_agg(json_build_object(
        'id',d.id,'tipo',d.tipo,'arquivo_path',d.arquivo_path,'arquivo_nome',d.arquivo_nome,
        'data_expedicao',d.data_expedicao,'data_validade',d.data_validade,
        'numero_serie',d.numero_serie,'nome_arma',d.nome_arma,'sort_order',d.sort_order
      ) ORDER BY d.sort_order NULLS LAST, d.tipo)
      FROM public.carteira_docs d WHERE d.carteira_cliente_id = c.id
    ),'[]'::json) ELSE '[]'::json END
  ) INTO result FROM public.carteira_clientes c WHERE c.id = p_id;
  RETURN result;
END; $function$;
