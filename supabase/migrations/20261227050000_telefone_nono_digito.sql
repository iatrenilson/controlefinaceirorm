-- Empréstimos: celular salvo sem o 9 é corrigido sozinho (2026-12-27, pedido do usuário). Celular antigo = DDD + 8 números
-- começando em 6, 7, 8 ou 9; fixo (2 a 5) fica como está.
create or replace function public.whats_numero(p text) returns text language sql immutable set search_path to 'public' as $f$
  select case when d ~ '^\d{2}[6-9]\d{7}$' then '55' || left(d, 2) || '9' || right(d, 8) when d ~ '^\d{10,11}$' then '55' || d end
  from (select case when n ~ '^55\d{10,11}$' then substr(n, 3) else n end d
    from (select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^0+', '') n) x) y $f$;

create or replace function public.clientes_telefone_nono() returns trigger language plpgsql set search_path to 'public' as $f$
declare d text := regexp_replace(regexp_replace(coalesce(new.telefone, ''), '\D', '', 'g'), '^0+', '');
begin
  if d ~ '^55\d{10}$' then d := substr(d, 3); end if;
  if d ~ '^\d{2}[6-9]\d{7}$' then new.telefone := left(d, 2) || ' 9' || substr(d, 3, 4) || '-' || right(d, 4); end if;
  return new;
end $f$;
drop trigger if exists clientes_telefone_nono on public.clientes;
create trigger clientes_telefone_nono before insert or update of telefone on public.clientes for each row execute function public.clientes_telefone_nono();

update public.clientes set telefone = telefone where user_id = '20021508-9edb-4f51-868d-75ebb2ae0215' and coalesce(telefone, '') <> '';
