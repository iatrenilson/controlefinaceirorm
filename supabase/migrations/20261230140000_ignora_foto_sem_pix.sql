-- Foto que não tem nada de pagamento (print, meme) não vira "comprovante para conferir" (2026-12-30, o usuário: "Sim, ignora").
-- Só vale quando o site manda o texto de todas as leituras (leuTudo, em src/lib/lerPix.ts).
-- Se tiver qualquer sinal de pagamento, mesmo sem dar para ler o Pix, continua pedindo para conferir.
create or replace function public.tem_sinal_de_pix(p text) returns boolean language sql immutable set search_path to 'public' as $f$
  select coalesce(p, '') ~* '\mpix\M|comprovante|transfer[eê]n|transa[cç]|pagamento|pagador|recebedor|benefici|destin[oa]|\mvalor\M|\mbanco\M|nubank|mercado pago|picpay|bradesco|ita[uú]\M|santander|\mcaixa\M|\minter\M|\mcpf\M|\mcnpj\M|R\s?\$|\d,\d{2}\M|E\d{8}20\d{6}' $f$;
do $mig$
declare f regprocedure := 'public.comprovante_registrar(text,text,jsonb)'::regprocedure; d text := pg_get_functiondef(f);
  v1 text := $a$THEN motivo := 'é de outra cobrança';$a$;
  n1 text := $b$THEN motivo := 'é de outra cobrança';
  ELSIF coalesce(p->>'erro', '') = '' AND coalesce((p->>'leuTudo')::boolean, false) AND NOT coalesce((p->>'pix')::boolean, false) AND NOT tem_sinal_de_pix(p->>'texto') THEN sit := 'outro'; motivo := 'foto sem nada de Pix';$b$;
begin
  if position('tem_sinal_de_pix' in d) > 0 then return; end if;
  if position(v1 in d) = 0 then raise exception 'trecho não encontrado'; end if;
  execute replace(d, v1, n1);
end $mig$;
