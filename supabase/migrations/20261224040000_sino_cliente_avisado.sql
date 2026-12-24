-- O sininho do escritório mostra que o cliente foi avisado (2026-12-24, o usuário: "se a notificação chega para o cliente,
-- tem que aparecer para mim também"). scripts/avisos-acompanhamento.mjs cria a notificação; aqui ela muda de "na fila"
-- para enviado ou não enviado quando o WhatsApp sai de verdade.
alter table public.whatsapp_mensagens add column if not exists notificacao_id uuid;

drop function if exists public.whats_deferido_enviar(uuid, uuid[], text);
create or replace function public.whats_deferido_enviar(p_cliente uuid, p_processos uuid[], p_texto text, p_notificacao uuid default null)
returns text language plpgsql security definer set search_path to 'public' as $$
declare dono constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; cli record; cart uuid; num text; conv uuid; n int;
begin
  select id, nome, cpf, telefone into cli from public.declaracao_clientes
    where id = p_cliente and owner_id = dono and upper(btrim(coalesce(responsavel, ''))) in ('', 'PASSARINHO');
  if cli.id is null then return 'fora'; end if;
  select id into cart from public.carteira_clientes where owner_id = dono
    and nullif(regexp_replace(coalesce(cpf, ''), '\D', '', 'g'), '') = regexp_replace(coalesce(cli.cpf, ''), '\D', '', 'g') limit 1;
  if cart is not null then num := public.whats_da_carteira(cart); end if;
  if num is null then
    num := regexp_replace(regexp_replace(coalesce(cli.telefone, ''), '\D', '', 'g'), '^0+', '');
    num := case when length(num) in (10, 11) then '55' || num when num ~ '^55\d{10,11}$' then num end;
  end if;
  -- sem telefone não marca: se ele preencher nos próximos 2 dias, ainda vai
  if num is null or num like '%93161828' then return 'sem telefone'; end if;
  update public.processos_pf set whats_deferido_em = now()
    where id = any(p_processos) and cliente_id = p_cliente and whats_deferido_em is null;
  get diagnostics n = row_count;
  if n = 0 then return 'repetido'; end if;
  select id into conv from public.whatsapp_conversas where owner_id = dono and chat_id = num || '@c.us' limit 1;
  if conv is null then
    insert into public.whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, num || '@c.us', num, cli.nome) returning id into conv;
  end if;
  insert into public.whatsapp_mensagens (owner_id, conversa_id, de, texto, status, notificacao_id) values (dono, conv, 'robo', p_texto, 'pendente', p_notificacao);
  return 'ok';
end $$;
revoke all on function public.whats_deferido_enviar(uuid, uuid[], text, uuid) from public, anon, authenticated;
grant execute on function public.whats_deferido_enviar(uuid, uuid[], text, uuid) to service_role;

create or replace function public.whats_resultado_no_sino()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update public.notifications set mensagem = regexp_replace(mensagem, '💬 WhatsApp: na fila[^\n]*',
      case when new.status = 'enviada' then '💬 WhatsApp: enviado ✅'
        else '💬 WhatsApp: não enviado ❌' || case when coalesce(new.erro, '') <> '' then ' (' || replace(left(new.erro, 120), '\', '/') || ')' else '' end end)
    where id = new.notificacao_id and target_user_id = new.owner_id;
  return null;
exception when others then
  raise warning 'whatsapp no sino: %', sqlerrm;
  return null;
end $$;
revoke all on function public.whats_resultado_no_sino() from public, anon, authenticated;
drop trigger if exists whats_resultado_no_sino on public.whatsapp_mensagens;
create trigger whats_resultado_no_sino after update of status on public.whatsapp_mensagens
  for each row when (new.notificacao_id is not null and new.status in ('enviada', 'erro') and new.status is distinct from old.status)
  execute function public.whats_resultado_no_sino();
