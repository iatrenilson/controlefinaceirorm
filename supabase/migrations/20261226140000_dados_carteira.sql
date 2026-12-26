-- Cliente do link vê e edita os próprios dados na carteira (2026-12-26, o usuário: "ele mesmo ter uma aba de configuração").
-- Pode, se quiser, informar a senha do gov.br para a assessoria consultar por ele (o login do gov é o próprio CPF). Guardada
-- como a dos clientes de assessoria (texto), lida só pela conta dona (RLS); nunca volta para a tela pública.
alter table public.carteira_clientes add column if not exists senha_gov text;

-- get_carteira_v2 passa a devolver telefone, o CPF ainda não confirmado e se já tem senha gov (sem devolver a senha).
create or replace function public.get_carteira_v2(p_id uuid)
 returns json language plpgsql security definer set search_path to 'public' as $function$
DECLARE result JSON; acomp uuid;
BEGIN
  SELECT dc.id INTO acomp FROM public.carteira_clientes c, public.declaracao_clientes dc
  WHERE c.id = p_id
    AND dc.owner_id = c.owner_id
    AND NULLIF(regexp_replace(COALESCE(c.cpf, ''), '\D', '', 'g'), '') IS NOT NULL
    AND regexp_replace(COALESCE(dc.cpf, ''), '\D', '', 'g') = regexp_replace(c.cpf, '\D', '', 'g')
  LIMIT 1;
  SELECT json_build_object(
    'id',   c.id, 'nome', c.nome, 'cpf',  c.cpf, 'telefone', c.telefone, 'cpf_informado', c.cpf_informado,
    'tem_gov', (COALESCE(c.senha_gov, '') <> ''),
    'acompanhamento', acomp,
    'pago', COALESCE(c.paga_ate > now(), false),
    'paga_ate', c.paga_ate,
    'deferidos', COALESCE((
      SELECT json_agg(json_build_object('id', p.id, 'servico', p.servico, 'quando', p.status_mudou_em) ORDER BY p.status_mudou_em DESC)
      FROM public.processos_pf p
      WHERE acomp IS NOT NULL AND p.cliente_id = acomp AND p.status ILIKE 'deferid%'
        AND p.status_mudou_em > now() - interval '2 days' AND COALESCE(p.descricao, '') NOT ILIKE '%rascunho%'
    ), '[]'::json),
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

-- O próprio cliente salva nome, WhatsApp, CPF e (opcional) a senha do gov.br pela carteira. O CPF que ele digita NÃO liga
-- sozinho ao processo: vai para cpf_informado e espera o dono da conta confirmar ("É ele mesmo"). Só liga na hora se o CPF e o
-- celular forem iguais aos do cadastro em Clientes Armas. Um CPF já confirmado não é trocado por aqui.
create or replace function public.atualizar_dados_carteira(p_ref text, p_nome text default null, p_telefone text default null, p_cpf text default null, p_senha_gov text default null)
 returns json language plpgsql security definer set search_path to 'public' as $function$
declare c public.carteira_clientes%rowtype; v_nome text; v_tel text; v_doc text; v_outro text; v_mudou boolean := false;
begin
  select * into c from public.carteira_clientes where codigo = lower(btrim(p_ref)) or id::text = lower(btrim(p_ref)) limit 1;
  if c.id is null then return json_build_object('ok', false, 'erro', 'Carteira não encontrada.'); end if;

  if p_nome is not null and btrim(p_nome) <> '' then
    v_nome := upper(regexp_replace(btrim(p_nome), '\s+', ' ', 'g'));
    if length(v_nome) < 5 or length(v_nome) > 120 or v_nome !~ '\S+\s+\S+' or v_nome ~ '\d' then return json_build_object('ok', false, 'erro', 'nome'); end if;
    update public.carteira_clientes set nome = v_nome where id = c.id; v_mudou := true;
  end if;

  if p_telefone is not null and btrim(p_telefone) <> '' then
    v_tel := regexp_replace(p_telefone, '\D', '', 'g');
    if v_tel ~ '^55\d{11}$' then v_tel := substr(v_tel, 3); end if;
    if v_tel !~ '^\d{2}9\d{8}$' then return json_build_object('ok', false, 'erro', 'telefone'); end if;
    v_tel := '(' || substr(v_tel,1,2) || ') ' || substr(v_tel,3,5) || '-' || substr(v_tel,8,4);
    update public.carteira_clientes set telefone = v_tel where id = c.id; v_mudou := true;
  end if;

  if p_cpf is not null and btrim(p_cpf) <> '' and coalesce(c.cpf, '') = '' then
    v_doc := regexp_replace(p_cpf, '\D', '', 'g');
    if not public.cpf_valido(v_doc) then return json_build_object('ok', false, 'erro', 'cpf'); end if;
    if exists (select 1 from public.declaracao_clientes dc where dc.owner_id = c.owner_id
               and regexp_replace(coalesce(dc.cpf,''),'\D','','g') = v_doc
               and public.mesmo_celular(dc.telefone, coalesce(v_tel, c.telefone))) then
      update public.carteira_clientes set cpf = substr(v_doc,1,3)||'.'||substr(v_doc,4,3)||'.'||substr(v_doc,7,3)||'-'||substr(v_doc,10,2), cpf_informado = null where id = c.id;
    else
      update public.carteira_clientes set cpf_informado = v_doc where id = c.id;
      select dc.nome into v_outro from public.declaracao_clientes dc where dc.owner_id = c.owner_id and regexp_replace(coalesce(dc.cpf,''),'\D','','g') = v_doc limit 1;
      if v_outro is not null then
        insert into public.notifications (titulo, mensagem, created_by, target_user_id)
        values ('🔗 Confirme se é o mesmo cliente: ' || c.nome, 'O cliente ' || c.nome || ' informou na carteira o CPF de ' || v_outro || ', que já é seu cliente. Confirme com ele e aperte "É ele mesmo" em CAC em Dia.', c.owner_id, c.owner_id);
      end if;
    end if;
    v_mudou := true;
  end if;

  -- senha do gov.br (opcional): o cliente escolhe informar; some da tela quando ele limpa. Só o dono da conta lê (RLS)
  if p_senha_gov is not null and btrim(p_senha_gov) <> '' then
    update public.carteira_clientes set senha_gov = p_senha_gov where id = c.id; v_mudou := true;
    if coalesce(c.senha_gov,'') = '' then
      insert into public.notifications (titulo, mensagem, created_by, target_user_id)
      values ('🔑 ' || c.nome || ' informou o acesso gov.br', 'O cliente da carteira informou a senha do gov.br para a consulta. Veja em CAC em Dia.', c.owner_id, c.owner_id);
    end if;
  end if;

  return json_build_object('ok', true, 'mudou', v_mudou);
end $function$;
revoke all on function public.atualizar_dados_carteira(text, text, text, text, text) from public;
grant execute on function public.atualizar_dados_carteira(text, text, text, text, text) to anon, authenticated;
