-- Clientes Armas: nome de quem é o responsável pelo cliente (serviço prestado para outro despachante). Vazio = cliente do
-- próprio escritório. Só aparece para o dono, em Clientes Armas.
ALTER TABLE public.declaracao_clientes ADD COLUMN IF NOT EXISTS responsavel text;
NOTIFY pgrst, 'reload schema';
