// Regras da tela Servidor (src/pages/Servidor.tsx)

// meia-noite de Manaus (UTC-4, sem horário de verão), qualquer que seja o fuso do computador
export const inicioDoDiaManaus = (ms: number) => Math.floor((ms - 4 * 3600000) / 86400000) * 86400000 + 4 * 3600000;

// a mensagem que a Passarinho grava vira uma frase curta; detalhe técnico (cookies, nº da aba) não aparece
export function avisoDaConsulta(status: string, mensagem: string | null): string {
  const m = String(mensagem || "").trim();
  if (status === "feito") return /documento não baixado/i.test(m) ? "Documento não baixou" : "";
  if (/duas etapas/i.test(m)) return "O gov.br pediu o código do cliente";
  if (/n[aã]o deixou entrar|pediu confirma[cç][aã]o: (captcha|digite)/i.test(m)) return "O gov.br não deixou entrar: fale com o cliente para trocar a senha";
  if (/^conta gov\.br bloqueada/i.test(m)) return "Conta gov.br bloqueada: fale com o cliente";
  if (/^senha do gov\.br/i.test(m)) return "Senha errada: fale com o cliente para trocar";
  if (/conta gov de outra pessoa/i.test(m)) return "Abriu a conta gov.br de outra pessoa";
  if (/no tab with id|no window with id|interrompid/i.test(m)) return "Interrompida no meio";
  if (/fora do ar/i.test(m)) return "Site da Polícia Federal fora do ar";
  const curta = m.split(/;|\s\(/)[0].trim().slice(0, 90);
  return curta ? curta[0].toUpperCase() + curta.slice(1) : "Não deu certo";
}

// o que a Passarinho está lendo agora, pela anotação que ela grava no pedido enquanto consulta
export const lendoAgora = (mensagem: string | null): "sinarm" | "portal" => /^sinarm(?! lido)/i.test(String(mensagem || "").trim()) ? "sinarm" : "portal";

// avisos internos do WhatsApp (criptografia, grupo, apagada) não são mensagem de ninguém
export const MENSAGEM_INTERNA = ["protocol", "e2e_notification", "notification_template", "gp2", "biz_content_placeholder", "ciphertext"];

export type Coluna = { t: number; a: number; b: number };
// últimas 24 horas, uma coluna por hora cheia (a última é a hora de agora)
export function porHora(msgs: { de: string; criada_em: string }[], agora: number): Coluna[] {
  const H = 3600000, fim = Math.floor(agora / H) * H;
  const cols = Array.from({ length: 24 }, (_, i) => ({ t: fim - (23 - i) * H, a: 0, b: 0 }));
  for (const m of msgs) {
    const t = Date.parse(m.criada_em);
    if (t > agora) continue; // marcada para depois
    const c = cols[23 - (fim - Math.floor(t / H) * H) / H];
    if (c) c[m.de === "cliente" ? "a" : "b"]++;
  }
  return cols;
}
// últimos 14 dias de Manaus: a = consultados, b = não consultados
export function porDia(peds: { status: string; mensagem?: string | null; atualizado_em: string | null }[], agora: number): Coluna[] {
  const D = 86400000, hoje = inicioDoDiaManaus(agora);
  const cols = Array.from({ length: 14 }, (_, i) => ({ t: hoje - (13 - i) * D, a: 0, b: 0 }));
  for (const p of peds) {
    if (p.status !== "feito" && (p.status !== "erro" || p.mensagem === "consulta geral parada")) continue;
    const c = cols[13 - (hoje - inicioDoDiaManaus(Date.parse(p.atualizado_em || ""))) / D];
    if (c) c[p.status === "feito" ? "a" : "b"]++;
  }
  return cols;
}

export type Evento = { t: number; tipo: "ok" | "erro" | "pedido" | "cliente" | "robo" | "mudou" | "doc"; texto: string; vezes: number };
// registro ao vivo: do mais novo para o mais antigo, juntando repetidos seguidos ("Fulano mandou mensagem ×4")
export function juntarEventos(l: Omit<Evento, "vezes">[], agora: number, max = 40): Evento[] {
  const r: Evento[] = [];
  for (const e of l.filter(x => x.t && x.t <= agora + 60000).sort((x, y) => y.t - x.t)) {
    const u = r[r.length - 1];
    if (u && u.texto === e.texto) u.vezes++;
    else if (r.length === max) break;
    else r.push({ ...e, vezes: 1 });
  }
  return r;
}

const TIPO_MSG: Record<string, string> = { ptt: "Áudio", audio: "Áudio", image: "Foto", sticker: "Figurinha", video: "Vídeo", document: "Documento", vcard: "Contato", location: "Localização", album: "Fotos", poll: "Enquete" };
// áudio, foto e afins ficam gravados como "[audio]"; a tela mostra em português
export function textoDaMensagem(tipo: string | null, texto: string | null): string {
  const t = String(texto || "").trim(), nome = TIPO_MSG[String(tipo || "").split(":")[0]];
  return t && !/^\[[^\]]*\]$/.test(t) ? t : nome || t.replace(/^\[|\]$/g, "") || "Mensagem sem texto";
}
export type MsgLida = { id: string; tipo: string | null; texto: string | null; criada_em: string; whatsapp_conversas: { id: string; nome: string | null; telefone: string | null } | null };
export type Conversa = { id: string; nome: string; telefone: string; msgs: MsgLida[] };
// até que mensagem de cada pessoa o usuário já leu na Central (clicou no nome): id da conversa → hora da última lida
export type Lidas = Record<string, number>;
export const naoLida = (m: { criada_em: string; whatsapp_conversas: { id: string } | null }, lidas: Lidas | undefined) => Date.parse(m.criada_em) > (lidas?.[m.whatsapp_conversas?.id || "?"] ?? 0);
// "Conversas novas" (2026-12-29, o usuário: "cada conversa aparece um; abriu a conversa, um some"): uma por pessoa que
// escreveu depois de "desde" e que ele ainda não abriu, nem na Central (lidas) nem no WhatsApp (fora de naoAbertas)
export function conversasNovas(msgs: { de: string; criada_em: string; whatsapp_conversas: { id: string } | null }[], desde: number, lidas: Lidas | undefined, naoAbertas: Set<string> | null): number {
  return new Set(msgs.filter(m => m.de === "cliente" && Date.parse(m.criada_em) >= desde && naoLida(m, lidas)
    && (!naoAbertas || naoAbertas.has(m.whatsapp_conversas?.id || "?"))).map(m => m.whatsapp_conversas?.id || "?")).size;
}
// uma linha por pessoa, quem falou por último em cima; as mensagens de cada uma na ordem em que chegaram
export function porConversa(msgs: MsgLida[]): Conversa[] {
  const m = new Map<string, Conversa>();
  for (const x of [...msgs].sort((a, b) => Date.parse(b.criada_em) - Date.parse(a.criada_em))) {
    const c = x.whatsapp_conversas, id = c?.id || "?";
    if (!m.has(id)) m.set(id, { id, nome: c?.nome || c?.telefone || "Sem nome", telefone: c?.telefone || "", msgs: [] });
    m.get(id)!.msgs.unshift(x);
  }
  return [...m.values()];
}
