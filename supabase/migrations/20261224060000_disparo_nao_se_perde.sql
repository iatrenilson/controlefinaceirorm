-- O chamado do robô de avisos não se perde mais (2026-12-24): duas consultas em menos de 2 minutos faziam o segundo
-- chamado ser descartado, e o cliente da segunda ficava sem aviso. Agora ele fica pendente e sai assim que der.
alter table public.disparo_avisos add column if not exists pendente boolean not null default false;

create or replace function public.disparar_avisos(p_forcar boolean default false)
returns void language plpgsql security definer set search_path to 'public' as $$
declare tok text; ultima timestamptz;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if tok is null or tok = '' then return; end if;
  select em into ultima from public.disparo_avisos where id = 1 for update;
  if not p_forcar and ultima is not null and ultima > now() - interval '2 minutes' then
    update public.disparo_avisos set pendente = true where id = 1 and not pendente;
    return;
  end if;
  update public.disparo_avisos set em = now(), pendente = false where id = 1;
  perform net.http_post(
    url := 'https://api.github.com/repos/iatrenilson/controlefinaceirorm/actions/workflows/avisos-acompanhamento.yml/dispatches',
    body := '{"ref":"main"}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28', 'User-Agent', 'passarinho-avisos', 'Content-Type', 'application/json'));
end; $$;

-- a cada minuto: só chama se ficou algum pendente (disparar_avisos espera os 2 minutos)
create or replace function public.disparar_avisos_pendente()
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if exists (select 1 from public.disparo_avisos where id = 1 and pendente) then perform public.disparar_avisos(false); end if;
end $$;
revoke all on function public.disparar_avisos_pendente() from public, anon, authenticated;
select cron.schedule('avisos-pendentes', '* * * * *', 'select public.disparar_avisos_pendente()');
