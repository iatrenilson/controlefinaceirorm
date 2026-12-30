-- CAC em Dia com renovação automática (2026-12-30, o usuário pediu cartão todo mês e Pix Automático).
-- Quem cria, confere e cancela é a função create-payment (chave de serviço); a tela pública só sabe se está ligada.
create table if not exists public.carteira_assinaturas (
  id uuid primary key default gen_random_uuid(),
  carteira_id uuid not null references public.carteira_clientes(id) on delete cascade,
  tipo text not null default 'cartao' check (tipo in ('cartao', 'pix')),
  provedor_id text not null unique,            -- número da assinatura no Mercado Pago
  status text not null default 'pending',      -- pending, authorized, paused, cancelled
  link text,                                   -- página do Mercado Pago onde o cliente põe o cartão
  email text,
  comeca_em timestamptz,                       -- já estava paga: a 1ª cobrança fica para perto do vencimento
  proxima timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists carteira_assinaturas_carteira on public.carteira_assinaturas (carteira_id);
alter table public.carteira_assinaturas enable row level security;
drop policy if exists "dono ve assinaturas" on public.carteira_assinaturas;
create policy "dono ve assinaturas" on public.carteira_assinaturas for select to authenticated
  using (exists (select 1 from public.carteira_clientes c where c.id = carteira_id and (c.owner_id = auth.uid() or public.has_role(auth.uid(), 'admin'))));
revoke all on public.carteira_assinaturas from anon;
revoke insert, update, delete on public.carteira_assinaturas from authenticated;
grant all on public.carteira_assinaturas to service_role;

do $mig$
declare d text := pg_get_functiondef('public.get_carteira_v2(uuid)'::regprocedure);
  velho text := $a$    'paga_ate', c.paga_ate,$a$;
begin
  if position('''assinatura''' in d) > 0 then return; end if;
  if position(velho in d) = 0 then raise exception 'get_carteira_v2 mudou'; end if;
  execute replace(d, velho, velho || $b$
    'assinatura', (SELECT a.tipo FROM public.carteira_assinaturas a WHERE a.carteira_id = c.id AND a.status = 'authorized' ORDER BY a.criado_em DESC LIMIT 1),$b$);
end $mig$;
