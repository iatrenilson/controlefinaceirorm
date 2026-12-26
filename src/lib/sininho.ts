// Sininho separado por assunto (2026-12-26, o usuário: "preciso de organização na parte de notificações, está ficando
// tudo junto"): em 14 dias eram 345 avisos, 211 deles "Consulta feita", escondendo quem esperava resposta.
import { differenceInCalendarDays, format, parseISO } from "date-fns";

export interface AvisoSino { id: string; titulo: string; mensagem: string; created_at: string; lida: boolean; }
export type AbaSino = "atender" | "processos" | "vencimentos" | "cac";

// Título desconhecido cai em "Atender": melhor aparecer demais do que ficar escondido
export const abaDoAviso = (titulo: string): AbaSino => {
  const t = titulo || "";
  if (/Consulta feita|Consultado:|Consultando:|Consulta geral|Processo (in)?deferido/i.test(t)) return "processos";
  if (/^📤 .+ enviou |^🗑️? .+ apagou |^🆕 Nov[ao] (Carteira CAC|CAC em Dia)|Cliente avisado|Avisos de rotina/i.test(t)) return "cac";
  return "atender";
};

const doc = (titulo: string) => {
  const m = titulo.match(/^(📤|🗑️?) (.+?) (enviou|apagou) (?:um |o |a |os |as )?(.+)$/u);
  return m ? { cliente: m[2], enviou: m[3] === "enviou", tipo: m[4] } : null;
};

export interface LinhaSino { chave: string; aviso: AvisoSino; todos: AvisoSino[]; titulo: string; detalhe?: string; }
export interface DiaSino { dia: string; linhas: LinhaSino[]; }

const contar = (tipos: string[]) => {
  const n = new Map<string, number>();
  tipos.forEach(t => n.set(t, (n.get(t) || 0) + 1));
  return [...n].map(([t, q]) => (q > 1 ? `${t} (${q})` : t)).join(", ");
};

const nomeDoDia = (iso: string, hoje: Date) => {
  const d = parseISO(iso), dif = differenceInCalendarDays(hoje, d);
  return dif <= 0 ? "Hoje" : dif === 1 ? "Ontem" : format(d, "dd/MM/yyyy");
};

// Um bloco por dia. No mesmo dia, viram uma linha só: os documentos que o mesmo cliente enviou e apagou, e as consultas
// repetidas do mesmo cliente (fica a mais nova). A linha carrega todos os avisos, para "lido" e "limpar" valerem em todos.
export const agruparSino = (avisos: AvisoSino[], hoje = new Date()): DiaSino[] => {
  const dias: DiaSino[] = [];
  const linhas = new Map<string, LinhaSino>();
  for (const a of [...avisos].sort((x, y) => y.created_at.localeCompare(x.created_at))) {
    const dia = nomeDoDia(a.created_at, hoje), d = doc(a.titulo);
    const chave = `${dia}|` + (d ? `doc|${d.cliente}` : /Consulta feita: /.test(a.titulo) ? a.titulo : a.id);
    const ja = linhas.get(chave);
    if (ja) { ja.todos.push(a); continue; }
    const linha: LinhaSino = { chave, aviso: a, todos: [a], titulo: a.titulo.replace(/^[^\p{L}\p{N}]+/u, "").replace(/^(WhatsApp|Consulta feita): /, "") };
    linhas.set(chave, linha);
    let bloco = dias.find(b => b.dia === dia);
    if (!bloco) dias.push(bloco = { dia, linhas: [] });
    bloco.linhas.push(linha);
  }
  for (const l of linhas.values()) {
    if (l.todos.length < 2) continue;
    const docs = l.todos.map(a => doc(a.titulo));
    if (docs[0]) {
      const env = docs.filter(x => x?.enviou).map(x => x!.tipo), apg = docs.filter(x => x && !x.enviou).map(x => x!.tipo);
      l.titulo = `${docs[0].cliente} mexeu nos documentos`;
      l.detalhe = [env.length && `Enviou: ${contar(env)}`, apg.length && `Apagou: ${contar(apg)}`].filter(Boolean).join("\n");
    } else l.detalhe = `Consultado ${l.todos.length} vezes neste dia; esta é a mais nova.`;
  }
  return dias;
};
