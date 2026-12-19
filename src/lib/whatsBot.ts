// Atendimento automático do WhatsApp (2026-12-18, o usuário pediu, sem IA e sem custo): respostas que o usuário escreve
// na tela WhatsApp do site; a Passarinho, no WhatsApp Web do notebook, responde os clientes com elas.
// A MESMA regra está em whatsapp.js da extensão (Passarinho): mudou aqui, muda lá.

import { passoFluxo, type Fluxo, type BlocoFluxo } from "./whatsMotor";
export type { Fluxo, BlocoFluxo, OpcaoFluxo } from "./whatsMotor";

export type TipoAssunto = "texto" | "andamento" | "atendente";
export interface Assunto { id: string; titulo: string; palavras: string; resposta: string; tipo: TipoAssunto }
export interface ConfigWhats {
  ligado: boolean;
  saudacao: string;        // primeira mensagem (e quando o cliente manda "oi", "menu"…); {menu} = a lista numerada
  assuntos: Assunto[];
  naoEntendi: string;      // quando não reconhece o assunto (avisa no sino)
  semCadastro: string;     // pediu o andamento, mas o número não está no cadastro
  pausaMinutos: number;    // depois de responder, espera este tempo antes de mandar a saudação de novo para o mesmo contato
  quietoMinutos: number;   // você escreveu na conversa há menos que isso: o robô não responde (você está atendendo)
  enquete: boolean;        // o menu ({menu}) vai como enquete do WhatsApp: o cliente toca na opção (2026-12-18)
  enqueteTitulo: string;
  // ── comportamento (2026-12-18, o usuário: "tá muito cru", como nos CRMs de WhatsApp)
  horarioAtivo: boolean;   // usar horário de atendimento
  horario: Dia[];          // 0 = domingo … 6 = sábado (fuso de Manaus)
  dentroModo: "robo" | "silencio";            // no horário: o robô responde, ou fica quieto (você atende)
  foraModo: "ausencia" | "robo" | "silencio"; // fora do horário: mensagem de ausência + menu, robô normal, ou nada
  ausencia: string;        // mensagem de fora do horário; {horario} = os horários, {menu} = o menu
  atrasoMin: number;       // segundos antes de responder (sorteado entre min e max)
  atrasoMax: number;
  digitando: boolean;      // mostra "digitando…" antes de responder
  limiteRespostas: number; // respostas do robô por conversa (no período de "pausa"); depois passa para você. 0 = sem limite
  quem: "todos" | "naoSalvos"; // responder todo mundo ou só números que não estão salvos na agenda do WhatsApp
  ignorar: string;         // números que o robô nunca responde (um por linha ou separados por vírgula)
  avisarSino: boolean;     // avisar no sino quando o cliente precisa de você
  naoEntendiModo: "quieto" | "mensagem"; // mensagem que não é opção do menu: o robô fica quieto (padrão) ou manda "não entendi"
  retroHoras: number;      // responde também mensagens que ficaram sem resposta nas últimas X horas (0 = não)
  devolverHoras: number;   // conversa assumida volta sozinha para o robô depois de X horas sem você escrever nela (0 = nunca)
  fluxo?: Fluxo;           // fluxo com blocos (editor de fluxo); sem ele, vale o menu simples (saudação + assuntos)
}

// o menu simples de antes (saudação + assuntos) vira um fluxo: bloco de início com as opções, um bloco para cada resposta
export function fluxoDoMenu(cfg: ConfigWhats): Fluxo {
  const nid = () => Math.random().toString(36).slice(2, 9);
  const blocos: Record<string, BlocoFluxo> = {};
  const ini = "inicio";
  const opcoes = cfg.assuntos.map((a, i) => {
    const bid = "b" + nid();
    blocos[bid] = { id: bid, nome: a.titulo, tipo: a.tipo === "texto" ? "mensagem" : a.tipo, texto: a.resposta, opcoes: [], x: 460, y: 20 + i * 190 };
    return { id: nid(), titulo: a.titulo, palavras: a.palavras, destino: bid };
  });
  blocos[ini] = { id: ini, nome: "Início", tipo: "mensagem", texto: String(cfg.saudacao || "").replace(/\s*\{menu\}\s*/g, "").trim(), opcoes, x: 20, y: 20 };
  return { inicio: ini, blocos };
}
export interface Dia { aberto: boolean; abre: string; fecha: string }
export const NOMES_DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const SEMANA: Dia[] = [0, 1, 2, 3, 4, 5, 6].map(d => ({ aberto: d >= 1 && d <= 5, abre: "08:00", fecha: d === 6 ? "12:00" : "18:00" }));

const id = () => Math.random().toString(36).slice(2, 9);
export const CONFIG_PADRAO: ConfigWhats = {
  ligado: false,
  saudacao: "Olá{, nome}! 👋 Aqui é a *Passarinho Assessoria Bélica*.\nComo posso te ajudar? Responda com o número:\n\n{menu}",
  assuntos: [
    { id: id(), tipo: "texto", titulo: "Valores", palavras: "valor, valores, preço, preco, quanto, custa, custo, orçamento, orcamento",
      resposta: "💰 *Nossos valores*\n• CR (Certificado de Registro): R$ ___\n• Autorização de compra de arma: R$ ___\n• Registro da arma (CRAF): R$ ___\n• Guia de Tráfego (GT): R$ ___\n\nQuer começar? É só responder *5* que um atendente fala com você." },
    { id: id(), tipo: "texto", titulo: "Documentos para o CR", palavras: "documento, documentos, cr, certificado, preciso, necessário, necessario, requisito",
      resposta: "📄 *Documentos para o CR*\n• RG ou CNH e CPF\n• Comprovante de residência\n• Certidões negativas (nós tiramos para você)\n• Comprovante de ocupação lícita (contracheque, CTPS ou similar)\n• Laudo psicológico e laudo de capacidade técnica (tiro)\n• Filiação e habitualidade no clube de tiro" },
    { id: id(), tipo: "andamento", titulo: "Andamento do meu processo", palavras: "andamento, processo, status, consulta, consultar, deferido, análise, analise, saiu, situação, situacao",
      resposta: "📋 {nome}, acompanhe o seu processo por este link (atualizado direto da Polícia Federal):\n{link}" },
    { id: id(), tipo: "texto", titulo: "Pagamento / PIX", palavras: "pix, pagamento, pagar, chave, transferência, transferencia, boleto",
      resposta: "💳 *Pagamento*\nChave PIX: ___\nTitular: ___\n\nDepois de pagar, mande o comprovante aqui. 🙏" },
    { id: id(), tipo: "atendente", titulo: "Falar com um atendente", palavras: "atendente, humano, pessoa, falar com, ajuda",
      resposta: "👍 Certo! Já avisei a equipe, um atendente vai te responder aqui em instantes." },
  ],
  naoEntendi: "Recebi sua mensagem! 🙂 Um atendente vai te responder em instantes.\nSe preferir, responda com o número:\n\n{menu}",
  semCadastro: "Não encontrei seu cadastro por este número. 🤔 Um atendente vai te responder em instantes para ver o seu processo.",
  pausaMinutos: 60,
  quietoMinutos: 30,
  enquete: true,
  enqueteTitulo: "Toque na opção 👇",
  horarioAtivo: false,
  horario: SEMANA,
  dentroModo: "robo",
  foraModo: "ausencia",
  ausencia: "Olá{, nome}! 🌙 No momento estamos fora do horário de atendimento.\n🕘 {horario}\nAssim que voltarmos, te respondemos. Enquanto isso, veja se uma destas opções te ajuda:\n\n{menu}",
  atrasoMin: 2,
  atrasoMax: 5,
  digitando: true,
  limiteRespostas: 8,
  quem: "todos",
  ignorar: "",
  avisarSino: true,
  naoEntendiModo: "quieto",
  retroHoras: 2,
  devolverHoras: 2,
};

// horário de atendimento (fuso de Manaus)
export function agoraManaus(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Manaus", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { dia: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), hhmm: `${p.hour}:${p.minute}` };
}
export function noHorario(cfg: ConfigWhats, d = new Date()) {
  if (!cfg.horarioAtivo) return true;
  const { dia, hhmm } = agoraManaus(d);
  const h = (cfg.horario || SEMANA)[dia];
  return !!h?.aberto && hhmm >= h.abre && hhmm < h.fecha;
}
// "Atendimento: seg a sex 8h–18h · sáb 8h–12h" (dias seguidos com o mesmo horário ficam juntos)
export function textoHorario(cfg: ConfigWhats) {
  const hs = cfg.horario || SEMANA;
  const h = (x: string) => x.replace(/^0/, "").replace(":00", "h").replace(/:(\d\d)$/, "h$1");
  const curto = (i: number) => NOMES_DIAS[i].slice(0, 3).toLowerCase().replace("sab", "sáb");
  const ordem = [1, 2, 3, 4, 5, 6, 0], partes: string[] = [];
  for (let k = 0; k < 7; k++) {
    const d = ordem[k]; if (!hs[d]?.aberto) continue;
    let f = k; while (f + 1 < 7 && hs[ordem[f + 1]]?.aberto && hs[ordem[f + 1]].abre === hs[d].abre && hs[ordem[f + 1]].fecha === hs[d].fecha) f++;
    partes.push(`${curto(d)}${f > k ? (f - k > 1 ? " a " : " e ") + curto(ordem[f]) : ""} ${h(hs[d].abre)}–${h(hs[d].fecha)}`);
    k = f;
  }
  return partes.length ? "Atendimento: " + partes.join(" · ") : "";
}

const norm = (s: string) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const SAUDACAO = /^(oi+|ola|ol[aá]|bom dia|boa tarde|boa noite|e ai|eai|opa|hello|hi|menu|inicio|comecar|ajuda|tudo bem|blz)\b/;

export interface Contexto {
  primeira: boolean;                         // primeira mensagem do contato (ou depois da pausa)
  cliente?: { nome: string; link: string } | null;
}
export interface Resposta { texto: string; avisar: boolean; motivo: string; enquete?: { titulo: string; opcoes: string[] }; saudacao?: boolean }

export function menuNumerado(cfg: ConfigWhats) {
  return cfg.assuntos.map((a, i) => `*${i + 1}* – ${a.titulo}`).join("\n");
}
function preencher(t: string, cfg: ConfigWhats, ctx: Contexto) {
  const primeiro = (ctx.cliente?.nome || "").trim().split(/\s+/)[0] || "";
  const nomeBonito = primeiro ? primeiro[0].toUpperCase() + primeiro.slice(1).toLowerCase() : "";
  return t
    .replace(/\{, ?nome\}/g, nomeBonito ? `, ${nomeBonito}` : "")
    .replace(/\{nome\}/g, nomeBonito || "Olá")
    .replace(/\{link\}/g, ctx.cliente?.link || "")
    .replace(/\{horario\}/g, textoHorario(cfg))
    .replace(/\{menu\}/g, menuNumerado(cfg));
}
// com a enquete ligada, o {menu} sai do texto e vai como enquete (até 12 opções)
function comMenu(t: string, cfg: ConfigWhats, ctx: Contexto, base: Omit<Resposta, "texto">): Resposta {
  if (cfg.enquete !== false && t.includes("{menu}"))
    return { ...base, texto: preencher(t.replace(/\{menu\}/g, ""), cfg, ctx).trim().replace(/\s*(responda|digite|escolha)[^\n]*(n[uú]mero|op[cç][aã]o)[^\n]*:?\s*$/i, "").trim(),
      enquete: { titulo: cfg.enqueteTitulo || "Toque na opção 👇", opcoes: cfg.assuntos.slice(0, 12).map(a => a.titulo) } };
  return { ...base, texto: preencher(t, cfg, ctx) };
}
function doAssunto(a: Assunto, cfg: ConfigWhats, ctx: Contexto): Resposta {
  if (a.tipo === "andamento" && !ctx.cliente) return comMenu(cfg.semCadastro, cfg, ctx, { avisar: true, motivo: "andamento sem cadastro" });
  return comMenu(a.resposta, cfg, ctx, { avisar: a.tipo === "atendente", motivo: a.titulo });
}

// O que responder para a mensagem do cliente (null = o robô fica quieto)
export function responder(cfg: ConfigWhats, mensagem: string, ctx: Contexto & { agora?: Date; blocoAtual?: string | null }): (Resposta & { bloco?: string | null; menuTexto?: string | null; depois?: any }) | null {
  const t = norm(mensagem);
  // fluxo com blocos (editor de fluxo)
  if (cfg.fluxo?.blocos && cfg.fluxo.blocos[cfg.fluxo.inicio]) {
    const dentro = noHorario(cfg, ctx.agora);
    if (cfg.horarioAtivo && dentro && cfg.dentroModo === "silencio") return null;
    if (cfg.horarioAtivo && !dentro && cfg.foraModo === "silencio") return null;
    const p = passoFluxo(cfg, mensagem, { primeira: ctx.primeira, blocoAtual: ctx.blocoAtual || null, cliente: ctx.cliente || null,
      textoHorario: textoHorario(cfg), foraDoHorario: cfg.horarioAtivo && !dentro && cfg.foraModo !== "robo" });
    return p && { texto: p.texto, enquete: p.enquete || undefined, avisar: p.avisar, motivo: p.motivo, saudacao: p.saudacao, bloco: p.bloco, menuTexto: p.menuTexto, depois: p.depois || null };
  }
  // horário de atendimento
  if (cfg.horarioAtivo) {
    if (noHorario(cfg, ctx.agora)) { if (cfg.dentroModo === "silencio") return null; }
    else if (cfg.foraModo === "silencio") return null;
    else if (cfg.foraModo !== "robo" && ctx.primeira && !/^(?:opcao\s*)?(\d{1,2})\s*[.)-]?$/.test(t)) return comMenu(cfg.ausencia || CONFIG_PADRAO.ausencia, cfg, ctx, { avisar: true, motivo: "mensagem fora do horário", saudacao: true });
  }
  // número do menu ("1", "2.", "opção 3") ou toque na enquete: sempre responde a opção, mesmo que já tenha recebido
  const num = t.match(/^(?:opcao\s*)?(\d{1,2})\s*[.)-]?$/);
  if (num) {
    const a = cfg.assuntos[Number(num[1]) - 1];
    if (a) return doAssunto(a, cfg, ctx);
  }
  // a saudação (com o menu) chega a todos uma vez a cada "pausa" (o usuário: "se já foi enviado não precisa enviar mais")
  if (ctx.primeira) return comMenu(cfg.saudacao, cfg, ctx, { avisar: false, motivo: "saudação", saudacao: true });
  // palavras de cada assunto (a que mais casar)
  let melhor: Assunto | null = null, pontos = 0;
  for (const a of cfg.assuntos) {
    const p = a.palavras.split(",").map(norm).filter(Boolean)
      .filter(w => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t)).length;
    if (p > pontos) { melhor = a; pontos = p; }
  }
  if (melhor) return doAssunto(melhor, cfg, ctx);
  if (/^(menu|inicio|opcoes|opções)$/.test(t)) return comMenu(cfg.saudacao, cfg, ctx, { avisar: false, motivo: "saudação", saudacao: true });
  // qualquer outra coisa ("ok", "obrigado", conversa): o robô fica quieto, a não ser que você queira o "não entendi"
  if (cfg.naoEntendiModo === "mensagem") return comMenu(cfg.naoEntendi, cfg, ctx, { avisar: true, motivo: "não entendeu" });
  return null;
}

export const CHAVE_CONFIG = "whatsapp_bot";
