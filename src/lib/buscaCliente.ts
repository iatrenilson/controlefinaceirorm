// Pesquisa de cliente igual à de Laudos, usada em todo o site: sem acento e sem diferença de maiúscula,
// por qualquer parte do nome, pelas palavras do nome ("dalcles souza") pelo CPF (com ou sem pontos)
// ou pelo telefone.

export const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const cpfValido = (n: string) => {
  if (n.length !== 11 || /^(\d)\1+$/.test(n)) return false;
  const dv = (k: number) => { let s = 0; for (let i = 0; i < k; i++) s += +n[i] * (k + 1 - i); return ((s * 10) % 11) % 10; };
  return dv(9) === +n[9] && dv(10) === +n[10];
};

// Telefone (2026-12-24, o usuário pediu): bastam os 4 últimos números, e o número inteiro também acha por eles, porque o
// cadastro pode estar sem o DDD, sem o 9 ou com +55. CPF inteiro digitado não vale como final de telefone.
export function casaTelefone(telefone: string | null | undefined, busca: string): boolean {
  const tel = (telefone || "").replace(/\D/g, ""), dig = busca.replace(/\D/g, "");
  if (tel.length < 8 || dig.length < 4 || /\p{L}/u.test(busca)) return false;
  if (dig.length >= 5 && tel.includes(dig)) return true;
  return (dig.length === 4 || (dig.length >= 8 && !cpfValido(dig))) && tel.endsWith(dig.slice(-4));
}

// -1 = não serve; 0 = nome começa com o texto (marcações como "(PARADO)" não contam); 1 = cada palavra digitada
// começa uma palavra do nome; 2 = o texto aparece no meio do nome; 3 = CPF; 4 = telefone
function ordem(nome: string, cpf: string | null | undefined, busca: string, telefone?: string | null): number {
  const q = semAcento(busca.trim());
  if (!q) return 0;
  const nm = semAcento(nome || "");
  if (nm.replace(/^(\([^)]*\)\s*)+/, "").startsWith(q)) return 0;
  const palavras = nm.split(/[^a-z0-9]+/);
  const partes = q.split(/[^a-z0-9]+/).filter(Boolean);
  if (partes.length && partes.every(p => palavras.some(w => w.startsWith(p)))) return 1;
  if (nm.includes(q)) return 2;
  const dig = busca.replace(/\D/g, "");
  return dig.length >= 3 && (cpf || "").replace(/\D/g, "").includes(dig) ? 3 : casaTelefone(telefone, busca) ? 4 : -1;
}

// Para filtrar listas (mantém a ordem da lista)
export function casaComBusca(nome: string, cpf: string | null | undefined, busca: string, telefone?: string | null): boolean {
  return ordem(nome, cpf, busca, telefone) >= 0;
}

// Para escolher um cliente: filtra e põe primeiro quem começa com o texto digitado
export function buscarClientes<T extends { nome: string; cpf?: string | null; telefone?: string | null }>(lista: T[], busca: string): T[] {
  if (!busca.trim()) return lista;
  return lista.map(c => ({ c, o: ordem(c.nome, c.cpf, busca, c.telefone) })).filter(x => x.o >= 0).sort((a, b) => a.o - b.o).map(x => x.c);
}
