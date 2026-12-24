-- A data de conclusão é a primeira data da validade do documento (2026-12-24, o usuário: "Validade: 23/12/2026 à
-- 21/06/2027 → a conclusão é 23/12"). O site lê do PDF ao guardar na carteira (src/lib/documentosPf.ts); sem documento,
-- continua valendo o dia em que a Passarinho viu a aprovação.
alter table public.processos_pf add column if not exists data_conclusao date;

create or replace function public.processos_pf_situacao_cliente()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  sit text := public.situacao_do_servico(new.servico);
  era boolean := false;
  atual text;
  outra text;
  entrada date;
begin
  if sit is null then return null; end if;
  if tg_op = 'UPDATE' then era := public.processo_em_andamento(old.status, old.descricao); end if;
  if public.processo_em_andamento(new.status, new.descricao) then
    if not era then
      update public.declaracao_clientes set status = sit where id = new.cliente_id and status is distinct from sit;
    end if;
  elsif era and new.status ~* '^\s*(deferid|conclu)' then
    select status into atual from public.declaracao_clientes where id = new.cliente_id;
    if atual is distinct from sit then return null; end if; -- ele já está cuidando de outro serviço
    if exists (select 1 from public.processos_pf p where p.cliente_id = new.cliente_id
        and public.situacao_do_servico(p.servico) = sit and public.processo_em_andamento(p.status, p.descricao)) then
      return null; -- ainda há outro pedido do mesmo serviço em análise
    end if;
    select public.situacao_do_servico(p.servico) into outra from public.processos_pf p
      where p.cliente_id = new.cliente_id and public.situacao_do_servico(p.servico) is not null
        and public.processo_em_andamento(p.status, p.descricao)
      order by p.status_desde desc limit 1;
    if outra is not null then
      update public.declaracao_clientes set status = outra where id = new.cliente_id;
      return null;
    end if;
    begin entrada := to_date(new.data_solicitacao, 'DD/MM/YYYY'); exception when others then entrada := null; end;
    -- já havia uma conclusão anotada: as duas datas eram do serviço anterior, passam a ser as deste
    update public.declaracao_clientes set
      status = case when sit = 'analise' then 'deferido' else 'completo' end,
      data_entrada_processo = case when data_deferimento is not null or data_entrada_processo is null
        then coalesce(entrada, data_entrada_processo) else data_entrada_processo end,
      data_deferimento = coalesce(new.data_conclusao, (now() at time zone 'America/Sao_Paulo')::date)
      where id = new.cliente_id;
  end if;
  return null;
exception when others then
  raise warning 'situação automática: %', sqlerrm; -- nunca atrapalha a gravação da consulta
  return null;
end $$;

-- o documento pode ser lido depois do status: acerta a data que entrou sozinha
create or replace function public.processos_pf_data_do_documento()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status ~* '^\s*(deferid|conclu)' and new.status_mudou_em > now() - interval '2 days' then
    update public.declaracao_clientes set data_deferimento = new.data_conclusao
      where id = new.cliente_id and status in ('completo', 'deferido')
        and (data_deferimento is null or data_deferimento > new.data_conclusao)
        and (data_entrada_processo is null or data_entrada_processo <= new.data_conclusao);
  end if;
  return null;
exception when others then
  raise warning 'data do documento: %', sqlerrm;
  return null;
end $$;
revoke all on function public.processos_pf_data_do_documento() from public, anon, authenticated;
drop trigger if exists processos_pf_data_do_documento on public.processos_pf;
create trigger processos_pf_data_do_documento after update of data_conclusao on public.processos_pf
  for each row when (new.data_conclusao is not null and new.data_conclusao is distinct from old.data_conclusao)
  execute function public.processos_pf_data_do_documento();
