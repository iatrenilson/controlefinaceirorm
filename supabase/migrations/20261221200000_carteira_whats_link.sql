-- Link da Carteira CAC pelo WhatsApp (2026-12-21, o usuário: "pode fazer"): para o cliente não perder o endereço da
-- carteira. Duas mensagens, que saem na hora pela Passarinho no WhatsApp Web (fila whatsapp_mensagens):
--   1) ao criar a carteira pelo link aberto: o link para guardar e pagar;
--   2) quando o pagamento cai (Pix da carteira): confirmação, até quando vale e o link.

-- WhatsApp do cliente da carteira: o da carteira ou, se faltar, o do cadastro em Clientes Armas (mesmo CPF)
create or replace function public.whats_da_carteira(p_id uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  with c as (select * from public.carteira_clientes where id = p_id),
  t as (
    select regexp_replace(coalesce(c.telefone, ''), '\D', '', 'g') d from c
    union all
    select regexp_replace(coalesce(dc.telefone, ''), '\D', '', 'g') from c join public.declaracao_clientes dc
      on dc.owner_id = c.owner_id and nullif(regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g'), '') = regexp_replace(coalesce(dc.cpf, ''), '\D', '', 'g')
  )
  select case when length(x) in (10, 11) then '55' || x when x ~ '^55\d{10,11}$' then x end
  from (select regexp_replace(d, '^0+', '') x from t where length(regexp_replace(d, '^0+', '')) between 10 and 13) y
  where case when length(x) in (10, 11) then true else x ~ '^55\d{10,11}$' end
  limit 1
$$;
revoke all on function public.whats_da_carteira(uuid) from public, anon, authenticated;

-- coloca uma mensagem do robô na fila do WhatsApp da conta dona da carteira (sai na hora)
create or replace function public.whats_carteira_enviar(p_id uuid, p_texto text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare num text; dono uuid; nm text; conv uuid;
begin
  num := public.whats_da_carteira(p_id);
  select owner_id, nome into dono, nm from public.carteira_clientes where id = p_id;
  if num is null or dono is null then return; end if;
  select id into conv from public.whatsapp_conversas where owner_id = dono and chat_id = num || '@c.us' limit 1;
  if conv is null then
    insert into public.whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, num || '@c.us', num, nm) returning id into conv;
  end if;
  insert into public.whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo', p_texto, 'pendente');
exception when others then null; -- nunca atrapalha o cadastro nem o pagamento
end $$;
revoke all on function public.whats_carteira_enviar(uuid, text) from public, anon, authenticated;

create or replace function public.primeiro_nome_carteira(p_nome text)
returns text language sql immutable as $$
  select initcap(split_part(btrim(regexp_replace(coalesce(p_nome, ''), '\(.*?\)', '', 'g')), ' ', 1))
$$;

-- 2) pagamento confirmado: manda a confirmação quando o pagamento é novo (o mesmo pagamento nunca conta 2 vezes)
create or replace function public.liberar_carteira_ate(p_id uuid, p_pagamento text, p_ate timestamptz)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare novo timestamptz; c record;
begin
  update public.carteira_clientes
     set paga_ate = greatest(coalesce(paga_ate, p_ate), p_ate),
         pagamentos = array_append(pagamentos, p_pagamento)
   where id = p_id and not (p_pagamento = any(pagamentos))
  returning paga_ate into novo;
  if novo is null then
    select paga_ate into novo from public.carteira_clientes where id = p_id;
    return novo;
  end if;
  select nome, coalesce(codigo, id::text) ref into c from public.carteira_clientes where id = p_id;
  perform public.whats_carteira_enviar(p_id,
    'Olá' || coalesce(nullif(', ' || public.primeiro_nome_carteira(c.nome), ', '), '') || '! ✅' || E'\n\n'
    || '*Pagamento confirmado!* Sua *Carteira CAC* está liberada até *' || to_char(novo at time zone 'America/Manaus', 'DD/MM/YYYY') || '*.' || E'\n\n'
    || '👉 Sua carteira: https://rwinvestimentos.com.br/carteira/' || c.ref || E'\n\n'
    || 'Dica: abra o link e toque em *Instalar o aplicativo* para deixar a carteira na tela do celular. Lá você também pode adicionar seus documentos (CR, CRAF e GT).' || E'\n\n'
    || '_Passarinho Assessoria Bélica_');
  return novo;
end $$;
revoke all on function public.liberar_carteira_ate(uuid, text, timestamptz) from public, anon, authenticated;

-- 1) cadastro pelo link aberto: manda o link da carteira pelo WhatsApp
create or replace function public.criar_carteira_publica(p_nome text, p_telefone text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  dono constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; -- conta da Passarinho Assessoria Bélica
  nome text := upper(regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g'));
  tel text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  ddd int; novo record;
begin
  if tel ~ '^55\d{11}$' then tel := substr(tel, 3); end if;
  if length(nome) < 5 or length(nome) > 120 or nome !~ '\S+\s+\S+' or nome ~ '\d' then
    return json_build_object('ok', false, 'erro', 'nome');
  end if;
  ddd := nullif(substr(tel, 1, 2), '')::int;
  if tel !~ '^\d{2}9\d{8}$' or not (ddd = any (array[11,12,13,14,15,16,17,18,19,21,22,24,27,28,31,32,33,34,35,37,38,
      41,42,43,44,45,46,47,48,49,51,53,54,55,61,62,63,64,65,66,67,68,69,71,73,74,75,77,79,81,82,83,84,85,86,87,88,89,
      91,92,93,94,95,96,97,98,99])) then
    return json_build_object('ok', false, 'erro', 'telefone');
  end if;
  if exists (select 1 from public.carteira_clientes c where c.owner_id = dono
             and right(regexp_replace(coalesce(c.telefone, ''), '\D', '', 'g'), 11) = tel) then
    return json_build_object('ok', false, 'erro', 'existe');
  end if;
  -- trava contra cadastro em massa: no máximo 30 pelo link por hora
  if (select count(*) from public.carteira_clientes where origem = 'link' and created_at > now() - interval '1 hour') >= 30 then
    return json_build_object('ok', false, 'erro', 'limite');
  end if;
  insert into public.carteira_clientes (nome, telefone, owner_id, origem)
  values (nome, '(' || substr(tel, 1, 2) || ') ' || substr(tel, 3, 5) || '-' || substr(tel, 8, 4), dono, 'link')
  returning id, codigo into novo;
  insert into public.notifications (titulo, mensagem, created_by, target_user_id)
  values ('🆕 Nova Carteira CAC pelo link: ' || nome, 'Cadastro pelo link aberto. Telefone: (' || substr(tel, 1, 2) || ') '
          || substr(tel, 3, 5) || '-' || substr(tel, 8, 4) || '. Ela aparece em Carteira Digital.', dono, dono);
  -- 1) link da carteira pelo WhatsApp, para o cliente não perder o endereço
  perform public.whats_carteira_enviar(novo.id,
    'Olá, ' || public.primeiro_nome_carteira(nome) || '! 👋' || E'\n\n'
    || 'Sua *Carteira CAC* foi criada. *Guarde este link*, é por ele que você entra na sua carteira:' || E'\n'
    || '👉 https://rwinvestimentos.com.br/carteira/' || coalesce(novo.codigo, novo.id::text) || E'\n\n'
    || 'Para liberar seus documentos e os avisos de vencimento, pague o Pix pelo próprio link. A carteira libera na hora.' || E'\n\n'
    || 'Qualquer dúvida, é só responder aqui.' || E'\n\n' || '_Passarinho Assessoria Bélica_');
  return json_build_object('ok', true, 'codigo', coalesce(novo.codigo, novo.id::text));
end $$;
revoke all on function public.criar_carteira_publica(text, text) from public;
grant execute on function public.criar_carteira_publica(text, text) to anon, authenticated;
