// Conversa com o programinha do Windows que abre a pasta do cliente e guarda PDFs nela (scripts/abrir-pasta, 2026-12-26).
// O site não enxerga as pastas do computador: ele chama passarinho-pasta: e o programa procura a pasta pelo nome.
export const primeiroNome = (nome: string) =>
  nome.replace(/\([^)]*\)/g, " ").trim().split(/\s+/)[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

let ligado = false, nomes: string[] = [];
// Clientes Armas avisa se pode usar (administrador no Windows) e quem são os clientes: muitas pastas têm só o primeiro
// nome; se ele é único na lista, o programa não precisa perguntar.
export function configurarPasta(ativo: boolean, lista: string[]) { ligado = ativo; nomes = lista; }

export function chamarPasta(nome: string, extra = "", clientes = nomes) {
  const p = primeiroNome(nome);
  const unico = clientes.filter(n => primeiroNome(n) === p).length <= 1;
  window.location.href = `passarinho-pasta:?u=${unico ? 1 : 0}${extra}&n=${encodeURIComponent(nome)}`;
}

// Baixa o PDF e manda o programa levar de Downloads para a pasta do cliente (o usuário: "tô tendo que ficar procurando o
// caminho"). assinar: dentro da subpasta "Assinar". Devolve false se aqui não dá (outra conta, celular, sem nome).
export function guardarNaPasta(blob: Blob, arquivo: string, cliente: string, assinar: boolean): boolean {
  if (!ligado || !cliente.trim()) return false;
  const nome = arquivo.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  setTimeout(() => chamarPasta(cliente, `&a=guardar&s=${assinar ? 1 : 0}&f=${encodeURIComponent(nome)}`), 500);
  return true;
}
