// Aviso no celular quando muda o status de um processo do cliente na Polícia Federal (Sinarm CAC ou Portal PF).
// O Passarinho grava o status em processos_pf sempre que o escritório abre a lista de processos na conta gov do
// cliente; este script, rodado pelo GitHub a cada 15 minutos (.github/workflows/avisos-acompanhamento.yml), compara
// status com avisado_status e manda uma notificação para cada aparelho que ativou os avisos no link
// /acompanhamento/<id do cliente> (tabela push_acompanhamento). Avisa só quando o status
// muda, no aplicativo e no WhatsApp (2026-12-27, o usuário tirou o "seu processo foi acompanhado"). Rascunho (pedido ainda não enviado)
// não avisa. Processo que muda para Deferido também avisa o escritório (sino do site e celular do dono do cliente).
// O repositório é público: o log mostra só contagens, nunca nome de cliente.
import { randomUUID } from "node:crypto";
import webpush from "web-push";

const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";
const CHAVE = process.env.SUPABASE_SERVICE_KEY;
const VAPID_PUBLICA = process.env.VAPID_PUBLIC_KEY || "BF1ME-nzhytUwCwzTP4kuzugmd0CNfZJ46rWHBYICzg3EH8Id_8DhzXyyo3MLbQtmOEWfr-BeLqq72ixUxyX4Bo";
const SIMULAR = process.env.SIMULAR === "true"; // só conta, não envia nem marca como avisado
const VAPID_PRIVADA = String(process.env.VAPID_PRIVATE_KEY || "").trim().replace(/^["']+|["']+$/g, "").replace(/=+$/, "");
if (!CHAVE || !VAPID_PRIVADA) { console.error("Faltam os segredos SUPABASE_SERVICE_KEY / VAPID_PRIVATE_KEY"); process.exit(1); }
webpush.setVapidDetails("mailto:adm@passarinhoassessoriabelica.com.br", VAPID_PUBLICA, VAPID_PRIVADA);

async function sb(caminho, init = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    ...init,
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status} em ${caminho.split("?")[0]}`);
  // resposta vazia (204, ou 201 do POST com "return=minimal"): antes o r.json() quebrava aqui e o robô parava ANTES de
  // marcar o status como avisado, repetindo o aviso de deferido a cada rodada (2026-11-22)
  const texto = await r.text();
  return texto ? JSON.parse(texto) : null;
}

const processos = await sb("processos_pf?select=id,cliente_id,servico,descricao,status,avisado_status,consultado_em,status_mudou_em,protocolo,documento_guardado_em,documento_situacao,whats_deferido_em,whats_status,aprovacao_vista_em,deferido_avisado_em");
const inscricoes = await sb("push_acompanhamento?select=endpoint,p256dh,auth,cliente_id,avisado_consulta_em,avisado_consulta_ts,aviso_pendente,aviso_enviado_em,aviso_reenvios");
const rascunho = p => /rascunho/i.test(p.descricao || "");
const pendentes = processos.filter(p => (p.status || "") !== (p.avisado_status || ""));

// Nome do escritório de cada cliente nos avisos (2026-12-04, o sistema vai ser alugado): a marca da conta dona do
// cliente (Configurações → Minha marca); sem marca, a Passarinho
const PADRAO = "A Passarinho Assessoria Bélica";
const marcaPorDono = new Map(), logoPorDono = new Map(), donoDoCliente = new Map(), fichas = new Map(), carteiras = new Map(), docsDaCarteira = new Map();
const digitos = s => String(s || "").replace(/\D/g, "");
try {
  for (const m of await sb("marca_conta?select=owner_id,nome,logo_url")) { if (m.nome) marcaPorDono.set(m.owner_id, m.nome); if (m.logo_url) logoPorDono.set(m.owner_id, m.logo_url); }
  for (const c of await sb("declaracao_clientes?select=id,owner_id,nome,cpf,responsavel,codigo_acompanhamento")) { donoDoCliente.set(c.id, c.owner_id); fichas.set(c.id, c); }
  for (const k of await sb("carteira_clientes?select=id,codigo,cpf,owner_id,paga_ate")) if (digitos(k.cpf)) carteiras.set(k.owner_id + "|" + digitos(k.cpf), k);
  for (const d of await sb("carteira_docs?select=carteira_cliente_id,tipo,data_validade")) docsDaCarteira.set(d.carteira_cliente_id, [...(docsDaCarteira.get(d.carteira_cliente_id) ?? []), d]);
} catch { /* sem a tabela de marcas: tudo com a padrão */ }
const escritorio = clienteId => marcaPorDono.get(donoDoCliente.get(clienteId)) ?? PADRAO;
const escritorioCurto = clienteId => marcaPorDono.get(donoDoCliente.get(clienteId)) ?? "Passarinho";

// dia em Manaus (o GitHub roda em UTC): "AAAA-MM-DD"
const diaManaus = d => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date(d));
const HOJE = diaManaus(Date.now());

let enviados = 0, removidas = 0, falhas = 0, avisosMudanca = 0, avisosDiarios = 0, reenvios = 0;
const REENVIOS_MAX = 3, INTERVALO_REENVIO = 20 * 3600 * 1000; // 1 vez por dia (folga para o atraso do GitHub)
// true se a notificação foi entregue ao serviço de push (na simulação, se seria enviada)
async function enviar(a, aviso) {
  if (SIMULAR) { enviados++; return true; }
  try {
    await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
      JSON.stringify({ ...aviso, icon: logoPorDono.get(donoDoCliente.get(a.cliente_id)) }), { TTL: 24 * 3600, urgency: "high" });
    enviados++;
    return true;
  } catch (e) {
    // aparelho que desinstalou ou tirou a permissão: a inscrição não vale mais
    if (e.statusCode === 404 || e.statusCode === 410) {
      await sb(`push_acompanhamento?endpoint=eq.${encodeURIComponent(a.endpoint)}&cliente_id=eq.${a.cliente_id}`, { method: "DELETE" });
      removidas++;
    } else falhas++;
    return false;
  }
}
// aparelho já recebeu o aviso do dia (de consulta ou de mudança): não recebe outro aviso de consulta hoje
async function marcarHoje(a) {
  if (SIMULAR) return;
  await sb(`push_acompanhamento?endpoint=eq.${encodeURIComponent(a.endpoint)}&cliente_id=eq.${a.cliente_id}`,
    { method: "PATCH", body: JSON.stringify({ avisado_consulta_em: HOJE }), headers: { Prefer: "return=minimal" } });
}
// guarda o aviso no aparelho até o cliente abrir (marcar_aviso_aberto, chamado pela notificação ou ao abrir a carteira)
async function guardarPendente(a, aviso, novo) {
  if (SIMULAR) return;
  await sb(`push_acompanhamento?endpoint=eq.${encodeURIComponent(a.endpoint)}&cliente_id=eq.${a.cliente_id}`, {
    method: "PATCH", headers: { Prefer: "return=minimal" },
    body: JSON.stringify(novo
      ? { aviso_pendente: aviso, aviso_enviado_em: new Date().toISOString(), aviso_reenvios: 0 }
      : { aviso_enviado_em: new Date().toISOString(), aviso_reenvios: (a.aviso_reenvios || 0) + 1 }),
  });
}
// "Guia de Tráfego (GT) (5): deferido ✅ · Concessão do CR: em análise na PF" — nome curto, agrupado e contado
// (as funções nomeServico/situacao ficam logo abaixo; são declarações de função, valem no arquivo inteiro)
const listar = lista => {
  const grupos = new Map();
  for (const p of lista) { const k = nomeServico(p.servico) + "|" + situacao(p.status); grupos.set(k, (grupos.get(k) || 0) + 1); }
  const itens = [...grupos.entries()].map(([k, n]) => { const [s, st] = k.split("|"); return `${s}${n > 1 ? ` (${n})` : ""}: ${st}`; });
  return itens.slice(0, 3).join(" · ") + (itens.length > 3 ? ` e mais ${itens.length - 3}` : "");
};

// Nome do serviço e situação como o cliente entende (iguais à mensagem do WhatsApp, src/components/BotaoAcompanhamento.tsx)
const semAcento = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function nomeServico(servico) {
  const s = semAcento(servico);
  if (/guia de trafego/.test(s)) return "Guia de Tráfego (GT)";
  if (/apostilamento/.test(s)) return "Apostilamento do CR";
  if (/renovacao.*craf/.test(s)) return "Renovação do CRAF";
  if (/registrar arma|craf/.test(s)) return "Registro da arma (CRAF)";
  if (/aquisicao|autoriza/.test(s)) return "Autorização de compra de arma";
  if (/concessao|certificado de registro|registro para pessoa fisica/.test(s)) return "Concessão do CR";
  return servico || "Processo";
}
function situacao(status) {
  const s = semAcento(status);
  if (/^indeferid/.test(s)) return "indeferido (vamos te orientar)";
  if (/^deferid/.test(s)) return "deferido ✅";
  if (/analise/.test(s)) return "em análise na PF";
  if (/iniciado|fila/.test(s)) return "enviado, aguardando análise";
  if (/pagamento/.test(s)) return "aguardando pagamento da GRU";
  if (/documenta|exigencia|pendenc/.test(s)) return "aguardando documentação (já estamos cuidando)";
  if (/restitu|devolv/.test(s)) return "devolvido para correção (já estamos cuidando)";
  return String(status || "").toLowerCase();
}
// ---- Processo deferido (2026-12-24, o usuário pediu: avisar na hora, no aplicativo e no WhatsApp) ----
// O Portal PF escreve "Concluído", que sozinho não prova aprovação: só vale com o documento pronto baixado pela Passarinho.
const documentoNaCarteira = p => !!p.documento_guardado_em && /\[[0-9a-f-]{36}/i.test(p.documento_situacao || "");
const aprovado = p => !rascunho(p) && (/^\s*deferid/i.test(p.status || "") || (/^\s*conclu/i.test(p.status || "") && (documentoNaCarteira(p) || /^documento conferido/.test(p.documento_situacao || ""))));
// Aprovação confirmada depois do status (o documento chegou numa consulta seguinte): ainda não foi avisada como deferida.
// aprovacao_vista_em é posto pelo banco na consulta; só vale mudança dos últimos 2 dias
const recente = p => !!p.aprovacao_vista_em && !!p.status_mudou_em && Date.now() - new Date(p.status_mudou_em).getTime() <= 2 * 86400000;
const confirmados = processos.filter(p => (p.status || "") === (p.avisado_status || "") && !p.deferido_avisado_em && recente(p) && aprovado(p));
// [um só, vários, feminino]
function servicoDeferido(servico) {
  const s = semAcento(servico);
  if (/guia de trafego/.test(s)) return ["Sua guia de tráfego", "guias de tráfego", true];
  if (/apostilamento/.test(s)) return ["O apostilamento do seu CR", "apostilamentos do CR", false];
  if (/renovacao.*(craf|arma)/.test(s)) return ["A renovação do seu CRAF", "renovações de CRAF", true];
  if (/registrar arma|craf/.test(s)) return ["O registro da sua arma (CRAF)", "registros de arma (CRAF)", false];
  if (/aquisicao|autoriza/.test(s)) return ["Sua autorização de compra de arma", "autorizações de compra de arma", true];
  if (/revalidacao/.test(s)) return ["A revalidação do seu CR", "revalidações do CR", true];
  if (/concessao|certificado de registro|registro para pessoa fisica/.test(s)) return ["Seu CR", "CRs", false];
  return ["Seu processo", "processos", false];
}
// ["Sua guia de tráfego foi", "DEFERIDA"] por serviço, contado
function frasesDeferido(lista) {
  const grupos = new Map();
  for (const p of lista) { const s = servicoDeferido(p.servico); const g = grupos.get(s[0]) ?? { s, n: 0 }; g.n++; grupos.set(s[0], g); }
  return [...grupos.values()].map(({ s: [um, varios, fem], n }) => n === 1
    ? [`${um} foi`, fem ? "DEFERIDA" : "DEFERIDO"]
    : [`${fem ? "Suas" : "Seus"} ${n} ${varios} foram`, fem ? "DEFERIDAS" : "DEFERIDOS"]);
}
const assinante = clienteId => { const f = fichas.get(clienteId), k = f && carteiras.get(f.owner_id + "|" + digitos(f.cpf)); return !!k?.paga_ate && new Date(k.paga_ate) > new Date(); };
// carteira paga com todos os documentos dentro → link da carteira; senão, link do processo (grátis)
function destinoDeferido(clienteId, lista) {
  const f = fichas.get(clienteId), k = f && carteiras.get(f.owner_id + "|" + digitos(f.cpf));
  const naCarteira = !!k && !!k.paga_ate && new Date(k.paga_ate) > new Date() && lista.every(documentoNaCarteira);
  return { naCarteira, url: naCarteira ? `/carteira/${k.codigo || k.id}` : `/acompanhamento/${f?.codigo_acompanhamento || clienteId}` };
}
function avisoDeferido(clienteId, lista, tag) {
  const frases = frasesDeferido(lista), { naCarteira, url } = destinoDeferido(clienteId, lista), varios = lista.length > 1;
  const texto = frases.map(([a, b]) => `${a} ${b.toLowerCase()}`);
  return {
    titulo: texto.length === 1 ? `${texto[0]} ✅` : "Seus processos foram deferidos ✅",
    corpo: (texto.length > 1 ? texto.join(". ") + ". " : "") + (naCarteira
      ? `${varios ? "Os documentos já estão" : "O documento já está"} na sua carteira CAC em Dia. Toque para abrir.`
      : "A Polícia Federal aprovou. Toque para ver os detalhes."),
    url, tag,
  };
}
// Quem ainda não assinou recebe a oferta junto (2026-12-24, o usuário: "já tem que fazer um comercialzinho vendendo a
// carteira, falar que a guia já está lá, o CR já está lá"). Só cita documento que está mesmo na carteira e não venceu
function documentosProntos(clienteId) {
  const f = fichas.get(clienteId), k = f && carteiras.get(f.owner_id + "|" + digitos(f.cpf));
  const valido = d => { const m = [...String(d.data_validade || "").matchAll(/(\d{2})\/(\d{2})\/(\d{4})/g)].pop(); return !m || `${m[3]}-${m[2]}-${m[1]}` >= HOJE; };
  const n = tipo => (docsDaCarteira.get(k?.id) ?? []).filter(d => d.tipo === tipo && valido(d)).length;
  const gt = n("gt"), cr = n("cr"), craf = n("craf");
  const nomes = [gt && (gt > 1 ? `suas *${gt} guias de tráfego*` : "sua *guia de tráfego*"), cr && "seu *CR*", craf && (craf > 1 ? `seus *${craf} CRAFs*` : "seu *CRAF*")].filter(Boolean);
  return { carteira: k, total: gt + (cr ? 1 : 0) + craf, texto: nomes.length > 1 ? nomes.slice(0, -1).join(", ") + " e " + nomes.at(-1) : nomes[0] ?? "" };
}
function ofertaCarteira(clienteId) {
  const { carteira, total, texto } = documentosProntos(clienteId), f = fichas.get(clienteId);
  const site = "https://rwinvestimentos.com.br";
  return [
    total ? `📲 E já adiantamos para você: ${texto} já ${total > 1 ? "estão" : "está"} na sua carteira *CAC em Dia*, ${total > 1 ? "esperando" : "só esperando"} você ativar.`
      : "📲 Aproveite e tenha seus documentos sempre no celular com o *CAC em Dia*.", "",
    "📄 Guia de tráfego, CR e CRAF à mão, até sem internet",
    "🔔 Aviso no celular antes de cada documento vencer",
    "✅ 1 renovação de guia de tráfego a cada 6 meses de uso, com taxa e serviço inclusos", "",
    "Tudo por *R$ 29,99 por mês* (cada pagamento vale 30 dias).", "",
    ...(carteira ? [`👉 Ative aqui: ${site}/carteira/${carteira.codigo || carteira.id}`, "", "🔎 No mesmo link você acompanha seu processo de graça."]
      : ["👉 Quer ativar? É só responder esta mensagem.", "", `🔎 Acompanhe seu processo de graça: ${site}/acompanhamento/${f?.codigo_acompanhamento || clienteId}`]),
  ].join("\n");
}
function whatsDeferido(clienteId, lista) {
  const { naCarteira, url } = destinoDeferido(clienteId, lista), varios = lista.length > 1;
  const p = String(fichas.get(clienteId)?.nome || "").replace(/\(.*?\)/g, "").trim().split(/\s+/)[0] || "";
  const nome = p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : "";
  return `Olá${nome ? ", " + nome : ""}! ✅\n\n` + frasesDeferido(lista).map(([a, b]) => `${a} *${b}* pela Polícia Federal.`).join("\n") + "\n\n"
    + (naCarteira
      ? `${varios ? "Os documentos já estão" : "O documento já está"} na sua carteira *CAC em Dia*, ${varios ? "prontos" : "pronto"} para abrir e apresentar:\n👉 https://rwinvestimentos.com.br${url}`
      : assinante(clienteId) ? `Acompanhe seu processo aqui:\n👉 https://rwinvestimentos.com.br${url}` : ofertaCarteira(clienteId))
    + "\n\nPassarinho Assessoria Bélica";
}

// Resumo de como está o processo, para a consulta que o cliente pediu e ficou esperando
function avisoDeConsulta(dele, url, tag, quem = PADRAO) {
  const DOIS_DIAS = 2 * 86400000;
  const deferido = p => /^deferid/i.test(String(p.status || "").trim());
  const comDeferido = new Set(dele.filter(deferido).map(p => nomeServico(p.servico)));
  // processo já deferido há tempo não entra (só o deferido nos últimos 2 dias); indeferido antigo de serviço já deferido também não
  const andamento = dele
    .filter(p => !deferido(p) || (p.status_mudou_em && Date.now() - new Date(p.status_mudou_em).getTime() < DOIS_DIAS))
    .filter(p => !(/^indeferid/i.test(String(p.status || "").trim()) && comDeferido.has(nomeServico(p.servico))));
  const grupos = new Map();
  for (const p of andamento) {
    const chave = nomeServico(p.servico) + "|" + situacao(p.status);
    grupos.set(chave, (grupos.get(chave) || 0) + 1);
  }
  const linhas = [...grupos.entries()].slice(0, 3).map(([k, n]) => {
    const [serv, sit] = k.split("|");
    return `${serv}${n > 1 ? ` (${n})` : ""}: ${sit}`;
  });
  const resumo = linhas.length
    ? linhas.join(" · ") + (grupos.size > 3 ? ` e mais ${grupos.size - 3}` : "") + "."
    : "Seus processos estão em dia, sem pendências.";
  return {
    titulo: "✅ Seu processo foi acompanhado hoje",
    corpo: `${quem} conferiu hoje seu processo na Polícia Federal. ${resumo} ` +
      "Seguimos acompanhando e avisamos assim que houver novidade. Toque para ver os detalhes.",
    url, tag,
  };
}
async function marcarConsulta(a) {
  if (SIMULAR) return;
  await sb(`push_acompanhamento?endpoint=eq.${encodeURIComponent(a.endpoint)}&cliente_id=eq.${a.cliente_id}`,
    { method: "PATCH", body: JSON.stringify({ avisado_consulta_ts: new Date().toISOString() }), headers: { Prefer: "return=minimal" } });
}

// Consulta pedida pelo cliente no celular que ficou ESPERANDO (computador do escritório desligado ou site fechado) e
// foi feita depois (2026-11-26, o usuário pediu: "ele vai ficar ansioso esperando"): avisa SEMPRE, mesmo sem mudança e
// mesmo dentro das 6 horas. Esperou = feito mais de 90 s depois de pedido (quem ficou olhando a página já viu na hora).
const pedidosFeitos = await sb("pedidos_atualizacao?select=id,cliente_id,pedido_em,atualizado_em,automatico&status=eq.feito&avisado=eq.false");
const esperaram = new Set(pedidosFeitos
  .filter(p => !p.automatico && new Date(p.atualizado_em).getTime() - new Date(p.pedido_em).getTime() > 90 * 1000)
  .map(p => p.cliente_id));
let avisosPedido = 0;
const pedidoSemMudanca = aviso => /^📌/u.test(aviso?.titulo || ""); // resposta de consulta: não vira lembrete

// O que cada cliente recebeu nesta rodada, para o sininho do escritório (2026-12-24, o usuário pediu)
const noApp = new Map(); // cliente → { ok, texto }
const rotina = { lembrete: new Set() };
const anotarApp = (cliente, ok, texto) => noApp.set(cliente, { ok: ok || !!noApp.get(cliente)?.ok, texto });

for (const cliente of new Set(inscricoes.map(i => i.cliente_id))) {
  const aparelhos = inscricoes.filter(i => i.cliente_id === cliente);
  const mudaram = [...pendentes, ...confirmados].filter(p => p.cliente_id === cliente && !rascunho(p) && p.status);
  const url = `/acompanhamento/${cliente}`, tag = `acomp-${cliente}`;

  // Tudo o que mudou foi aprovado: aviso próprio, com o documento quando ele já está na carteira paga
  if (mudaram.length && mudaram.every(aprovado)) {
    const aviso = avisoDeferido(cliente, mudaram, tag);
    let chegou = false;
    for (const a of aparelhos) if (await enviar(a, aviso)) { chegou = true; avisosMudanca++; await marcarHoje(a); await marcarConsulta(a); await guardarPendente(a, aviso, true); }
    anotarApp(cliente, chegou, frasesDeferido(mudaram).map(([a, b]) => `${a} ${b.toLowerCase()}`).join(". "));
    continue;
  }

  // 0) Pedido do cliente que esperou: um aviso só, com a mudança (se houve) ou o resumo de como está
  if (esperaram.has(cliente)) {
    const dele = processos.filter(p => p.cliente_id === cliente && !rascunho(p) && p.status);
    const resumo = mudaram.length ? `Novidade: ${listar(mudaram)}.`
      : dele.length ? avisoDeConsulta(dele, url, tag).corpo.replace(/^.*? conferiu hoje seu processo na Polícia Federal\. /, "").replace(/ Seguimos acompanhando.*$/, "")
      : "Ainda não há solicitação enviada à Polícia Federal.";
    const aviso = { titulo: "📌 A consulta que você pediu foi feita",
      corpo: `${escritorio(cliente)} consultou seu processo na Polícia Federal. ${resumo} Toque para ver os detalhes.`, url, tag };
    let chegou = false;
    for (const a of aparelhos) if (await enviar(a, aviso)) { chegou = true; avisosPedido++; await marcarHoje(a); await marcarConsulta(a); if (mudaram.length) await guardarPendente(a, { ...aviso, titulo: "atualização do seu processo" }, true); }
    anotarApp(cliente, chegou, mudaram.length ? listar(mudaram) : "Consulta que o cliente pediu foi feita");
    continue;
  }

  // 1) Status mudou: avisa a mudança (vale também como o aviso desta consulta)
  if (mudaram.length) {
    const aviso = { titulo: `${escritorioCurto(cliente)} — atualização do seu processo`, corpo: listar(mudaram) + ". Toque para ver.", url, tag };
    let chegou = false;
    for (const a of aparelhos) if (await enviar(a, aviso)) { chegou = true; avisosMudanca++; await marcarHoje(a); await marcarConsulta(a); await guardarPendente(a, aviso, true); }
    anotarApp(cliente, chegou, listar(mudaram));
    continue;
  }
  // Aviso não aberto: manda de novo 1 vez por dia, até 3 vezes (o usuário pediu). Abriu → aviso_pendente fica vazio.
  for (const a of aparelhos) {
    if (!a.aviso_pendente || pedidoSemMudanca(a.aviso_pendente) || (a.aviso_reenvios || 0) >= REENVIOS_MAX) continue;
    if (a.aviso_enviado_em && Date.now() - new Date(a.aviso_enviado_em).getTime() < INTERVALO_REENVIO) continue;
    const aviso = { ...a.aviso_pendente, titulo: `Lembrete: ${String(a.aviso_pendente.titulo || "atualização do seu processo").replace(/^Lembrete: /, "")}` };
    if (await enviar(a, aviso)) { reenvios++; rotina.lembrete.add(cliente); await guardarPendente(a, a.aviso_pendente, false); }
  }
}

// WhatsApp de deferido: só mudança de verdade nos últimos 2 dias (o documento pode entrar um pouco depois do status). O
// banco confere a conta, o responsável e o telefone, e marca whats_deferido_em para nunca repetir.
const DONO_WHATS = "20021508-9edb-4f51-868d-75ebb2ae0215"; // conta da Passarinho
let whatsDeferidos = 0, whatsSemTelefone = 0;
const paraWhats = new Map(), noWhats = new Map(); // noWhats: cliente → { r, id da notificação do escritório, lista }
for (const p of processos) {
  const f = fichas.get(p.cliente_id);
  if (p.whats_deferido_em || !recente(p)) continue;
  if (!f || f.owner_id !== DONO_WHATS || !["", "PASSARINHO"].includes(String(f.responsavel || "").trim().toUpperCase()) || !aprovado(p)) continue;
  paraWhats.set(p.cliente_id, [...(paraWhats.get(p.cliente_id) ?? []), p]);
}
for (const [cliente, lista] of paraWhats) {
  if (SIMULAR) { whatsDeferidos++; continue; }
  try {
    const id = randomUUID(); // a notificação do escritório: o banco troca "na fila" por enviado
    const r = await sb("rpc/whats_deferido_enviar", { method: "POST", body: JSON.stringify({ p_cliente: cliente, p_processos: lista.map(p => p.id), p_texto: whatsDeferido(cliente, lista), p_notificacao: id }) });
    noWhats.set(cliente, { r, id, lista });
    if (r === "ok") whatsDeferidos++; else if (r === "sem telefone") whatsSemTelefone++;
  } catch (e) { console.error("WhatsApp de deferido:", e.message); } // nunca para os outros avisos
}

// WhatsApp das outras mudanças (em análise, exigência, indeferido...): as mesmas regras do deferido, que tem mensagem própria.
// "Concluído" sem documento espera a confirmação. whats_status guarda a última situação avisada, para nunca repetir.
const mudouHaPouco = p => !!p.status_mudou_em && Date.now() - new Date(p.status_mudou_em).getTime() <= 2 * 86400000;
function whatsMudanca(clienteId, lista) {
  const f = fichas.get(clienteId), p = String(f?.nome || "").replace(/\(.*?\)/g, "").trim().split(/\s+/)[0] || "";
  const grupos = new Map();
  for (const x of lista) { const k = `*${nomeServico(x.servico)}*|${situacao(x.status)}`; grupos.set(k, (grupos.get(k) || 0) + 1); }
  return `Olá${p ? ", " + p[0].toUpperCase() + p.slice(1).toLowerCase() : ""}! Seu processo na Polícia Federal teve uma atualização:\n\n`
    + [...grupos].map(([k, n]) => { const [s, st] = k.split("|"); return `📄 ${s}${n > 1 ? ` (${n})` : ""}: ${st}`; }).join("\n")
    + `\n\nAcompanhe aqui:\n👉 https://rwinvestimentos.com.br/acompanhamento/${f?.codigo_acompanhamento || clienteId}\n\nPassarinho Assessoria Bélica`;
}
let whatsMudancas = 0;
const paraMudanca = new Map(), noMudanca = new Map(); // noMudanca: cliente → { r, id, lista }
for (const p of processos) {
  const f = fichas.get(p.cliente_id);
  if (!p.status || p.status === p.whats_status || !mudouHaPouco(p) || rascunho(p) || /^\s*(deferid|conclu)/i.test(p.status)) continue;
  if (!f || f.owner_id !== DONO_WHATS || !["", "PASSARINHO"].includes(String(f.responsavel || "").trim().toUpperCase())) continue;
  paraMudanca.set(p.cliente_id, [...(paraMudanca.get(p.cliente_id) ?? []), p]);
}
for (const [cliente, lista] of paraMudanca) {
  if (SIMULAR) { whatsMudancas++; continue; }
  try {
    const id = randomUUID();
    const r = await sb("rpc/whats_mudanca_enviar", { method: "POST", body: JSON.stringify({ p_cliente: cliente, p_processos: lista.map(p => p.id), p_texto: whatsMudanca(cliente, lista), p_notificacao: id }) });
    noMudanca.set(cliente, { r, id, lista });
    if (r === "ok") whatsMudancas++;
  } catch (e) { console.error("WhatsApp de mudança:", e.message); }
}

// Linhas "o cliente foi avisado?" da notificação do escritório
function linhasAviso(cliente, deferido) {
  const app = noApp.get(cliente), w = noWhats.get(cliente) ?? noMudanca.get(cliente), f = fichas.get(cliente);
  const linhas = ["📱 Aplicativo: " + (app ? (app.ok ? "enviado ✅" : "não enviado ❌ (o celular dele não aceitou)")
    : inscricoes.some(i => i.cliente_id === cliente) ? "nenhum aviso agora" : "o cliente não ativou os avisos")];
  if (deferido && f?.owner_id === DONO_WHATS) {
    const outro = String(f.responsavel || "").trim().toUpperCase();
    linhas.push("💬 WhatsApp: " + (w?.r === "ok" ? "na fila (sai com o computador dos Pedidos ligado)"
      : w?.r === "sem telefone" ? "não enviado ❌ (cliente sem telefone)"
      : outro && outro !== "PASSARINHO" ? `não enviado (cliente de ${outro})`
      : w?.r === "repetido" ? "já tinha sido avisado"
      : processos.some(p => p.cliente_id === cliente && deferidos.includes(p) && !aprovado(p) && /aquisi/i.test(p.servico || "")) ? "não enviado (confira o resultado no Portal PF)"
      : "ainda não enviado (esperando o documento)"));
  }
  return "\n" + linhas.join("\n");
}
const noSino = new Set(); // clientes que já aparecem no sininho nesta rodada

// Processo que MUDOU para Deferido (o usuário pediu): avisa o escritório — sino do site (tabela notifications) e celular
// (push_inscricoes com user_id, o mesmo do aviso de vencidos do admin) — para o dono do cliente em Clientes Armas.
// Só mudança de verdade: sem avisado_status anterior é a primeira leitura da lista (processo antigo), não avisa.
let deferidosAvisados = 0;
const deferidos = [...pendentes.filter(p => /^(deferid|conclu)/i.test(String(p.status || "").trim()) && (p.avisado_status || "") !== "" && !rascunho(p)), ...confirmados];
if (deferidos.length) {
  const ids = [...new Set(deferidos.map(p => p.cliente_id))];
  const clientes = await sb(`declaracao_clientes?select=id,nome,owner_id&id=in.(${ids.join(",")})`);
  const insAdmin = await sb("push_inscricoes?select=endpoint,p256dh,auth,user_id&user_id=not.is.null");
  for (const c of clientes) {
    if (!c.owner_id) continue;
    // serviço com o nome curto e contado ("Guia de Tráfego (GT) (5)"), em vez de repetir o nome longo da PF 5 vezes
    const contagem = new Map();
    for (const p of deferidos.filter(p => p.cliente_id === c.id)) { const n = nomeServico(p.servico); contagem.set(n, (contagem.get(n) || 0) + 1); }
    const lista = [...contagem.entries()].map(([n, q]) => q > 1 ? `${n} (${q})` : n).join(", ");
    const soConcluido = deferidos.filter(p => p.cliente_id === c.id).every(p => !aprovado(p)); // sem documento: conferir
    const titulo = `✅ Processo ${soConcluido ? "concluído" : "deferido"}: ${c.nome}`;
    const mensagem = (soConcluido ? `${lista} de ${c.nome}: aparece como CONCLUÍDO no Portal PF. Confira o resultado.` : `${lista} de ${c.nome} foi DEFERIDO na Polícia Federal.`) + linhasAviso(c.id, true);
    noSino.add(c.id);
    if (!SIMULAR) {
      await sb("notifications", { method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ ...(noWhats.get(c.id)?.r === "ok" ? { id: noWhats.get(c.id).id } : {}), titulo, mensagem, created_by: c.owner_id, target_user_id: c.owner_id }) });
    }
    for (const a of insAdmin.filter(i => i.user_id === c.owner_id)) {
      if (SIMULAR) { enviados++; continue; }
      try {
        await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
          JSON.stringify({ titulo, corpo: mensagem, url: "/declaracoes", tag: `deferido-${c.id}` }), { TTL: 24 * 3600, urgency: "high" });
        enviados++;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) {
          await sb(`push_inscricoes?endpoint=eq.${encodeURIComponent(a.endpoint)}`, { method: "DELETE" });
          removidas++;
        } else falhas++;
      }
    }
    deferidosAvisados++;
  }
}

// Os outros clientes avisados: um aviso no sininho por cliente; os de rotina (consulta do dia e lembrete) numa linha só por dia
let sinoAvisados = 0;
if (!SIMULAR) try {
  for (const cliente of new Set([...noApp.keys(), ...[...noWhats, ...noMudanca].filter(([, w]) => w.r === "ok").map(([k]) => k)])) {
    const f = fichas.get(cliente), app = noApp.get(cliente), w = noWhats.get(cliente) ?? noMudanca.get(cliente);
    if (!f?.owner_id || noSino.has(cliente)) continue;
    const texto = app?.texto || (!noWhats.has(cliente) ? listar(w.lista) : "") || frasesDeferido(w.lista).map(([a, b]) => `${a} ${b.toLowerCase()}`).join(". ");
    await sb("notifications", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({
      ...(w?.r === "ok" ? { id: w.id } : {}), titulo: `📨 ${app?.ok || w?.r === "ok" ? "Cliente avisado" : "Aviso não chegou"}: ${f.nome}`,
      mensagem: texto + "." + linhasAviso(cliente, !!w), created_by: f.owner_id, target_user_id: f.owner_id }) });
    sinoAvisados++;
  }
  const titulo = `📨 Avisos de rotina aos clientes — ${HOJE.split("-").reverse().join("/")}`;
  const TIPOS = [["lembrete", "Lembrete de aviso não aberto"]];
  const donos = new Set([...rotina.lembrete].map(k => fichas.get(k)?.owner_id).filter(Boolean));
  for (const dono of donos) {
    const antes = (await sb(`notifications?select=id,mensagem&target_user_id=eq.${dono}&titulo=eq.${encodeURIComponent(titulo)}&limit=1`))?.[0];
    const linhas = TIPOS.map(([tipo, rotulo]) => {
      const ja = String(antes?.mensagem || "").split("\n").find(l => l.startsWith(rotulo))?.replace(/^.*?: /, "").split(", ") ?? [];
      const nomes = [...new Set([...ja, ...[...rotina[tipo]].filter(k => fichas.get(k)?.owner_id === dono).map(k => String(fichas.get(k).nome).replace(/,/g, " "))])];
      return nomes.length ? `${rotulo} (${nomes.length}): ${nomes.join(", ")}` : "";
    }).filter(Boolean).join("\n");
    if (antes) await sb(`notifications?id=eq.${antes.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ mensagem: linhas }) });
    else await sb("notifications", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ titulo, mensagem: linhas, created_by: dono, target_user_id: dono }) });
    sinoAvisados++;
  }
} catch (e) { console.error("Sininho do escritório:", e.message); } // nunca impede de marcar como avisado

// marca o status como avisado (também rascunho e cliente sem aparelho inscrito: quem ativar depois não recebe coisa antiga)
if (!SIMULAR) {
  for (const p of pendentes) {
    await sb(`processos_pf?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ avisado_status: p.status }), headers: { Prefer: "return=minimal" } });
  }
  for (const p of processos.filter(p => !p.deferido_avisado_em && aprovado(p) && (pendentes.includes(p) || confirmados.includes(p)))) {
    await sb(`processos_pf?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ deferido_avisado_em: new Date().toISOString() }), headers: { Prefer: "return=minimal" } });
  }
  // pedidos feitos: avisados (também os que não esperaram e os de cliente sem aparelho inscrito)
  for (const p of pedidosFeitos) {
    await sb(`pedidos_atualizacao?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ avisado: true }), headers: { Prefer: "return=minimal" } });
  }
}

console.log(`${SIMULAR ? "[simulação] " : ""}status novos: ${pendentes.length} | aparelhos inscritos: ${inscricoes.length}` +
  ` | avisos de mudança: ${avisosMudanca} | consultas pedidas: ${avisosPedido} | enviados: ${enviados}` +
  ` | WhatsApp de deferido: ${whatsDeferidos} (sem telefone: ${whatsSemTelefone}) | WhatsApp de mudança: ${whatsMudancas} | lembretes (não abertos): ${reenvios} | deferidos avisados ao escritório: ${deferidosAvisados} | avisos no sininho: ${sinoAvisados} | inscrições removidas: ${removidas} | falhas: ${falhas}`);
if (falhas && !enviados) process.exit(1);
