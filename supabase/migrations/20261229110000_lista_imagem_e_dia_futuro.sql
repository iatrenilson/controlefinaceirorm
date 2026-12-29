-- A lista dos dias pagos vai como imagem (tipo "lista:Nome"; o texto fica guardado e é o que sai se a imagem falhar) e o
-- comprovante nunca marca sozinho um dia que ainda não chegou (2026-12-29, o usuário: "por que deu baixa em 30/12?").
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
  INSERT INTO whatsapp_mensagens (owner_id, conversa_id, de, texto, status, tipo)
    VALUES (l.owner_id, conv, 'robo', lista_diaria_texto(l), 'pendente', 'lista:' || left(coalesce(lista_diaria_nome(l.cliente_id), ''), 40));
  RETURN true;
END $$;
DO $$
DECLARE d text := pg_get_functiondef('public.comprovante_registrar(text,text,jsonb)'::regprocedure);
  a text := 'x WHERE NOT d = ANY (alvo.pagos);';
  b text := 'x WHERE NOT d = ANY (alvo.pagos) AND d <= (now() AT TIME ZONE ''America/Sao_Paulo'')::date;';
  m text := '''o valor é maior que os dias em aberto''';
BEGIN
  IF position('America/Sao_Paulo' IN d) = 0 THEN
    IF position(a IN d) = 0 OR position(m IN d) = 0 THEN RAISE EXCEPTION 'função mudou'; END IF;
    EXECUTE replace(replace(d, a, b), m, '''passa dos dias em aberto até hoje, pode ser pagamento adiantado''');
  END IF;
END $$;
