-- Usuário comum (cadastrado no site, sem papel em user_roles) usa Carteira CAC e Sinarm CAC (o usuário pediu, 2026-12-04):
-- cada um lê e grava só os próprios clientes, carteiras, documentos e anotações. Admin e moderadores continuam como antes.
-- Arquivos (cac-docs, carteira-docs): antes qualquer conta logada mexia em todos; agora o usuário comum só nas pastas
-- dos próprios clientes (admin e moderador como antes).

-- Clientes Armas
DROP POLICY IF EXISTS dc_select ON public.declaracao_clientes;
DROP POLICY IF EXISTS dc_update ON public.declaracao_clientes;
DROP POLICY IF EXISTS dc_delete ON public.declaracao_clientes;
DROP POLICY IF EXISTS dc_insert ON public.declaracao_clientes;
CREATE POLICY dc_select ON public.declaracao_clientes FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin') OR owner_id = auth.uid());
CREATE POLICY dc_update ON public.declaracao_clientes FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'admin') OR owner_id = auth.uid());
CREATE POLICY dc_delete ON public.declaracao_clientes FOR DELETE TO authenticated
  USING (has_role(auth.uid(), 'admin') OR owner_id = auth.uid());
CREATE POLICY dc_insert ON public.declaracao_clientes FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator') OR owner_id = auth.uid());

-- Documentos CR
DROP POLICY IF EXISTS docs_cr_dono ON public.declaracao_docs_cr;
CREATE POLICY docs_cr_dono ON public.declaracao_docs_cr FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin') OR EXISTS (SELECT 1 FROM public.declaracao_clientes c
    WHERE c.id::text = declaracao_docs_cr.cliente_id AND c.owner_id = auth.uid()))
  WITH CHECK (has_role(auth.uid(), 'admin') OR EXISTS (SELECT 1 FROM public.declaracao_clientes c
    WHERE c.id::text = declaracao_docs_cr.cliente_id AND c.owner_id = auth.uid()));

-- Carteira Digital
DROP POLICY IF EXISTS cc_sel ON public.carteira_clientes;
DROP POLICY IF EXISTS cc_upd ON public.carteira_clientes;
DROP POLICY IF EXISTS cc_del ON public.carteira_clientes;
DROP POLICY IF EXISTS cc_ins ON public.carteira_clientes;
CREATE POLICY cc_sel ON public.carteira_clientes FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin') OR owner_id = auth.uid());
CREATE POLICY cc_upd ON public.carteira_clientes FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'admin') OR owner_id = auth.uid());
CREATE POLICY cc_del ON public.carteira_clientes FOR DELETE TO authenticated
  USING (has_role(auth.uid(), 'admin') OR owner_id = auth.uid());
CREATE POLICY cc_ins ON public.carteira_clientes FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin') OR owner_id = auth.uid());

DROP POLICY IF EXISTS cd_sel ON public.carteira_docs;
DROP POLICY IF EXISTS cd_upd ON public.carteira_docs;
DROP POLICY IF EXISTS cd_del ON public.carteira_docs;
DROP POLICY IF EXISTS cd_ins ON public.carteira_docs;
CREATE POLICY cd_sel ON public.carteira_docs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.carteira_clientes c WHERE c.id = carteira_docs.carteira_cliente_id
    AND (has_role(auth.uid(), 'admin') OR c.owner_id = auth.uid())));
CREATE POLICY cd_upd ON public.carteira_docs FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.carteira_clientes c WHERE c.id = carteira_docs.carteira_cliente_id
    AND (has_role(auth.uid(), 'admin') OR c.owner_id = auth.uid())));
CREATE POLICY cd_del ON public.carteira_docs FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.carteira_clientes c WHERE c.id = carteira_docs.carteira_cliente_id
    AND (has_role(auth.uid(), 'admin') OR c.owner_id = auth.uid())));
CREATE POLICY cd_ins ON public.carteira_docs FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.carteira_clientes c WHERE c.id = carteira_docs.carteira_cliente_id
    AND (has_role(auth.uid(), 'admin') OR c.owner_id = auth.uid())));

-- Anotações: cada conta a própria (antes só moderador)
DROP POLICY IF EXISTS app_config_anotacoes_propria_ins ON public.app_config;
DROP POLICY IF EXISTS app_config_anotacoes_propria_upd ON public.app_config;
DROP POLICY IF EXISTS app_config_select ON public.app_config;
CREATE POLICY app_config_anotacoes_propria_ins ON public.app_config FOR INSERT TO authenticated
  WITH CHECK (chave = 'anotacoes_' || auth.uid()::text);
CREATE POLICY app_config_anotacoes_propria_upd ON public.app_config FOR UPDATE TO authenticated
  USING (chave = 'anotacoes_' || auth.uid()::text)
  WITH CHECK (chave = 'anotacoes_' || auth.uid()::text);
CREATE POLICY app_config_select ON public.app_config FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin')
    OR chave = 'anotacoes_' || auth.uid()::text
    OR (has_role(auth.uid(), 'moderator') AND (
         left(chave, length('cpa_' || auth.uid()::text || '_')) = 'cpa_' || auth.uid()::text || '_'
         OR (chave NOT LIKE 'anotacoes%' AND chave NOT LIKE 'cpa%'))));

-- Arquivos: pasta = id do cliente (cac-docs) ou da carteira (carteira-docs)
DROP POLICY IF EXISTS cac_docs_select ON storage.objects;
DROP POLICY IF EXISTS cac_docs_insert ON storage.objects;
DROP POLICY IF EXISTS cac_docs_update ON storage.objects;
DROP POLICY IF EXISTS cac_docs_delete ON storage.objects;
CREATE POLICY cac_docs_select ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'cac-docs' AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')
    OR EXISTS (SELECT 1 FROM public.declaracao_clientes c WHERE c.id::text = split_part(name, '/', 1) AND c.owner_id = auth.uid())));
CREATE POLICY cac_docs_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'cac-docs' AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')
    OR EXISTS (SELECT 1 FROM public.declaracao_clientes c WHERE c.id::text = split_part(name, '/', 1) AND c.owner_id = auth.uid())));
CREATE POLICY cac_docs_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'cac-docs' AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')
    OR EXISTS (SELECT 1 FROM public.declaracao_clientes c WHERE c.id::text = split_part(name, '/', 1) AND c.owner_id = auth.uid())));
CREATE POLICY cac_docs_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'cac-docs' AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')
    OR EXISTS (SELECT 1 FROM public.declaracao_clientes c WHERE c.id::text = split_part(name, '/', 1) AND c.owner_id = auth.uid())));

DROP POLICY IF EXISTS carteira_docs_auth_insert ON storage.objects;
DROP POLICY IF EXISTS carteira_docs_auth_update ON storage.objects;
DROP POLICY IF EXISTS carteira_docs_auth_delete ON storage.objects;
CREATE POLICY carteira_docs_auth_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'carteira-docs' AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')
    OR EXISTS (SELECT 1 FROM public.carteira_clientes k WHERE k.id::text = split_part(name, '/', 1) AND k.owner_id = auth.uid())));
CREATE POLICY carteira_docs_auth_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'carteira-docs' AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')
    OR EXISTS (SELECT 1 FROM public.carteira_clientes k WHERE k.id::text = split_part(name, '/', 1) AND k.owner_id = auth.uid())));
CREATE POLICY carteira_docs_auth_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'carteira-docs' AND (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'moderator')
    OR EXISTS (SELECT 1 FROM public.carteira_clientes k WHERE k.id::text = split_part(name, '/', 1) AND k.owner_id = auth.uid())));

NOTIFY pgrst, 'reload schema';
