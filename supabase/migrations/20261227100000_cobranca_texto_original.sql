-- Cobrança com o texto original (o do botão de copiar), antes e depois do vencimento, e o mesmo modelo para o Carlos (2026-12-27).
create or replace function public.emprestimo_cobrancas_do_dia(p_dono uuid, p_dia date)
returns table (chave text, para text, numero text, texto text, hora int) language sql stable security definer set search_path to 'public' as $f$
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
  from c where cobrar_whats and nome !~* '^\s*(natanal|erlon)\M.*carlos' and p_dia >= venc - case when periodicidade = 'diario' then 0 else 3 end
  union all
  -- diárias do Carlos: do próximo dia a pagar até o último dia do contrato, mais o valor fixo dos já inclusos
  select 'carlos:' || h, 'Carlos', max(whats_numero(telefone_carlos)),
    E'Olá, Carlos! Tudo bem?\n\nPassando para lembrar que o pagamento ' || case when count(*) > 1 then 'das diárias' else 'da diária' end || ', com vencimento em ' || to_char(p_dia, 'DD/MM/YYYY') || E', ainda está em aberto:\n\n' ||
    string_agg('• ' || item || ': ' || reais_br(v), E'\n' order by ordem, item) ||
    case when count(*) > 1 then E'\n\n*Total: ' || reais_br(sum(round(v, 2))) || '*' else '' end ||
    E'\n\nSe já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', h
  from (
    select 1 ordem, regexp_replace(quem, '\s*di[aá]ria\s*$', '', 'i') item, parcela v from c
      where cobrar_whats and nome ~* '^\s*(natanal|erlon)\M.*carlos' and p_dia between venc and venc + greatest(coalesce(parcela_atual, 1), 1) - 1
    union all select 2, 'Clientes já inclusos', valor_diaria from cfg where ligado and valor_diaria > 0) i
  left join cfg on true cross join (values (15), (21)) x(h) group by h
$f$;
