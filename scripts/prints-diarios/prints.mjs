// Prints diários do sistema no Google Drive (2026-12-29, o usuário: "todo dia bata print e salva no meu Google Drive").
// Abre um Chrome separado e escondido (perfil só dele, em PASTA/perfil), já logado, passa por cada tela do menu do Financeiro
// para baixo e salva a tela inteira. Só olha: gravação no banco é bloqueada. Uso: node prints.mjs [entrar]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SITE = "https://rwinvestimentos.com.br";
const PASTA = "C:/PassarinhoPrints", PERFIL = PASTA + "/perfil";
const DESTINO = "G:/Meu Drive/Prints do Sistema";
const GUARDAR = 90; // dias
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(f => fs.existsSync(f));
const TELAS = [
  ["Controle Financeiro", "/financeiro"], ["Contrato Clientes", "/emprestimos"], ["Painel Admin", "/admin"], ["CPA", "/cpa"],
  ["Delay Esportivo", "/delay-esportivo"], ["Dashboard Delay", "/delay-dashboard"], ["Laudos", "/laudos"], ["Clientes Armas", "/declaracoes"],
  ["CAC em Dia", "/carteira-digital"], ["Financeiro dos Clientes", "/financeiro-clientes"], ["Anotacoes", "/anotacoes"],
  ["Atendimento", "/atendimento"], ["WhatsApp", "/whatsapp"], ["Servidor", "/servidor"], ["GRU por Pix", "/gru-pix"],
];
const espera = ms => new Promise(r => setTimeout(r, ms));
const agora = new Date(), dois = n => String(n).padStart(2, "0");
const DIA = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
fs.mkdirSync(PERFIL, { recursive: true });
const anotar = t => { console.log(t); fs.appendFileSync(PASTA + "/registro.txt", `${new Date().toLocaleString("pt-BR")} ${t}\n`); };

if (process.argv[2] === "entrar") {
  spawn(CHROME, [`--user-data-dir=${PERFIL}`, "--no-first-run", "--no-default-browser-check", "--new-window", SITE + "/auth"], { detached: true, stdio: "ignore" }).unref();
  process.exit(0);
}

async function abrir() {
  const arqPorta = PERFIL + "/DevToolsActivePort";
  fs.rmSync(arqPorta, { force: true });
  const proc = spawn(CHROME, [`--user-data-dir=${PERFIL}`, "--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check",
    "--hide-scrollbars", "--mute-audio", "--window-size=1920,1080", "about:blank"], { stdio: "ignore", windowsHide: true });
  for (let i = 0; i < 60 && !fs.existsSync(arqPorta); i++) await espera(500);
  if (!fs.existsSync(arqPorta)) { proc.kill(); throw new Error("o Chrome dos prints não abriu (a janela de entrar ainda está aberta?)"); }
  await espera(500);
  const porta = fs.readFileSync(arqPorta, "utf8").split("\n")[0].trim();
  const alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find(t => t.type === "page");
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0; const espero = new Map();
  const cdp = (method, params = {}) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { espero.delete(id); no(new Error(method + " demorou")); }, 60000);
    espero.set(id, m => { clearTimeout(t); m.error ? no(new Error(m.error.message)) : ok(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { espero.get(m.id)?.(m); espero.delete(m.id); return; }
    if (m.method === "Fetch.requestPaused") {
      const { url, method } = m.params.request, id = m.params.requestId;
      // só leitura: nada de gravar, apagar, mandar arquivo ou chamar função que não seja de consulta
      const grava = !["GET", "HEAD", "OPTIONS"].includes(method) && !/\/auth\/v1\//.test(url) && !/\/rest\/v1\/rpc\/(get_|nomes_contas|emprestimo_cobrancas_previa|whats_esperando)/.test(url) && !/\/storage\/v1\/object\/(sign|list)\//.test(url);
      if (grava) bloqueados.add(method + " " + new URL(url).pathname);
      cdp(grava ? "Fetch.failRequest" : "Fetch.continueRequest", grava ? { requestId: id, errorReason: "BlockedByClient" } : { requestId: id }).catch(() => {});
    }
  };
  const fechar = async () => { await cdp("Browser.close").catch(() => {}); await espera(1500); proc.kill(); };
  return { cdp, fechar };
}
const bloqueados = new Set();

// Tela pronta = sem "Carregando" e com o texto parado por 2 s
const PRONTA = `(() => { const t = document.body?.innerText || ""; return JSON.stringify({ login: location.pathname.startsWith("/auth"), carregando: /Carregando|Buscando/i.test(t) || !!document.querySelector(".animate-spin"), erro: /Não deu para buscar|Não foi possível carregar/i.test(t), n: t.length }); })()`;
// Listas com rolagem por dentro aparecem inteiras no print
const ESTICAR = `(() => { for (const e of document.querySelectorAll("body *")) { const s = getComputedStyle(e);
  if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4) { for (let p = e; p && p !== document.body; p = p.parentElement) { p.style.setProperty("height", "auto", "important"); p.style.setProperty("max-height", "none", "important"); } e.style.setProperty("overflow", "visible", "important"); } }
  return 1; })()`;

// Telas que abrem com parte escondida: mostra tudo antes do print (só filtro e abrir lista, nada que grave)
const ABRIR_TUDO = {
  "/delay-esportivo": `(() => { const b = [...document.querySelectorAll("button")].find(x => /^Todos\\s*\\d+$/.test(x.innerText.trim())); b?.click(); return !!b; })()`,
  "/financeiro": `(() => { const l = [...document.querySelectorAll("button, [role=button], .cursor-pointer")].filter(x => /\\d+ ite(m|ns|ms)\\b/.test(x.innerText) && !/Adicionar/.test(x.innerText)); const f = l.filter(x => !l.some(y => y !== x && x.contains(y))); f.forEach(x => x.click()); return f.length; })()`,
};

async function rodada() {
  const pasta = `${DESTINO}/${DIA}`, falhas = [];
  let feitas = 0;
  const { cdp, fechar } = await abrir();
  const js = async expression => (await cdp("Runtime.evaluate", { expression, returnByValue: true })).result.value;
  try {
    await cdp("Page.enable");
    await cdp("Fetch.enable", { patterns: [{ urlPattern: "https://*.supabase.co/*" }] });
    for (const [i, [nome, rota]] of TELAS.entries()) {
      if (process.argv[3] && !process.argv[3].split(",").includes(rota)) continue;
      const num = dois(i + 1);
      try {
        await cdp("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
        await cdp("Page.navigate", { url: `${SITE}${rota}?print=1` });
        await espera(3000);
        let antes = -1, parado = 0, e = null;
        for (let k = 0; k < 40 && parado < 2; k++) {
          await espera(1000);
          e = JSON.parse(await js(PRONTA));
          if (e.login && k > 5) throw Object.assign(new Error("precisa entrar de novo na conta"), { login: true });
          parado = !e.login && !e.carregando && e.n > 40 && e.n === antes ? parado + 1 : 0;
          antes = e.n;
        }
        if (e.erro) throw new Error("os dados não carregaram");
        if (e.login || e.n <= 40 || (parado < 2 && e.carregando)) throw new Error("a tela não terminou de carregar");
        if (ABRIR_TUDO[rota]) { if (!await js(ABRIR_TUDO[rota])) anotar(`aviso ${nome}: não achei o botão de mostrar tudo`); await espera(4000); }
        await js(ESTICAR);
        await espera(500);
        const alto = Math.max(1080, Math.min(120000, await js("Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)")));
        const PARTE = 6000, partes = Math.ceil(alto / PARTE), fotos = [];
        for (let p = 0; p < partes; p++) {
          const { data } = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 82, captureBeyondViewport: true, clip: { x: 0, y: p * PARTE, width: 1920, height: Math.min(PARTE, alto - p * PARTE), scale: 1 } });
          fotos.push(Buffer.from(data, "base64"));
        }
        fs.mkdirSync(pasta, { recursive: true });
        for (const f of fs.readdirSync(pasta)) if (f.startsWith(num + " ")) fs.rmSync(`${pasta}/${f}`);
        fotos.forEach((b, p) => fs.writeFileSync(`${pasta}/${num} ${nome}${partes > 1 ? ` - parte ${p + 1} de ${partes}` : ""}.jpg`, b));
        feitas++;
        anotar(`ok ${nome} ${alto}px ${partes} foto(s)`);
      } catch (x) {
        falhas.push(nome); anotar(`falhou ${nome}: ${x.message}`);
        if (x.login) throw x;
      }
    }
  } finally { await fechar(); }
  if (bloqueados.size) anotar("gravações bloqueadas: " + [...bloqueados].join(", "));
  return { feitas, falhas };
}

const AVISO = DESTINO + "/ATENCAO - os prints pararam.txt";
let r = null, erro = "";
if (!fs.existsSync("G:/Meu Drive")) { anotar("Google Drive fora do ar neste computador"); process.exit(1); }
for (let t = 0; t < 3; t++) {
  try { r = await rodada(); erro = r.falhas.length ? "Não deu para tirar print de: " + r.falhas.join(", ") : ""; if (!erro) break; }
  catch (x) { erro = x.message; if (x.login) break; }
  if (t < 2) await espera(process.argv[2] === "teste" ? 5000 : 10 * 60000);
}
fs.mkdirSync(DESTINO, { recursive: true });
if (erro) fs.writeFileSync(AVISO, `${agora.toLocaleString("pt-BR")}\r\n${erro}\r\n`);
else {
  fs.rmSync(AVISO, { force: true });
  // apaga só as pastas de dia feitas por este programa e só depois de um dia completo
  const limite = Date.now() - GUARDAR * 86400000;
  for (const d of fs.readdirSync(DESTINO)) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + "T12:00:00").getTime() < limite) fs.rmSync(`${DESTINO}/${d}`, { recursive: true, force: true });
}
anotar(`fim: ${r?.feitas ?? 0} de ${TELAS.length}${erro ? " | " + erro : ""}`);
process.exit(erro ? 1 : 0);
