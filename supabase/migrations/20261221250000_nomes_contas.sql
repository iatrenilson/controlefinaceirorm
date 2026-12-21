-- Nome de cada conta (para o admin ver de quem é cada carteira; 2026-12-21, o usuário: separar as carteiras dos outros
-- usuários "com o nome do usuário identificando quem é"). Só o admin recebe a lista.
create or replace function public.nomes_contas()
returns table (owner_id uuid, nome text) language sql stable security definer set search_path to 'public' as $$
  select p.user_id, coalesce(nullif(btrim(m.nome), ''), nullif(btrim(p.nome), ''), p.email)
  from public.profiles p left join public.marca_conta m on m.owner_id = p.user_id
  where has_role(auth.uid(), 'admin'::app_role)
$$;
revoke all on function public.nomes_contas() from public, anon;
grant execute on function public.nomes_contas() to authenticated;
