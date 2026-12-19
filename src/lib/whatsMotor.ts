// Motor do fluxo do robô do WhatsApp (2026-12-18, o usuário pediu "um CRM de montar a mensagem": fluxo com blocos,
// como Botconversa/ManyChat). Cada bloco é uma mensagem; cada opção da enquete leva para outro bloco (submenus).
// ATENÇÃO: o corpo de passoFluxo é copiado para site-funcs.js da Passarinho (whatsResponder) por
// scripts/copiar-motor-whats.mjs — escreva só JavaScript aqui dentro (sem tipos), para a cópia funcionar.

export interface OpcaoFluxo { id: string; titulo: string; palavras?: string; destino: string | null }
export interface BlocoFluxo {
  id: string; nome: string; tipo: "mensagem" | "atendente" | "andamento";
  texto: string; opcoes: OpcaoFluxo[]; x: number; y: number;
  opcoesComo?: "texto" | "enquete"; // opções escritas no texto (com número) ou em enquete; padrão: início no texto, o resto em enquete
}
export interface Fluxo { inicio: string; blocos: Record<string, BlocoFluxo> }
export interface PassoFluxo {
  menuTexto?: string | null;
  texto: string; enquete?: { titulo: string; opcoes: string[] } | null; bloco: string | null;
  avisar: boolean; pausar: boolean; motivo: string; saudacao: boolean;
  depois?: PassoFluxo | null; // mensagem ligada sem botão: vai logo em seguida
}

// ctx: { primeira, blocoAtual, cliente: {nome, link} | null, textoHorario, foraDoHorario (ausência na 1ª msg) }
// devolve o passo (o que mandar e em que bloco a conversa fica) ou null (o robô fica quieto)
export function passoFluxo(cfg: any, mensagem: string, ctx: any): PassoFluxo | null {
  const fluxo = cfg.fluxo;
  const blocos = fluxo.blocos || {};
  const inicio = blocos[fluxo.inicio];
  if (!inicio) return null;
  const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const primeiroNome = (() => { const p = (ctx.cliente?.nome || "").trim().split(/\s+/)[0] || ""; return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ""; })();
  const preencher = t => String(t || "")
    .replace(/\{, ?nome\}/g, primeiroNome ? `, ${primeiroNome}` : "").replace(/\{nome\}/g, primeiroNome || "Olá")
    .replace(/\{link\}/g, ctx.cliente?.link || "").replace(/\{horario\}/g, ctx.textoHorario || "");
  const comEnquete = cfg.enquete !== false;
  // manda o bloco: texto + opções (como enquete, ou numeradas no texto)
  const irUm = (b, extra = null) => {
    if (!b) return null;
    if (b.tipo === "andamento" && !ctx.cliente)
      return { texto: preencher(cfg.semCadastro || "Não encontrei seu cadastro por este número. Já te respondemos."), enquete: null, bloco: ctx.blocoAtual || null,
        avisar: true, pausar: true, motivo: "pediu o andamento, mas o número não está no cadastro", saudacao: false };
    const ops = (b.opcoes || []).filter(o => o.titulo);
    let texto = preencher(b.texto);
    let enquete = null;
    // opções em enquete ou escritas no texto (o usuário: na saudação, escritas; a enquete só nos submenus)
    const como = b.opcoesComo || (b.id === fluxo.inicio || !comEnquete ? "texto" : "enquete");
    if (ops.length) {
      // o WhatsApp não aceita enquete com uma opção só: vai junto "Voltar ao menu" (2026-12-18)
      if (como === "enquete") enquete = { titulo: cfg.enqueteTitulo || "Toque na opção 👇",
        opcoes: b.id === fluxo.inicio && ops.length > 1 ? ops.slice(0, 12).map(o => o.titulo) : ops.slice(0, 11).map(o => o.titulo).concat("↩️ Voltar ao menu") }; // toda enquete termina com "Voltar ao menu" (2026-12-19)
      else texto = (texto ? texto + "\n\n" : "") + ops.map((o, i) => `*${i + 1}* – ${o.titulo}`).join("\n");
    }
    return { texto: texto.trim(), enquete, bloco: ops.length ? b.id : (ctx.blocoAtual || fluxo.inicio),
      // menu escrito em números (o número que o cliente DIGITAR vale para ele; o toque na enquete vale para a enquete)
      menuTexto: ops.length && como === "texto" ? b.id : null,
      avisar: b.tipo === "atendente", pausar: b.tipo === "atendente", motivo: b.nome || "bloco", saudacao: b.id === fluxo.inicio, ...(extra || {}) };
  };
  // ligação sem texto de botão = "manda em seguida": depois desta mensagem o robô já manda a ligada (2026-12-19)
  const ir = (b, extra = null, prof = 0) => {
    const r = irUm(b, extra);
    if (!r || !b || prof >= 5) return r;
    const seg = (b.opcoes || []).find(o => !String(o.titulo || "").trim() && o.destino && o.destino !== b.id && blocos[o.destino]);
    if (!seg) return r;
    const d = ir(blocos[seg.destino], null, prof + 1);
    if (!d) return r;
    const dTemMenu = !!(d.menuTexto || (d.enquete && d.enquete.opcoes && d.enquete.opcoes.length));
    return Object.assign({}, r, { depois: d, avisar: r.avisar || d.avisar, pausar: r.pausar || d.pausar,
      bloco: dTemMenu ? d.bloco : r.bloco, menuTexto: d.menuTexto || r.menuTexto || null });
  };
  const t = norm(mensagem);
  // 1) escolheu uma opção (número ou toque na enquete): vale a opção do menu em que a conversa está
  const num = t.match(/^(?:opcao\s*)?(\d{1,2})\s*[.)-]?$/);
  if (num) {
    const atual = blocos[ctx.blocoAtual] && (blocos[ctx.blocoAtual].opcoes || []).length ? blocos[ctx.blocoAtual] : inicio;
    const op = (atual.opcoes || []).filter(o => o.titulo)[Number(num[1]) - 1];
    if (op && op.destino && blocos[op.destino]) return ir(blocos[op.destino]);
    // "Voltar ao menu" (a última opção de toda enquete)
    const opsAtual = (atual.opcoes || []).filter(o => o.titulo);
    if (!op && Number(num[1]) === Math.min(opsAtual.length, 11) + 1 && atual.id !== fluxo.inicio) return ir(inicio);
  }
  // 2) fora do horário, na primeira mensagem: ausência + as opções do início
  if (ctx.foraDoHorario && ctx.primeira) {
    const p = ir(inicio, { avisar: true, motivo: "mensagem fora do horário" });
    return p && { ...p, texto: preencher(cfg.ausencia || "Olá{, nome}! 🌙 No momento estamos fora do horário de atendimento.\n🕘 {horario}\nAssim que voltarmos, te respondemos.").replace(/\{menu\}/g, "").trim() };
  }
  // 3) a primeira mensagem (uma vez a cada X horas): o bloco de início
  if (ctx.primeira) return ir(inicio);
  // 4) palavras de alguma opção (de qualquer bloco)
  let melhor = null, pontos = 0;
  for (const b of Object.keys(blocos).map(k => blocos[k])) for (const o of (b.opcoes || [])) {
    if (!o.destino || !blocos[o.destino]) continue;
    const p = String(o.palavras || "").split(",").map(norm).filter(Boolean)
      .filter(w => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(t)).length;
    if (p > pontos) { melhor = o; pontos = p; }
  }
  if (melhor) return ir(blocos[melhor.destino]);
  // 5) pediu o menu
  if (/^(menu|inicio|opcoes|voltar)$/.test(t)) return ir(inicio);
  // 6) qualquer outra coisa: quieto (ou "não entendi" + o menu do início)
  if (cfg.naoEntendiModo === "mensagem") {
    const p = ir(inicio, { avisar: true, motivo: "não entendeu a mensagem", saudacao: false });
    return p && { ...p, texto: preencher(cfg.naoEntendi || "Recebi sua mensagem! 🙂").replace(/\{menu\}/g, "").trim() };
  }
  return null;
}
