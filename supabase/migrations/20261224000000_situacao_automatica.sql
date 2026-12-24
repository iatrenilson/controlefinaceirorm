-- Situação do cliente acompanha sozinha o que a Passarinho lê na Polícia Federal (2026-12-24, o usuário pediu):
--   entrou no sistema (aguardando pagamento / em análise)  -> "Em análise" daquele serviço
--   aprovado                                               -> CR: Deferido; outros: Concluído (se não houver outro andando)
--   indeferido / arquivado                                 -> não muda; a tela mostra o aviso vermelho e ele decide
-- Só um processo novo ou que mudou mexe na situação: o que ele escolher à mão fica até o processo andar de novo.
-- As mesmas regras de serviço e de "em andamento" estão em src/lib/situacaoProcesso.ts.

create or replace function public.situacao_do_servico(p_servico text)
returns text language sql immutable set search_path to 'public' as $$
  select case
    when p_servico ~* 'renova.*(craf|arma)' then 'rencraf'
    when p_servico ~* 'guia'                then 'gtanalise'
    when p_servico ~* 'aquisi'              then 'autor'
    when p_servico ~* 'registrar arma'      then 'craf'
    when p_servico ~* 'concess|revalida'    then 'analise'
  end
$$;

create or replace function public.processo_em_andamento(p_status text, p_descricao text)
returns boolean language sql immutable set search_path to 'public' as $$
  select coalesce(p_status, '') ~* '^\s*(em an|pronto para an|aguardando pag|aguardando corre)' and coalesce(p_descricao, '') !~* 'rascunho'
$$;

create or replace function public.processos_pf_situacao_cliente()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  sit text := public.situacao_do_servico(new.servico);
  era boolean := false;
  atual text;
  outra text;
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
    update public.declaracao_clientes set status = coalesce(outra, case when sit = 'analise' then 'deferido' else 'completo' end)
      where id = new.cliente_id;
  end if;
  return null;
exception when others then
  raise warning 'situação automática: %', sqlerrm; -- nunca atrapalha a gravação da consulta
  return null;
end $$;
revoke all on function public.processos_pf_situacao_cliente() from public, anon, authenticated;

drop trigger if exists processos_pf_situacao_nova on public.processos_pf;
create trigger processos_pf_situacao_nova after insert on public.processos_pf
  for each row execute function public.processos_pf_situacao_cliente();
drop trigger if exists processos_pf_situacao_mudou on public.processos_pf;
create trigger processos_pf_situacao_mudou after update on public.processos_pf
  for each row when (new.status is distinct from old.status or new.descricao is distinct from old.descricao)
  execute function public.processos_pf_situacao_cliente();
