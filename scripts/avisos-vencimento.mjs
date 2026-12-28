// Aviso diário de documento vencido da Carteira CAC no celular (notificação push), rodado pelo GitHub
// (.github/workflows/avisos-vencimento.yml) todo dia às 9h, 13h e 18h de Manaus.
// - Cliente que ativou os avisos na Carteira dele: recebe enquanto tiver documento vencido.
// - Admin que ativou no site: recebe a lista de todos os documentos vencidos.
// Regra igual à de src/lib/avisosCarteira.ts: vale a última data dd/mm/aaaa do campo de validade e o documento conta
// como vencido a partir do dia seguinte. O repositório é público: o log mostra só contagens, nunca nome de cliente.
import webpush from "web-push";

const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";
const CHAVE = process.env.SUPABASE_SERVICE_KEY;
const VAPID_PUBLICA = process.env.VAPID_PUBLIC_KEY || "BF1ME-nzhytUwCwzTP4kuzugmd0CNfZJ46rWHBYICzg3EH8Id_8DhzXyyo3MLbQtmOEWfr-BeLqq72ixUxyX4Bo";
const SO_ADMIN = process.env.SO_ADMIN === "true";   // teste manual: só o celular do admin
const SIMULAR = process.env.SIMULAR === "true";     // só conta, não envia
// a chave colada no GitHub pode vir com espaço, quebra de linha ou aspas em volta: tira antes de usar
const VAPID_PRIVADA = String(process.env.VAPID_PRIVATE_KEY || "").trim().replace(/^["']+|["']+$/g, "").replace(/=+$/, "");
if (!CHAVE || !VAPID_PRIVADA) { console.error("Faltam os segredos SUPABASE_SERVICE_KEY / VAPID_PRIVATE_KEY"); process.exit(1); }
if (!/^[A-Za-z0-9_-]{43}$/.test(VAPID_PRIVADA)) {
  // diagnóstico sem mostrar a chave: tamanho e tipo de caractere errado
  const invalidos = [...new Set(VAPID_PRIVADA.replace(/[A-Za-z0-9_-]/g, ""))]
    .map(c => (c === " " ? "espaço" : /[\r\n]/.test(c) ? "quebra de linha" : JSON.stringify(c)));
  console.error(`VAPID_PRIVATE_KEY inválida: ${VAPID_PRIVADA.length} caracteres (o certo são 43)` + (invalidos.length ? `; caracteres fora do padrão: ${invalidos.join(" ")}` : ""));
  process.exit(1);
}
webpush.setVapidDetails("mailto:adm@passarinhoassessoriabelica.com.br", VAPID_PUBLICA, VAPID_PRIVADA);

const ROTULO = { cr: "CR", craf: "CRAF da Arma", gt: "GT", cert: "Certificado" };

async function sb(caminho, init = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    ...init,
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status} em ${caminho.split("?")[0]}`);
  return r.status === 204 ? null : r.json();
}

// "hoje" em Manaus (o GitHub roda em UTC)
const [ha, hm, hd] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date()).split("-").map(Number);
const HOJE = Date.UTC(ha, hm - 1, hd);
function diasVencido(validade) {
  const ultima = (String(validade || "").match(/\d{2}\/\d{2}\/\d{4}/g) || []).pop();
  if (!ultima) return null;
  const [d, m, a] = ultima.split("/").map(Number);
  const dias = Math.round((HOJE - Date.UTC(a, m - 1, d)) / 86400000);
  return dias > 0 ? dias : null; // vencido a partir do dia seguinte à validade
}
const haDias = n => `há ${n} ${n === 1 ? "dia" : "dias"}`;

// Perto de vencer (o usuário pediu, 2026-11-22: "principalmente GT, que vale só 6 meses", para o cliente não ficar
// irregular). Mesma antecedência do sininho (src/lib/avisosCarteira.ts MESES_ANTES): GT 1 mês, CR e CRAF 3 meses.
// Para não incomodar por meses: só na rodada da manhã, toda segunda-feira, e todo dia na última semana.
const MESES_ANTES = { gt: 1, cr: 3, craf: 3 };
function diasParaVencer(tipo, validade) {
  const ultima = (String(validade || "").match(/\d{2}\/\d{2}\/\d{4}/g) || []).pop();
  const meses = MESES_ANTES[tipo];
  if (!ultima || !meses) return null;
  const [d, m, a] = ultima.split("/").map(Number);
  const dias = Math.round((Date.UTC(a, m - 1, d) - HOJE) / 86400000);
  return dias >= 0 && HOJE >= Date.UTC(a, m - 1 - meses, d) ? dias : null;
}
const agoraManaus = new Intl.DateTimeFormat("en-US", { timeZone: "America/Manaus", hour: "numeric", hour12: false, weekday: "short" }).formatToParts(new Date());
const HORA = Number(agoraManaus.find(p => p.type === "hour")?.value || 0);
const SEGUNDA = agoraManaus.find(p => p.type === "weekday")?.value === "Mon";
const RODADA_DA_MANHA = HORA < 11;
const emDias = n => n === 0 ? "hoje" : `em ${n} ${n === 1 ? "dia" : "dias"}`;

const docs = await sb("carteira_docs?select=tipo,data_expedicao,data_validade,carteira_cliente_id,carteira_clientes(nome,paga_ate)&data_validade=neq.");
// carteira paga por mês (2026-12-20): o cliente só recebe aviso de vencimento com a carteira paga (o admin continua vendo todos)
const pagas = new Set(docs.filter(d => d.carteira_clientes?.paga_ate && new Date(d.carteira_clientes.paga_ate) > new Date()).map(d => d.carteira_cliente_id));
const vencidos = [];
for (const d of docs) {
  const dias = diasVencido(d.data_validade);
  if (dias) vencidos.push({ cliente: d.carteira_cliente_id, nome: d.carteira_clientes?.nome || "Cliente", rotulo: ROTULO[d.tipo] || String(d.tipo).toUpperCase(), dias });
}
vencidos.sort((a, b) => a.dias - b.dias);
const proximos = [];
for (const d of docs) {
  const dias = diasParaVencer(d.tipo, d.data_validade);
  if (dias !== null) proximos.push({ cliente: d.carteira_cliente_id, rotulo: ROTULO[d.tipo] || String(d.tipo).toUpperCase(), dias });
}
proximos.sort((a, b) => a.dias - b.dias);

// Habitualidade (2026-12-28, o usuário pediu): um aviso por mês, no mesmo dia do
// mês em que o prazo fecha (CR de 06/08: todo dia 6), e dois por mês nos 3 últimos meses (mais um 15 dias depois). MESMA conta de
// src/lib/habitualidade.ts: CR de antes de 27/12/2023 fecha todo ano em 27/12; depois disso, 12 meses da data do CR.
const CORTE_HAB = Date.UTC(2023, 11, 27);
const lerData = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})(?!.*\d{2}\/\d{2}\/\d{4})/.exec(s || ""); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : null; };
const maisAnos = (t, n) => { const d = new Date(t), a = d.getUTCFullYear() + n, m = d.getUTCMonth(); return Math.min(Date.UTC(a, m, d.getUTCDate()), Date.UTC(a, m + 1, 0)); };
function prazoHabitualidade(crs) {
  const saidas = crs.flatMap(d => {
    const exp = lerData(d.data_expedicao), val = lerData(d.data_validade);
    const t = exp ?? (val === null ? null : maisAnos(val, -3) > HOJE ? 0 : maisAnos(val, -3));
    return t === null || t > HOJE ? [] : [t];
  });
  if (!saidas.length) return null;
  const saiu = Math.min(...saidas), base = saiu < CORTE_HAB ? CORTE_HAB : saiu;
  let n = 1; while (maisAnos(base, n) < HOJE) n++;
  const fim = maisAnos(base, n);
  const br = t => new Date(t).toISOString().slice(0, 10).split("-").reverse().join("/");
  // meses que faltam, só no dia do aviso (mês sem esse dia: vale o último dia do mês); nos outros dias, null
  const d = new Date(fim), menosMeses = k => Math.min(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k, d.getUTCDate()), Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k + 1, 0));
  const dias = Math.round((fim - HOJE) / 86400000), meio = [1, 2, 3].some(k => menosMeses(k) + 15 * 86400000 === HOJE);
  const meses = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].find(k => menosMeses(k) === HOJE) ?? null;
  return { meses, dias, avisar: meses !== null || meio, data: br(fim), saiu: saiu ? br(saiu) : "" };
}
const crsDe = new Map();
for (const d of docs) if (d.tipo === "cr") crsDe.set(d.carteira_cliente_id, [...(crsDe.get(d.carteira_cliente_id) || []), d]);
const habitualidade = new Map([...crsDe].map(([id, crs]) => [id, prazoHabitualidade(crs)]).filter(([, h]) => h));

const inscricoes = await sb("push_inscricoes?select=endpoint,p256dh,auth,carteira_cliente_id,user_id");

let enviados = 0, removidas = 0, falhas = 0;
// true se a notificação foi entregue ao serviço de push (na simulação, se seria enviada)
async function enviar(insc, aviso) {
  if (SIMULAR) { enviados++; return true; }
  try {
    await webpush.sendNotification({ endpoint: insc.endpoint, keys: { p256dh: insc.p256dh, auth: insc.auth } },
      JSON.stringify(aviso), { TTL: 12 * 3600, urgency: "high" });
    enviados++;
    return true;
  } catch (e) {
    // aparelho que desinstalou ou tirou a permissão: a inscrição não vale mais
    if (e.statusCode === 404 || e.statusCode === 410) {
      await sb(`push_inscricoes?endpoint=eq.${encodeURIComponent(insc.endpoint)}`, { method: "DELETE" });
      removidas++;
    } else falhas++;
    return false;
  }
}

// Nome e logo do escritório de cada carteira (2026-12-04: cliente da JB recebia "renove com a Passarinho"): a marca da
// conta dona da carteira (Configurações → Minha marca); sem marca, a Passarinho
const marcaPorDono = new Map(), donoDaCarteira = new Map();
try {
  for (const m of await sb("marca_conta?select=owner_id,nome,logo_url")) if (m.nome || m.logo_url) marcaPorDono.set(m.owner_id, m);
  for (const k of await sb("carteira_clientes?select=id,owner_id")) donoDaCarteira.set(k.id, k.owner_id);
} catch { /* sem a tabela de marcas: tudo com a padrão */ }
const marcaDa = carteira => marcaPorDono.get(donoDaCarteira.get(carteira));
const escritorio = carteira => marcaDa(carteira)?.nome || "Passarinho";
const admins = new Set((await sb("user_roles?select=user_id&role=eq.admin")).map(r => r.user_id));

let clientesAvisados = 0, adminsAvisados = 0, avisosVencendo = 0, avisosHabitualidade = 0;
for (const insc of inscricoes) {
  const h = habitualidade.get(insc.carteira_cliente_id);
  if (!h || insc.user_id || SO_ADMIN || !RODADA_DA_MANHA || !pagas.has(insc.carteira_cliente_id) || !h.avisar) continue;
  const falta = h.meses === null ? `faltam ${h.dias} dias!` : h.meses === 0 ? "hoje é o último dia!" : h.meses === 1 ? "falta 1 mês!" : h.meses <= 3 ? `faltam ${h.meses} meses!` : `você tem ${h.meses} meses`;
  if (await enviar(insc, { titulo: `Habitualidade: ${falta}`, corpo: `${h.saiu ? `Seu CR é de ${h.saiu}. ` : ""}Já fez seus treinos? Faça até ${h.data} para não ficar irregular.`,
    url: `/carteira/${insc.carteira_cliente_id}`, tag: "habitualidade", icon: marcaDa(insc.carteira_cliente_id)?.logo_url || undefined })) avisosHabitualidade++;
}
for (const insc of inscricoes) {
  if (insc.user_id) {
    // o admin vê todos; as outras contas (sistema alugado) só os clientes delas
    const deles = admins.has(insc.user_id) ? vencidos : vencidos.filter(v => donoDaCarteira.get(v.cliente) === insc.user_id);
    if (!deles.length) continue;
    const lista = deles.slice(0, 4).map(v => `${v.rotulo} — ${v.nome} (${haDias(v.dias)})`).join("; ");
    const mais = deles.length > 4 ? ` e mais ${deles.length - 4}` : "";
    if (await enviar(insc, {
      titulo: `CAC em Dia: ${deles.length} ${deles.length === 1 ? "documento vencido" : "documentos vencidos"}`,
      corpo: lista + mais, url: "/carteira-digital", tag: "vencidos-admin",
    })) adminsAvisados++;
  } else if (!SO_ADMIN && pagas.has(insc.carteira_cliente_id)) {
    const meus = vencidos.filter(v => v.cliente === insc.carteira_cliente_id);
    if (!meus.length) {
      // nada vencido: perto de vencer (rodada da manhã; toda segunda, e todo dia na última semana)
      const prox = proximos.filter(v => v.cliente === insc.carteira_cliente_id);
      if (!prox.length || !RODADA_DA_MANHA || !(SEGUNDA || prox[0].dias <= 7)) continue;
      const esc = escritorio(insc.carteira_cliente_id), icon = marcaDa(insc.carteira_cliente_id)?.logo_url || undefined;
      const corpo = prox.length === 1
        ? `Seu ${prox[0].rotulo} vence ${emDias(prox[0].dias)}. Renove a tempo com a ${esc} para não ficar irregular. Toque para ver.`
        : `Documentos perto de vencer: ${prox.map(v => `${v.rotulo} (${emDias(v.dias)})`).join(", ")}. Renove a tempo com a ${esc} para não ficar irregular.`;
      if (await enviar(insc, { titulo: `${esc} — documento perto de vencer`, corpo, url: `/carteira/${insc.carteira_cliente_id}`, tag: "vencendo", icon }))
        { clientesAvisados++; avisosVencendo++; }
      continue;
    }
    const esc = escritorio(insc.carteira_cliente_id), icon = marcaDa(insc.carteira_cliente_id)?.logo_url || undefined;
    const corpo = meus.length === 1
      ? `Seu ${meus[0].rotulo} venceu ${haDias(meus[0].dias)}. Toque para ver e renovar com a ${esc}.`
      : `${meus.length} documentos vencidos: ${meus.map(v => `${v.rotulo} (${haDias(v.dias)})`).join(", ")}. Toque para renovar com a ${esc}.`;
    if (await enviar(insc, { titulo: `${esc} — documento vencido`, corpo, url: `/carteira/${insc.carteira_cliente_id}`, tag: "vencidos", icon }))
      clientesAvisados++;
  }
}

console.log(`${SIMULAR ? "[simulação] " : ""}documentos vencidos: ${vencidos.length} | perto de vencer: ${proximos.length} (avisos: ${avisosVencendo}, rodada da manhã: ${RODADA_DA_MANHA ? "sim" : "não"}) | habitualidade: ${habitualidade.size} (avisos: ${avisosHabitualidade}) | aparelhos inscritos: ${inscricoes.length}` +
  ` | avisados: ${clientesAvisados} cliente(s), ${adminsAvisados} admin | enviados: ${enviados} | inscrições removidas: ${removidas} | falhas: ${falhas}`);
if (falhas && !enviados) process.exit(1);
