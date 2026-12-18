-- Caixa de entrada "Atendimento" do WhatsApp (2026-12-18, o usuário pediu para continuar a conversa e fechar a venda
-- pelo site). A Passarinho, no WhatsApp Web do computador com a chave "Pedidos" ligada, grava cada mensagem aqui e
-- envia as que o usuário escreve no site (status 'pendente'). Cada conta só vê as próprias conversas.
CREATE TABLE IF NOT EXISTS public.whatsapp_conversas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  chat_id text NOT NULL,                         -- id da conversa no WhatsApp (ex.: 1234@lid)
  telefone text,
  nome text,
  cliente_id uuid REFERENCES public.declaracao_clientes(id) ON DELETE SET NULL,
  etapa text NOT NULL DEFAULT 'novo',            -- novo, orcamento, documentos, fechado, perdido
  robo_pausado boolean NOT NULL DEFAULT false,   -- "assumir conversa": o robô não responde nela
  nao_lidas integer NOT NULL DEFAULT 0,
  ultima_msg text,
  ultima_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, chat_id)
);
CREATE TABLE IF NOT EXISTS public.whatsapp_mensagens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  conversa_id uuid NOT NULL REFERENCES public.whatsapp_conversas(id) ON DELETE CASCADE,
  de text NOT NULL CHECK (de IN ('cliente', 'robo', 'eu')),
  texto text NOT NULL DEFAULT '',
  tipo text NOT NULL DEFAULT 'chat',
  wa_id text,
  status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'pendente', 'enviando', 'enviada', 'erro')),
  erro text,
  criada_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_mensagens_wa_id ON public.whatsapp_mensagens (owner_id, wa_id) WHERE wa_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS whatsapp_mensagens_conversa ON public.whatsapp_mensagens (conversa_id, criada_em);
CREATE INDEX IF NOT EXISTS whatsapp_mensagens_pendentes ON public.whatsapp_mensagens (owner_id, status) WHERE status = 'pendente';
CREATE INDEX IF NOT EXISTS whatsapp_conversas_ultima ON public.whatsapp_conversas (owner_id, ultima_em DESC);

ALTER TABLE public.whatsapp_conversas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_mensagens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS whatsapp_conversas_dono ON public.whatsapp_conversas;
CREATE POLICY whatsapp_conversas_dono ON public.whatsapp_conversas FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS whatsapp_mensagens_dono ON public.whatsapp_mensagens;
CREATE POLICY whatsapp_mensagens_dono ON public.whatsapp_mensagens FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid() AND EXISTS (SELECT 1 FROM public.whatsapp_conversas c WHERE c.id = conversa_id AND c.owner_id = auth.uid()));
REVOKE ALL ON public.whatsapp_conversas, public.whatsapp_mensagens FROM anon;

NOTIFY pgrst, 'reload schema';
