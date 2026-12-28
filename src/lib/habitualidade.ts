// Habitualidade do atirador (2026-12-28, o usuário pediu o aviso no CAC em Dia): até quando fazer os treinos do ciclo.
// - CR de antes de 27/12/2023 (Portaria 166 COLOG; IN DG/PF 311/2025, art. 22, § 8º): o ciclo fecha todo ano em 27/12.
// - CR depois disso: 12 meses contados da data em que o CR saiu (ex.: saiu em 08/04/2026, fazer até 08/04/2027).
// O mesmo cálculo está em scripts/avisos-vencimento.mjs (aviso no celular): mudou aqui, mude lá.
// saiu: data do CR (vazia quando só se sabe que é CR antigo)
export interface CicloHabitualidade { saiu: string; inicio: string; fim: string; dias: number; total: number; antigo: boolean; }
const DIA = 86400000, CORTE = Date.UTC(2023, 11, 27);
const lerData = (s?: string) => { const m = /(\d{2})\/(\d{2})\/(\d{4})(?!.*\d{2}\/\d{2}\/\d{4})/.exec(s || ""); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : null; };
const maisAnos = (t: number, n: number) => { const d = new Date(t), a = d.getUTCFullYear() + n, m = d.getUTCMonth(); return Math.min(Date.UTC(a, m, d.getUTCDate()), Date.UTC(a, m + 1, 0)); }; // 29/02 vira 28/02
const br = (t: number) => new Date(t).toISOString().slice(0, 10).split("-").reverse().join("/");

export function cicloHabitualidade(docs: { tipo: string; data_expedicao?: string; data_validade?: string }[], agora = new Date()): CicloHabitualidade | null {
  const hoje = Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate());
  // data em que o CR saiu; sem ela, 3 anos antes da validade (prazo do CR novo). Com mais de um CR vale o mais antigo.
  const saidas = docs.filter(d => d.tipo === "cr").flatMap(d => {
    const exp = lerData(d.data_expedicao), val = lerData(d.data_validade);
    const t = exp ?? (val === null ? null : maisAnos(val, -3) > hoje ? 0 : maisAnos(val, -3)); // validade a mais de 3 anos: CR antigo, de 10 anos
    return t === null || t > hoje ? [] : [t];
  });
  if (!saidas.length) return null;
  const saiu = Math.min(...saidas), antigo = saiu < CORTE, base = antigo ? CORTE : saiu;
  let n = 1; while (maisAnos(base, n) < hoje) n++;
  const inicio = maisAnos(base, n - 1), fim = maisAnos(base, n);
  return { saiu: saiu ? br(saiu) : "", inicio: br(inicio), fim: br(fim), dias: Math.round((fim - hoje) / DIA), total: Math.round((fim - inicio) / DIA), antigo };
}
