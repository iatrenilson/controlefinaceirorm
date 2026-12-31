-- De qual WhatsApp sai a cobrança de cada cliente (2026-12-31, o usuário pediu para escolher pelo final do número).
-- 'cobranca' = o do Mozilla; 'principal' = o de sempre. O comprovante é lido no mesmo número. Substitui a chave única pelo_outro.
alter table clientes add column if not exists cobrar_por text not null default 'cobranca' check (cobrar_por in ('principal', 'cobranca')),
  add column if not exists cobrar_desde timestamptz not null default now();

-- comprovante no número principal só conta a partir de quando a cobrança foi ligada ou trocada de número
create or replace function clientes_cobrar_desde() returns trigger language plpgsql set search_path to 'public' as $f$
begin new.cobrar_desde := now(); return new; end $f$;
drop trigger if exists clientes_cobrar_desde on clientes;
create trigger clientes_cobrar_desde before update on clientes for each row
  when ((new.cobrar_whats and not old.cobrar_whats) or new.cobrar_por is distinct from old.cobrar_por) execute function clientes_cobrar_desde();

drop function if exists cobranca_comprovante(text, text, jsonb);
drop function if exists emprestimo_cobrancas_previa();

CREATE OR REPLACE FUNCTION public.cobranca_comprovante(p_telefone text, p_wa_id text, p jsonb, p_canal text DEFAULT 'cobranca'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare dono uuid := auth.uid(); num text := whats_numero(p_telefone); v numeric := round((p->>'valor')::numeric, 2); tx text := nullif(p->>'txid', '');
  em timestamptz; c clientes; o jsonb; tp text; motivo text := ''; limpo text; receb text[]; quem text; novo uuid; aviso uuid; conv uuid; agradece boolean; sit text := 'aberto';
begin
  if dono is null or coalesce(p_wa_id, '') = '' or num is null then return jsonb_build_object('ok', false); end if;
  perform 1 from emprestimo_cobranca_config where user_id = dono and (numero_cobranca is not null or p_canal = 'principal') for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if exists (select 1 from emprestimo_comprovantes where owner_id = dono and wa_id = p_wa_id) then return jsonb_build_object('ok', true, 'situacao', 'ja visto'); end if;
  -- dois empréstimos no mesmo número: o que bate com o valor; empate, o que vence primeiro
  select x.* into c from clientes x cross join lateral emprestimo_opcoes(x) op
    where x.user_id = dono and x.cobrar_whats and x.cobrar_por = p_canal and x.nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' and whats_numero(x.telefone) = num
    order by (v is not null and v in ((op->>'juros')::numeric, (op->>'valor')::numeric)) desc, x.data_pagamento, x.id limit 1;
  if c.id is null then return jsonb_build_object('ok', true, 'situacao', 'sem cliente'); end if;
  o := emprestimo_opcoes(c);
  tp := case when v = (o->>'valor')::numeric then 'valor' when v > 0 and v = (o->>'juros')::numeric then 'juros' end;
  if tx ~ '^E\d{8}20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-3])[0-5]\d' then
    begin em := to_timestamp(substr(tx, 10, 12) || '+00', 'YYYYMMDDHH24MITZH'); exception when others then em := null; end;
  end if;
  limpo := upper(regexp_replace(coalesce(p->>'texto', ''), '\s+', ' ', 'g'));
  select array_agg(distinct upper(recebedor)) into receb from listas_diarias where owner_id = dono and recebedor <> '';
  if coalesce(p->>'erro', '') = '' and coalesce((p->>'leuTudo')::boolean, false) and not coalesce((p->>'pix')::boolean, false) and not tem_sinal_de_pix(p->>'texto') then
    sit := 'ignorado'; motivo := 'foto sem nada de Pix';
  else
    motivo := case
      when coalesce(p->>'erro', '') <> '' then 'não consegui abrir o arquivo'
      when not coalesce((p->>'pix')::boolean, false) or v is null then 'não consegui ler como comprovante de Pix'
      when coalesce((p->>'agendado')::boolean, false) then 'é um Pix agendado, ainda não caiu'
      when tx is not null and (exists (select 1 from emprestimo_comprovantes e where e.owner_id = dono and e.situacao in ('aberto', 'baixa') and (e.txid = tx or (left(e.txid, 21) = left(tx, 21) and e.valor = v)))
        or exists (select 1 from comprovantes_pix e where e.owner_id = dono and e.situacao = 'baixa' and e.txid = tx)) then 'esse comprovante já foi usado'
      when em is null then 'não achei o número da transação'
      when em < now() - interval '5 days' then 'o Pix é antigo, de ' || to_char(em at time zone 'America/Manaus', 'DD/MM/YYYY')
      when em > now() + interval '1 hour' then 'a data do Pix está no futuro'
      when not exists (select 1 from unnest(receb) r where position(r in limpo) > 0) then 'não achei seu nome como quem recebeu'
      else '' end;
    if motivo = 'esse comprovante já foi usado' then sit := 'ignorado'; end if;
  end if;
  agradece := sit = 'aberto' and motivo = '';
  if tp is null and agradece then motivo := 'o valor não é igual aos juros nem ao total'; end if;
  insert into emprestimo_comprovantes (owner_id, cliente_id, nome, telefone, venc, wa_id, txid, valor, pago_em, tipo, situacao, agradecido, motivo)
    values (dono, c.id, c.nome, num, c.data_pagamento, p_wa_id, tx, v, em, tp, sit, agradece, motivo) returning id into novo;
  quem := initcap(btrim(regexp_replace(c.nome, '\s+(-|ind\M).*$', '', 'i')));
  if motivo = 'foto sem nada de Pix' then return jsonb_build_object('ok', true, 'situacao', sit); end if;
  if agradece then
    select id into conv from whatsapp_conversas where owner_id = dono and chat_id = num || '@c.us' limit 1;
    if conv is null then insert into whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, num || '@c.us', num, quem) returning id into conv; end if;
    insert into whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo',
      'Olá, ' || quem || E'! Tudo bem?\n\nRecebemos o seu comprovante no valor de ' || reais_br(v) || E'. ✅\n\nAgradecemos pelo pagamento! 😊', case when p_canal = 'principal' then 'pendente' else 'pendente_cobranca' end);
  end if;
  insert into notifications (titulo, mensagem, created_by, target_user_id) values (
    case when sit = 'ignorado' then '🧾 Comprovante repetido: ' when agradece then '💰 Confirmar pagamento: ' else '🧾 Conferir comprovante: ' end || quem || coalesce(', ' || reais_br(v), ''),
    case when sit = 'ignorado' then 'Mandou de novo um Pix que já tinha chegado. Nada foi enviado.'
      when agradece and tp is not null then case tp when 'juros' then 'É o valor só dos juros.' when 'valor' then case when o->>'valor_data' is null then 'É o valor todo.' else 'É o valor da parcela.' end end || ' Já agradeci ao cliente. Veja se o dinheiro caiu e confirme:'
      when agradece then 'O valor não é igual aos juros nem ao total. Já agradeci ao cliente. Escolha a baixa:'
      else upper(left(motivo, 1)) || substr(motivo, 2) || '. Não respondi ao cliente. Veja a conversa no WhatsApp' || coalesce((select ' final ' || right(case when p_canal = 'principal' then g.numero_principal else g.numero_cobranca end, 4) from emprestimo_cobranca_config g where g.user_id = dono), '') || '.' end, dono, dono) returning id into aviso;
  update emprestimo_comprovantes set notificacao_id = aviso where id = novo;
  return jsonb_build_object('ok', true, 'situacao', sit, 'tipo', tp, 'motivo', motivo, 'agradeceu', agradece);
end $function$;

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
    SELECT array_agg(d ORDER BY d) INTO abertos FROM lista_diaria_dias(alvo.primeiro, alvo.total, alvo.pula_domingo) d WHERE NOT d = ANY (alvo.pagos) AND d >= coalesce(alvo.conta_de, alvo.primeiro) AND d <= (now() AT TIME ZONE 'America/Sao_Paulo')::date;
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

CREATE OR REPLACE FUNCTION public.cobranca_alvos()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'alvos', coalesce((select jsonb_agg(a) from (select whats_numero(c.telefone) telefone, extract(epoch from min(g.cobranca_desde))::bigint desde
      from clientes c join emprestimo_cobranca_config g on g.user_id = c.user_id and g.cobranca_desde is not null
      where c.user_id = auth.uid() and c.cobrar_whats and c.cobrar_por = 'cobranca' and c.nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' and whats_numero(c.telefone) is not null group by 1) a), '[]'),
    'vistos', coalesce((select jsonb_agg(wa_id) from emprestimo_comprovantes where owner_id = auth.uid() and criada_em > now() - interval '5 days'), '[]')) $function$;

CREATE OR REPLACE FUNCTION public.comprovantes_alvos()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'alvos', coalesce((SELECT jsonb_agg(a) FROM (SELECT whats_numero(telefone) telefone, extract(epoch FROM min(desde))::bigint desde
      FROM listas_diarias WHERE owner_id = auth.uid() AND modo <> 'desligado' AND whats_numero(telefone) IS NOT NULL GROUP BY 1
      -- empréstimos cobrados pelo número principal; telefone que já tem lista de diárias continua só na lista
      UNION ALL SELECT whats_numero(c.telefone), extract(epoch FROM min(c.cobrar_desde))::bigint FROM clientes c
        WHERE c.user_id = auth.uid() AND c.cobrar_whats AND c.cobrar_por = 'principal' AND c.nome !~* '^\s*(natana?e?l|erlon)\M.*carlos' AND whats_numero(c.telefone) IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM listas_diarias l WHERE l.owner_id = auth.uid() AND l.modo <> 'desligado' AND whats_numero(l.telefone) = whats_numero(c.telefone)) GROUP BY 1) a), '[]'),
    'vistos', coalesce((SELECT jsonb_agg(wa_id) FROM (SELECT wa_id FROM comprovantes_pix WHERE owner_id = auth.uid() AND criada_em > now() - interval '5 days'
      UNION ALL SELECT wa_id FROM emprestimo_comprovantes WHERE owner_id = auth.uid() AND criada_em > now() - interval '5 days') w), '[]')) $function$;

CREATE OR REPLACE FUNCTION public.emprestimo_cobrancas_previa()
 RETURNS TABLE(dia date, para text, tem_numero boolean, ja_saiu boolean, texto text, hora integer, final text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select dia, para, numero is not null, ja_saiu, texto, hora,
    (select right(case when g.numero_cobranca is not null and exists (select 1 from clientes c where chave not like 'carlos:%' and c.id::text = split_part(chave, ':', 2) and c.cobrar_por = 'cobranca')
      then g.numero_cobranca else g.numero_principal end, 4) from emprestimo_cobranca_config g where g.user_id = auth.uid()) from (
    select d.dia, x.*, e.dia is not null ja_saiu, min(d.dia) over (partition by x.chave) primeiro,
      exists (select 1 from emprestimo_cobrancas s where s.chave = x.chave) saiu_alguma
    from (select (now() at time zone 'America/Manaus')::date + n dia from generate_series(0, 6) n) d
      cross join lateral emprestimo_cobrancas_do_dia(auth.uid(), d.dia) x
      left join emprestimo_cobrancas e on e.chave = x.chave and e.dia = d.dia
    where auth.uid() = '20021508-9edb-4f51-868d-75ebb2ae0215') t
  -- cliente: um aviso só por vencimento
  where chave not like 'cliente:%' or case when saiu_alguma then ja_saiu else dia = primeiro end
  order by dia, hora, para, chave
$function$;

CREATE OR REPLACE FUNCTION public.disparar_cobranca_emprestimos()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare dono constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; hoje date := (now() at time zone 'America/Manaus')::date; h int := extract(hour from now() at time zone 'America/Manaus'); r record; conv uuid; n int := 0; cfg emprestimo_cobranca_config; sit text;
begin
  select * into cfg from emprestimo_cobranca_config where user_id = dono;
  for r in select * from emprestimo_cobrancas_do_dia(dono, hoje) x where x.numero is not null and x.numero not like '%93161828'
      and case when x.hora = 9 then h between 9 and 18 else x.hora = case when h >= 21 then 21 when h >= 15 then 15 end end loop
    begin
      -- cada cliente sai pelo número escolhido nele ('pendente_cobranca' só o WhatsApp do Mozilla pega); avisos do Carlos: número de sempre
      sit := case when cfg.numero_cobranca is not null and r.chave not like 'carlos:%'
        and exists (select 1 from clientes where id = split_part(r.chave, ':', 2)::uuid and cobrar_por = 'cobranca') then 'pendente_cobranca' else 'pendente' end;
      if r.numero = cfg.numero_cobranca then continue; end if;
      -- cliente: um aviso só por vencimento (a chave tem a data); marcado em cima da hora, sai no dia em que marcou
      if r.chave like 'cliente:%' and exists (select 1 from emprestimo_cobrancas where chave = r.chave) then continue; end if;
      insert into emprestimo_cobrancas (chave, dia) values (r.chave, hoje) on conflict do nothing;
      if not found then continue; end if;
      select id into conv from whatsapp_conversas where owner_id = dono and chat_id = r.numero || '@c.us' limit 1;
      if conv is null then
        insert into whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, r.numero || '@c.us', r.numero, r.para) returning id into conv;
      end if;
      -- computador desligado desde as 15h: o aviso das 15h ainda está na fila, então o das 21h não entra (iria repetido)
      if exists (select 1 from whatsapp_mensagens where conversa_id = conv and texto = r.texto and status in ('pendente', 'pendente_cobranca', 'enviando')) then continue; end if;
      insert into whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo', r.texto, sit);
      n := n + 1;
    exception when others then raise warning 'cobrança de empréstimo %: %', r.chave, sqlerrm; -- uma que falhe não segura as outras; tenta de novo em 10 min
    end;
  end loop;
  if exists (select 1 from whatsapp_mensagens where owner_id = dono and status = 'pendente_cobranca' and criada_em < now() - interval '2 hours')
     and not exists (select 1 from notifications where target_user_id = dono and titulo = '⚠️ Cobrança parada no WhatsApp do Mozilla' and created_at > now() - interval '20 hours') then
    insert into notifications (titulo, mensagem, created_by, target_user_id) values ('⚠️ Cobrança parada no WhatsApp do Mozilla',
      'Tem cobrança esperando há mais de 2 horas. Abra o Mozilla com o WhatsApp conectado e este site aberto: ela sai sozinha.', dono, dono);
  end if;
  return n;
end $function$;

revoke all on function cobranca_comprovante(text, text, jsonb, text), emprestimo_cobrancas_previa() from public, anon;
grant execute on function cobranca_comprovante(text, text, jsonb, text), emprestimo_cobrancas_previa() to authenticated;
