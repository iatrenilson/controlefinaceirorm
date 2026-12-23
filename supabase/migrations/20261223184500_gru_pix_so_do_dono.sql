-- 2026-12-23, o usuário: "tem que aparecer somente os meus, o deles para eles". O administrador deixa de ver (e mexer) nas
-- GRUs das outras contas.
begin;
alter policy gru_pix_ver on public.gru_pix using (owner_id = (select auth.uid()));
alter policy gru_pix_mudar on public.gru_pix using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy gru_pix_apagar on public.gru_pix using (owner_id = (select auth.uid()));
commit;
