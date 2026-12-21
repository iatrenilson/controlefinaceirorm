-- Carteira CAC: vencimento todo dia 7 (2026-12-20). Libera até a data calculada ao gerar o Pix.
create or replace function public.liberar_carteira_ate(p_id uuid, p_pagamento text, p_ate timestamptz)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare novo timestamptz;
begin
  update public.carteira_clientes
     set paga_ate = greatest(coalesce(paga_ate, p_ate), p_ate),
         pagamentos = array_append(pagamentos, p_pagamento)
   where id = p_id and not (p_pagamento = any(pagamentos))
  returning paga_ate into novo;
  if novo is null then select paga_ate into novo from public.carteira_clientes where id = p_id; end if;
  return novo;
end $$;
revoke all on function public.liberar_carteira_ate(uuid, text, timestamptz) from public, anon, authenticated;
