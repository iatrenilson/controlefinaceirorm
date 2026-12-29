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

// pagar: dos que estão andando, os que só esperam o pagamento da taxa
export type SituacaoLida = { andando: Set<SituacaoEmAnalise>; pagar: Set<SituacaoEmAnalise>; negados: Map<SituacaoEmAnalise, string> };

// Por cliente: serviços em andamento e serviços negados (sem outro pedido igual andando)
export function situacoesLidas(procs: { cliente_id: string; servico: string; status: string; descricao: string }[]) {
  const saida = new Map<string, SituacaoLida>(), pagos = new Set<string>();
  for (const p of procs) {
    const sit = situacaoDoServico(p.servico || "");
    if (!sit) continue;
    const s = saida.get(p.cliente_id) ?? { andando: new Set(), pagar: new Set(), negados: new Map() };
    if (processoEmAndamento(p.status, p.descricao)) { s.andando.add(sit); if (/^\s*aguardando pag/i.test(p.status)) s.pagar.add(sit); else pagos.add(p.cliente_id + sit); }
    else if (/^\s*(indeferid|arquivad|cancelad)/i.test(p.status || "")) s.negados.set(sit, p.status.trim());
    saida.set(p.cliente_id, s);
  }
  for (const [id, s] of saida) for (const a of s.andando) { s.negados.delete(a); if (pagos.has(id + a)) s.pagar.delete(a); }
  return saida;
}

// Etapa do cliente (as caixinhas no topo de Clientes Armas). A Central Passarinho usa esta mesma conta (2026-12-29, o
// usuário viu 27 num lugar e 26 no outro). Quem só espera o
// pagamento da taxa fica à parte ("não era para estar em análise")
export type EtapaCliente = "doc" | "pagar" | "analise" | "ok" | "negado";
const ETAPA_DA_SITUACAO: Record<string, EtapaCliente> = { doc: "doc", docaut: "doc", doccraf: "doc", docrencraf: "doc", gt: "doc",
  analise: "analise", autor: "analise", craf: "analise", rencraf: "analise", gtanalise: "analise", deferido: "ok", completo: "ok" };
export function clienteNaEtapa(status: string | null | undefined, lida: SituacaoLida | undefined, etapa: EtapaCliente) {
  const st = status ?? "doc", negado = !!lida?.negados.get(st as SituacaoEmAnalise);
  if (etapa === "negado") return negado;
  if (etapa === "pagar") return !!lida?.pagar.size;
  // o cliente com dois serviços andando aparece nos dois
  const soFaltaPagar = !!lida?.pagar.has(st as SituacaoEmAnalise);
  return (!negado && !soFaltaPagar && ETAPA_DA_SITUACAO[st] === etapa) || (etapa === "analise" && !!lida && [...lida.andando].some(a => !lida.pagar.has(a)));
}

// Portal PF "Deferida" sem o documento (2026-12-28, guia do Luciel): aprovada, mas a impressora ainda apagada; o documento
// só sai em "Concluído". Continua no "Consultar todos" por até 15 dias. Mesma regra em criarConsultaGeral (site-funcs.js).
export const esperandoDocumento = (p: { status?: string | null; origem?: string | null; servico?: string | null; documento_guardado_em?: string | null; status_desde?: string | null }, agora = Date.now()) =>
  p.origem === "portal" && /^\s*deferid/i.test(p.status || "") && !p.documento_guardado_em && !/aquisi/i.test(p.servico || "")
  && !!p.status_desde && agora - new Date(p.status_desde).getTime() < 15 * 86400000;

// "Consultar todos" (2026-12-28, o usuário pediu): quem deu entrada primeiro é consultado primeiro. A fila segue o
// pedido_em, então cada cliente leva 1 ms a mais. Só contam os processos que entram na consulta; sem data vai para o fim
export function naOrdemDeEntrada<T extends { cliente_id: string }>(pedidos: T[], procs: { cliente_id: string; data_solicitacao?: string | null }[], agora = Date.now()) {
  const entrada = new Map<string, number>();
  for (const p of procs) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(p.data_solicitacao || "");
    if (m) entrada.set(p.cliente_id, Math.min(entrada.get(p.cliente_id) ?? Infinity, Date.UTC(+m[3], +m[2] - 1, +m[1])));
  }
  const de = (p: T) => entrada.get(p.cliente_id) ?? 9e15;
  return [...pedidos].sort((a, b) => de(a) - de(b)).map((p, i) => ({ ...p, pedido_em: new Date(agora + i).toISOString() }));
}

// Taxa (GRU) sem baixa há mais de 15 dias = pedido abandonado, por desistência do cliente ou erro no pedido (2026-12-27, regra do usuário): não entra no
// "Consultar todos". Conta do pedido ou da última mudança de situação, o que for mais novo.
export const DIAS_TAXA_SEM_BAIXA = 15;
export const desistiuDaTaxa = (p: { status?: string | null; gru?: string | null; data_solicitacao?: string | null; status_mudou_em?: string | null }, agora = Date.now()) => {
  const st = String(p.status || "").trim();
  if (!/^aguardando pag/i.test(st) && !(/^iniciad/i.test(st) && /aguardando pag/i.test(p.gru || ""))) return false;
  const m = String(p.data_solicitacao || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return false;
  const desde = Math.max(new Date(+m[3], +m[2] - 1, +m[1]).getTime(), p.status_mudou_em ? new Date(p.status_mudou_em).getTime() : 0);
  return agora - desde > (DIAS_TAXA_SEM_BAIXA + 1) * 86400000; // +1: o dia do pedido não conta
};
