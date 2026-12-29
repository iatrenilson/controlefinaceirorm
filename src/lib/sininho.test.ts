import { describe, expect, it } from "vitest";
import { abaDoAviso } from "./sininho";

describe("abaDoAviso", () => {
  it("problema na conta gov.br do cliente fica em Gov", () => {
    for (const t of ["🔒 Conta gov.br bloqueada: FULANO", "🔑 Senha do gov.br errada: FULANO", "🔑 Gov.br não deixou entrar: FULANO", "⚠️ Não deu para consultar: FULANO"])
      expect(abaDoAviso(t)).toBe("processos");
  });
  it("cliente chamando continua em Atender", () => {
    expect(abaDoAviso("💬 WhatsApp: FULANO precisa de atendimento")).toBe("atender");
    expect(abaDoAviso("🔄 Pedido de renovação: FULANO")).toBe("atender");
    expect(abaDoAviso("💬 WhatsApp: Conta gov.br bloqueada: ajuda")).toBe("atender");
  });
});
