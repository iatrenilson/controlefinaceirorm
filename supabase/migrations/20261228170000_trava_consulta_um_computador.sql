-- Trava do "Consultar todos": só o computador onde o botão foi apertado (maquina) consegue pegar o cliente (2026-12-28,
-- o usuário: "você está abrindo as coisas em dois cantos"). executor = quem pegou. Versão antiga da Passarinho não diz
-- quem é: só passa se o escritório não tem outro computador ligado.
ALTER TABLE public.pedidos_atualizacao ADD COLUMN IF NOT EXISTS executor text;
CREATE OR REPLACE FUNCTION public.pedido_so_no_computador()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.status = 'pendente' THEN NEW.executor := NULL; RETURN NEW; END IF;
  IF NEW.status = 'rodando' AND OLD.status = 'pendente' AND NEW.automatico AND OLD.maquina IS NOT NULL THEN
    IF NEW.executor IS NOT NULL THEN
      IF NEW.executor <> OLD.maquina THEN RETURN NULL; END IF;
    ELSIF EXISTS (SELECT 1 FROM public.passarinho_computadores pc JOIN public.declaracao_clientes c ON c.owner_id = pc.owner_id
                  WHERE c.id = NEW.cliente_id AND pc.maquina <> OLD.maquina AND pc.visto_em > now() - interval '3 minutes') THEN
      RETURN NULL;
    END IF;
  END IF;
  RETURN NEW;
END; $function$;
REVOKE ALL ON FUNCTION public.pedido_so_no_computador() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pedido_so_no_computador ON public.pedidos_atualizacao;
CREATE TRIGGER pedido_so_no_computador BEFORE UPDATE ON public.pedidos_atualizacao FOR EACH ROW EXECUTE FUNCTION public.pedido_so_no_computador();
NOTIFY pgrst, 'reload schema';
