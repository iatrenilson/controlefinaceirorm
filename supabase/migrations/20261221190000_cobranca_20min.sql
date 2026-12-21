-- Cobrança da Carteira CAC a cada 20 minutos (2026-12-21, o usuário: "1 hora está muito" e "coloca um tempo mais seguro").
-- Cada rodada coloca 1 cliente na fila (renovação primeiro; senão, uma oferta, no máximo 25 ofertas por dia).
SELECT cron.unschedule('cobranca-carteira') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cobranca-carteira');
SELECT cron.schedule('cobranca-carteira', '*/20 13-23 * * 1-6', $$SELECT public.disparar_cobranca_carteira()$$);
SELECT cron.unschedule('cobranca-carteira-noite') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cobranca-carteira-noite');
SELECT cron.schedule('cobranca-carteira-noite', '*/20 0 * * 0,2-6', $$SELECT public.disparar_cobranca_carteira()$$);
