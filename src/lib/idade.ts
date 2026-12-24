// Idade em anos completos, pela data de nascimento (AAAA-MM-DD ou DD/MM/AAAA). Vazio se a data não vale.
export function idadeEmAnos(nascimento?: string | null, hoje = new Date()): string {
  const s = (nascimento ?? "").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s), br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (!iso && !br) return "";
  const [a, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : [+br![3], +br![2], +br![1]];
  const fezEsteAno = hoje.getMonth() + 1 > m || (hoje.getMonth() + 1 === m && hoje.getDate() >= d);
  const anos = hoje.getFullYear() - a - (fezEsteAno ? 0 : 1);
  return anos >= 0 && anos < 130 ? `${anos} ${anos === 1 ? "ano" : "anos"}` : "";
}
