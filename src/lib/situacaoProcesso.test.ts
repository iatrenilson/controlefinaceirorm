import { describe, expect, it } from "vitest";
import { clienteNaEtapa, situacoesLidas, type EtapaCliente } from "./situacaoProcesso";

const p = (cliente_id: string, servico: string, status: string, descricao = "") => ({ cliente_id, servico, status, descricao });
const etapas = (st: string | null, lida?: ReturnType<typeof situacoesLidas> extends Map<string, infer L> ? L : never) =>
  (["doc", "pagar", "analise", "ok", "negado"] as EtapaCliente[]).filter(e => clienteNaEtapa(st, lida, e));

describe("etapa do cliente (Clientes Armas e Central Passarinho)", () => {
  const l = situacoesLidas([p("pagar", "Emitir Guia de Tráfego", "Aguardando Pagamento"), p("neg", "Concessão de Registro", "Indeferido"),
    p("dois", "Autorização de Aquisição", "Em análise"), p("rasc", "Concessão de Registro", "Aguardando documentação", "Rascunho"),
    p("ini", "Emitir Guia de Tráfego", "Iniciado")]);
  it("aguardando pagamento fica à parte; indeferido vai para pendência", () => {
    expect(etapas("gtanalise", l.get("pagar"))).toEqual(["pagar"]);
    // pagou um e deve outro do mesmo serviço: está em análise
    const x = situacoesLidas([p("a", "Emitir Guia de Tráfego", "Aguardando Pagamento"), p("a", "Emitir Guia de Tráfego", "Em análise")]);
    expect(etapas("gtanalise", x.get("a"))).toEqual(["analise"]);
    expect(etapas("analise", l.get("neg"))).toEqual(["negado"]);
  });
  it("dois serviços aparecem nas duas etapas; rascunho e iniciado não contam", () => {
    expect(etapas("gt", l.get("dois"))).toEqual(["doc", "analise"]);
    expect(etapas("doc", l.get("rasc"))).toEqual(["doc"]);
    expect(etapas("completo", l.get("ini"))).toEqual(["ok"]);
    expect(etapas(null)).toEqual(["doc"]);
  });
});
