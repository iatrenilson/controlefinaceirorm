// Qual situação do cliente corresponde a cada processo lido na Polícia Federal. A mudança automática é feita no banco
// (supabase/migrations/20261224000000_situacao_automatica.sql); aqui ficam as MESMAS regras, para a tela mostrar o
// segundo serviço em andamento e o indeferido. Mudou lá, mude aqui.
export type SituacaoEmAnalise = "rencraf" | "gtanalise" | "autor" | "craf" | "analise";

export function situacaoDoServico(servico: string): SituacaoEmAnalise | null {
  if (/renova.*(craf|arma)/i.test(servico)) return "rencraf";
  if (/guia/i.test(servico)) return "gtanalise";
  if (/aquisi/i.test(servico)) return "autor";
  if (/registrar arma/i.test(servico)) return "craf";
  if (/concess|revalida/i.test(servico)) return "analise";
  return null;
}
export const processoEmAndamento = (status: string, descricao: string) =>
  /^\s*(em an|pronto para an|aguardando pag|aguardando corre)/i.test(status || "") && !/rascunho/i.test(descricao || "");

export type SituacaoLida = { andando: Set<SituacaoEmAnalise>; negados: Map<SituacaoEmAnalise, string> };

// Por cliente: serviços em andamento e serviços negados (sem outro pedido igual andando)
export function situacoesLidas(procs: { cliente_id: string; servico: string; status: string; descricao: string }[]) {
  const saida = new Map<string, SituacaoLida>();
  for (const p of procs) {
    const sit = situacaoDoServico(p.servico || "");
    if (!sit) continue;
    const s = saida.get(p.cliente_id) ?? { andando: new Set(), negados: new Map() };
    if (processoEmAndamento(p.status, p.descricao)) s.andando.add(sit);
    else if (/^\s*(indeferid|arquivad|cancelad)/i.test(p.status || "")) s.negados.set(sit, p.status.trim());
    saida.set(p.cliente_id, s);
  }
  for (const s of saida.values()) for (const a of s.andando) s.negados.delete(a);
  return saida;
}
