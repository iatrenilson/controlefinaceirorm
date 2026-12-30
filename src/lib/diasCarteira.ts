// "Dar ou tirar dias" do CAC em Dia (2026-12-30, o usuário: "quando eu quiser zerar os dias, não está tendo como fazer")
// "7" soma 7, "-10" tira 10, "0" zera; tirar tudo o que tinha também zera (null = sem dias, carteira bloqueada)
export function lerDias(txt: string): number | null {
  const m = txt.trim().match(/^([+\-–−]?)\s*(\d{1,3})(\s*dias?)?$/i);
  if (!m) return null;
  const n = Number(m[2]) * (m[1] && m[1] !== "+" ? -1 : 1);
  return Math.abs(n) > 400 ? null : n || 0;
}
export function novaValidade(pagaAte: string | null | undefined, dias: number, agora = Date.now()): Date | null {
  if (dias === 0) return null;
  const t = Math.max(Date.parse(pagaAte ?? "") || 0, agora) + dias * 86400000;
  return t > agora ? new Date(t) : null;
}
