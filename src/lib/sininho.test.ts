import { describe, expect, it } from "vitest";
import { abaDoAviso, precisaDeVoce } from "./sininho";

describe("abaDoAviso", () => {
  it("problema na conta gov.br do cliente fica em Gov", () => {
    for (const t of ["🔒 Conta gov.br bloqueada: FULANO", "🔑 Senha do gov.br errada: FULANO", "🔑 Gov.br não deixou entrar: FULANO", "⚠️ Não deu para consultar: FULANO"])
      expect(abaDoAviso(t)).toBe("processos");
  });
  it("cada assunto na sua aba", () => {
    const casos: Record<string, string[]> = {
      whatsapp: ["💬 WhatsApp: FULANO precisa de atendimento", "💬 WhatsApp: Conta gov.br bloqueada: ajuda", "⚠️ Mensagem travada: FULANO", "⚠️ Cobrança parada no WhatsApp do Mozilla", "✅ WhatsApp da cobrança ligado: final 0000"],
      pagamentos: ["💰 Pix recebido: FULANO, R$ 27,00", "💰 Confirmar pagamento: FULANO", "🧾 Comprovante repetido: FULANO", "🧾 Não consegui conferir o pagamento: FULANO", "❌ Não pagou: FULANO"],
      processos: ["✅ Consulta feita: FULANO", "✅ Processo deferido: FULANO", "❌ Processo indeferido: FULANO", "✅ Processo concluído: FULANO", "📲 FULANO pediu a consulta do processo", "🔑 FULANO informou o acesso gov.br", "🔎 Cliente do link pronto para consultar: FULANO", "⚠️ Não consultado: FULANO"],
      cac: ["🔄 Pedido de renovação: FULANO", "🔗 Confirme se é o mesmo cliente: FULANO", "📤 FULANO enviou o CR", "🆕 Novo CAC em Dia pelo link: FULANO", "📨 Cliente avisado: FULANO"],
    };
    for (const [aba, ts] of Object.entries(casos)) for (const t of ts) expect([t, abaDoAviso(t)]).toEqual([t, aba]);
  });
  it("número vermelho conta só o que depende de você", () => {
    for (const t of ["💬 WhatsApp: FULANO precisa de atendimento", "🧾 Conferir comprovante: FULANO", "🔄 Pedido de renovação: FULANO", "título novo"]) expect(precisaDeVoce(t)).toBe(true);
    for (const t of ["📤 FULANO enviou o CR", "🗑️ FULANO apagou o CR", "📨 Cliente avisado: FULANO", "✅ Consulta feita: FULANO"]) expect(precisaDeVoce(t)).toBe(false);
  });
});
