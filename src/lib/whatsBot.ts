// Atendimento automático do WhatsApp (2026-12-18, o usuário pediu, sem IA e sem custo): respostas que o usuário escreve
// na tela WhatsApp do site; a Passarinho, no WhatsApp Web do notebook, responde os clientes com elas.
// A MESMA regra está em whatsapp.js da extensão (Passarinho): mudou aqui, muda lá.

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
}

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
  pausaMinutos: 240,
  quietoMinutos: 30,
  enquete: true,
  enqueteTitulo: "Toque na opção 👇",
};

const norm = (s: string) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const SAUDACAO = /^(oi+|ola|ol[aá]|bom dia|boa tarde|boa noite|e ai|eai|opa|hello|hi|menu|inicio|comecar|ajuda|tudo bem|blz)\b/;

export interface Contexto {
  primeira: boolean;                         // primeira mensagem do contato (ou depois da pausa)
  cliente?: { nome: string; link: string } | null;
}
export interface Resposta { texto: string; avisar: boolean; motivo: string; enquete?: { titulo: string; opcoes: string[] } }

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

// O que responder para a mensagem do cliente
export function responder(cfg: ConfigWhats, mensagem: string, ctx: Contexto): Resposta {
  const t = norm(mensagem);
  // número do menu ("1", "2.", "opção 3")
  const num = t.match(/^(?:opcao\s*)?(\d{1,2})\s*[.)-]?$/);
  if (num) {
    const a = cfg.assuntos[Number(num[1]) - 1];
    if (a) return doAssunto(a, cfg, ctx);
  }
  // palavras de cada assunto (a que mais casar)
  let melhor: Assunto | null = null, pontos = 0;
  for (const a of cfg.assuntos) {
    const p = a.palavras.split(",").map(norm).filter(Boolean)
      .filter(w => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t)).length;
    if (p > pontos) { melhor = a; pontos = p; }
  }
  if (melhor) return doAssunto(melhor, cfg, ctx);
  if (ctx.primeira || SAUDACAO.test(t)) return comMenu(cfg.saudacao, cfg, ctx, { avisar: false, motivo: "saudação" });
  return comMenu(cfg.naoEntendi, cfg, ctx, { avisar: true, motivo: "não entendeu" });
}

export const CHAVE_CONFIG = "whatsapp_bot";
