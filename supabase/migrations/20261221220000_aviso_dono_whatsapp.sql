-- Aviso no WhatsApp do próprio usuário quando um processo de cliente muda para Deferido, Indeferido ou Aguardando
-- Correção (2026-12-21, o usuário: "informações importantes de deferimento de clientes, você envia para o meu próprio
-- número"). Sai pela fila do WhatsApp (whatsapp_mensagens) para a conversa do próprio número, só na mudança de status.
create or replace function public.whats_para_dono(p_dono uuid, p_texto text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare conv uuid; chat constant text := '5592993161828@c.us'; -- WhatsApp da Passarinho (o próprio usuário)
begin
  if p_dono <> '20021508-9edb-4f51-868d-75ebb2ae0215' then return; end if; -- só a conta da Passarinho
  select id into conv from public.whatsapp_conversas where owner_id = p_dono and chat_id = chat limit 1;
  if conv is null then
    insert into public.whatsapp_conversas (owner_id, chat_id, telefone, nome, robo_pausado) values (p_dono, chat, '5592993161828', 'Avisos da Passarinho', true) returning id into conv;
  end if;
  insert into public.whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (p_dono, conv, 'robo', p_texto, 'pendente');
exception when others then null; -- nunca atrapalha a gravação do status
end $$;
revoke all on function public.whats_para_dono(uuid, text) from public, anon, authenticated;

create or replace function public.processos_pf_aviso_dono()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare cli record; titulo text;
begin
  if coalesce(new.descricao, '') ilike '%rascunho%' then return null; end if;
  titulo := case
    when new.status ilike 'deferid%' then '✅ *Processo DEFERIDO*'
    when new.status ilike 'indeferid%' then '❌ *Processo INDEFERIDO*'
    when new.status ilike 'aguardando corre%' then '⚠️ *Processo em EXIGÊNCIA* (Aguardando Correção)'
  end;
  if titulo is null then return null; end if;
  select id, nome, owner_id into cli from public.declaracao_clientes where id = new.cliente_id;
  if cli.id is null then return null; end if;
  perform public.whats_para_dono(cli.owner_id,
    titulo || E'\n\n' || '👤 ' || coalesce(cli.nome, 'Cliente') || E'\n'
    || '📄 ' || coalesce(nullif(new.servico, ''), 'Processo') || coalesce(E'\n' || '🔢 Protocolo: ' || nullif(new.protocolo, ''), '')
    || coalesce(E'\n' || '📝 ' || nullif(left(new.motivo, 300), ''), '') || E'\n\n'
    || '👉 https://rwinvestimentos.com.br/acompanhamento/' || cli.id);
  return null;
end $$;

drop trigger if exists processos_pf_aviso_dono on public.processos_pf;
create trigger processos_pf_aviso_dono after update of status on public.processos_pf
  for each row when (new.status is distinct from old.status) execute function public.processos_pf_aviso_dono();
