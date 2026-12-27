-- Clientes Armas: celular sem o 9 ganha o 9 sozinho (2026-12-27, o usuário pediu, igual aos Empréstimos). Fixo (2 a 5) fica como está.
create or replace function public.declaracao_clientes_telefone_nono() returns trigger language plpgsql set search_path to 'public' as $f$
declare d text := regexp_replace(regexp_replace(coalesce(new.telefone, ''), '\D', '', 'g'), '^0+', '');
begin
  if d ~ '^55\d{10}$' then d := substr(d, 3); end if;
  if d ~ '^\d{2}[6-9]\d{7}$' then new.telefone := '(' || left(d, 2) || ') 9' || substr(d, 3, 4) || '-' || right(d, 4); end if;
  return new;
end $f$;
drop trigger if exists declaracao_clientes_telefone_nono on public.declaracao_clientes;
create trigger declaracao_clientes_telefone_nono before insert or update of telefone on public.declaracao_clientes
  for each row execute function public.declaracao_clientes_telefone_nono();

update public.declaracao_clientes set telefone = telefone where length(regexp_replace(coalesce(telefone, ''), '\D', '', 'g')) in (10, 12);
