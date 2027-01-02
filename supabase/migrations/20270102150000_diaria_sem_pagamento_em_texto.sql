-- Diária que não foi paga (2027-01-02, o usuário: "quando não tiver pago você tem que mandar por texto, você está mandando
-- foto"; "não só para o Carlos, mas para qualquer cliente"): às 9h do dia seguinte vai o texto de cobrança de sempre, e não
-- mais a imagem da lista com ❌. Um texto só por telefone, com todas as diárias em aberto. A imagem da lista continua indo
-- quando o pagamento chega (e mostra ❌ no dia que faltou).
CREATE OR REPLACE FUNCTION public.listas_diarias_sem_pagamento(p_agora timestamp with time zone DEFAULT now())
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE l listas_diarias; hoje date := (p_agora AT TIME ZONE 'America/Manaus')::date; h int := extract(hour FROM p_agora AT TIME ZONE 'America/Manaus');
  faltou text; feitos int := 0; aviso text; dias date[]; itens jsonb := '[]'; r record; conv uuid;
BEGIN
  IF h NOT BETWEEN 9 AND 18 THEN RETURN 0; END IF;
  FOR l IN SELECT * FROM listas_diarias WHERE modo <> 'desligado' AND coalesce(x_ate, '-infinity') < hoje - 1 AND NOT (pula_domingo AND extract(isodow FROM hoje) = 7) FOR UPDATE LOOP
    SELECT string_agg(to_char(d, 'DD/MM'), ', ' ORDER BY d), array_agg(d ORDER BY d) INTO faltou, dias FROM lista_diaria_dias(l.primeiro, l.total, l.pula_domingo) d
      WHERE d < hoje AND d >= coalesce(l.conta_de, l.primeiro) AND d > coalesce(l.x_ate, '-infinity') AND NOT d = ANY (l.pagos);
    IF faltou IS NULL THEN UPDATE listas_diarias SET x_ate = hoje - 1 WHERE cliente_id = l.cliente_id; CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM comprovantes_pix WHERE owner_id = l.owner_id AND cliente_id = l.cliente_id AND situacao = 'conferir') THEN CONTINUE; END IF;
    IF l.olhado_em IS NULL OR l.olhado_em < p_agora - interval '15 minutes' THEN
      aviso := '🧾 Não consegui conferir o pagamento: ' || lista_diaria_nome(l.cliente_id);
      IF h >= 10 AND NOT EXISTS (SELECT 1 FROM notifications WHERE target_user_id = l.owner_id AND titulo = aviso AND created_at > p_agora - interval '20 hours') THEN
        INSERT INTO notifications (titulo, mensagem, created_by, target_user_id) VALUES (aviso,
          'O WhatsApp do computador que atende os pedidos não foi lido agora há pouco. A cobrança de ' || faltou || ' está esperando, para não errar com quem pagou.', l.owner_id, l.owner_id);
      END IF;
      CONTINUE;
    END IF;
    UPDATE listas_diarias SET x_ate = hoje - 1 WHERE cliente_id = l.cliente_id RETURNING * INTO l;
    IF l.modo = 'ligado' AND whats_numero(l.telefone) IS NOT NULL THEN
      itens := itens || (SELECT jsonb_agg(jsonb_build_object('dono', l.owner_id, 'num', whats_numero(l.telefone), 'grupo', l.grupo IS NOT NULL, 'nome', lista_diaria_nome(l.cliente_id), 'dia', d, 'valor', l.valor)) FROM unnest(dias) d);
    END IF;
    INSERT INTO notifications (titulo, mensagem, created_by, target_user_id) VALUES ('❌ Não pagou: ' || lista_diaria_nome(l.cliente_id),
      'Sem pagamento em ' || faltou || '. ' || CASE WHEN l.modo <> 'ligado' THEN 'Modo de teste: nada foi enviado.' WHEN whats_numero(l.telefone) IS NULL THEN 'Sem telefone: nada foi enviado.' ELSE 'A cobrança foi enviada em texto.' END, l.owner_id, l.owner_id);
    feitos := feitos + 1;
  END LOOP;
  FOR r IN SELECT x.dono, x.num, CASE WHEN x.num = whats_numero(max(c.telefone_carlos)) THEN 'Carlos' ELSE min(x.nome) END quem, count(*) n, count(DISTINCT x.dia) dias, min(x.dia) dia, sum(x.valor) total,
      jsonb_agg(jsonb_build_object('nome', x.nome, 'dia', x.dia, 'valor', x.valor) ORDER BY x.grupo, x.nome, x.dia) lista
      FROM jsonb_to_recordset(itens) x(dono uuid, num text, grupo boolean, nome text, dia date, valor numeric)
      LEFT JOIN emprestimo_cobranca_config c ON c.user_id = x.dono GROUP BY x.dono, x.num LOOP
    SELECT id INTO conv FROM whatsapp_conversas WHERE owner_id = r.dono AND chat_id = r.num || '@c.us' LIMIT 1;
    IF conv IS NULL THEN INSERT INTO whatsapp_conversas (owner_id, chat_id, telefone, nome) VALUES (r.dono, r.num || '@c.us', r.num, r.quem) RETURNING id INTO conv; END IF;
    INSERT INTO whatsapp_mensagens (owner_id, conversa_id, de, texto, status) VALUES (r.dono, conv, 'robo',
      'Olá, ' || r.quem || E'! Tudo bem?\n\nPassando para lembrar que o pagamento ' || CASE WHEN r.n > 1 THEN 'das diárias' ELSE 'da diária' END
      || CASE WHEN r.dias = 1 THEN ', com vencimento em ' || to_char(r.dia, 'DD/MM/YYYY') || ',' ELSE '' END || E' ainda está em aberto:\n\n'
      || (SELECT string_agg('• ' || (i ->> 'nome') || CASE WHEN r.dias > 1 THEN ' (' || to_char((i ->> 'dia')::date, 'DD/MM') || ')' ELSE '' END || ': ' || reais_br((i ->> 'valor')::numeric), E'\n' ORDER BY o) FROM jsonb_array_elements(r.lista) WITH ORDINALITY t(i, o))
      || CASE WHEN r.n > 1 THEN E'\n\n*Total: ' || reais_br(r.total) || '*' ELSE '' END
      || E'\n\nSe já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', 'pendente');
  END LOOP;
  RETURN feitos;
END $function$;
revoke all on function public.listas_diarias_sem_pagamento(timestamptz) from public, anon, authenticated;
