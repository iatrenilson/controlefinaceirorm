-- Na cobrança o cliente é chamado sem a anotação do cadastro: "JEFERSON IND" -> "Jeferson"
create or replace function public.emprestimo_cobrancas_do_dia(p_dono uuid, p_dia date)
returns table (chave text, para text, numero text, texto text, hora int) language sql stable security definer set search_path to 'public' as $f$
  with cfg as (select * from emprestimo_cobranca_config where user_id = p_dono),
  c as (select id, nome, telefone, data_pagamento venc, parcelas, parcela_atual, periodicidade, valor, coalesce(juros, 0) juros, cobrar_whats,
      initcap(btrim(regexp_replace(nome, '\s+(-|ind\M).*$', '', 'i'))) quem,
      valor * coalesce(juros, 0) / 100 acresc, valor * (1 + coalesce(juros, 0) / 100) total,
      valor * (1 + coalesce(juros, 0) / 100) / greatest(coalesce(parcelas, 1), 1) parcela
    from clientes where user_id = p_dono)
  select 'cliente:' || id, quem, whats_numero(telefone),
    'Olá, ' || quem || E'! Tudo bem?\n\n' ||
    case when periodicidade = 'diario' and parcelas > 1 then
      'Passando para lembrar do pagamento diário de ' || reais_br(parcela) || ' (dia ' || (parcelas - parcela_atual + 1) || ' de ' || parcelas || '), com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', que ainda está em aberto.\n\n'
    else
      'Passando para lembrar que o pagamento no valor de ' || reais_br(parcela) || ', com vencimento em ' || to_char(venc, 'DD/MM/YYYY') || E', ainda está em aberto.\n\n' ||
      case when acresc > 0 and coalesce(parcelas, 1) <= 1 then 'Caso prefira pagar somente o acréscimo, o valor é de ' || reais_br(acresc) || E'.\n\n' else '' end
    end ||
    E'Se já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊', 9
  from c where cobrar_whats and nome !~* '^\s*(natanal|erlon)\M.*carlos' and venc = p_dia
  union all
  -- diárias do Carlos: do próximo dia a pagar até o último dia do contrato
  select 'carlos:' || c.id || ':' || h, 'Carlos', whats_numero(cfg.telefone_carlos),
    'Olá, Carlos! Passando para lembrar da diária do *' || regexp_replace(quem, '\s*di[aá]ria\s*$', '', 'i') || '* do dia ' || to_char(p_dia, 'DD/MM') || ': *' || reais_br(parcela) || '*.', h
  from c left join cfg on true cross join (values (15), (21)) v(h) where cobrar_whats and nome ~* '^\s*(natanal|erlon)\M.*carlos' and p_dia between venc and venc + greatest(coalesce(parcela_atual, 1), 1) - 1
  union all
  select 'carlos:diaria:' || h, 'Carlos', whats_numero(telefone_carlos),
    'Olá, Carlos! Passando para lembrar da diária do dia ' || to_char(p_dia, 'DD/MM') || ' dos clientes já inclusos: *' || reais_br(valor_diaria) || '*.', h
  from cfg cross join (values (15), (21)) v(h) where ligado and valor_diaria > 0
$f$;
