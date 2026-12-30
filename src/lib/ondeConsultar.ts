// Onde o "Consultar todos os processos" roda (2026-12-30, o usuário: "consultar pelo servidor ou pelo computador", para
// poder pedir pelo celular). Servidor = o computador da conta com a chave "Pedidos" ligada.
export interface Computador { maquina: string; nome: string | null; atende: boolean; visto_em: string; }
export interface Servidor { maquina: string; nome: string; ligado: boolean; visto: number; }

// a Passarinho dá sinal a cada minuto; com mais de 3 minutos sem sinal, está desligado
export function acharServidor(pcs: Computador[], agora = Date.now()): Servidor | null {
  const c = pcs.filter(x => x.atende).sort((a, b) => Date.parse(b.visto_em) - Date.parse(a.visto_em))[0];
  if (!c) return null;
  const visto = Date.parse(c.visto_em);
  return { maquina: c.maquina, nome: c.nome?.trim() || "Servidor", ligado: agora - visto < 3 * 60000, visto };
}
// este computador: só com a Passarinho instalada (no celular não tem)
export const esteComputador = () => (document.documentElement.dataset.passarinho && localStorage.getItem("passarinhoMaquina")) || null;
