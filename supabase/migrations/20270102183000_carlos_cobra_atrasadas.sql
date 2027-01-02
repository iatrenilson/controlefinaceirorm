-- Cobrança do Carlos (15h e 21h): junta os dias anteriores que ele não pagou, com a data e "em atraso" (2027-01-02, o
-- usuário: "o Carlos, o que tiver devendo, faça a cobrança a ele"). Dias antes de conta_de não entram.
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
      and d < p_dia and d >= coalesce(g.conta_de, g.primeiro) and not d = any (g.pagos)
      and not (g.pula_domingo and extract(isodow from p_dia) = 7)
      and (g.grupo is not null or exists (select 1 from c where c.id = g.cliente_id and c.cobrar_whats and c.nome ~* '^\s*(natana?e?l|erlon)\M.*carlos'))) i
  left join cfg on true cross join (values (15), (21)) x(h) group by h
$function$;
