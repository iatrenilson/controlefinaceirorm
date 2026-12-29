-- Lista dos dias pagos do empréstimo diário (2026-12-29, o usuário: "eu quero que dê baixa nessa mensagem… e no dia que
-- ele não mandar o pagamento, envia a mensagem com um X"). O comprovante do Pix chega no WhatsApp, o site lê, o dia mais
-- antigo em aberto vira ✅ e a lista volta para quem pagou. Não mexe em Empréstimos nem no saldo.
-- modo: desligado | teste (lê, marca e avisa o dono; não manda nada ao cliente) | ligado
CREATE TABLE IF NOT EXISTS public.listas_diarias (
  cliente_id uuid PRIMARY KEY REFERENCES public.clientes(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  modo text NOT NULL DEFAULT 'desligado' CHECK (modo IN ('desligado', 'teste', 'ligado')),
  telefone text NOT NULL DEFAULT '',
  recebedor text NOT NULL DEFAULT '',
  valor numeric NOT NULL CHECK (valor > 0),
  primeiro date NOT NULL,
  total int NOT NULL CHECK (total BETWEEN 1 AND 400),
  pagos date[] NOT NULL DEFAULT '{}',
  x_ate date,
  desde timestamptz NOT NULL DEFAULT now(),
  olhado_em timestamptz
);
CREATE TABLE IF NOT EXISTS public.comprovantes_pix (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  cliente_id uuid REFERENCES public.clientes(id) ON DELETE SET NULL,
  wa_id text NOT NULL,
  txid text, valor numeric, pago_em timestamptz,
  dias date[] NOT NULL DEFAULT '{}',
  situacao text NOT NULL CHECK (situacao IN ('baixa', 'conferir', 'outro')),
  motivo text NOT NULL DEFAULT '',
  criada_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, wa_id)
);
ALTER TABLE public.listas_diarias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comprovantes_pix ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS listas_diarias_dono ON public.listas_diarias;
CREATE POLICY listas_diarias_dono ON public.listas_diarias FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid() AND EXISTS (SELECT 1 FROM clientes c WHERE c.id = cliente_id AND c.user_id = auth.uid()));
DROP POLICY IF EXISTS comprovantes_pix_dono ON public.comprovantes_pix;
CREATE POLICY comprovantes_pix_dono ON public.comprovantes_pix FOR SELECT TO authenticated USING (owner_id = auth.uid());
REVOKE ALL ON public.listas_diarias, public.comprovantes_pix FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.listas_diarias TO authenticated;
GRANT SELECT ON public.comprovantes_pix TO authenticated;

-- no mesmo jeito da lista que ele fazia na mão
CREATE OR REPLACE FUNCTION public.lista_diaria_texto(l public.listas_diarias) RETURNS text
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT l.total || 'x' || replace(reais_br(l.valor), 'R$ ', '') || E'💰\n' || string_agg(
    n || '°. ' || to_char(l.primeiro + n - 1, 'DD/MM/YYYY') || CASE WHEN n < 10 THEN '   ' ELSE ' ' END ||
    CASE WHEN l.primeiro + n - 1 = ANY (l.pagos) THEN '✅' WHEN l.primeiro + n - 1 <= l.x_ate THEN '❌' ELSE '⏳' END, E'\n' ORDER BY n)
  FROM generate_series(1, l.total) n $$;

CREATE OR REPLACE FUNCTION public.lista_diaria_mandar(l public.listas_diarias) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE num text := whats_numero(l.telefone); conv uuid;
BEGIN
  IF num IS NULL THEN RETURN false; END IF;
  SELECT id INTO conv FROM whatsapp_conversas WHERE owner_id = l.owner_id AND chat_id = num || '@c.us' LIMIT 1;
  IF conv IS NULL THEN
    INSERT INTO whatsapp_conversas (owner_id, chat_id, telefone, nome)
      SELECT l.owner_id, num || '@c.us', num, nome FROM clientes WHERE id = l.cliente_id RETURNING id INTO conv;
  END IF;
  INSERT INTO whatsapp_mensagens (owner_id, conversa_id, de, texto, status) VALUES (l.owner_id, conv, 'robo', lista_diaria_texto(l), 'pendente');
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.lista_diaria_nome(p uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT initcap(btrim(regexp_replace(nome, '\s+(-|ind\M|di[aá]ria\M).*$', '', 'i'))) FROM clientes WHERE id = p $$;

-- o que a Passarinho tem de olhar no WhatsApp
CREATE OR REPLACE FUNCTION public.comprovantes_alvos() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'alvos', coalesce((SELECT jsonb_agg(a) FROM (SELECT whats_numero(telefone) telefone, extract(epoch FROM min(desde))::bigint desde
      FROM listas_diarias WHERE owner_id = auth.uid() AND modo <> 'desligado' AND whats_numero(telefone) IS NOT NULL GROUP BY 1) a), '[]'),
    'vistos', coalesce((SELECT jsonb_agg(wa_id) FROM comprovantes_pix WHERE owner_id = auth.uid() AND criada_em > now() - interval '5 days'), '[]')) $$;

CREATE OR REPLACE FUNCTION public.comprovantes_olhei(p_telefone text) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  UPDATE listas_diarias SET olhado_em = now() WHERE owner_id = auth.uid() AND modo <> 'desligado' AND whats_numero(telefone) = whats_numero(p_telefone) $$;

-- p: { pix, valor, txid, agendado, texto (só para achar quem recebeu; não é guardado), erro }
CREATE OR REPLACE FUNCTION public.comprovante_registrar(p_telefone text, p_wa_id text, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE dono uuid := auth.uid(); l listas_diarias; alvo listas_diarias; v numeric := round((p->>'valor')::numeric, 2);
  tx text := nullif(p->>'txid', ''); em timestamptz; motivo text := ''; sit text; n int := 0; achou int := 0; k int; extras numeric[]; s numeric;
  m int; abertos date[]; dias date[] := '{}'; novo uuid; quem text; limpo text;
BEGIN
  IF dono IS NULL OR coalesce(p_wa_id, '') = '' THEN RETURN jsonb_build_object('ok', false); END IF;
  PERFORM 1 FROM listas_diarias WHERE owner_id = dono AND modo <> 'desligado' AND whats_numero(telefone) = whats_numero(p_telefone) ORDER BY cliente_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'situacao', 'sem lista'); END IF;
  IF EXISTS (SELECT 1 FROM comprovantes_pix WHERE owner_id = dono AND wa_id = p_wa_id) THEN RETURN jsonb_build_object('ok', true, 'situacao', 'ja visto'); END IF;
  -- hora do Pix: está dentro do número da transação (E + banco + AAAAMMDDHHMM, hora universal)
  IF tx ~ '^E\d{8}20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-3])[0-5]\d' THEN
    BEGIN em := to_timestamp(substr(tx, 10, 12) || '+00', 'YYYYMMDDHH24MITZH'); EXCEPTION WHEN others THEN em := NULL; END;
  END IF;

  IF coalesce((p->>'pix')::boolean, false) AND v > 0 THEN
    -- valores que ele paga junto e não são desta lista: a parte fixa e as diárias sem lista
    IF EXISTS (SELECT 1 FROM emprestimo_cobranca_config g WHERE g.user_id = dono AND whats_numero(g.telefone_carlos) = whats_numero(p_telefone)) THEN
      SELECT array_agg(x) INTO extras FROM (
        SELECT valor_diaria x FROM emprestimo_cobranca_config WHERE user_id = dono AND ligado AND valor_diaria > 0
        UNION ALL SELECT round(c.valor * (1 + coalesce(c.juros, 0) / 100) / greatest(c.parcelas, 1), 2) FROM clientes c
          WHERE c.user_id = dono AND c.cobrar_whats AND c.periodicidade = 'diario' AND c.nome ~* '^\s*(natanal|erlon)\M.*carlos'
            AND NOT EXISTS (SELECT 1 FROM listas_diarias x WHERE x.cliente_id = c.id AND x.modo <> 'desligado')) e;
    END IF;
    extras := coalesce(extras, '{}');
    IF array_length(extras, 1) > 6 THEN extras := extras[1:6]; END IF;
    -- só dá baixa se o valor fechar de um jeito só
    FOR l IN SELECT * FROM listas_diarias WHERE owner_id = dono AND modo <> 'desligado' AND whats_numero(telefone) = whats_numero(p_telefone) LOOP
      FOR k IN 0 .. (2 ^ coalesce(array_length(extras, 1), 0))::int - 1 LOOP
        SELECT coalesce(sum(extras[i + 1]), 0) INTO s FROM generate_series(0, coalesce(array_length(extras, 1), 0) - 1) i WHERE (k >> i) & 1 = 1;
        IF v > s AND mod(v - s, l.valor) = 0 AND (k = 0 OR v - s = l.valor) THEN achou := achou + 1; alvo := l; n := ((v - s) / l.valor)::int; END IF;
        IF k > 0 AND v = s THEN sit := 'outro'; END IF;
      END LOOP;
    END LOOP;
  END IF;
  IF achou <> 1 THEN SELECT * INTO alvo FROM listas_diarias WHERE owner_id = dono AND modo <> 'desligado' AND whats_numero(telefone) = whats_numero(p_telefone) ORDER BY cliente_id LIMIT 1; END IF;
  limpo := upper(regexp_replace(coalesce(p->>'texto', ''), '\s+', ' ', 'g'));

  IF sit = 'outro' AND achou = 0 THEN motivo := 'é de outra cobrança';
  ELSE
    sit := 'conferir';
    SELECT array_agg(d ORDER BY d) INTO abertos FROM (SELECT alvo.primeiro + i d FROM generate_series(0, alvo.total - 1) i) x WHERE NOT d = ANY (alvo.pagos);
    motivo := CASE
      WHEN coalesce(p->>'erro', '') <> '' THEN 'não consegui abrir o arquivo'
      WHEN NOT coalesce((p->>'pix')::boolean, false) OR v IS NULL THEN 'não consegui ler como comprovante de Pix'
      WHEN coalesce((p->>'agendado')::boolean, false) THEN 'é um Pix agendado, ainda não caiu'
      WHEN tx IS NOT NULL AND EXISTS (SELECT 1 FROM comprovantes_pix c WHERE c.owner_id = dono AND c.situacao = 'baixa' AND (c.txid = tx OR (left(c.txid, 21) = left(tx, 21) AND c.valor = v))) THEN 'esse comprovante já foi usado'
      WHEN em IS NULL THEN 'não achei o número da transação'
      WHEN em < alvo.desde THEN 'o Pix foi feito antes de a lista ser ligada'
      WHEN em > now() + interval '1 hour' THEN 'a data do Pix está no futuro'
      WHEN alvo.recebedor = '' OR position(upper(alvo.recebedor) IN limpo) = 0 THEN 'o Pix não parece ter ido para a sua conta'
      WHEN achou = 0 THEN 'o valor não bate com a diária'
      WHEN achou > 1 THEN 'o valor serve para mais de uma conta'
      WHEN n > coalesce(array_length(abertos, 1), 0) THEN 'o valor é maior que os dias em aberto'
      ELSE '' END;
    IF motivo = '' THEN sit := 'baixa'; dias := abertos[1:n]; END IF;
    -- repetido não é pagamento: avisa, mas não segura o ❌
    IF motivo = 'esse comprovante já foi usado' THEN sit := 'outro'; END IF;
  END IF;
  INSERT INTO comprovantes_pix (owner_id, cliente_id, wa_id, txid, valor, pago_em, dias, situacao, motivo)
    VALUES (dono, alvo.cliente_id, p_wa_id, tx, v, em, dias, sit, motivo) RETURNING id INTO novo;
  quem := lista_diaria_nome(alvo.cliente_id);
  IF sit = 'baixa' THEN
    UPDATE listas_diarias SET pagos = (SELECT array_agg(d ORDER BY d) FROM unnest(pagos || dias) d) WHERE cliente_id = alvo.cliente_id RETURNING * INTO alvo;
    IF alvo.modo = 'ligado' THEN PERFORM lista_diaria_mandar(alvo); END IF;
    INSERT INTO notifications (titulo, mensagem, created_by, target_user_id) VALUES ('💰 Pix recebido: ' || quem || ', ' || reais_br(v),
      'Marquei ' || (SELECT string_agg(to_char(d, 'DD/MM'), ', ' ORDER BY d) FROM unnest(dias) d) || ' como pago. ' ||
      CASE WHEN alvo.modo = 'ligado' THEN 'A lista já foi para quem pagou.' ELSE 'Modo de teste: nada foi enviado.' END || ' Confira se o dinheiro caiu na conta.', dono, dono);
  ELSIF sit = 'conferir' THEN
    INSERT INTO notifications (titulo, mensagem, created_by, target_user_id) VALUES ('🧾 Comprovante para conferir: ' || quem,
      upper(left(motivo, 1)) || substr(motivo, 2) || coalesce(' (' || reais_br(v) || ')', '') || '. Abra Empréstimos e toque na lista de dias para dizer se é pagamento. Nada foi enviado.', dono, dono);
  ELSIF motivo = 'esse comprovante já foi usado' THEN
    INSERT INTO notifications (titulo, mensagem, created_by, target_user_id) VALUES ('🧾 Comprovante repetido: ' || quem,
      'Mandou de novo um Pix de ' || reais_br(v) || ' que já tinha dado baixa. Não marquei nenhum dia e nada foi enviado.', dono, dono);
  END IF;
  RETURN jsonb_build_object('ok', true, 'situacao', sit, 'motivo', motivo, 'dias', to_jsonb(dias));
END $$;

-- você decide o que ficou para conferir
CREATE OR REPLACE FUNCTION public.comprovante_resolver(p_id uuid, p_pago boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c comprovantes_pix; l listas_diarias; d date[]; n int;
BEGIN
  SELECT * INTO c FROM comprovantes_pix WHERE id = p_id AND owner_id = auth.uid() AND situacao = 'conferir' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false); END IF;
  IF NOT p_pago THEN UPDATE comprovantes_pix SET situacao = 'outro' WHERE id = p_id; RETURN jsonb_build_object('ok', true); END IF;
  SELECT * INTO l FROM listas_diarias WHERE cliente_id = c.cliente_id FOR UPDATE;
  n := CASE WHEN c.valor IS NOT NULL AND mod(c.valor, l.valor) = 0 THEN greatest(1, (c.valor / l.valor)::int) ELSE 1 END;
  SELECT array_agg(x ORDER BY x) INTO d FROM (SELECT l.primeiro + i x FROM generate_series(0, l.total - 1) i WHERE NOT l.primeiro + i = ANY (l.pagos) ORDER BY 1 LIMIT n) y;
  IF d IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  UPDATE listas_diarias SET pagos = (SELECT array_agg(x ORDER BY x) FROM unnest(pagos || d) x) WHERE cliente_id = l.cliente_id RETURNING * INTO l;
  UPDATE comprovantes_pix SET situacao = 'baixa', dias = d WHERE id = p_id;
  IF l.modo = 'ligado' THEN PERFORM lista_diaria_mandar(l); END IF;
  RETURN jsonb_build_object('ok', true, 'enviou', l.modo = 'ligado');
END $$;

CREATE OR REPLACE FUNCTION public.lista_diaria_enviar(p_cliente uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l listas_diarias;
BEGIN
  SELECT * INTO l FROM listas_diarias WHERE cliente_id = p_cliente AND owner_id = auth.uid();
  RETURN FOUND AND lista_diaria_mandar(l);
END $$;

-- dia que passou sem pagamento: ❌ e a lista vai, a partir das 9h de Manaus do dia seguinte. Só se a Passarinho acabou de
-- olhar o WhatsApp (senão o comprovante pode estar lá sem ter sido lido) e se não há comprovante esperando você conferir.
CREATE OR REPLACE FUNCTION public.listas_diarias_sem_pagamento(p_agora timestamptz DEFAULT now()) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l listas_diarias; hoje date := (p_agora AT TIME ZONE 'America/Manaus')::date; h int := extract(hour FROM p_agora AT TIME ZONE 'America/Manaus');
  faltou text; feitos int := 0; aviso text;
BEGIN
  IF h NOT BETWEEN 9 AND 18 THEN RETURN 0; END IF;
  FOR l IN SELECT * FROM listas_diarias WHERE modo <> 'desligado' AND coalesce(x_ate, '-infinity') < hoje - 1 FOR UPDATE LOOP
    SELECT string_agg(to_char(d, 'DD/MM'), ', ' ORDER BY d) INTO faltou FROM (SELECT l.primeiro + i d FROM generate_series(0, l.total - 1) i) x
      WHERE d < hoje AND d > coalesce(l.x_ate, '-infinity') AND NOT d = ANY (l.pagos);
    IF faltou IS NULL THEN UPDATE listas_diarias SET x_ate = hoje - 1 WHERE cliente_id = l.cliente_id; CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM comprovantes_pix WHERE owner_id = l.owner_id AND cliente_id = l.cliente_id AND situacao = 'conferir') THEN CONTINUE; END IF;
    IF l.olhado_em IS NULL OR l.olhado_em < p_agora - interval '15 minutes' THEN
      aviso := '🧾 Não consegui conferir o pagamento: ' || lista_diaria_nome(l.cliente_id);
      IF h >= 10 AND NOT EXISTS (SELECT 1 FROM notifications WHERE target_user_id = l.owner_id AND titulo = aviso AND created_at > p_agora - interval '20 hours') THEN
        INSERT INTO notifications (titulo, mensagem, created_by, target_user_id) VALUES (aviso,
          'O WhatsApp do computador que atende os pedidos não foi lido agora há pouco. O ❌ de ' || faltou || ' está esperando, para não errar com quem pagou.', l.owner_id, l.owner_id);
      END IF;
      CONTINUE;
    END IF;
    UPDATE listas_diarias SET x_ate = hoje - 1 WHERE cliente_id = l.cliente_id RETURNING * INTO l;
    IF l.modo = 'ligado' THEN PERFORM lista_diaria_mandar(l); END IF;
    INSERT INTO notifications (titulo, mensagem, created_by, target_user_id) VALUES ('❌ Não pagou: ' || lista_diaria_nome(l.cliente_id),
      'Sem pagamento em ' || faltou || '. ' || CASE WHEN l.modo = 'ligado' THEN 'A lista com o X foi enviada.' ELSE 'Modo de teste: nada foi enviado.' END, l.owner_id, l.owner_id);
    feitos := feitos + 1;
  END LOOP;
  RETURN feitos;
END $$;

REVOKE ALL ON FUNCTION public.lista_diaria_texto(listas_diarias), public.lista_diaria_mandar(listas_diarias), public.lista_diaria_nome(uuid),
  public.listas_diarias_sem_pagamento(timestamptz) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.comprovantes_alvos(), public.comprovantes_olhei(text), public.comprovante_registrar(text, text, jsonb),
  public.comprovante_resolver(uuid, boolean), public.lista_diaria_enviar(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.comprovantes_alvos(), public.comprovantes_olhei(text), public.comprovante_registrar(text, text, jsonb),
  public.comprovante_resolver(uuid, boolean), public.lista_diaria_enviar(uuid) TO authenticated;

-- quem já pagou o dia na lista LIGADA sai da cobrança das 15h e das 21h
DO $$
DECLARE d text := pg_get_functiondef('public.emprestimo_cobrancas_do_dia(uuid,date)'::regprocedure);
  a text := 'and p_dia between venc and venc + greatest(coalesce(parcela_atual, 1), 1) - 1';
  b text := ' and not exists (select 1 from listas_diarias ld where ld.cliente_id = c.id and ld.modo = ''ligado'' and p_dia = any (ld.pagos))';
BEGIN
  IF position('listas_diarias' IN d) = 0 THEN
    IF position(a IN d) = 0 THEN RAISE EXCEPTION 'a cobrança do dia mudou: confira antes'; END IF;
    EXECUTE replace(d, a, a || b);
  END IF;
END $$;

SELECT cron.schedule('listas-diarias', '*/10 13-22 * * *', 'select public.listas_diarias_sem_pagamento()');
NOTIFY pgrst, 'reload schema';
