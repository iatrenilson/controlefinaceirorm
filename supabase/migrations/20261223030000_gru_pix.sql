-- GRU por Pix: guarda cada Pix gerado por quem está logado, para o site avisar "esta GRU já foi paga" quando o mesmo PDF
-- for enviado de novo (2026-12-23, pedido do usuário). A mesma GRU = mesmo CPF + mesmo número de referência.
create table if not exists public.gru_pix (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  cpf text not null,
  nome text not null,
  referencia text not null,
  vencimento text,
  valor numeric not null,
  cobranca text unique,            -- final do endereço do Pix no Tesouro: é por ele que se consulta a situação
  conteudo text,                   -- copia e cola
  imagem text,                     -- QR Code (png em base64)
  validade text,
  situacao text not null default 'aguardando' check (situacao in ('aguardando', 'paga', 'cancelada')),
  paga_em timestamptz,             -- quando o site viu o pagamento (o Tesouro não informa a hora exata)
  marcada_a_mao boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists gru_pix_gru on public.gru_pix (cpf, referencia);
create index if not exists gru_pix_dono on public.gru_pix (owner_id, created_at desc);
alter table public.gru_pix enable row level security;
revoke all on public.gru_pix from anon, authenticated;
grant select, insert, update, delete on public.gru_pix to authenticated;
grant all on public.gru_pix to service_role;
create policy gru_pix_ver on public.gru_pix for select to authenticated
  using (owner_id = (select auth.uid()) or public.has_role((select auth.uid()), 'admin'::app_role));
create policy gru_pix_incluir on public.gru_pix for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy gru_pix_mudar on public.gru_pix for update to authenticated
  using (owner_id = (select auth.uid()) or public.has_role((select auth.uid()), 'admin'::app_role));
create policy gru_pix_apagar on public.gru_pix for delete to authenticated
  using (owner_id = (select auth.uid()) or public.has_role((select auth.uid()), 'admin'::app_role));
notify pgrst, 'reload schema';
