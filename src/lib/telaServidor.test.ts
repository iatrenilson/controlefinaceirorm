import { describe, expect, it } from "vitest";
import { avisoDaConsulta, inicioDoDiaManaus } from "./telaServidor";

describe("tela Servidor", () => {
  it("o dia vira à meia-noite de Manaus", () => {
    expect(new Date(inicioDoDiaManaus(Date.parse("2026-12-29T03:59:00Z"))).toISOString()).toBe("2026-12-28T04:00:00.000Z");
    expect(new Date(inicioDoDiaManaus(Date.parse("2026-12-29T04:00:00Z"))).toISOString()).toBe("2026-12-29T04:00:00.000Z");
  });
  it("mostra o motivo em frase curta, sem detalhe técnico", () => {
    expect(avisoDaConsulta("feito", "")).toBe("");
    expect(avisoDaConsulta("feito", "nenhuma solicitação")).toBe("");
    expect(avisoDaConsulta("feito", "(documento não baixado: o Sinarm não entregou)")).toBe("Documento não baixou");
    expect(avisoDaConsulta("erro", "conta gov de outra pessoa (fulano); cookies: a.gov.br")).toBe("Abriu a conta gov.br de outra pessoa");
    expect(avisoDaConsulta("erro", "No tab with id: 1737357961.")).toBe("Interrompida no meio");
    expect(avisoDaConsulta("erro", "senha errada; cookies: x")).toBe("Senha errada");
    expect(avisoDaConsulta("erro", null)).toBe("Não deu certo");
  });
});
