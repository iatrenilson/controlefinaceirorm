import { describe, expect, it } from "vitest";
import { avisoDaConsulta, inicioDoDiaManaus, juntarEventos, lendoAgora, porDia, porHora } from "./telaServidor";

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
  it("mensagens por hora: 24 colunas, sem as marcadas para depois nem as velhas", () => {
    const agora = Date.parse("2026-12-29T03:30:00Z");
    const c = porHora([{ de: "cliente", criada_em: "2026-12-29T03:10:00Z" }, { de: "robo", criada_em: "2026-12-29T02:59:00Z" },
      { de: "eu", criada_em: "2026-12-28T04:00:00Z" }, { de: "cliente", criada_em: "2026-12-28T03:59:00Z" }, { de: "robo", criada_em: "2026-12-29T03:45:00Z" }], agora);
    expect(c).toHaveLength(24);
    expect([c[23].a, c[23].b, c[22].b, c[0].b]).toEqual([1, 0, 1, 1]);
    expect(c.reduce((n, x) => n + x.a + x.b, 0)).toBe(3);
  });
  it("consultas por dia de Manaus", () => {
    const c = porDia([{ status: "feito", atualizado_em: "2026-12-29T03:12:00Z" }, { status: "erro", mensagem: "x", atualizado_em: "2026-12-28T03:12:00Z" },
      { status: "erro", mensagem: "consulta geral parada", atualizado_em: "2026-12-29T03:12:00Z" }, { status: "feito", atualizado_em: "2026-12-01T03:12:00Z" }], Date.parse("2026-12-29T03:30:00Z"));
    expect([c[13].a, c[13].b, c[12].b]).toEqual([1, 0, 1]);
    expect(c.reduce((n, x) => n + x.a + x.b, 0)).toBe(2);
  });
  it("registro: ordena, junta repetidos seguidos e ignora o futuro", () => {
    const e = juntarEventos([{ t: 1, tipo: "ok", texto: "A" }, { t: 3, tipo: "cliente", texto: "B" }, { t: 2, tipo: "cliente", texto: "B" }, { t: 1e9, tipo: "robo", texto: "C" }], 10);
    expect(e.map(x => [x.texto, x.vezes])).toEqual([["B", 2], ["A", 1]]);
  });
  it("qual site está sendo lido", () => {
    expect(["sinarm", "sinarm: baixando o documento de novo", "sinarm lido", "login gov", null].map(lendoAgora)).toEqual(["sinarm", "sinarm", "portal", "portal", "portal"]);
  });
});
