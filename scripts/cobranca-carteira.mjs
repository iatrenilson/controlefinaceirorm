// Cobrança e oferta da Carteira CAC pelo WhatsApp (2026-12-21, o usuário: "liga na renovação e liga um contexto de
// oferecimento da carteira, deixando claro que a carteira é muito eficiente, pois as GTs vencem em 6 meses").
// Rodado pelo GitHub (.github/workflows/cobranca-carteira.yml) de hora em hora, 9h–21h de Manaus, todos os dias (domingo desde 2026-12-27).
// Não manda nada direto: coloca as mensagens na fila (whatsapp_mensagens, status "pendente") e a Passarinho no
// WhatsApp Web do computador com a chave "Pedidos" ligada envia, espaçadas (criada_em no futuro = espera a vez).
// - Renovação (carteira já paga alguma vez): 3 dias antes do vencimento, no dia e 3 dias depois, com o Pix copia e cola.
// - Oferta (nunca pagou): uma vez só, com o link da carteira. Poucas por rodada, para o WhatsApp não bloquear o número.
// Só carteiras das contas admin (o WhatsApp da Passarinho). O repositório é público: o log mostra só contagens.
const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";
const PUBLICA = "sb_publishable_MrjmPPr-njCr3m-YL7QbBw_cDoC2kYi";
const CHAVE = process.env.SUPABASE_SERVICE_KEY;
const SIMULAR = process.env.SIMULAR === "true";
// devagar para o WhatsApp não bloquear o número (o usuário, 2026-12-21: "intervalo grande"; renovação "tempo menor"):
// renovação: até 4 por rodada, 10 min entre uma e outra; oferta: 1 por rodada (1 por hora), sempre depois das renovações
// 2026-12-21, o usuário: "1 hora está muito" e depois "coloca um tempo mais seguro" → o banco chama a cada 20 min e
// cada rodada põe 1 cliente na fila: uma renovação, se houver; senão, uma oferta. No máximo 25 ofertas por dia.
const RENOVACOES_POR_RODADA = 1;
const OFERTAS_POR_RODADA = 1;
const OFERTAS_POR_DIA = 25;
const ESPACO_RENOVACAO_MIN = 20;
const OFERTA_DEPOIS_MIN = 20;
if (!CHAVE) { console.error("Falta o segredo SUPABASE_SERVICE_KEY"); process.exit(1); }

async function sb(caminho, init = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    ...init, headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status} em ${caminho.split("?")[0]}: ${(await r.text()).slice(0, 200)}`);
  const t = await r.text(); // inserção sem "return=representation" volta vazia (201)
  return t ? JSON.parse(t) : null;
}

// datas em Manaus
const diaManaus = d => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(d); // AAAA-MM-DD
const HOJE = diaManaus(new Date());
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000); // b - a, em dias
const br = iso => iso.split("-").reverse().slice(0, 2).join("/"); // dd/mm
const reais = n => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const primeiroNome = n => { const p = String(n || "").replace(/\(.*?\)/g, "").trim().split(/\s+/)[0] || ""; return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ""; };
const so = v => String(v || "").replace(/\D/g, "");
// telefone do Brasil → 55 + DDD + número (o WhatsApp acerta o 9º dígito na hora de abrir a conversa)
function numeroWhats(tel) {
  let d = so(tel).replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  // nunca o seu próprio número (2026-12-21: cliente cadastrado com o número da Passarinho recebeu a oferta no seu WhatsApp)
  if (/93161828$/.test(d)) return "";
  return /^55\d{10,11}$/.test(d) ? d : "";
}

const ASSINA = "_Passarinho Assessoria Bélica_";
function textoRenovacao(etapa, nome, venc, valor, link) {
  const ola = `Olá${nome ? ", " + nome : ""}! 👋`;
  const pagar = "Para pagar, copie o código Pix da próxima mensagem e cole no app do seu banco (Pix → *Pix copia e cola*). O acesso é liberado na hora.";
  if (etapa === "antes") return [ola, "", `Sua assinatura do *CAC em Dia* vence no dia *${br(venc)}*. Renovação: *${reais(valor)}*.`, "", pagar, "", `👉 Seu link: ${link}`, "", ASSINA].join("\n");
  if (etapa === "dia") return [ola, "", `Sua assinatura do *CAC em Dia* vence *hoje* (${br(venc)}). Renovação: *${reais(valor)}*.`, "", pagar, "", `👉 Seu link: ${link}`, "", ASSINA].join("\n");
  return [ola, "", `Sua assinatura do *CAC em Dia* venceu no dia *${br(venc)}* e os seus documentos ficaram bloqueados. Os processos feitos pela nossa assessoria você continua acompanhando grátis pelo mesmo link.`,
    `Para liberar de novo: *${reais(valor)}*.`, "", pagar, "", `👉 Seu link: ${link}`, "", ASSINA].join("\n");
}
// 2026-12-22, o usuário: a carteira dá direito a 1 renovação de guia de tráfego a cada 6 meses de uso, "com a taxa e o serviço incluso"
// (mesmo texto do site: src/lib/guiasCarteira.ts)
function textoOferta(nome, link) {
  return [
    `Olá${nome ? ", " + nome : ""}! 👋`, "",
    "Você sabia que a sua *guia de tráfego vence a cada 6 meses*? Se passar do prazo, você fica irregular para levar a arma ao clube.", "",
    "Com o *CAC em Dia* você tem direito a *1 renovação de guia de tráfego a cada 6 meses de uso* (2 por ano), com *taxa e serviço inclusos*. ✅", "",
    "A gente cuida dos seus prazos:",
    "🔔 Aviso no celular *antes* de cada documento vencer",
    "📄 CR, CRAF e guia de tráfego à mão, até sem internet",
    "📤 Você mesmo adiciona seus documentos", "",
    "Tudo por *R$ 29,99 por mês* (cada pagamento vale 30 dias).", "",
    `👉 Ative pelo seu link: ${link}`, "",
    "🔎 Processo feito pela nossa assessoria? A consulta pelo sistema é grátis, no mesmo link, mesmo sem assinar.", "", ASSINA,
  ].join("\n");
}

// 2026-12-22, o usuário: "Mandar aos 37" → quem recebeu a oferta só em texto (até 22/12) recebe uma vez o vídeo, com um
// texto curto. Conta no limite do dia, no mesmo ritmo, depois das ofertas novas. O envio fica marcado como outra linha
// "oferta" com a data do dia: quem tem linha depois de 22/12 já recebeu o vídeo.
const ULTIMO_DIA_SO_TEXTO = "2026-12-22";
function textoVideo(nome, link) {
  return [
    `Olá${nome ? ", " + nome : ""}! 👋`, "",
    "Fizemos um vídeo rápido mostrando como o *CAC em Dia* funciona no celular: seus documentos à mão, aviso antes de vencer e o acompanhamento do seu processo. 🎬", "",
    `👉 Seu link: ${link}`, "",
    "Ficou com dúvida? É só responder aqui.", "", ASSINA,
  ].join("\n");
}

// Pix da renovação (mesma função da carteira; vale alguns dias)
async function gerarPix(ref) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/create-payment`, {
    method: "POST", headers: { apikey: PUBLICA, "Content-Type": "application/json" }, body: JSON.stringify({ carteira: ref, validade_dias: 6 }),
  });
  const j = await r.json().catch(() => null);
  if (!j?.qr_code) throw new Error("Pix não gerado");
  return j;
}

// 2026-12-22, o usuário: a oferta vai junto com o vídeo do CAC em Dia (public/passarinho/cac-em-dia.mp4 do site). A
// Passarinho 9.9+ manda o vídeo com o texto na legenda; versão antiga, ou vídeo que não saiu, manda só o texto.
// A legenda do WhatsApp aceita 1024 letras: texto maior que isso vai sem o vídeo.
const VIDEO_OFERTA = "video:cac-em-dia.mp4";

// conversa do número (cria se não existir) e as mensagens na fila
async function enfileirar(owner, numero, nome, textos, quando, tipo = "chat") {
  const chat = `${numero}@c.us`;
  let conv = (await sb(`whatsapp_conversas?select=id&owner_id=eq.${owner}&chat_id=eq.${encodeURIComponent(chat)}&limit=1`))[0];
  if (!conv) conv = (await sb("whatsapp_conversas", { method: "POST", headers: { Prefer: "return=representation" },
    body: JSON.stringify({ owner_id: owner, chat_id: chat, telefone: numero, nome }) }))[0];
  const linhas = textos.map((texto, i) => ({ owner_id: owner, conversa_id: conv.id, de: "robo", texto, tipo: texto.length > 1024 ? "chat" : tipo, status: "pendente",
    criada_em: new Date(quando.getTime() + i * 2000).toISOString() }));
  await sb("whatsapp_mensagens", { method: "POST", body: JSON.stringify(linhas) });
}

// renovação automática no cartão (2026-12-30): confere as cobranças no Mercado Pago antes de cobrar alguém pelo WhatsApp
if (!SIMULAR) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/create-payment`, { method: "POST", headers: { apikey: CHAVE, "Content-Type": "application/json" }, body: JSON.stringify({ conferir_assinaturas: true }) }).then(x => x.json()).catch(() => null);
  console.log(r?.ok ? `Cartão todo mês: ${r.ativas} ativa(s), ${r.liberou} renovação(ões) agora.` : "Cartão todo mês: não consegui conferir agora.");
}

// só enfileira com o WhatsApp Web aberto e conectado (sinal da Passarinho a cada minuto): com o computador desligado as
// mensagens acumulariam e sairiam todas juntas quando ligasse (risco de bloqueio). A próxima rodada tenta de novo.
const st = (await sb("app_config?select=valor&chave=eq.whatsapp_status"))[0]?.valor;
const online = st?.conectado && st?.atende && Date.now() - Date.parse(st.visto_em || 0) < 10 * 60000;
if (!online && !SIMULAR) { console.log(`Hoje ${HOJE}: WhatsApp Web desligado ou sem a chave Pedidos; nada na fila nesta rodada.`); process.exit(0); }

const admins = (await sb("user_roles?select=user_id&role=eq.admin")).map(r => r.user_id);
if (!admins.length) { console.log("Nenhuma conta admin."); process.exit(0); }
// 2026-12-21, o usuário: quem pagou a carteira é cliente dele para a renovação, venha de onde vier (link ou contas
// parceiras, que vendem para a Passarinho). Renovação: todas as carteiras; oferta: só os clientes da conta da Passarinho.
// Tudo sai pelo WhatsApp da Passarinho (fila da conta admin), que é quem recebe o Pix.
const PASSARINHO = admins.includes("20021508-9edb-4f51-868d-75ebb2ae0215") ? "20021508-9edb-4f51-868d-75ebb2ae0215" : admins[0];
const carteiras = await sb(`carteira_clientes?select=id,codigo,nome,telefone,cpf,owner_id,paga_ate,pagamentos`);
const noCartao = new Set((await sb(`carteira_assinaturas?select=carteira_id&status=eq.authorized`)).map(a => a.carteira_id));
const feitas = new Set((await sb(`carteira_cobrancas?select=carteira_id,etapa,referencia`)).map(c => `${c.carteira_id}|${c.etapa}|${c.referencia}`));
const linhasOferta = await sb(`carteira_cobrancas?select=carteira_id,referencia&etapa=eq.oferta`);
const ofertadas = new Set(linhasOferta.map(c => c.carteira_id));
const jaComVideo = new Set(linhasOferta.filter(c => String(c.referencia) > ULTIMO_DIA_SO_TEXTO).map(c => c.carteira_id));
const semWhats = new Set((await sb(`whatsapp_mensagens?select=whatsapp_conversas!inner(chat_id)&status=eq.erro&erro=like.*WhatsApp*`)).map(m => m.whatsapp_conversas.chat_id));
// telefone pelo cadastro em Clientes Armas (mesmo CPF), quando a carteira não tem
const clientesArmas = await sb(`declaracao_clientes?select=owner_id,cpf,telefone`);
// 2026-12-23, o usuário: a oferta vai só para quem está em Clientes Armas (quem criou a carteira pelo link sem ser cliente não recebe)
const cadastrados = new Set(clientesArmas.filter(c => so(c.cpf)).map(c => c.owner_id + "|" + so(c.cpf)));
const telPorCpf = new Map(clientesArmas.filter(c => so(c.cpf) && c.telefone).map(c => [c.owner_id + "|" + so(c.cpf), c.telefone]));

let quando = new Date(Date.now() + 20000);
const ofertasHoje = (await sb(`carteira_cobrancas?select=id&etapa=eq.oferta&referencia=eq.${HOJE}`)).length;
const proximo = min => { const q = quando; quando = new Date(quando.getTime() + min * 60000); return q; };
const ofertas = []; // as ofertas vão para o fim da fila da rodada
const videos = []; // quem só recebeu o texto e ainda falta receber o vídeo
const cont = { renovacao: 0, oferta: 0, video: 0, semTelefone: 0, foraDoCadastro: 0, erro: 0 };

for (const c of carteiras) {
  if (/\(TESTE/i.test(c.nome || "")) continue;
  const numero = numeroWhats(c.telefone) || numeroWhats(telPorCpf.get(c.owner_id + "|" + so(c.cpf)));
  const link = `https://rwinvestimentos.com.br/carteira/${c.codigo || c.id}`;
  const nome = primeiroNome(c.nome);
  const jaPagou = (c.pagamentos || []).length > 0 || !!c.paga_ate;

  if (jaPagou && c.paga_ate) {
    if (cont.renovacao >= RENOVACOES_POR_RODADA) continue;
    const venc = diaManaus(new Date(c.paga_ate));
    const falta = diasEntre(HOJE, venc);
    const etapa = falta >= 1 && falta <= 3 ? "antes" : falta === 0 ? "dia" : falta <= -3 && falta >= -6 ? "depois" : null;
    // cartão todo mês: não pede Pix a quem vai ser cobrado sozinho; só avisa se a cobrança falhou e a carteira venceu
    if (noCartao.has(c.id) && etapa !== "depois") continue;
    if (!etapa || feitas.has(`${c.id}|${etapa}|${venc}`)) continue;
    if (!numero) { cont.semTelefone++; continue; }
    try {
      if (SIMULAR) { cont.renovacao++; continue; }
      const pix = await gerarPix(c.codigo || c.id);
      await enfileirar(PASSARINHO, numero, c.nome, [textoRenovacao(etapa, nome, venc, pix.valor, link), pix.qr_code], proximo(ESPACO_RENOVACAO_MIN));
      await sb("carteira_cobrancas", { method: "POST", body: JSON.stringify({ carteira_id: c.id, etapa, referencia: venc, pagamento_id: String(pix.payment_id || "") }) });
      cont.renovacao++;
    } catch (e) { cont.erro++; console.error("Erro numa renovação:", String(e.message).slice(0, 120)); }
  } else if (!jaPagou && admins.includes(c.owner_id)) {
    if (!cadastrados.has(c.owner_id + "|" + so(c.cpf))) { cont.foraDoCadastro++; continue; }
    if (ofertadas.has(c.id)) {
      if (!jaComVideo.has(c.id) && numero && !semWhats.has(`${numero}@c.us`)) videos.push({ c, numero, nome, link });
      continue;
    }
    if (cont.renovacao > 0 || cont.oferta >= OFERTAS_POR_RODADA || ofertasHoje >= OFERTAS_POR_DIA) continue;
    if (!numero) { cont.semTelefone++; continue; }
    ofertas.push({ c, numero, nome, link }); cont.oferta++;
  }
}
// ofertas: depois das renovações, com folga
// (com renovação nesta rodada, a oferta fica para a próxima)
if (cont.renovacao) { ofertas.length = 0; cont.oferta = 0; }
for (const o of ofertas) {
  if (SIMULAR) continue;
  try {
    await enfileirar(PASSARINHO, o.numero, o.c.nome, [textoOferta(o.nome, o.link)], proximo(OFERTA_DEPOIS_MIN), VIDEO_OFERTA);
    await sb("carteira_cobrancas", { method: "POST", body: JSON.stringify({ carteira_id: o.c.id, etapa: "oferta", referencia: HOJE }) });
  } catch (e) { cont.oferta--; cont.erro++; console.error("Erro numa oferta:", String(e.message).slice(0, 120)); }
}
const faltamVideo = videos.length;
if (HOJE > ULTIMO_DIA_SO_TEXTO && !cont.renovacao && !cont.oferta && !cont.erro && ofertasHoje < OFERTAS_POR_DIA && videos.length) {
  const v = videos[0];
  try {
    if (!SIMULAR) {
      // marca antes de enviar: se algo falhar no meio, melhor um cliente sem o vídeo do que receber duas vezes
      await sb("carteira_cobrancas", { method: "POST", body: JSON.stringify({ carteira_id: v.c.id, etapa: "oferta", referencia: HOJE }) });
      await enfileirar(PASSARINHO, v.numero, v.c.nome, [textoVideo(v.nome, v.link)], proximo(OFERTA_DEPOIS_MIN), VIDEO_OFERTA);
    }
    cont.video++;
  } catch (e) { cont.erro++; console.error("Erro num vídeo:", String(e.message).slice(0, 120)); }
}
console.log(`${SIMULAR ? "[simulação] " : ""}Hoje ${HOJE}: ${cont.renovacao} renovação(ões) e ${cont.oferta} oferta(s) na fila; ${cont.video} vídeo(s) na fila, ${faltamVideo} esperavam o vídeo; ${cont.semTelefone} sem telefone; ${cont.foraDoCadastro} fora do cadastro; ${cont.erro} erro(s).`);
