-- Mensagem que a Passarinho pegou para enviar e não confirmou (2026-12-31): as cobranças das 9h ficaram "enviando" para
-- sempre, sem aviso. Agora, passados 15 minutos, ela vira "não enviou" e aparece no sino, e o usuário decide se manda de
-- novo. Nada é reenviado sozinho: pode ter saído sem confirmar, e o cliente receberia repetido.
-- As que já estavam presas antes desta mudança (pego_em vazio) não são mexidas.
alter table public.whatsapp_mensagens
  add column if not exists pego_em timestamptz,         -- quando um computador pegou para enviar
  add column if not exists fila text,                   -- de qual fila saiu (pendente = principal, pendente_cobranca = Mozilla)
  add column if not exists aviso_travada uuid,          -- aviso do sino com os botões
  add column if not exists conferir_desde timestamptz;  -- reenvio: a Passarinho olha antes se o mesmo texto já saiu desde então
create index if not exists whatsapp_mensagens_enviando on public.whatsapp_mensagens (pego_em) where status = 'enviando';

create or replace function public.whats_pegou() returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.pego_em := now(); new.fila := old.status;
  return new;
end $$;
revoke all on function public.whats_pegou() from public, anon, authenticated;
drop trigger if exists whats_pegou on public.whatsapp_mensagens;
create trigger whats_pegou before update of status on public.whatsapp_mensagens
  for each row when (new.status = 'enviando' and old.status in ('pendente', 'pendente_cobranca')) execute function public.whats_pegou();

create or replace function public.whats_travadas() returns integer language plpgsql security definer set search_path to 'public' as $$
declare r record; aviso uuid; n int := 0; final text;
begin
  for r in select m.*, v.nome, v.telefone from whatsapp_mensagens m join whatsapp_conversas v on v.id = m.conversa_id
    where m.status = 'enviando' and m.pego_em < now() - interval '15 minutes' for update of m skip locked loop
    -- outro computador guardou a mesma mensagem saindo: foi enviada, só faltou a confirmação
    if exists (select 1 from whatsapp_mensagens x where x.conversa_id = r.conversa_id and x.id <> r.id and x.de = 'eu' and x.status = 'ok'
        and x.texto = r.texto and x.criada_em >= r.pego_em) then
      update whatsapp_mensagens set status = 'enviada' where id = r.id;
      continue;
    end if;
    select right(case when r.fila = 'pendente_cobranca' then numero_cobranca else numero_principal end, 4) into final
      from emprestimo_cobranca_config where user_id = r.owner_id;
    insert into notifications (titulo, mensagem, created_by, target_user_id) values (
      '⚠️ Mensagem travada: ' || coalesce(nullif(r.nome, ''), 'final ' || right(r.telefone, 4)),
      'Não tive a confirmação de que saiu' || coalesce(' pelo número final ' || final, '') || '. Olhe a conversa (final ' || right(r.telefone, 4)
        || ') antes de mandar de novo.' || E'\n\n' || left(regexp_replace(r.texto, '\s+', ' ', 'g'), 220) || case when length(r.texto) > 220 then '…' else '' end,
      r.owner_id, r.owner_id) returning id into aviso;
    update whatsapp_mensagens set status = 'erro', erro = 'travou na hora de enviar', aviso_travada = aviso where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.whats_travadas() from public, anon, authenticated;

-- botões do sino: 'mandar' devolve para a mesma fila; 'nao' encerra; vazio só conta como está
create or replace function public.whats_travada(p_aviso uuid, p_acao text default '') returns text language plpgsql security definer set search_path to 'public' as $$
declare m whatsapp_mensagens;
begin
  select * into m from whatsapp_mensagens where aviso_travada = p_aviso and owner_id = auth.uid() for update;
  if not found then return 'resolvida'; end if;
  if m.status = 'erro' and p_acao = 'mandar' then
    update whatsapp_mensagens set status = coalesce(fila, 'pendente'), erro = null, criada_em = now(), conferir_desde = coalesce(conferir_desde, pego_em) where id = m.id;
    return 'fila';
  elsif m.status = 'erro' and p_acao = 'nao' then
    update whatsapp_mensagens set aviso_travada = null where id = m.id;
    return 'resolvida';
  end if;
  return case m.status when 'erro' then 'travada' when 'enviada' then 'enviada' else 'fila' end;
end $$;
revoke all on function public.whats_travada(uuid, text) from public, anon;
grant execute on function public.whats_travada(uuid, text) to authenticated;

select cron.schedule('mensagens-travadas', '*/5 * * * *', 'select public.whats_travadas()');
