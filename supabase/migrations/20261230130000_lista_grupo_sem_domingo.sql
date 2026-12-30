-- Lista de dias pagos de um GRUPO de clientes, sem domingo (2026-12-30, o usuário: os clientes do Carlos com vencimento em 30/01
-- pagam uma diária só de R$ 200, de 01/01 a 30/01/2027, 26 dias). O grupo não é um cliente, para não somar nos empréstimos.
alter table public.listas_diarias add column if not exists grupo text, add column if not exists pula_domingo boolean not null default false;
alter table public.listas_diarias drop constraint if exists listas_diarias_cliente_id_fkey;
alter table public.comprovantes_pix drop constraint if exists comprovantes_pix_cliente_id_fkey;
-- o que as ligações faziam quando um cliente é apagado
create or replace function public.clientes_apaga_lista() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  delete from listas_diarias where cliente_id = old.id;
  update comprovantes_pix set cliente_id = null where cliente_id = old.id;
  return old;
end $f$;
revoke all on function public.clientes_apaga_lista() from public, anon, authenticated;
drop trigger if exists clientes_apaga_lista on public.clientes;
create trigger clientes_apaga_lista after delete on public.clientes for each row execute function public.clientes_apaga_lista();
alter policy listas_diarias_dono on public.listas_diarias with check (owner_id = auth.uid() and (grupo is not null
  or exists (select 1 from clientes c where c.id = listas_diarias.cliente_id and c.user_id = auth.uid())));

create or replace function public.lista_diaria_dias(p_primeiro date, p_total int, p_pula boolean) returns setof date
language sql immutable set search_path to 'public' as $f$
  select d from (select p_primeiro + i d from generate_series(0, p_total * 2 + 7) i) t where not p_pula or extract(isodow from d) <> 7 order by d limit p_total $f$;
create or replace function public.lista_diaria_nome(p uuid) returns text language sql stable set search_path to 'public' as $f$
  select coalesce((select initcap(btrim(regexp_replace(nome, '\s+(-|ind\M|di[aá]ria\M).*$', '', 'i'))) from clientes where id = p),
    (select grupo from listas_diarias where cliente_id = p)) $f$;
create or replace function public.lista_diaria_texto(l listas_diarias) returns text language sql stable set search_path to 'public' as $f$
  select l.total || 'x' || replace(reais_br(l.valor), 'R$ ', '') || E'💰\n' || string_agg(
    n || '°. ' || to_char(d, 'DD/MM/YYYY') || case when n < 10 then '   ' else ' ' end ||
    case when d = any (l.pagos) then '✅' when d <= l.x_ate and d >= coalesce(l.conta_de, l.primeiro) then '❌' else '⏳' end, E'\n' order by n)
  from (select d, row_number() over (order by d) n from lista_diaria_dias(l.primeiro, l.total, l.pula_domingo) d) z $f$;

create or replace function pg_temp.troca(f regprocedure, velho text, novo text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(f);
begin
  if position(novo in d) > 0 then return; end if;
  if position(velho in d) = 0 then raise exception 'trecho não encontrado em %: %', f, left(velho, 60); end if;
  execute replace(d, velho, novo);
end $f$;
select pg_temp.troca('lista_diaria_mandar(listas_diarias)', $a$num, nome FROM clientes WHERE id = l.cliente_id RETURNING$a$, $a$num, coalesce((SELECT nome FROM clientes WHERE id = l.cliente_id), l.grupo) RETURNING$a$);
select pg_temp.troca('lista_diaria_avisar_repetido(uuid)', $a$(select l.primeiro + i d from generate_series(0, l.total - 1) i) x$a$, $a$lista_diaria_dias(l.primeiro, l.total, l.pula_domingo) d$a$);
select pg_temp.troca('listas_diarias_sem_pagamento(timestamptz)', $a$(SELECT l.primeiro + i d FROM generate_series(0, l.total - 1) i) x$a$, $a$lista_diaria_dias(l.primeiro, l.total, l.pula_domingo) d$a$);
-- no domingo não manda nada do grupo: o ❌ do sábado vai na segunda
select pg_temp.troca('listas_diarias_sem_pagamento(timestamptz)', $a$coalesce(x_ate, '-infinity') < hoje - 1 FOR UPDATE$a$, $a$coalesce(x_ate, '-infinity') < hoje - 1 AND NOT (pula_domingo AND extract(isodow FROM hoje) = 7) FOR UPDATE$a$);
select pg_temp.troca('comprovante_resolver(uuid,boolean)', $a$SELECT l.primeiro + i x FROM generate_series(0, l.total - 1) i WHERE NOT l.primeiro + i = ANY (l.pagos) AND l.primeiro + i >= $a$, $a$SELECT x FROM lista_diaria_dias(l.primeiro, l.total, l.pula_domingo) x WHERE NOT x = ANY (l.pagos) AND x >= $a$);
select pg_temp.troca('comprovante_registrar(text,text,jsonb)', $a$(SELECT alvo.primeiro + i d FROM generate_series(0, alvo.total - 1) i) x$a$, $a$lista_diaria_dias(alvo.primeiro, alvo.total, alvo.pula_domingo) d$a$);
-- com a lista do grupo valendo, o valor antigo deixa de ser "de outra cobrança": vira "conferir", para ele ver
select pg_temp.troca('comprovante_registrar(text,text,jsonb)', $a$WHERE user_id = dono AND ligado AND valor_diaria > 0
$a$, $a$WHERE user_id = dono AND ligado AND valor_diaria > 0
          AND NOT EXISTS (SELECT 1 FROM listas_diarias g WHERE g.owner_id = dono AND g.grupo IS NOT NULL AND g.modo = 'ligado' AND g.primeiro <= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
$a$);
select pg_temp.troca('emprestimo_cobrancas_do_dia(uuid,date)', $a$valor_diaria from cfg where ligado and valor_diaria > 0) i$a$, $a$valor_diaria from cfg where ligado and valor_diaria > 0
      and not exists (select 1 from listas_diarias g where g.owner_id = p_dono and g.grupo is not null and g.modo = 'ligado' and g.primeiro <= p_dia)
    union all select 2, g.grupo, g.valor from listas_diarias g where g.owner_id = p_dono and g.grupo is not null and g.modo = 'ligado'
      and p_dia in (select lista_diaria_dias(g.primeiro, g.total, g.pula_domingo)) and not p_dia = any (g.pagos)) i$a$);
