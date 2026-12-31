import { describe, expect, it } from "vitest";
import { avisoDaConsulta, inicioDoDiaManaus, juntarEventos, lendoAgora, porConversa, porDia, porHora, textoDaMensagem, naoLida, conversasNovas } from "./telaServidor";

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
    expect(avisoDaConsulta("erro", "conta gov.br bloqueada (o cliente precisa desbloquear no gov.br)")).toBe("Conta gov.br bloqueada: fale com o cliente");
    expect(avisoDaConsulta("erro", "senha do gov.br não aceita (o cliente pode ter trocado)")).toBe("Senha errada: fale com o cliente para trocar");
    expect(avisoDaConsulta("erro", "o gov.br pediu confirmação: captcha Identifique-se no gov.br com:")).toMatch(/não deixou entrar/);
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
  it("mensagens por pessoa: quem falou por último em cima, na ordem dentro", () => {
    const m = (id: string, c: string, h: string) => ({ id, tipo: "chat", texto: id, criada_em: `2026-12-29T${h}:00Z`, whatsapp_conversas: { id: c, nome: c === "a" ? "Ana" : null, telefone: "559200000000" } });
    const r = porConversa([m("1", "a", "10:00"), m("2", "b", "11:00"), m("3", "a", "12:00")]);
    expect(r.map(c => [c.nome, c.msgs.map(x => x.id).join()])).toEqual([["Ana", "1,3"], ["559200000000", "2"]]);
  });
  it("áudio e foto em português", () => {
    expect([textoDaMensagem("ptt", "[audio]"), textoDaMensagem("image", "olha isso"), textoDaMensagem("chat", " oi "), textoDaMensagem("video:cac-em-dia.mp4", ""), textoDaMensagem(null, null)])
      .toEqual(["Áudio", "olha isso", "oi", "Vídeo", "Mensagem sem texto"]);
  });
  it("qual site está sendo lido", () => {
    expect(["sinarm", "sinarm: baixando o documento de novo", "sinarm lido", "login gov", null].map(lendoAgora)).toEqual(["sinarm", "sinarm", "portal", "portal", "portal"]);
  });
});

describe("mensagem lida na Central", () => {
  const m = (h: string, id = "a") => ({ criada_em: `2026-12-29T${h}:00Z`, whatsapp_conversas: { id } });
  it("lida some; mensagem nova da mesma pessoa e as de outra pessoa continuam", () => {
    const lidas = { a: Date.parse(m("10:00").criada_em) };
    expect(naoLida(m("10:00"), lidas)).toBe(false);
    expect(naoLida(m("10:01"), lidas)).toBe(true);
    expect(naoLida(m("09:00", "b"), lidas)).toBe(true);
    expect(naoLida(m("09:00"), undefined)).toBe(true);
  });
});

describe("conversasNovas", () => {
  const m = (id: string, h: string, de = "cliente") => ({ de, criada_em: `2026-12-29T${h}:00Z`, whatsapp_conversas: { id } });
  const l = [m("a", "10:00"), m("a", "10:01"), m("a", "10:02"), m("b", "11:00"), m("c", "09:00", "robo")];
  it("conta uma por pessoa, não por mensagem", () => expect(conversasNovas(l, 0, {}, null)).toBe(2));
  it("abriu na Central ou no WhatsApp: some uma", () => {
    expect(conversasNovas(l, 0, { a: Date.parse("2026-12-29T10:02:00Z") }, null)).toBe(1);
    expect(conversasNovas(l, 0, {}, new Set(["a"]))).toBe(1);
    expect(conversasNovas(l, 0, {}, new Set())).toBe(0);
  });
  it("mensagem nova depois de lida volta a contar", () => expect(conversasNovas(l, 0, { a: Date.parse("2026-12-29T10:01:00Z") }, null)).toBe(2));
  it("antes do Limpar não conta", () => expect(conversasNovas(l, Date.parse("2026-12-29T10:30:00Z"), {}, null)).toBe(1));
});
