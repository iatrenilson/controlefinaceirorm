-- 2026-12-23, o usuário: "o cliente pagou o mês cheio, vence daqui a 30 dias" (antes todos venciam no dia 7, e as cobranças
-- caíam todas juntas). Conta da hora do PAGAMENTO; pagando antes de vencer, os 30 dias somam ao que ainda tem. Vale até
-- 23:59:59 de Manaus do último dia. O mesmo pagamento nunca conta duas vezes. liberar_carteira_ate continua só para os Pix
-- gerados antes desta mudança (vêm com a data na metadata).
create or replace function public.liberar_carteira_dias(p_id uuid, p_pagamento text, p_pago_em timestamptz, p_dias integer default 30)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare novo timestamptz; c record; pago timestamptz := least(coalesce(p_pago_em, now()), now());
begin
  update public.carteira_clientes
     set paga_ate = (((greatest(coalesce(paga_ate, pago), pago) at time zone 'America/Manaus')::date + p_dias) + time '23:59:59') at time zone 'America/Manaus',
         pagamentos = array_append(coalesce(pagamentos, '{}'), p_pagamento)
   where id = p_id and not (p_pagamento = any(coalesce(pagamentos, '{}')))
  returning paga_ate into novo;
  if novo is null then
    select paga_ate into novo from public.carteira_clientes where id = p_id;
    return novo;
  end if;
  select nome, coalesce(codigo, id::text) ref into c from public.carteira_clientes where id = p_id;
  perform public.whats_carteira_enviar(p_id,
    'Olá' || coalesce(nullif(', ' || public.primeiro_nome_carteira(c.nome), ', '), '') || '! ✅' || E'\n\n'
    || '*Pagamento confirmado!* Seu *CAC em Dia* está liberado até *' || to_char(novo at time zone 'America/Manaus', 'DD/MM/YYYY') || '*.' || E'\n\n'
    || '👉 Seu link: https://rwinvestimentos.com.br/carteira/' || c.ref || E'\n\n'
    || 'Dica: abra o link e toque em *Instalar o aplicativo* para deixar o CAC em Dia na tela do celular. Lá você também pode adicionar seus documentos (CR, CRAF e GT).' || E'\n\n'
    || '_Passarinho Assessoria Bélica_');
  return novo;
end $$;
revoke all on function public.liberar_carteira_dias(uuid, text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.liberar_carteira_dias(uuid, text, timestamptz, integer) to service_role;
