-- Cobrança automática dos empréstimos pelo WhatsApp (2026-12-27, pedido do usuário). Só sai para quem ele MARCAR no botão do
-- cliente (clientes.cobrar_whats):
--  * cliente: às 9h (Manaus) do dia do vencimento, uma vez, o mesmo texto que ele copiava;
--  * NATANAL e ERLON: a diária vai para o Carlos, todo dia; mais um aviso ao Carlos com o valor fixo dos já inclusos na diária.
-- Só a conta da Passarinho, porque sai pelo WhatsApp dela.
alter table public.clientes add column if not exists cobrar_whats boolean not null default false;

create table if not exists public.emprestimo_cobranca_config (
  user_id uuid primary key references auth.users(id) on delete cascade,
  ligado boolean not null default false,
  telefone_carlos text not null default '',
  valor_diaria numeric not null default 0,
  updated_at timestamptz not null default now());
alter table public.emprestimo_cobranca_config enable row level security;
drop policy if exists "dono" on public.emprestimo_cobranca_config;
create policy "dono" on public.emprestimo_cobranca_config for all to authenticated
  using (user_id = auth.uid() and user_id = '20021508-9edb-4f51-868d-75ebb2ae0215')
  with check (user_id = auth.uid() and user_id = '20021508-9edb-4f51-868d-75ebb2ae0215');
revoke all on public.emprestimo_cobranca_config from anon;
grant select, insert, update on public.emprestimo_cobranca_config to authenticated;

-- o que já saiu: a mesma cobrança nunca sai duas vezes no mesmo dia
create table if not exists public.emprestimo_cobrancas (
  chave text not null, dia date not null, criada_em timestamptz not null default now(), primary key (chave, dia));
alter table public.emprestimo_cobrancas enable row level security;
revoke all on public.emprestimo_cobrancas from anon, authenticated;

create or replace function public.reais_br(v numeric) returns text language sql immutable set search_path to 'public' as $f$
  select 'R$ ' || translate(to_char(round(v, 2), 'FM999,999,990.00'), ',.', '.,') $f$;
create or replace function public.whats_numero(p text) returns text language sql immutable set search_path to 'public' as $f$
  select case when n ~ '^\d{10,11}$' then '55' || n when n ~ '^55\d{10,11}$' then n end
  from (select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^0+', '') n) x $f$;

create or replace function public.emprestimo_cobrancas_do_dia(p_dono uuid, p_dia date)
returns table (chave text, para text, numero text, texto text) language sql stable security definer set search_path to 'public' as $f$
  with cfg as (select * from emprestimo_cobranca_config where user_id = p_dono),
  c as (select id, nome, telefone, data_pagamento venc, parcelas, parcela_atual, periodicidade, valor, coalesce(juros, 0) juros, cobrar_whats,
      initcap(btrim(split_part(nome, ' - ', 1))) quem,
      valor * coalesce(juros, 0) / 100 acresc, valor * (1 + coalesce(juros, 0) / 100) total,
      valor * (1 + coalesce(juros, 0) / 100) / greatest(coalesce(parcelas, 1), 1) parcela
    from clientes where user_id = p_dono)
  select 'cliente:' || id, quem, whats_numero(telefone),
    'Olá, ' || quem || E'! Tudo bem?\n\n' ||
    case when periodicidade = 'diario' and parcelas > 1 then
      'Passando para lembrar do pagamento diário de ' || reais_br(parcela) || ' (dia ' || (parcelas - parcela_atual + 1) || ' de ' || parcelas || '), com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', que ainda está em aberto.\n\n'
    else
      'Passando para lembrar que o pagamento no valor de ' || reais_br(parcela) || ', com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', ainda está em aberto.\n\n' ||
      case when acresc > 0 and coalesce(parcelas, 1) <= 1 then 'Caso prefira pagar somente o acréscimo, o valor é de ' || reais_br(acresc) || E'.\n\n' else '' end
    end ||
    E'Se já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊'
  from c where cobrar_whats and nome !~* '^\s*(natanal|erlon)\M.*carlos' and venc = p_dia
  union all
  -- diárias do Carlos: do próximo dia a pagar até o último dia do contrato
  select 'carlos:' || c.id, 'Carlos', whats_numero(cfg.telefone_carlos),
    'Olá, Carlos! Passando para lembrar da diária do *' || regexp_replace(quem, '\s*di[aá]ria\s*$', '', 'i') || '* de hoje, ' || to_char(p_dia, 'DD/MM') || ': *' || reais_br(parcela) || '*.'
  from c left join cfg on true where cobrar_whats and nome ~* '^\s*(natanal|erlon)\M.*carlos' and p_dia between venc and venc + greatest(coalesce(parcela_atual, 1), 1) - 1
  union all
  select 'carlos:diaria', 'Carlos', whats_numero(telefone_carlos),
    'Olá, Carlos! Passando para lembrar da diária de hoje, ' || to_char(p_dia, 'DD/MM') || ', dos clientes já inclusos: *' || reais_br(valor_diaria) || '*.'
  from cfg where ligado and valor_diaria > 0
$f$;
revoke all on function public.emprestimo_cobrancas_do_dia(uuid, date) from public, anon, authenticated;

-- o que vai sair nos próximos 7 dias, para ele ver na tela
create or replace function public.emprestimo_cobrancas_previa()
returns table (dia date, para text, tem_numero boolean, ja_saiu boolean, texto text) language sql stable security definer set search_path to 'public' as $f$
  select d.dia, x.para, x.numero is not null, exists (select 1 from emprestimo_cobrancas e where e.chave = x.chave and e.dia = d.dia), x.texto
  from (select (now() at time zone 'America/Manaus')::date + n dia from generate_series(0, 6) n) d,
    lateral emprestimo_cobrancas_do_dia(auth.uid(), d.dia) x
  where auth.uid() = '20021508-9edb-4f51-868d-75ebb2ae0215' order by 1, 2, x.chave
$f$;
revoke all on function public.emprestimo_cobrancas_previa() from public, anon;
grant execute on function public.emprestimo_cobrancas_previa() to authenticated;

create or replace function public.disparar_cobranca_emprestimos() returns int
language plpgsql security definer set search_path to 'public' as $f$
declare dono constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; hoje date := (now() at time zone 'America/Manaus')::date; r record; conv uuid; n int := 0;
begin
  for r in select * from emprestimo_cobrancas_do_dia(dono, hoje) x where x.numero is not null and x.numero not like '%93161828' loop
    begin
      insert into emprestimo_cobrancas (chave, dia) values (r.chave, hoje) on conflict do nothing;
      if not found then continue; end if;
      select id into conv from whatsapp_conversas where owner_id = dono and chat_id = r.numero || '@c.us' limit 1;
      if conv is null then
        insert into whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, r.numero || '@c.us', r.numero, r.para) returning id into conv;
      end if;
      insert into whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo', r.texto, 'pendente');
      n := n + 1;
    exception when others then raise warning 'cobrança de empréstimo %: %', r.chave, sqlerrm; -- uma que falhe não segura as outras; tenta de novo em 10 min
    end;
  end loop;
  return n;
end $f$;
revoke all on function public.disparar_cobranca_emprestimos() from public, anon, authenticated;

insert into public.emprestimo_cobranca_config (user_id, ligado, valor_diaria) values ('20021508-9edb-4f51-868d-75ebb2ae0215', true, 164.88) on conflict do nothing;
-- os dois que ele pediu; sem o telefone do Carlos preenchido nada sai
update public.clientes set cobrar_whats = true where user_id = '20021508-9edb-4f51-868d-75ebb2ae0215' and nome ~* '^\s*(natanal|erlon)\M.*carlos';
-- das 9h às 18h50 de Manaus (13h a 22h UTC), a cada 10 min: telefone cadastrado durante o dia ainda sai no mesmo dia
select cron.schedule('cobranca-emprestimos', '*/10 13-22 * * *', 'select public.disparar_cobranca_emprestimos()');
