-- "Consultar todos": quem consulta é o computador onde o botão foi apertado, e só ele (2026-12-28, o usuário pediu).
-- maquina = identidade do computador (passarinho_computadores.maquina); vazia = clique sem a Passarinho (ex.: celular),
-- aí atende quem está com a chave "Pedidos" ligada
ALTER TABLE public.pedidos_atualizacao ADD COLUMN IF NOT EXISTS maquina text;
NOTIFY pgrst, 'reload schema';
