-- Cliente do link vira consultável (2026-12-26, o usuário): ao informar CPF + senha do gov.br na carteira, o sistema cria
-- um cadastro interno (como em Clientes Armas, com o gov dele), marcado "Pelo link" para você distinguir dos seus clientes.
-- A consulta roda pelo seu computador (extensão), igual aos de assessoria, e os documentos vão para a carteira pelo CPF.
alter table public.declaracao_clientes add column if not exists origem text;

create or replace function public.atualizar_dados_carteira(p_ref text, p_nome text default null, p_telefone text default null, p_cpf text default null, p_senha_gov text default null)
 returns json language plpgsql security definer set search_path to 'public' as $function$
declare c public.carteira_clientes%rowtype; v_nome text; v_tel text; v_doc text; v_outro text; v_existe record; v_mudou boolean := false;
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

  -- CPF: só mexe quando ainda não há um confirmado
  if p_cpf is not null and btrim(p_cpf) <> '' and coalesce(c.cpf, '') = '' then
    v_doc := regexp_replace(p_cpf, '\D', '', 'g');
    if not public.cpf_valido(v_doc) then return json_build_object('ok', false, 'erro', 'cpf'); end if;
    select dc.id, dc.telefone, dc.nome into v_existe from public.declaracao_clientes dc
      where dc.owner_id = c.owner_id and regexp_replace(coalesce(dc.cpf,''),'\D','','g') = v_doc limit 1;
    if v_existe.id is not null then
      -- já existe cadastro com esse CPF: liga sozinho só se o celular bate; senão espera o "É ele mesmo" (trava)
      if public.mesmo_celular(v_existe.telefone, coalesce(v_tel, c.telefone)) then
        update public.carteira_clientes set cpf = substr(v_doc,1,3)||'.'||substr(v_doc,4,3)||'.'||substr(v_doc,7,3)||'-'||substr(v_doc,10,2), cpf_informado = null where id = c.id;
      else
        update public.carteira_clientes set cpf_informado = v_doc where id = c.id;
        insert into public.notifications (titulo, mensagem, created_by, target_user_id)
        values ('🔗 Confirme se é o mesmo cliente: ' || c.nome, 'O cliente ' || c.nome || ' informou na carteira o CPF de ' || v_existe.nome || ', que já é seu cliente. Confirme com ele e aperte "É ele mesmo" em CAC em Dia.', c.owner_id, c.owner_id);
      end if;
    else
      -- ninguém tem esse CPF: confirma (o cadastro interno é criado adiante, se houver senha)
      update public.carteira_clientes set cpf = substr(v_doc,1,3)||'.'||substr(v_doc,4,3)||'.'||substr(v_doc,7,3)||'-'||substr(v_doc,10,2), cpf_informado = null where id = c.id;
    end if;
    v_mudou := true;
  end if;

  if p_senha_gov is not null and btrim(p_senha_gov) <> '' then
    update public.carteira_clientes set senha_gov = p_senha_gov where id = c.id; v_mudou := true;
    if coalesce(c.senha_gov,'') = '' then
      insert into public.notifications (titulo, mensagem, created_by, target_user_id)
      values ('🔑 ' || c.nome || ' informou o acesso gov.br', 'O cliente da carteira informou a senha do gov.br para a consulta. Veja em CAC em Dia.', c.owner_id, c.owner_id);
    end if;
  end if;

  -- cadastro interno "Pelo link" para a consulta: cliente do link, pago, com CPF confirmado e senha informada
  select * into c from public.carteira_clientes where id = c.id;
  v_doc := nullif(regexp_replace(coalesce(c.cpf,''),'\D','','g'), '');
  if coalesce(c.origem,'') = 'link' and coalesce(c.paga_ate > now(), false) and v_doc is not null and coalesce(c.senha_gov,'') <> '' then
    if not exists (select 1 from public.declaracao_clientes dc where dc.owner_id = c.owner_id and regexp_replace(coalesce(dc.cpf,''),'\D','','g') = v_doc) then
      insert into public.declaracao_clientes (nome, cpf, telefone, senha_gov, owner_id, origem)
      values (c.nome, c.cpf, c.telefone, c.senha_gov, c.owner_id, 'link');
      insert into public.notifications (titulo, mensagem, created_by, target_user_id)
      values ('🔎 Cliente do link pronto para consultar: ' || c.nome, 'Ele informou CPF e senha do gov.br. Está em Clientes Armas marcado "Pelo link"; a consulta leva os documentos para a carteira.', c.owner_id, c.owner_id);
    else
      -- cadastro nosso ("Pelo link") sem senha ainda: completa com a senha que ele deu
      update public.declaracao_clientes set senha_gov = c.senha_gov
        where owner_id = c.owner_id and regexp_replace(coalesce(cpf,''),'\D','','g') = v_doc and origem = 'link' and coalesce(senha_gov,'') = '';
    end if;
  end if;

  return json_build_object('ok', true, 'mudou', v_mudou);
end $function$;
revoke all on function public.atualizar_dados_carteira(text, text, text, text, text) from public;
grant execute on function public.atualizar_dados_carteira(text, text, text, text, text) to anon, authenticated;
