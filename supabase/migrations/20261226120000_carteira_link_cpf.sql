-- Cliente do link ligado ao processo pelo CPF (2026-12-26, o usuário: "não está enviando direto os documentos para lá").
-- O CPF digitado por qualquer pessoa na página aberta NÃO liga nada sozinho: fica em cpf_informado. Só vale (cpf) quando o
-- celular também é o do cadastro em Clientes Armas, ou quando o dono da conta confirma. Assim ninguém vê o processo de
-- outra pessoa digitando o CPF dela.
alter table public.carteira_clientes add column if not exists cpf_informado text;

-- link antigo de uma carteira que foi juntada com outra: continua abrindo
create table if not exists public.carteira_apelidos (
  ref text primary key,
  carteira_id uuid not null references public.carteira_clientes(id) on delete cascade,
  criado_em timestamptz not null default now()
);
alter table public.carteira_apelidos enable row level security;
revoke all on public.carteira_apelidos from anon, authenticated;

create or replace function public.cpf_valido(p text) returns boolean language plpgsql immutable set search_path to 'public' as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g'); s int; r int; k int;
begin
  if d !~ '^\d{11}$' or d ~ '^(\d)\1{10}$' then return false; end if;
  for k in 9..10 loop
    s := 0;
    for i in 1..k loop s := s + substr(d, i, 1)::int * (k + 2 - i); end loop;
    r := (s * 10) % 11; if r = 10 then r := 0; end if;
    if r <> substr(d, k + 1, 1)::int then return false; end if;
  end loop;
  return true;
end $$;

-- mesmo celular: DDD e os 8 últimos números (o 9 e o 55 podem faltar no cadastro)
create or replace function public.mesmo_celular(a text, b text) returns boolean language sql immutable set search_path to 'public' as $$
  with n as (select regexp_replace(regexp_replace(coalesce(a, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') x,
                    regexp_replace(regexp_replace(coalesce(b, ''), '\D', '', 'g'), '^55(?=\d{10,11}$)', '') y)
  select length(x) in (10, 11) and length(y) in (10, 11) and left(x, 2) = left(y, 2) and right(x, 8) = right(y, 8) from n
$$;

-- cadastro pelo link: agora com CPF. Páginas antigas ainda abertas (sem CPF) continuam funcionando
drop function if exists public.criar_carteira_publica(text, text, uuid);
create or replace function public.criar_carteira_publica(p_nome text, p_telefone text, p_conta uuid default null, p_cpf text default null)
 returns json language plpgsql security definer set search_path to 'public' as $function$
declare
  passarinho constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; -- conta da Passarinho Assessoria Bélica
  dono uuid;
  nome text := upper(regexp_replace(btrim(coalesce(p_nome, '')), '\s+', ' ', 'g'));
  tel text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  doc text := nullif(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), '');
  ddd int; novo record; ja record; outro text;
begin
  -- link do vendedor (/carteira-cac/<conta>): a carteira nasce na conta dele; sem conta válida, na da Passarinho
  dono := coalesce((select p.user_id from public.profiles p where p.user_id = p_conta), passarinho);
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
  if doc is not null and not public.cpf_valido(doc) then return json_build_object('ok', false, 'erro', 'cpf'); end if;

  -- já é cliente (CPF e celular iguais aos do cadastro): não cria outra; o link da carteira que ele já tem vai para o
  -- WhatsApp dele, nunca para a tela (quem digitou pode não ser ele). No máximo uma vez a cada 12 horas
  if doc is not null then
    select c.id, c.nome, coalesce(c.codigo, c.id::text) codigo into ja
      from public.carteira_clientes c join public.declaracao_clientes dc on dc.owner_id = c.owner_id
       and regexp_replace(coalesce(dc.cpf, ''), '\D', '', 'g') = doc
      where c.owner_id = dono and regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g') = doc
        and public.mesmo_celular(dc.telefone, tel) and public.mesmo_celular(public.whats_da_carteira(c.id), tel)
      order by c.paga_ate desc nulls last limit 1;
    if ja.id is not null then
      if not exists (select 1 from public.whatsapp_mensagens m join public.whatsapp_conversas w on w.id = m.conversa_id
                     where w.chat_id = public.whats_da_carteira(ja.id) || '@c.us' and m.texto like '%Este é o link do seu *CAC em Dia*%'
                       and m.criada_em > now() - interval '12 hours') then
        perform public.whats_carteira_enviar(ja.id,
          'Olá, ' || public.primeiro_nome_carteira(ja.nome) || '! 👋' || E'\n\n'
          || 'Você já tem cadastro com a gente. Este é o link do seu *CAC em Dia*:' || E'\n'
          || '👉 https://rwinvestimentos.com.br/carteira/' || ja.codigo || E'\n\n'
          || 'Guarde este link, é por ele que você entra.' || E'\n\n' || '_Passarinho Assessoria Bélica_');
      end if;
      return json_build_object('ok', false, 'erro', 'enviado');
    end if;
  end if;

  if exists (select 1 from public.carteira_clientes c where c.owner_id = dono
             and right(regexp_replace(coalesce(c.telefone, ''), '\D', '', 'g'), 11) = tel) then
    return json_build_object('ok', false, 'erro', 'existe');
  end if;
  -- trava contra cadastro em massa: no máximo 30 pelo link por hora
  if (select count(*) from public.carteira_clientes where origem = 'link' and created_at > now() - interval '1 hour') >= 30 then
    return json_build_object('ok', false, 'erro', 'limite');
  end if;
  insert into public.carteira_clientes (nome, telefone, owner_id, origem, cpf_informado)
  values (nome, '(' || substr(tel, 1, 2) || ') ' || substr(tel, 3, 5) || '-' || substr(tel, 8, 4), dono, 'link', doc)
  returning id, codigo into novo;
  insert into public.notifications (titulo, mensagem, created_by, target_user_id)
  values ('🆕 Novo CAC em Dia pelo link: ' || nome, 'Cadastro pelo link aberto. Telefone: (' || substr(tel, 1, 2) || ') '
          || substr(tel, 3, 5) || '-' || substr(tel, 8, 4) || '. Aparece em CAC em Dia.', dono, dono);
  if dono <> passarinho then
    insert into public.notifications (titulo, mensagem, created_by, target_user_id)
    values ('🆕 Novo CAC em Dia pelo link de um parceiro: ' || nome, 'Cadastro pelo link de uma conta parceira. Veja em CAC em Dia.', passarinho, passarinho);
  end if;
  -- CPF de um cliente da conta, mas com outro celular: quem decide é o dono da conta
  if doc is not null then
    select dc.nome into outro from public.declaracao_clientes dc
      where dc.owner_id = dono and regexp_replace(coalesce(dc.cpf, ''), '\D', '', 'g') = doc limit 1;
    if outro is not null then
      insert into public.notifications (titulo, mensagem, created_by, target_user_id)
      values ('🔗 Confirme se é o mesmo cliente: ' || nome, 'Este cadastro pelo link usou o CPF de ' || outro
              || ', que já é seu cliente, mas com outro celular. Confirme com ele e aperte "É ele mesmo" em CAC em Dia.', dono, dono);
    end if;
  end if;
  -- 1) link da carteira pelo WhatsApp, para o cliente não perder o endereço
  perform public.whats_carteira_enviar(novo.id,
    'Olá, ' || public.primeiro_nome_carteira(nome) || '! 👋' || E'\n\n'
    || 'Seu *CAC em Dia* foi criado. *Guarde este link*, é por ele que você entra:' || E'\n'
    || '👉 https://rwinvestimentos.com.br/carteira/' || coalesce(novo.codigo, novo.id::text) || E'\n\n'
    || 'Para liberar seus documentos e os avisos de vencimento, pague o Pix pelo próprio link. Libera na hora.' || E'\n\n'
    || 'Qualquer dúvida, é só responder aqui.' || E'\n\n' || '_Passarinho Assessoria Bélica_');
  return json_build_object('ok', true, 'codigo', coalesce(novo.codigo, novo.id::text));
end $function$;
revoke all on function public.criar_carteira_publica(text, text, uuid, text) from public;
grant execute on function public.criar_carteira_publica(text, text, uuid, text) to anon, authenticated;

-- "É ele mesmo" / "Juntar": confirma o CPF e junta com a carteira automática do mesmo cliente. A que fica é p_id (a do
-- link, já instalada e paga). A outra só some se nunca foi paga nem tem celular com aviso ligado; o link dela passa a abrir esta
create or replace function public.ligar_carteira(p_id uuid) returns json language plpgsql security definer set search_path to 'public' as $function$
declare c public.carteira_clientes%rowtype; doc text; velha record; n int := 0;
begin
  select * into c from public.carteira_clientes where id = p_id for update;
  if c.id is null or auth.uid() is null or not (c.owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'::public.app_role)) then
    return json_build_object('ok', false, 'erro', 'Carteira não encontrada.');
  end if;
  doc := coalesce(nullif(regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g'), ''), nullif(regexp_replace(coalesce(c.cpf_informado, ''), '\D', '', 'g'), ''));
  if doc is null then return json_build_object('ok', false, 'erro', 'Este cliente ainda não tem CPF.'); end if;
  if exists (select 1 from public.carteira_clientes k where k.owner_id = c.owner_id and k.id <> c.id
             and regexp_replace(coalesce(k.cpf, ''), '\D', '', 'g') = doc
             and (k.paga_ate is not null or exists (select 1 from public.push_inscricoes p where p.carteira_cliente_id = k.id))) then
    return json_build_object('ok', false, 'erro', 'A outra carteira deste cliente já está em uso. Não juntei para não perder nada.');
  end if;
  for velha in select k.id, k.codigo from public.carteira_clientes k where k.owner_id = c.owner_id and k.id <> c.id
               and regexp_replace(coalesce(k.cpf, ''), '\D', '', 'g') = doc loop
    update public.carteira_docs set carteira_cliente_id = c.id where carteira_cliente_id = velha.id;
    update public.carteira_renovacoes set carteira_id = c.id where carteira_id = velha.id;
    update public.carteira_cobrancas set carteira_id = c.id where carteira_id = velha.id;
    update public.carteira_apelidos set carteira_id = c.id where carteira_id = velha.id;
    insert into public.carteira_apelidos (ref, carteira_id)
      select r, c.id from unnest(array[velha.id::text, velha.codigo]) r where r is not null on conflict (ref) do update set carteira_id = excluded.carteira_id;
    delete from public.carteira_clientes where id = velha.id;
    n := n + 1;
  end loop;
  update public.carteira_clientes set cpf = substr(doc, 1, 3) || '.' || substr(doc, 4, 3) || '.' || substr(doc, 7, 3) || '-' || substr(doc, 10, 2),
    cpf_informado = null where id = c.id;
  return json_build_object('ok', true, 'juntadas', n);
end $function$;
revoke all on function public.ligar_carteira(uuid) from public, anon;
grant execute on function public.ligar_carteira(uuid) to authenticated;

-- link da carteira juntada: devolve a que ficou, com "abrir" para a tela trocar o endereço
create or replace function public.get_carteira_ref(p_ref text) returns json language plpgsql security definer set search_path to 'public' as $function$
declare cid uuid; cod text; r text := lower(btrim(p_ref));
begin
  select c.id into cid from public.carteira_clientes c where c.codigo = r or c.id::text = r limit 1;
  if cid is not null then return public.get_carteira_v2(cid); end if;
  select c.id, coalesce(c.codigo, c.id::text) into cid, cod from public.carteira_apelidos a join public.carteira_clientes c on c.id = a.carteira_id where a.ref = r;
  if cid is null then return null; end if;
  return (public.get_carteira_v2(cid)::jsonb || jsonb_build_object('abrir', cod))::json;
end; $function$;

-- cliente novo em Clientes Armas que já tinha entrado pelo link: mesmo CPF e mesmo celular, usa a carteira dele em vez de criar outra
create or replace function public.criar_carteira_do_cliente() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare doc text := regexp_replace(coalesce(new.cpf, ''), '\D', '', 'g'); k record;
begin
  if doc = '' then return new; end if;
  if exists (select 1 from public.carteira_clientes c where regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g') = doc) then return new; end if;
  select c.id, c.nome, public.mesmo_celular(c.telefone, new.telefone) igual into k from public.carteira_clientes c
    where c.owner_id = new.owner_id and c.cpf_informado = doc and coalesce(c.cpf, '') = ''
    order by public.mesmo_celular(c.telefone, new.telefone) desc nulls last, c.paga_ate desc nulls last limit 1;
  if k.igual then
    update public.carteira_clientes set cpf = new.cpf, cpf_informado = null where id = k.id;
    return new;
  end if;
  insert into public.carteira_clientes (nome, cpf, telefone, owner_id) values (new.nome, new.cpf, nullif(new.telefone, ''), new.owner_id);
  if k.id is not null then
    insert into public.notifications (titulo, mensagem, created_by, target_user_id)
    values ('🔗 Confirme se é o mesmo cliente: ' || k.nome, 'O CPF de ' || new.nome || ' é o mesmo que ' || k.nome
            || ' digitou no cadastro pelo link, com outro celular. Confirme com ele e aperte "É ele mesmo" em CAC em Dia.', new.owner_id, new.owner_id);
  end if;
  return new;
end; $function$;
