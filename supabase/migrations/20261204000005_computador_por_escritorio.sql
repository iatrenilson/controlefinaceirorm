-- "Computador do escritório ligado" por conta (2026-12-04, o sistema vai ser alugado): cada computador com a Passarinho
-- fica marcado com a conta logada nele. A página do cliente (Acompanhamento) só olha os computadores do escritório dono
-- daquele cliente. Antes o sinal era um só (passarinho_sinal, só o admin gravava): com o notebook do admin ligado, o
-- cliente da JB via "ligado" e esperava uma consulta que só o computador da JB faz.

ALTER TABLE public.passarinho_computadores ADD COLUMN IF NOT EXISTS owner_id uuid;
-- os computadores de hoje são todos do admin (só ele conseguia gravar)
UPDATE public.passarinho_computadores SET owner_id = (SELECT user_id FROM public.user_roles WHERE role = 'admin' LIMIT 1)
  WHERE owner_id IS NULL;
ALTER TABLE public.passarinho_computadores ALTER COLUMN owner_id SET DEFAULT auth.uid();
ALTER TABLE public.passarinho_computadores ALTER COLUMN owner_id SET NOT NULL;
-- o mesmo computador pode ser usado por contas diferentes: uma linha por conta
ALTER TABLE public.passarinho_computadores DROP CONSTRAINT IF EXISTS passarinho_computadores_pkey;
ALTER TABLE public.passarinho_computadores ADD PRIMARY KEY (owner_id, maquina);

-- cada conta vê e mexe só nos próprios computadores (o admin também: a chave e o aviso do topo são do escritório dele)
DROP POLICY IF EXISTS passarinho_computadores_admin ON public.passarinho_computadores;
DROP POLICY IF EXISTS passarinho_computadores_dono ON public.passarinho_computadores;
CREATE POLICY passarinho_computadores_dono ON public.passarinho_computadores FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

-- pedido de consulta da página do cliente: "online" = algum computador do escritório DONO do cliente atendendo a fila
CREATE OR REPLACE FUNCTION public.pedir_atualizacao(p_ref text, p_so_ver boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE cid uuid; dono uuid; ult public.pedidos_atualizacao%ROWTYPE; erros int; online boolean;
BEGIN
  SELECT c.id, c.owner_id INTO cid, dono FROM public.declaracao_clientes c
  WHERE c.codigo_acompanhamento = lower(btrim(p_ref)) OR c.id::text = lower(btrim(p_ref)) LIMIT 1;
  IF cid IS NULL THEN RETURN NULL; END IF;

  online := EXISTS (SELECT 1 FROM public.passarinho_computadores pc
                    WHERE pc.owner_id = dono AND pc.atende AND pc.visto_em > now() - interval '90 seconds');

  UPDATE public.pedidos_atualizacao SET status = 'erro', mensagem = 'sem resposta', atualizado_em = now()
  WHERE cliente_id = cid AND ((status = 'rodando' AND atualizado_em < now() - interval '10 minutes')
                           OR (status = 'pendente' AND pedido_em < now() - interval '3 days'));

  SELECT count(*) INTO erros FROM public.pedidos_atualizacao p
  WHERE p.cliente_id = cid AND p.status = 'erro' AND p.pedido_em > now() - interval '24 hours'
    AND p.pedido_em > COALESCE((SELECT max(f.pedido_em) FROM public.pedidos_atualizacao f
                                WHERE f.cliente_id = cid AND f.status = 'feito'), '-infinity');

  SELECT * INTO ult FROM public.pedidos_atualizacao WHERE cliente_id = cid ORDER BY pedido_em DESC LIMIT 1;
  IF p_so_ver OR (ult.id IS NOT NULL AND (ult.status IN ('pendente', 'rodando')
                  OR (ult.status = 'feito' AND ult.pedido_em > now() - interval '30 minutes'))) THEN
    IF ult.id IS NULL THEN RETURN json_build_object('status', 'nenhum', 'erros', erros, 'online', online); END IF;
    RETURN json_build_object('status', ult.status, 'pedido_em', ult.pedido_em, 'atualizado_em', ult.atualizado_em,
                             'mensagem', ult.mensagem, 'novo', false, 'erros', erros, 'online', online);
  END IF;

  INSERT INTO public.pedidos_atualizacao (cliente_id) VALUES (cid) RETURNING * INTO ult;
  RETURN json_build_object('status', 'pendente', 'pedido_em', ult.pedido_em, 'atualizado_em', ult.atualizado_em,
                           'mensagem', '', 'novo', true, 'erros', erros, 'online', online);
END; $function$;

NOTIFY pgrst, 'reload schema';
