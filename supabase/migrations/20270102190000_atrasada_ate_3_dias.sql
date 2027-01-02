-- Diária atrasada há mais de 3 dias (2027-01-02, o usuário: "o que já passou, com mais de 3 dias, deixa passado; só deixa
-- aparecendo na foto que está devendo"): sai da cobrança em texto do Carlos e continua com ❌ na imagem. O Pix marca
-- primeiro os dias dos últimos 3 dias e só depois os antigos; senão o pagamento de hoje iria para o dia velho e o de hoje
-- continuaria sendo cobrado.
CREATE OR REPLACE FUNCTION public.emprestimo_cobrancas_do_dia(p_dono uuid, p_dia date)
 RETURNS TABLE(chave text, para text, numero text, texto text, hora integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with cfg as (select * from emprestimo_cobranca_config where user_id = p_dono),
  c as (select id, nome, telefone, data_pagamento venc, parcelas, parcela_atual, periodicidade, valor, coalesce(juros, 0) juros, cobrar_whats,
      initcap(btrim(regexp_replace(nome, '\s+(-|ind\M).*$', '', 'i'))) quem,
      valor * coalesce(juros, 0) / 100 acresc, valor * (1 + coalesce(juros, 0) / 100) total,
      valor * (1 + coalesce(juros, 0) / 100) / greatest(coalesce(parcelas, 1), 1) parcela
    from clientes where user_id = p_dono)
  select case when p_dia > venc then 'atraso:' || id else 'cliente:' || id || ':' || venc end, quem, whats_numero(telefone),
    'Olá, ' || quem || E'! Tudo bem?\n\n' ||
    case when periodicidade = 'diario' and parcelas > 1 then
      'Passando para lembrar do pagamento diário de ' || reais_br(parcela) || ' (dia ' || (parcelas - parcela_atual + 1) || ' de ' || parcelas || '), com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', que ainda está em aberto.\n\n'
    else
      'Passando para lembrar que o pagamento no valor de ' || reais_br(parcela) || ', com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', ainda está em aberto.\n\n' ||
      case when acresc > 0 and coalesce(parcelas, 1) <= 1 then 'Caso prefira pagar somente o acréscimo, o valor é de ' || reais_br(acresc) || E'.\n\n' else '' end
    end ||
    E'Se já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', 9
  from c where cobrar_whats and nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' and p_dia >= venc - case when periodicidade = 'diario' then 0 else 3 end
    -- mandou comprovante e já foi agradecido: não cobra enquanto você não confirma a baixa
    and not exists (select 1 from emprestimo_comprovantes e where e.cliente_id = c.id and e.venc = c.venc and e.situacao = 'aberto' and e.agradecido)
  union all
  -- diárias do Carlos: do próximo dia a pagar até o último dia do contrato, mais o valor fixo dos já inclusos
  select 'carlos:' || h, 'Carlos', max(whats_numero(telefone_carlos)),
    E'Olá, Carlos! Tudo bem?\n\nPassando para lembrar que o pagamento ' || case when count(*) > 1 then 'das diárias' else 'da diária' end || case when bool_or(dia is null) then ', com vencimento em ' || to_char(p_dia, 'DD/MM/YYYY') || ',' else '' end || E' ainda está em aberto:\n\n' ||
    string_agg('• ' || item || case when dia is not null then ' (' || to_char(dia, 'DD/MM') || ', em atraso)' else '' end || ': ' || reais_br(v), E'\n' order by ordem, dia, item) ||
    case when count(*) > 1 then E'\n\n*Total: ' || reais_br(sum(round(v, 2))) || '*' else '' end ||
    E'\n\nSe já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', h
  from (
    select 1 ordem, regexp_replace(quem, '\s*di[aá]ria\s*$', '', 'i') item, parcela v, null::date dia from c
      where cobrar_whats and nome ~* '^\s*(natana?e?l|erlon)\M.*carlos' and p_dia between venc and venc + greatest(coalesce(parcela_atual, 1), 1) - 1 and not exists (select 1 from listas_diarias ld where ld.cliente_id = c.id and ld.modo = 'ligado' and p_dia = any (ld.pagos))
    union all select 2, 'Clientes já inclusos', valor_diaria, null from cfg where ligado and valor_diaria > 0
      and not exists (select 1 from listas_diarias g where g.owner_id = p_dono and g.grupo is not null and g.modo = 'ligado' and g.primeiro <= p_dia)
    union all select 2, g.grupo, g.valor, null from listas_diarias g where g.owner_id = p_dono and g.grupo is not null and g.modo = 'ligado'
      and p_dia in (select lista_diaria_dias(g.primeiro, g.total, g.pula_domingo)) and not p_dia = any (g.pagos)
    -- dias anteriores sem pagamento (2027-01-02, o usuário: "o Carlos, o que tiver devendo, faça a cobrança a ele")
    union all select 0, lista_diaria_nome(g.cliente_id), g.valor, d from listas_diarias g cross join lateral lista_diaria_dias(g.primeiro, g.total, g.pula_domingo) d
      where g.owner_id = p_dono and g.modo = 'ligado' and p_dia <= (now() at time zone 'America/Manaus')::date
      and d < p_dia and d >= p_dia - 3 and d >= coalesce(g.conta_de, g.primeiro) and not d = any (g.pagos)
      and not (g.pula_domingo and extract(isodow from p_dia) = 7)
      and (g.grupo is not null or exists (select 1 from c where c.id = g.cliente_id and c.cobrar_whats and c.nome ~* '^\s*(natana?e?l|erlon)\M.*carlos'))) i
  left join cfg on true cross join (values (15), (21)) x(h) group by h
$function$;

CREATE OR REPLACE FUNCTION public.comprovante_registrar(p_telefone text, p_wa_id text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE dono uuid := auth.uid(); l listas_diarias; alvo listas_diarias; v numeric := round((p->>'valor')::numeric, 2);
  tx text := nullif(p->>'txid', ''); em timestamptz; motivo text := ''; sit text; n int := 0; achou int := 0; k int; extras numeric[]; s numeric;
  m int; abertos date[]; dias date[] := '{}'; novo uuid; quem text; limpo text;
BEGIN
  IF dono IS NULL OR coalesce(p_wa_id, '') = '' THEN RETURN jsonb_build_object('ok', false); END IF;
  PERFORM 1 FROM listas_diarias WHERE owner_id = dono AND modo <> 'desligado' AND whats_numero(telefone) = whats_numero(p_telefone) ORDER BY cliente_id FOR UPDATE;
  IF NOT FOUND THEN RETURN cobranca_comprovante(p_telefone, p_wa_id, p, 'principal'); -- cliente cobrado pelo número principal
  END IF;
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
          AND NOT EXISTS (SELECT 1 FROM listas_diarias g WHERE g.owner_id = dono AND g.grupo IS NOT NULL AND g.modo = 'ligado' AND g.primeiro <= (now() AT TIME ZONE 'America/Sao_Paulo')::date)
        UNION ALL SELECT round(c.valor * (1 + coalesce(c.juros, 0) / 100) / greatest(c.parcelas, 1), 2) FROM clientes c
          WHERE c.user_id = dono AND c.cobrar_whats AND c.periodicidade = 'diario' AND c.nome ~* '^\s*(natana?e?l|erlon)\M.*carlos'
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
  ELSIF coalesce(p->>'erro', '') = '' AND coalesce((p->>'leuTudo')::boolean, false) AND NOT coalesce((p->>'pix')::boolean, false) AND NOT tem_sinal_de_pix(p->>'texto') THEN sit := 'outro'; motivo := 'foto sem nada de Pix';
  ELSE
    sit := 'conferir';
    SELECT array_agg(d ORDER BY d < (now() AT TIME ZONE 'America/Manaus')::date - 3, d) INTO abertos FROM lista_diaria_dias(alvo.primeiro, alvo.total, alvo.pula_domingo) d WHERE NOT d = ANY (alvo.pagos) AND d >= coalesce(alvo.conta_de, alvo.primeiro) AND d <= (now() AT TIME ZONE 'America/Sao_Paulo')::date;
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
      WHEN n > coalesce(array_length(abertos, 1), 0) THEN 'passa dos dias em aberto até hoje, pode ser pagamento adiantado'
      ELSE '' END;
    IF motivo = '' THEN sit := 'baixa'; dias := abertos[1:n]; END IF;
    -- repetido não é pagamento: avisa, mas não segura o ❌
    IF motivo = 'esse comprovante já foi usado' THEN sit := 'outro'; END IF;
  END IF;
  INSERT INTO comprovantes_pix (owner_id, cliente_id, wa_id, txid, valor, pago_em, dias, situacao, motivo, detalhe)
    VALUES (dono, alvo.cliente_id, p_wa_id, tx, v, em, dias, sit, motivo, nullif(left(p->>'erro', 200), '')) RETURNING id INTO novo;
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
      'Mandou de novo um Pix de ' || reais_br(v) || ' que já tinha dado baixa. Não marquei nenhum dia. ' || CASE WHEN lista_diaria_avisar_repetido(novo) THEN 'Já avisei quem mandou.' ELSE 'Nada foi enviado.' END, dono, dono);
  END IF;
  RETURN jsonb_build_object('ok', true, 'situacao', sit, 'motivo', motivo, 'dias', to_jsonb(dias));
END $function$;

CREATE OR REPLACE FUNCTION public.comprovante_resolver(p_id uuid, p_pago boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c comprovantes_pix; l listas_diarias; d date[]; n int;
BEGIN
  SELECT * INTO c FROM comprovantes_pix WHERE id = p_id AND owner_id = auth.uid() AND situacao = 'conferir' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false); END IF;
  IF NOT p_pago THEN UPDATE comprovantes_pix SET situacao = 'outro' WHERE id = p_id; RETURN jsonb_build_object('ok', true); END IF;
  SELECT * INTO l FROM listas_diarias WHERE cliente_id = c.cliente_id FOR UPDATE;
  n := CASE WHEN c.valor IS NOT NULL AND mod(c.valor, l.valor) = 0 THEN greatest(1, (c.valor / l.valor)::int) ELSE 1 END;
  SELECT array_agg(x ORDER BY x) INTO d FROM (SELECT x FROM lista_diaria_dias(l.primeiro, l.total, l.pula_domingo) x WHERE NOT x = ANY (l.pagos) AND x >= coalesce(l.conta_de, l.primeiro) ORDER BY x < (now() AT TIME ZONE 'America/Manaus')::date - 3, x LIMIT n) y;
  IF d IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  UPDATE listas_diarias SET pagos = (SELECT array_agg(x ORDER BY x) FROM unnest(pagos || d) x) WHERE cliente_id = l.cliente_id RETURNING * INTO l;
  UPDATE comprovantes_pix SET situacao = 'baixa', dias = d WHERE id = p_id;
  IF l.modo = 'ligado' THEN PERFORM lista_diaria_mandar(l); END IF;
  RETURN jsonb_build_object('ok', true, 'enviou', l.modo = 'ligado');
END $function$;
