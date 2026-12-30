-- O usuário corrigiu o nome de NATANAL para NATANAEL (2026-12-30): a cobrança do Carlos acha o cliente pelo nome; aceita os dois.
do $mig$
declare f regprocedure; d text;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%(natanal|erlon)%' loop
    d := pg_get_functiondef(f);
    execute replace(d, '(natanal|erlon)', '(natana?e?l|erlon)');
  end loop;
end $mig$;
