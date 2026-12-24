-- Aprovado é conferido em TODA consulta (2026-12-24: a guia do cliente saiu "Concluído" antes de a regra existir e a
-- situação ficou parada em análise; no Sinarm, "Iniciado" direto para "Deferido" também não concluía). Antes só valia o
-- instante da troca "em análise" -> aprovado. aprovacao_vista_em: cada aprovação age uma vez só, então o que o usuário
-- escolher à mão depois continua valendo. deferido_avisado_em: aplicativo e sininho já avisados (robô).
alter table public.processos_pf add column if not exists aprovacao_vista_em timestamptz;
alter table public.processos_pf add column if not exists deferido_avisado_em timestamptz;

-- o que já estava aprovado não gera nada, menos o aprovado nos últimos 2 dias de cliente ainda parado em análise desse serviço
with parados as (
  select p.id from public.processos_pf p join public.declaracao_clientes c on c.id = p.cliente_id
  where p.status ~* '^\s*(deferid|conclu)' and p.status_mudou_em > now() - interval '2 days'
    and c.status = public.situacao_do_servico(p.servico) and p.aprovacao_vista_em is null)
, liberados as (update public.processos_pf set whats_deferido_em = null where id in (select id from parados) returning id)
update public.processos_pf set aprovacao_vista_em = now(), deferido_avisado_em = now()
  where status ~* '^\s*(deferid|conclu)' and aprovacao_vista_em is null and id not in (select id from parados);

-- entrou em análise (igual a antes; a parte do aprovado saiu daqui)
create or replace function public.processos_pf_situacao_cliente()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  sit text := public.situacao_do_servico(new.servico);
  era boolean := false;
begin
  if sit is null then return null; end if;
  if tg_op = 'UPDATE' then era := public.processo_em_andamento(old.status, old.descricao); end if;
  if public.processo_em_andamento(new.status, new.descricao) then
    if not era then
      update public.declaracao_clientes set status = sit where id = new.cliente_id and status is distinct from sit;
    end if;
  end if;
  return null;
exception when others then
  raise warning 'situação automática: %', sqlerrm; -- nunca atrapalha a gravação da consulta
  return null;
end $$;

create or replace function public.data_br(p text)
returns date language sql immutable set search_path to 'public' as $$
  select case when p ~ '^\s*(0[1-9]|[12]\d|3[01])/(0[1-9]|1[0-2])/20\d\d' then to_date(substring(p from '\d\d/\d\d/\d{4}'), 'DD/MM/YYYY') end
$$;

create or replace function public.processos_pf_aprovado()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  sit text := public.situacao_do_servico(new.servico);
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  pedido date := public.data_br(new.data_solicitacao);
  cli record;
  outra text;
begin
  update public.processos_pf set aprovacao_vista_em = now() where id = new.id and aprovacao_vista_em is null;
  if not found or sit is null then return null; end if;
  select status, data_entrada_processo, data_deferimento into cli from public.declaracao_clientes where id = new.cliente_id;
  if cli.status is distinct from sit then return null; end if; -- ele já está cuidando de outro serviço
  -- aprovação recente: mudou há pouco, ou é a primeira leitura de um pedido feito depois da entrada do cliente
  if not coalesce(new.status_mudou_em > now() - interval '3 days', false)
    and not coalesce(new.status_mudou_em is null and pedido >= cli.data_entrada_processo and pedido > hoje - 60, false) then return null; end if;
  if exists (select 1 from public.processos_pf p where p.cliente_id = new.cliente_id and p.id <> new.id and public.situacao_do_servico(p.servico) = sit
      and (public.processo_em_andamento(p.status, p.descricao)
        or (p.status ~* '^\s*iniciado' and coalesce(p.descricao, '') !~* 'rascunho' and public.data_br(p.data_solicitacao) > hoje - 60))) then
    return null; -- ainda há outro pedido do mesmo serviço andando: conclui quando o último sair
  end if;
  select public.situacao_do_servico(p.servico) into outra from public.processos_pf p
    where p.cliente_id = new.cliente_id and public.situacao_do_servico(p.servico) is not null and public.processo_em_andamento(p.status, p.descricao)
    order by p.status_desde desc limit 1;
  if outra is not null then
    update public.declaracao_clientes set status = outra where id = new.cliente_id;
    return null;
  end if;
  -- já havia uma conclusão anotada: as duas datas eram do serviço anterior, passam a ser as deste
  update public.declaracao_clientes set
    status = case when sit = 'analise' then 'deferido' else 'completo' end,
    data_entrada_processo = case when data_deferimento is not null or data_entrada_processo is null
      then coalesce(pedido, data_entrada_processo) else data_entrada_processo end,
    data_deferimento = coalesce(new.data_conclusao, (new.status_mudou_em at time zone 'America/Sao_Paulo')::date, hoje)
    where id = new.cliente_id;
  return null;
exception when others then
  raise warning 'aprovado: %', sqlerrm; -- nunca atrapalha a consulta; a próxima tenta de novo
  return null;
end $$;
revoke all on function public.processos_pf_aprovado() from public, anon, authenticated;
drop trigger if exists processos_pf_aprovado on public.processos_pf;
create trigger processos_pf_aprovado after insert or update of status, descricao, consultado_em, data_conclusao on public.processos_pf
  for each row when (new.aprovacao_vista_em is null and new.status ~* '^\s*(deferid|conclu)' and coalesce(new.descricao, '') !~* 'rascunho')
  execute function public.processos_pf_aprovado();

-- o documento guardado também chama o robô dos avisos
drop trigger if exists processos_pf_disparar_documento on public.processos_pf;
create trigger processos_pf_disparar_documento after update of data_conclusao, documento_guardado_em on public.processos_pf
  for each row when (new.data_conclusao is distinct from old.data_conclusao or (old.documento_guardado_em is null and new.documento_guardado_em is not null))
  execute function public.processos_pf_disparar();
