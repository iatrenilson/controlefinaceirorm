-- 2026-12-27, o usuário: "tem que rodar no domingo sim" → oferta e renovação do CAC em Dia todos os dias, 9h às 21h de Manaus
select cron.schedule('cobranca-carteira', '*/20 13-23 * * *', 'SELECT public.disparar_cobranca_carteira()');
select cron.schedule('cobranca-carteira-noite', '*/20 0 * * *', 'SELECT public.disparar_cobranca_carteira()');
select cron.unschedule(jobname) from cron.job where jobname in ('cobranca-carteira-domingo-27', 'cobranca-carteira-domingo-27-fim');
