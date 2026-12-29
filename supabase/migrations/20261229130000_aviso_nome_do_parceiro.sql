-- Aviso de cadastro pelo link de um parceiro diz qual é o parceiro (2026-12-29, o usuário pediu)
do $mig$
declare d text := pg_get_functiondef('public.criar_carteira_publica(text,text,uuid,text)'::regprocedure);
  velho text := $a$values ('🆕 Novo CAC em Dia pelo link de um parceiro: ' || nome, 'Cadastro pelo link de uma conta parceira. Veja em CAC em Dia.', passarinho, passarinho);$a$;
  novo text := $b$values ('🆕 Novo CAC em Dia pelo link de ' || coalesce((select nullif(btrim(p.nome), '') from public.profiles p where p.user_id = dono limit 1), 'um parceiro') || ': ' || nome,
      'Cadastro pelo link do parceiro ' || coalesce((select nullif(btrim(p.nome), '') from public.profiles p where p.user_id = dono limit 1), '(conta sem nome)') || '. Veja em CAC em Dia.', passarinho, passarinho);$b$;
begin
  if position(velho in d) = 0 then raise exception 'texto antigo não encontrado'; end if;
  execute replace(d, velho, novo);
end $mig$;

-- avisos que já estão no sino: mesmo nome, criado junto com a carteira
update public.notifications n
set titulo = '🆕 Novo CAC em Dia pelo link de ' || btrim(p.nome) || ': ' || c.nome,
    mensagem = 'Cadastro pelo link do parceiro ' || btrim(p.nome) || '. Veja em CAC em Dia.'
from public.carteira_clientes c join public.profiles p on p.user_id = c.owner_id
where n.titulo ~ 'pelo link de um parceiro: ' and n.titulo like '%: ' || c.nome
  and n.created_at between c.created_at - interval '5 seconds' and c.created_at + interval '5 seconds'
  and coalesce(btrim(p.nome), '') <> '';
