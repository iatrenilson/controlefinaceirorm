// Regras da tela Servidor (src/pages/Servidor.tsx)

// meia-noite de Manaus (UTC-4, sem horário de verão), qualquer que seja o fuso do computador
export const inicioDoDiaManaus = (ms: number) => Math.floor((ms - 4 * 3600000) / 86400000) * 86400000 + 4 * 3600000;

// a mensagem que a Passarinho grava vira uma frase curta; detalhe técnico (cookies, nº da aba) não aparece
export function avisoDaConsulta(status: string, mensagem: string | null): string {
  const m = String(mensagem || "").trim();
  if (status === "feito") return /documento não baixado/i.test(m) ? "Documento não baixou" : "";
  if (/duas etapas/i.test(m)) return "O gov.br pediu o código do cliente";
  if (/conta gov de outra pessoa/i.test(m)) return "Abriu a conta gov.br de outra pessoa";
  if (/no tab with id|no window with id|interrompid/i.test(m)) return "Interrompida no meio";
  if (/fora do ar/i.test(m)) return "Site da Polícia Federal fora do ar";
  const curta = m.split(/;|\s\(/)[0].trim().slice(0, 90);
  return curta ? curta[0].toUpperCase() + curta.slice(1) : "Não deu certo";
}
