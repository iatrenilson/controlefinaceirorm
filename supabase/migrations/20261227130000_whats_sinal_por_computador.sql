-- Sinal do WhatsApp (app_config "whatsapp_status"), 2026-12-27. Dois erros vistos com o notebook enviando e o PC com a
-- chave Pedidos desligada: (1) o PC gravava por cima e o site dizia que ninguém enviava; (2) a hora vinha do computador, e
-- o relógio do notebook estava 2h10 atrasado: o site e a cobrança achavam o WhatsApp desligado. Agora vale a hora do
-- servidor, e quem não envia não apaga o sinal recente de quem envia.
create or replace function public.whats_sinal_servidor() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.chave <> 'whatsapp_status' then return new; end if;
  if tg_op = 'UPDATE' and new.valor->>'atende' = 'false' and old.valor->>'atende' = 'true' and old.valor->>'conectado' = 'true'
     and new.valor->>'computador' is distinct from old.valor->>'computador' and old.updated_at > now() - interval '150 seconds' then
    return old;
  end if;
  new.updated_at := now();
  new.valor := new.valor || jsonb_build_object('visto_em', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  return new;
end $$;
drop trigger if exists whats_sinal_servidor on public.app_config;
create trigger whats_sinal_servidor before insert or update on public.app_config for each row execute function public.whats_sinal_servidor();
