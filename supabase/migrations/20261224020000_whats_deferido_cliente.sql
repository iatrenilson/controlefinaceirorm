-- WhatsApp para o cliente quando o processo é deferido (2026-12-24, o usuário pediu e aprovou os textos). Quem decide e
-- escreve é scripts/avisos-acompanhamento.mjs; aqui fica a marca "já avisado" (nunca manda duas vezes) e a fila.
alter table public.processos_pf add column if not exists whats_deferido_em timestamptz;
-- o que já estava aprovado antes de ligar não gera mensagem
update public.processos_pf set whats_deferido_em = now() where whats_deferido_em is null and status ~* '^\s*(deferid|conclu)';

create or replace function public.whats_deferido_enviar(p_cliente uuid, p_processos uuid[], p_texto text)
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
  insert into public.whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo', p_texto, 'pendente');
  return 'ok';
end $$;
revoke all on function public.whats_deferido_enviar(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.whats_deferido_enviar(uuid, uuid[], text) to service_role;

-- o usuário também recebe quando o Portal PF mostra "Concluído" (a guia da BENILDE não avisou)
create or replace function public.processos_pf_aviso_dono()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare cli record; titulo text;
begin
  if coalesce(new.descricao, '') ilike '%rascunho%' then return null; end if;
  titulo := case
    when new.status ilike 'deferid%' then '✅ *Processo DEFERIDO*'
    when new.status ilike 'conclu%' then '✅ *Processo CONCLUÍDO no Portal PF*'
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
