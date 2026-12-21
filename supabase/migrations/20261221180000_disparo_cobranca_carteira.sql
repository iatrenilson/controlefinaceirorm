-- Cobrança da Carteira CAC sem o atraso do relógio do GitHub (2026-12-21: o agendamento do GitHub não rodou nenhuma
-- vez de manhã). Igual aos avisos de processo: o próprio banco chama o robô (cobranca-carteira.yml, workflow_dispatch)
-- de hora em hora, das 9h às 21h de Manaus (13h–01h UTC), segunda a sábado. Usa a mesma chave do GitHub no cofre.
CREATE OR REPLACE FUNCTION public.disparar_cobranca_carteira()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tok text;
BEGIN
  SELECT decrypted_secret INTO tok FROM vault.decrypted_secrets WHERE name = 'github_dispatch_token' LIMIT 1;
  IF tok IS NULL OR tok = '' THEN RETURN; END IF;
  PERFORM net.http_post(
    url := 'https://api.github.com/repos/iatrenilson/controlefinaceirorm/actions/workflows/cobranca-carteira.yml/dispatches',
    body := '{"ref":"main","inputs":{"simular":"false"}}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || tok, 'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28', 'User-Agent', 'passarinho-cobranca', 'Content-Type', 'application/json'));
END; $$;
REVOKE ALL ON FUNCTION public.disparar_cobranca_carteira() FROM public, anon, authenticated;

SELECT cron.unschedule('cobranca-carteira') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cobranca-carteira');
SELECT cron.schedule('cobranca-carteira', '12 13-23 * * 1-6', $$SELECT public.disparar_cobranca_carteira()$$);
SELECT cron.unschedule('cobranca-carteira-noite') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cobranca-carteira-noite');
SELECT cron.schedule('cobranca-carteira-noite', '12 0,1 * * 0,2-6', $$SELECT public.disparar_cobranca_carteira()$$);
