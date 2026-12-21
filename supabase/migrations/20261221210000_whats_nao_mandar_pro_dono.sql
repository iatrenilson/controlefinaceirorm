-- Nunca mandar mensagem da carteira para o próprio número da Passarinho (2026-12-21: cliente cadastrado com o número
-- (92) 99316-1828 fez a oferta chegar no WhatsApp do próprio usuário).
create or replace function public.whats_carteira_enviar(p_id uuid, p_texto text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare num text; dono uuid; nm text; conv uuid;
begin
  num := public.whats_da_carteira(p_id);
  select owner_id, nome into dono, nm from public.carteira_clientes where id = p_id;
  if num is null or dono is null or num like '%93161828' then return; end if;
  select id into conv from public.whatsapp_conversas where owner_id = dono and chat_id = num || '@c.us' limit 1;
  if conv is null then
    insert into public.whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, num || '@c.us', num, nm) returning id into conv;
  end if;
  insert into public.whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo', p_texto, 'pendente');
exception when others then null;
end $$;
revoke all on function public.whats_carteira_enviar(uuid, text) from public, anon, authenticated;
