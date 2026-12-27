// Responsável pelo cliente em Clientes Armas (2026-12-23, o usuário pediu: presta serviço para outros despachantes e quer
// ver de longe de quem é o cliente). Vazio = cliente do próprio escritório: na conta do dono do sistema aparece como
// PASSARINHO; nas outras contas fica sem faixa.
export const RESPONSAVEL_PADRAO = "PASSARINHO";
const COR_PADRAO = "bg-[#0f4a32] text-white shadow-[inset_0_-2px_0_#c9a24a]"; // verde-garrafa com fio dourado embaixo (o usuário escolheu; dourado cheio amarelava a tela e cinza sumia)
const CORES = [
  "bg-violet-700 text-violet-50", "bg-teal-700 text-teal-50", "bg-orange-700 text-orange-50", "bg-sky-700 text-sky-50",
  "bg-pink-700 text-pink-50", "bg-lime-700 text-lime-50", "bg-red-800 text-red-50", "bg-indigo-600 text-indigo-50",
  "bg-amber-700 text-amber-50", "bg-slate-500 text-white",
];

// Cor escolhida pelo usuário para um nome
const COR_FIXA: Record<string, string> = { RICARDO: "bg-sky-300 text-sky-950" }; // azul clarinho (2026-12-27)

export const limparResponsavel = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim().toUpperCase();

// Nomes já usados, com a quantidade de clientes e uma cor para cada um. A cor sai do próprio nome, para não mudar quando
// entra outro responsável; só pula para a seguinte se já estiver em uso.
export function responsaveisDe(clientes: { responsavel?: string }[]): Map<string, { cor: string; n: number }> {
  const contagem = new Map<string, number>();
  for (const c of clientes) {
    const nome = limparResponsavel(c.responsavel);
    if (nome) contagem.set(nome, (contagem.get(nome) ?? 0) + 1);
  }
  const saida = new Map<string, { cor: string; n: number }>(), usadas = new Set<number>();
  const doDono = contagem.get(RESPONSAVEL_PADRAO);
  if (doDono) saida.set(RESPONSAVEL_PADRAO, { cor: COR_PADRAO, n: doDono }); // sempre o primeiro
  for (const nome of [...contagem.keys()].sort((a, b) => a.localeCompare(b, "pt-BR"))) {
    if (nome === RESPONSAVEL_PADRAO) continue;
    if (COR_FIXA[nome]) { saida.set(nome, { cor: COR_FIXA[nome], n: contagem.get(nome)! }); continue; }
    let i = [...nome].reduce((h, l) => (h * 31 + l.charCodeAt(0)) >>> 0, 7) % CORES.length;
    if (usadas.size < CORES.length) while (usadas.has(i)) i = (i + 1) % CORES.length;
    usadas.add(i);
    saida.set(nome, { cor: CORES[i], n: contagem.get(nome)! });
  }
  return saida;
}
