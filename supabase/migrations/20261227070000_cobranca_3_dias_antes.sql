-- Mensal, 20 dias e quinzenal: a cobrança sai às 9h, 3 dias antes do vencimento, uma vez só (2026-12-27, pedido do usuário).
-- Diário: continua no dia. Marcou ou pôs o telefone faltando menos de 3 dias: sai no mesmo dia.
create or replace function public.emprestimo_cobrancas_do_dia(p_dono uuid, p_dia date)
returns table (chave text, para text, numero text, texto text, hora int) language sql stable security definer set search_path to 'public' as $f$
  with cfg as (select * from emprestimo_cobranca_config where user_id = p_dono),
  c as (select id, nome, telefone, data_pagamento venc, parcelas, parcela_atual, periodicidade, valor, coalesce(juros, 0) juros, cobrar_whats,
      initcap(btrim(regexp_replace(nome, '\s+(-|ind\M).*$', '', 'i'))) quem,
      valor * coalesce(juros, 0) / 100 acresc, valor * (1 + coalesce(juros, 0) / 100) total,
      valor * (1 + coalesce(juros, 0) / 100) / greatest(coalesce(parcelas, 1), 1) parcela
    from clientes where user_id = p_dono)
  select 'cliente:' || id || ':' || venc, quem, whats_numero(telefone),
    'Olá, ' || quem || E'! Tudo bem?\n\n' ||
    case when periodicidade = 'diario' and parcelas > 1 then
      'Passando para lembrar do pagamento diário de ' || reais_br(parcela) || ' (dia ' || (parcelas - parcela_atual + 1) || ' de ' || parcelas || '), com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', que ainda está em aberto.\n\n'
    else
      'Passando para lembrar que o pagamento no valor de ' || reais_br(parcela) || ' vence em ' || to_char(venc, 'DD/MM/YYYY') || E'.\n\n' ||
      case when acresc > 0 and coalesce(parcelas, 1) <= 1 then 'Caso prefira pagar somente o acréscimo, o valor é de ' || reais_br(acresc) || E'.\n\n' else '' end
    end ||
    E'Se já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', 9
  from c where cobrar_whats and nome !~* '^\s*(natanal|erlon)\M.*carlos' and p_dia between venc - case when periodicidade = 'diario' then 0 else 3 end and venc
  union all
  -- diárias do Carlos: do próximo dia a pagar até o último dia do contrato, mais o valor fixo dos já inclusos
  select 'carlos:' || h, 'Carlos', max(whats_numero(telefone_carlos)),
    'Olá, Carlos! Passando para lembrar ' || case when count(*) > 1 then 'das diárias' else 'da diária' end || ' do dia ' || to_char(p_dia, 'DD/MM') || E':\n\n' ||
    string_agg('• ' || item || ': ' || reais_br(v), E'\n' order by ordem, item) ||
    case when count(*) > 1 then E'\n\n*Total: ' || reais_br(sum(round(v, 2))) || '*' else '' end, h
  from (
    select 1 ordem, regexp_replace(quem, '\s*di[aá]ria\s*$', '', 'i') item, parcela v from c
      where cobrar_whats and nome ~* '^\s*(natanal|erlon)\M.*carlos' and p_dia between venc and venc + greatest(coalesce(parcela_atual, 1), 1) - 1
    union all select 2, 'Clientes já inclusos', valor_diaria from cfg where ligado and valor_diaria > 0) i
  left join cfg on true cross join (values (15), (21)) x(h) group by h
$f$;

create or replace function public.emprestimo_cobrancas_previa()
returns table (dia date, para text, tem_numero boolean, ja_saiu boolean, texto text, hora int) language sql stable security definer set search_path to 'public' as $f$
  select dia, para, numero is not null, ja_saiu, texto, hora from (
    select d.dia, x.*, e.dia is not null ja_saiu, min(d.dia) over (partition by x.chave) primeiro,
      exists (select 1 from emprestimo_cobrancas s where s.chave = x.chave) saiu_alguma
    from (select (now() at time zone 'America/Manaus')::date + n dia from generate_series(0, 6) n) d
      cross join lateral emprestimo_cobrancas_do_dia(auth.uid(), d.dia) x
      left join emprestimo_cobrancas e on e.chave = x.chave and e.dia = d.dia
    where auth.uid() = '20021508-9edb-4f51-868d-75ebb2ae0215') t
  -- cliente: um aviso só por vencimento
  where chave not like 'cliente:%' or case when saiu_alguma then ja_saiu else dia = primeiro end
  order by dia, hora, para, chave
$f$;

create or replace function public.disparar_cobranca_emprestimos() returns int
language plpgsql security definer set search_path to 'public' as $f$
declare dono constant uuid := '20021508-9edb-4f51-868d-75ebb2ae0215'; hoje date := (now() at time zone 'America/Manaus')::date; h int := extract(hour from now() at time zone 'America/Manaus'); r record; conv uuid; n int := 0;
begin
  for r in select * from emprestimo_cobrancas_do_dia(dono, hoje) x where x.numero is not null and x.numero not like '%93161828'
      and case when x.hora = 9 then h between 9 and 18 else x.hora = case when h >= 21 then 21 when h >= 15 then 15 end end loop
    begin
      -- cliente: um aviso só por vencimento (a chave tem a data); marcado em cima da hora, sai no dia em que marcou
      if r.chave like 'cliente:%' and exists (select 1 from emprestimo_cobrancas where chave = r.chave) then continue; end if;
      insert into emprestimo_cobrancas (chave, dia) values (r.chave, hoje) on conflict do nothing;
      if not found then continue; end if;
      select id into conv from whatsapp_conversas where owner_id = dono and chat_id = r.numero || '@c.us' limit 1;
      if conv is null then
        insert into whatsapp_conversas (owner_id, chat_id, telefone, nome) values (dono, r.numero || '@c.us', r.numero, r.para) returning id into conv;
      end if;
      -- computador desligado desde as 15h: o aviso das 15h ainda está na fila, então o das 21h não entra (iria repetido)
      if exists (select 1 from whatsapp_mensagens where conversa_id = conv and texto = r.texto and status in ('pendente', 'enviando')) then continue; end if;
      insert into whatsapp_mensagens (owner_id, conversa_id, de, texto, status) values (dono, conv, 'robo', r.texto, 'pendente');
      n := n + 1;
    exception when others then raise warning 'cobrança de empréstimo %: %', r.chave, sqlerrm; -- uma que falhe não segura as outras; tenta de novo em 10 min
    end;
  end loop;
  return n;
end $f$;
