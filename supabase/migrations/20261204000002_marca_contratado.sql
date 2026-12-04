-- Dados do contratado (contrato) / outorgado (procuração) por conta (2026-12-04, o usuário viu a procuração de outra
-- conta saindo com o nome dele): o admin continua com os do app_config; cada outra conta guarda os dela aqui, junto
-- com a marca (mesma regra: cada conta só vê e muda a própria linha)
ALTER TABLE public.marca_conta ADD COLUMN IF NOT EXISTS contratado jsonb;
NOTIFY pgrst, 'reload schema';
