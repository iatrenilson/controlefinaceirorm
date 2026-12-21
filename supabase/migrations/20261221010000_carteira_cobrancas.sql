-- Cobrança e oferta da Carteira CAC pelo WhatsApp (2026-12-21, o usuário: "liga na renovação e liga um contexto de
-- oferecimento da carteira"). Uma linha por mensagem mandada, para nunca repetir a mesma etapa.
-- etapa: 'antes' (3 dias antes do vencimento), 'dia' (no vencimento), 'depois' (3 dias depois), 'oferta' (nunca pagou).
-- referencia: o vencimento cobrado (na oferta, a data da oferta).
create table if not exists public.carteira_cobrancas (
  id uuid primary key default gen_random_uuid(),
  carteira_id uuid not null references public.carteira_clientes(id) on delete cascade,
  etapa text not null check (etapa in ('antes', 'dia', 'depois', 'oferta')),
  referencia date not null,
  enviada_em timestamptz not null default now(),
  pagamento_id text,
  unique (carteira_id, etapa, referencia)
);
alter table public.carteira_cobrancas enable row level security;
-- só o robô (chave de serviço) mexe; o dono só consulta as das carteiras dele
create policy cc_cobr_sel on public.carteira_cobrancas for select to authenticated
  using (exists (select 1 from public.carteira_clientes c where c.id = carteira_id and (c.owner_id = auth.uid() or has_role(auth.uid(), 'admin'::app_role))));
