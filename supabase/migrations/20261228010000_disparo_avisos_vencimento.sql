-- Avisos de vencimento e habitualidade às 9h, 13h e 18h de Manaus: o horário do GitHub atrasava horas e a rodada da
-- manhã nunca caía de manhã. Mesmo jeito da cobrança da carteira: o banco aciona o GitHub na hora certa.
CREATE OR REPLACE FUNCTION public.disparar_avisos_vencimento()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE tok text;
BEGIN
  SELECT decrypted_secret INTO tok FROM vault.decrypted_secrets WHERE name = 'github_dispatch_token' LIMIT 1;
  IF tok IS NULL OR tok = '' THEN RETURN; END IF;
  PERFORM net.http_post(
    url := 'https://api.github.com/repos/iatrenilson/controlefinaceirorm/actions/workflows/avisos-vencimento.yml/dispatches',
    body := '{"ref":"main","inputs":{"so_admin":"false","simular":"false"}}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28', 'User-Agent', 'passarinho-avisos', 'Content-Type', 'application/json'));
END; $function$;
REVOKE ALL ON FUNCTION public.disparar_avisos_vencimento() FROM PUBLIC, anon, authenticated;
SELECT cron.schedule('avisos-vencimento', '0 13,17,22 * * *', 'SELECT public.disparar_avisos_vencimento()');
