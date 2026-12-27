-- Data de entrada do processo sozinha (2026-12-26, o usuário: "ele tem que preencher a data de entrada do processo"):
-- processo em andamento lido na PF, do mesmo serviço da situação do cliente, com a ficha sem data -> usa a data do pedido.
-- Ficha com as datas de um serviço já deferido e um pedido novo depois disso -> as datas passam a ser as do novo.
-- Data escrita à mão nunca é trocada fora desse caso. O nome com "zz" faz rodar depois da situação automática.
create or replace function public.processos_pf_data_entrada() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  pedido date := public.data_br(new.data_solicitacao);
begin
  if pedido is null or not public.processo_em_andamento(new.status, new.descricao) then return null; end if;
  update public.declaracao_clientes set data_entrada_processo = pedido, data_deferimento = null
    where id = new.cliente_id and status = public.situacao_do_servico(new.servico)
      and ((data_entrada_processo is null and data_deferimento is null)
        or (data_deferimento is not null and pedido >= data_deferimento and data_entrada_processo is distinct from pedido));
  return null;
exception when others then
  raise warning 'data de entrada: %', sqlerrm; -- nunca atrapalha a gravação da consulta
  return null;
end $function$;
revoke all on function public.processos_pf_data_entrada() from public, anon, authenticated;
drop trigger if exists processos_pf_zz_data_entrada on public.processos_pf;
create trigger processos_pf_zz_data_entrada after insert or update of status, descricao, data_solicitacao, consultado_em
  on public.processos_pf for each row execute function public.processos_pf_data_entrada();
