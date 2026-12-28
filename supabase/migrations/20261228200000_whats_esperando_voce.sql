-- Quadro "Esperando você" no WhatsApp Web (2026-12-28, o usuário: "quando você responde meus clientes, eu não vejo a
-- mensagem e ela fica perdida"). Lista quem só recebeu resposta automática (robô, ou a saudação do WhatsApp Business) e
-- ainda não teve resposta escrita por ele. atendido_em: "Resolvido" (volta se o cliente escrever de novo) ou 'infinity'
-- ("Não mostrar mais").
ALTER TABLE public.whatsapp_conversas ADD COLUMN IF NOT EXISTS atendido_em timestamptz;

DROP FUNCTION IF EXISTS public.whats_esperando();
CREATE OR REPLACE FUNCTION public.whats_esperando()
RETURNS TABLE (id uuid, chat_id text, telefone text, nome text, cliente text, mensagem text, tipo text, desde timestamptz, ultima timestamptz, atendido_em timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH m AS (
    SELECT x.conversa_id, x.de, x.texto, x.tipo, x.status, x.criada_em,
      -- gravado como "eu" mas é automático: menu em lista (saudação do celular, menu do robô) ou cópia do que o robô mandou
      (x.de = 'eu' AND ((x.texto ~ '(^|\n)\s*\*?1\*?\s*[.)–-]' AND x.texto ~ '\n\s*\*?2\*?\s*[.)–-]' AND x.texto ~* 'op[cç](ões|oes|ão|ao)|posso te ajudar|servi[cç]os? voc[eê] precisa')
        OR EXISTS (SELECT 1 FROM whatsapp_mensagens r WHERE r.conversa_id = x.conversa_id AND r.de = 'robo' AND r.texto = x.texto
                   AND abs(extract(epoch FROM r.criada_em - x.criada_em)) < 300))) AS auto
    FROM whatsapp_mensagens x
    WHERE x.owner_id = auth.uid() AND x.criada_em > now() - interval '30 days'
      AND x.tipo NOT IN ('protocol', 'e2e_notification', 'notification_template', 'gp2', 'biz_content_placeholder')
  ), g AS (
    SELECT conversa_id,
      max(criada_em) FILTER (WHERE de = 'eu' AND NOT auto AND tipo NOT IN ('interactive', 'buttons_response')) AS humano,
      max(criada_em) FILTER (WHERE auto OR (de = 'robo' AND status = 'ok')) AS robo,
      max(criada_em) FILTER (WHERE de = 'cliente') AS cli
    FROM m GROUP BY conversa_id
  )
  SELECT c.id, c.chat_id, c.telefone, c.nome, d.nome, u.texto, u.tipo, p.desde, g.cli, c.atendido_em
  FROM g JOIN whatsapp_conversas c ON c.id = g.conversa_id
  LEFT JOIN declaracao_clientes d ON d.id = c.cliente_id
  CROSS JOIN LATERAL (SELECT m.texto, m.tipo FROM m WHERE m.conversa_id = c.id AND m.de = 'cliente' ORDER BY m.criada_em DESC LIMIT 1) u
  CROSS JOIN LATERAL (SELECT min(m.criada_em) AS desde FROM m WHERE m.conversa_id = c.id AND m.de = 'cliente'
    AND m.criada_em > greatest(coalesce(g.humano, '-infinity'), coalesce(c.atendido_em, '-infinity'))) p
  WHERE c.owner_id = auth.uid()
    AND g.cli > now() - interval '15 days'
    AND g.cli > coalesce(g.humano, '-infinity') AND g.robo > coalesce(g.humano, '-infinity')
    AND g.cli > coalesce(c.atendido_em, '-infinity')
  ORDER BY g.cli DESC LIMIT 100
$$;
REVOKE ALL ON FUNCTION public.whats_esperando() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.whats_esperando() TO authenticated;
NOTIFY pgrst, 'reload schema';
