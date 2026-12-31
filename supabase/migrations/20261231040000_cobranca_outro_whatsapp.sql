-- Cobrança dos empréstimos pelo segundo WhatsApp, o do Mozilla (2026-12-30, o usuário pediu). A mensagem do cliente fica
-- com a situação 'pendente_cobranca', que só o número da cobrança pega. O cliente manda o comprovante por lá: recebe o
-- agradecimento, e o usuário confirma a baixa no sino ou em Empréstimos (só juros = renova; valor todo = quita).
alter table whatsapp_mensagens drop constraint whatsapp_mensagens_status_check;
alter table whatsapp_mensagens add constraint whatsapp_mensagens_status_check
  check (status = any (array['ok','pendente','pendente_cobranca','enviando','enviada','erro']));

alter table emprestimo_cobranca_config
  add column if not exists numero_principal text,
  add column if not exists numero_cobranca text,
  add column if not exists pelo_outro boolean not null default true,
  add column if not exists cobranca_desde timestamptz,
  add column if not exists cobranca_visto_em timestamptz;

create table if not exists emprestimo_comprovantes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  cliente_id uuid not null, nome text not null, telefone text not null, venc date not null, -- sem ligação: o empréstimo quitado é apagado
  wa_id text not null, txid text, valor numeric, pago_em timestamptz,
  tipo text check (tipo in ('juros', 'valor')),
  situacao text not null check (situacao in ('aberto', 'baixa', 'nao', 'ignorado')),
  agradecido boolean not null default false,
  motivo text not null default '', notificacao_id uuid, criada_em timestamptz not null default now(),
  unique (owner_id, wa_id));
alter table emprestimo_comprovantes enable row level security;
revoke all on emprestimo_comprovantes from anon, authenticated;
grant select on emprestimo_comprovantes to authenticated;
create policy "dono ve" on emprestimo_comprovantes for select to authenticated using (owner_id = auth.uid());

-- De quem é o WhatsApp aberto neste navegador: 'principal', 'cobranca' ou 'outro' (outro não envia nem responde nada).
-- O primeiro número diferente que aparecer no Firefox vira o da cobrança.
create or replace function whats_canal(p_eu text, p_onde text) returns text language plpgsql security definer set search_path to 'public' as $f$
declare c emprestimo_cobranca_config; n text := whats_numero(p_eu);
begin
  select * into c from emprestimo_cobranca_config where user_id = auth.uid();
  if not found or c.numero_principal is null then return 'principal'; end if;
  if n is null then return 'nenhum'; end if;
  if n = c.numero_principal then return 'principal'; end if;
  if c.numero_cobranca is null and p_onde = 'Firefox' then
    update emprestimo_cobranca_config set numero_cobranca = n, cobranca_desde = now(), cobranca_visto_em = now() where user_id = c.user_id and numero_cobranca is null;
    insert into notifications (titulo, mensagem, created_by, target_user_id) values ('✅ WhatsApp da cobrança ligado: final ' || right(n, 4),
      'As cobranças dos empréstimos passam a sair por este número. Os avisos do Carlos continuam no número de sempre.', c.user_id, c.user_id);
    return 'cobranca';
  end if;
  if n = c.numero_cobranca then
    if c.cobranca_visto_em is null or c.cobranca_visto_em < now() - interval '50 seconds' then
      update emprestimo_cobranca_config set cobranca_visto_em = now() where user_id = c.user_id;
    end if;
    return 'cobranca';
  end if;
  return 'outro';
end $f$;

create or replace function cobranca_alvos() returns jsonb language sql stable set search_path to 'public' as $f$
  select jsonb_build_object(
    'alvos', coalesce((select jsonb_agg(a) from (select whats_numero(c.telefone) telefone, extract(epoch from min(g.cobranca_desde))::bigint desde
      from clientes c join emprestimo_cobranca_config g on g.user_id = c.user_id and g.cobranca_desde is not null
      where c.user_id = auth.uid() and c.cobrar_whats and c.nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' and whats_numero(c.telefone) is not null group by 1) a), '[]'),
    'vistos', coalesce((select jsonb_agg(wa_id) from emprestimo_comprovantes where owner_id = auth.uid() and criada_em > now() - interval '5 days'), '[]')) $f$;

-- Contas de um empréstimo: as mesmas da tela (botões de juros e de pagamento)
create or replace function emprestimo_opcoes(c clientes) returns jsonb language sql stable set search_path to 'public' as $f$
  select jsonb_build_object('cliente_id', c.id, 'nome', c.nome, 'venc', c.data_pagamento, 'parcela_atual', c.parcela_atual,
    'juros', round(c.valor * c.juros / 100, 2), 'juros_data', c.data_pagamento + dias,
    'valor', round(c.valor * (1 + c.juros / 100) / greatest(c.parcelas, 1), 2),
    'valor_data', case when c.parcelas > 1 and c.parcela_atual > 1 then case when c.periodicidade = 'mensal' then (c.data_pagamento + interval '1 month')::date
      else c.data_pagamento + case c.periodicidade when 'quinzenal' then 15 when 'vinte_dias' then 20 when 'diario' then 1 else 30 end end end)
  from (select case c.periodicidade when 'diario' then c.parcelas when 'quinzenal' then 15 when 'vinte_dias' then 20 else 30 end dias) d $f$;

create or replace function cobranca_comprovante(p_telefone text, p_wa_id text, p jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare dono uuid := auth.uid(); num text := whats_numero(p_telefone); v numeric := round((p->>'valor')::numeric, 2); tx text := nullif(p->>'txid', '');
  em timestamptz; c clientes; o jsonb; tp text; motivo text := ''; limpo text; receb text[]; quem text; novo uuid; aviso uuid; conv uuid; agradece boolean; sit text := 'aberto';
begin
  if dono is null or coalesce(p_wa_id, '') = '' or num is null then return jsonb_build_object('ok', false); end if;
  perform 1 from emprestimo_cobranca_config where user_id = dono and numero_cobranca is not null for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if exists (select 1 from emprestimo_comprovantes where owner_id = dono and wa_id = p_wa_id) then return jsonb_build_object('ok', true, 'situacao', 'ja visto'); end if;
  -- dois empréstimos no mesmo número: o que bate com o valor; empate, o que vence primeiro
  select x.* into c from clientes x cross join lateral emprestimo_opcoes(x) op
    where x.user_id = dono and x.cobrar_whats and x.nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' and whats_numero(x.telefone) = num
    order by (v is not null and v in ((op->>'juros')::numeric, (op->>'valor')::numeric)) desc, x.data_pagamento, x.id limit 1;
  if c.id is null then return jsonb_build_object('ok', true, 'situacao', 'sem cliente'); end if;
  o := emprestimo_opcoes(c);
  tp := case when v = (o->>'valor')::numeric then 'valor' when v > 0 and v = (o->>'juros')::numeric then 'juros' end;
  if tx ~ '^E\d{8}20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-3])[0-5]\d' then
    begin em := to_timestamp(substr(tx, 10, 12) || '+00', 'YYYYMMDDHH24MITZH'); exception when others then em := null; end;
  end if;
  limpo := upper(regexp_replace(coalesce(p->>'texto', ''), '\s+', ' ', 'g'));
  select array_agg(distinct upper(recebedor)) into receb from listas_diarias where owner_id = dono and recebedor <> '';
  if coalesce(p->>'erro', '') = '' and coalesce((p->>'leuTudo')::boolean, false) and not coalesce((p->>'pix')::boolean, false) and not tem_sinal_de_pix(p->>'texto') then
    sit := 'ignorado'; motivo := 'foto sem nada de Pix';
  else
    motivo := case
      when coalesce(p->>'erro', '') <> '' then 'não consegui abrir o arquivo'
      when not coalesce((p->>'pix')::boolean, false) or v is null then 'não consegui ler como comprovante de Pix'
      when coalesce((p->>'agendado')::boolean, false) then 'é um Pix agendado, ainda não caiu'
      when tx is not null and (exists (select 1 from emprestimo_comprovantes e where e.owner_id = dono and e.situacao in ('aberto', 'baixa') and (e.txid = tx or (left(e.txid, 21) = left(tx, 21) and e.valor = v)))
        or exists (select 1 from comprovantes_pix e where e.owner_id = dono and e.situacao = 'baixa' and e.txid = tx)) then 'esse comprovante já foi usado'
      when em is null then 'não achei o número da transação'
      when em < now() - interval '5 days' then 'o Pix é antigo, de ' || to_char(em at time zone 'America/Manaus', 'DD/MM/YYYY')
      when em > now() + interval '1 hour' then 'a data do Pix está no futuro'
      when not exists (select 1 from unnest(receb) r where position(r in limpo) > 0) then 'não achei seu nome como quem recebeu'
      else '' end;
    if motivo = 'esse comprovante já foi usado' then sit := 'ignorado'; end if;
  end if;
  agradece := sit = 'aberto' and motivo = '';
  if tp is null and agradece then motivo := 'o valor não é igual aos juros nem ao total'; end if;
  insert into emprestimo_comprovantes (owner_id, cliente_id, nome, telefone, venc, wa_id, txid, valor, pago_em, tipo, situacao, agradecido, motivo)
    values (dono, c.id, c.nome, num, c.data_pagamento, p_wa_id, tx, v, em, tp, sit, agradece, motivo) returning id into novo;
  quem := initcap(btrim(regexp_replace(c.nome, '\s+(-|ind\M).*$', '', 'i')));
  if motivo = 'foto sem nada de Pix' then return jsonb_build_object('ok', true, 'situacao', sit); end if;
  if agradece then
    select id into conv from whatsapp_conversas where owner_id = dono and chat_id = num || '@c.us' limit 1;
    if conv is null then insert into whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, num || '@c.us', num, quem) returning id into conv; end if;
    insert into whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo',
      'Olá, ' || quem || E'! Tudo bem?\n\nRecebemos o seu comprovante no valor de ' || reais_br(v) || E'. ✅\n\nAgradecemos pelo pagamento! 😊', 'pendente_cobranca');
  end if;
  insert into notifications (titulo, mensagem, created_by, target_user_id) values (
    case when sit = 'ignorado' then '🧾 Comprovante repetido: ' when agradece then '💰 Confirmar pagamento: ' else '🧾 Conferir comprovante: ' end || quem || coalesce(', ' || reais_br(v), ''),
    case when sit = 'ignorado' then 'Mandou de novo um Pix que já tinha chegado. Nada foi enviado.'
      when agradece and tp is not null then case tp when 'juros' then 'É o valor só dos juros.' when 'valor' then case when o->>'valor_data' is null then 'É o valor todo.' else 'É o valor da parcela.' end end || ' Já agradeci ao cliente. Veja se o dinheiro caiu e confirme:'
      when agradece then 'O valor não é igual aos juros nem ao total. Já agradeci ao cliente. Escolha a baixa:'
      else upper(left(motivo, 1)) || substr(motivo, 2) || '. Não respondi ao cliente. Veja a conversa no WhatsApp da cobrança.' end, dono, dono) returning id into aviso;
  update emprestimo_comprovantes set notificacao_id = aviso where id = novo;
  return jsonb_build_object('ok', true, 'situacao', sit, 'tipo', tp, 'motivo', motivo, 'agradeceu', agradece);
end $f$;

-- Comprovantes esperando o usuário, com as baixas possíveis de cada empréstimo daquele número
create or replace function cobranca_abertos() returns jsonb language sql stable set search_path to 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'notificacao_id', e.notificacao_id, 'cliente_id', e.cliente_id, 'nome', e.nome, 'valor', e.valor, 'tipo', e.tipo, 'motivo', e.motivo,
      'agradecido', e.agradecido, 'criada_em', e.criada_em, 'mudou', not exists (select 1 from clientes c where c.id = e.cliente_id and c.data_pagamento = e.venc),
      'opcoes', coalesce((select jsonb_agg(emprestimo_opcoes(c) order by c.id = e.cliente_id desc, c.data_pagamento) from clientes c
        where c.user_id = e.owner_id and c.nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' and (c.id = e.cliente_id or whats_numero(c.telefone) = e.telefone)), '[]')) order by e.criada_em desc), '[]')
  from emprestimo_comprovantes e where e.owner_id = auth.uid() and e.situacao = 'aberto' $f$;

-- O usuário confirmou. 'juros' = renova; 'valor' = próxima parcela ou quita; 'nao' = não é pagamento / já resolvi na mão.
-- p_venc e p_parcela: como estava na tela; se mudou no meio, não faz nada (não dá baixa duas vezes)
create or replace function cobranca_baixa(p_id uuid, p_cliente uuid, p_acao text, p_venc date, p_parcela int) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare e emprestimo_comprovantes; c clientes; o jsonb; v numeric; antes numeric; prox date; txt text;
begin
  select * into e from emprestimo_comprovantes where id = p_id and owner_id = auth.uid() and situacao = 'aberto' for update;
  if not found then return jsonb_build_object('ok', false, 'erro', 'Esse comprovante já foi resolvido.'); end if;
  if p_acao = 'nao' then update emprestimo_comprovantes set situacao = 'nao' where id = p_id; return jsonb_build_object('ok', true); end if;
  if p_acao is null or p_acao not in ('juros', 'valor') then return jsonb_build_object('ok', false, 'erro', 'Escolha a baixa.'); end if;
  select * into c from clientes where id = p_cliente and user_id = auth.uid() and (id = e.cliente_id or whats_numero(telefone) = e.telefone) for update;
  if not found or c.data_pagamento is distinct from p_venc or c.parcela_atual is distinct from p_parcela then
    return jsonb_build_object('ok', false, 'erro', 'Esse empréstimo mudou agora há pouco. Confira antes de dar baixa.');
  end if;
  o := emprestimo_opcoes(c); v := (o->>p_acao)::numeric; prox := (o->>(p_acao || '_data'))::date;
  if p_acao = 'juros' then
    update clientes set data_pagamento = prox where id = c.id;
    txt := 'Juros recebidos de ' || c.nome;
  elsif prox is not null then
    update clientes set data_pagamento = prox, parcela_atual = c.parcela_atual - 1 where id = c.id;
    txt := 'Parcela ' || (c.parcelas - c.parcela_atual + 1) || '/' || c.parcelas || ' recebida de ' || c.nome;
  else
    insert into clientes_historico (cliente_id, user_id, nome, valor, juros, telefone, data_emprestimo, data_pagamento, tipo)
      values (c.id, c.user_id, c.nome, c.valor, c.juros, c.telefone, c.data_emprestimo, c.data_pagamento, 'pago');
    delete from clientes where id = c.id;
    txt := 'Pagamento final recebido de ' || c.nome || ' (' || c.parcelas || '/' || c.parcelas || ')';
  end if;
  insert into wallets (user_id, saldo) select c.user_id, 0 where not exists (select 1 from wallets where user_id = c.user_id);
  select greatest(coalesce(saldo, 0), 0) into antes from wallets where user_id = c.user_id for update;
  update wallets set saldo = antes + v where user_id = c.user_id;
  insert into wallet_transactions (user_id, tipo, valor, saldo_anterior, saldo_posterior, descricao) values (c.user_id, 'pagamento', v, antes, antes + v, txt);
  update emprestimo_comprovantes set situacao = 'baixa', cliente_id = c.id, tipo = p_acao where id = p_id;
  return jsonb_build_object('ok', true, 'proximo', prox, 'recebido', v);
end $f$;

revoke all on function whats_canal(text, text), cobranca_alvos(), emprestimo_opcoes(clientes), cobranca_comprovante(text, text, jsonb), cobranca_abertos(), cobranca_baixa(uuid, uuid, text, date, int) from public, anon;
grant execute on function whats_canal(text, text), cobranca_alvos(), emprestimo_opcoes(clientes), cobranca_comprovante(text, text, jsonb), cobranca_abertos(), cobranca_baixa(uuid, uuid, text, date, int) to authenticated;

CREATE OR REPLACE FUNCTION public.emprestimo_cobrancas_do_dia(p_dono uuid, p_dia date)
 RETURNS TABLE(chave text, para text, numero text, texto text, hora integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with cfg as (select * from emprestimo_cobranca_config where user_id = p_dono),
  c as (select id, nome, telefone, data_pagamento venc, parcelas, parcela_atual, periodicidade, valor, coalesce(juros, 0) juros, cobrar_whats,
      initcap(btrim(regexp_replace(nome, '\s+(-|ind\M).*$', '', 'i'))) quem,
      valor * coalesce(juros, 0) / 100 acresc, valor * (1 + coalesce(juros, 0) / 100) total,
      valor * (1 + coalesce(juros, 0) / 100) / greatest(coalesce(parcelas, 1), 1) parcela
    from clientes where user_id = p_dono)
  select case when p_dia > venc then 'atraso:' || id else 'cliente:' || id || ':' || venc end, quem, whats_numero(telefone),
    'Olá, ' || quem || E'! Tudo bem?\n\n' ||
    case when periodicidade = 'diario' and parcelas > 1 then
      'Passando para lembrar do pagamento diário de ' || reais_br(parcela) || ' (dia ' || (parcelas - parcela_atual + 1) || ' de ' || parcelas || '), com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', que ainda está em aberto.\n\n'
    else
      'Passando para lembrar que o pagamento no valor de ' || reais_br(parcela) || ', com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', ainda está em aberto.\n\n' ||
      case when acresc > 0 and coalesce(parcelas, 1) <= 1 then 'Caso prefira pagar somente o acréscimo, o valor é de ' || reais_br(acresc) || E'.\n\n' else '' end
    end ||
    E'Se já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', 9
  from c where cobrar_whats and nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' and p_dia >= venc - case when periodicidade = 'diario' then 0 else 3 end
    -- mandou comprovante e já foi agradecido: não cobra enquanto você não confirma a baixa
    and not exists (select 1 from emprestimo_comprovantes e where e.cliente_id = c.id and e.venc = c.venc and e.situacao = 'aberto' and e.agradecido)
  union all
  -- diárias do Carlos: do próximo dia a pagar até o último dia do contrato, mais o valor fixo dos já inclusos
  select 'carlos:' || h, 'Carlos', max(whats_numero(telefone_carlos)),
    E'Olá, Carlos! Tudo bem?\n\nPassando para lembrar que o pagamento ' || case when count(*) > 1 then 'das diárias' else 'da diária' end || ', com vencimento em ' || to_char(p_dia, 'DD/MM/YYYY') || E', ainda está em aberto:\n\n' ||
    string_agg('• ' || item || ': ' || reais_br(v), E'\n' order by ordem, item) ||
    case when count(*) > 1 then E'\n\n*Total: ' || reais_br(sum(round(v, 2))) || '*' else '' end ||
    E'\n\nSe já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', h
  from (
    select 1 ordem, regexp_replace(quem, '\s*di[aá]ria\s*$', '', 'i') item, parcela v from c
      where cobrar_whats and nome ~* '^\s*(natana?e?l|erlon)\M.*carlos' and p_dia between venc and venc + greatest(coalesce(parcela_atual, 1), 1) - 1 and not exists (select 1 from listas_diarias ld where ld.cliente_id = c.id and ld.modo = 'ligado' and p_dia = any (ld.pagos))
    union all select 2, 'Clientes já inclusos', valor_diaria from cfg where ligado and valor_diaria > 0
      and not exists (select 1 from listas_diarias g where g.owner_id = p_dono and g.grupo is not null and g.modo = 'ligado' and g.primeiro <= p_dia)
    union all select 2, g.grupo, g.valor from listas_diarias g where g.owner_id = p_dono and g.grupo is not null and g.modo = 'ligado'
      and p_dia in (select lista_diaria_dias(g.primeiro, g.total, g.pula_domingo)) and not p_dia = any (g.pagos)) i
  left join cfg on true cross join (values (15), (21)) x(h) group by h
$function$;

CREATE OR REPLACE FUNCTION public.disparar_cobranca_emprestimos()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare dono constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; hoje date := (now() at time zone 'America/Manaus')::date; h int := extract(hour from now() at time zone 'America/Manaus'); r record; conv uuid; n int := 0; cfg emprestimo_cobranca_config; sit text;
begin
  select * into cfg from emprestimo_cobranca_config where user_id = dono;
  for r in select * from emprestimo_cobrancas_do_dia(dono, hoje) x where x.numero is not null and x.numero not like '%93161828'
      and case when x.hora = 9 then h between 9 and 18 else x.hora = case when h >= 21 then 21 when h >= 15 then 15 end end loop
    begin
      -- cobrança dos clientes: pelo WhatsApp do Mozilla (só ele pega 'pendente_cobranca'); avisos do Carlos: número de sempre
      sit := case when cfg.pelo_outro and cfg.numero_cobranca is not null and r.chave not like 'carlos:%' then 'pendente_cobranca' else 'pendente' end;
      if r.numero = cfg.numero_cobranca then continue; end if;
      -- cliente: um aviso só por vencimento (a chave tem a data); marcado em cima da hora, sai no dia em que marcou
      if r.chave like 'cliente:%' and exists (select 1 from emprestimo_cobrancas where chave = r.chave) then continue; end if;
      insert into emprestimo_cobrancas (chave, dia) values (r.chave, hoje) on conflict do nothing;
      if not found then continue; end if;
      select id into conv from whatsapp_conversas where owner_id = dono and chat_id = r.numero || '@c.us' limit 1;
      if conv is null then
        insert into whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, r.numero || '@c.us', r.numero, r.para) returning id into conv;
      end if;
      -- computador desligado desde as 15h: o aviso das 15h ainda está na fila, então o das 21h não entra (iria repetido)
      if exists (select 1 from whatsapp_mensagens where conversa_id = conv and texto = r.texto and status in ('pendente', 'pendente_cobranca', 'enviando')) then continue; end if;
      insert into whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo', r.texto, sit);
      n := n + 1;
    exception when others then raise warning 'cobrança de empréstimo %: %', r.chave, sqlerrm; -- uma que falhe não segura as outras; tenta de novo em 10 min
    end;
  end loop;
  if exists (select 1 from whatsapp_mensagens where owner_id = dono and status = 'pendente_cobranca' and criada_em < now() - interval '2 hours')
     and not exists (select 1 from notifications where target_user_id = dono and titulo = '⚠️ Cobrança parada no WhatsApp do Mozilla' and created_at > now() - interval '20 hours') then
    insert into notifications (titulo, mensagem, created_by, target_user_id) values ('⚠️ Cobrança parada no WhatsApp do Mozilla',
      'Tem cobrança esperando há mais de 2 horas. Abra o Mozilla com o WhatsApp conectado e este site aberto: ela sai sozinha.', dono, dono);
  end if;
  return n;
end $function$;
