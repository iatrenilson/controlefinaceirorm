import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { Bell, BellOff } from "lucide-react";
import PuxarParaAtualizar from "@/components/PuxarParaAtualizar";
import { aoVoltarParaOApp, manterAtualizado } from "@/lib/atualizarApp";
import { pushSuportado, inscricaoAtual, ativarPush, abertoComoApp, ehIOS, marcarAvisoAberto } from "@/lib/avisosPush";

// Página pública que o cliente abre pelo link /acompanhamento/<iniciais do nome, ex.: rmc> (ou o id antigo do cliente em Clientes Armas).
// Mostra cada processo como o Sinarm CAC mostra ("Fluxo de Processo" e as colunas da lista de processos), com o status
// que o Passarinho grava quando o escritório abre a lista na conta gov do cliente (Sinarm CAC ou Portal PF).
// O cliente pode ativar o aviso no celular: o GitHub (avisos-acompanhamento.yml) avisa quando um status muda.
const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
// marca do escritório deste cliente (logo e nome — Configurações → Minha marca, 2026-12-04)
import { MARCA_NEUTRA, marcaDoCliente, usarIconeDaMarca, iconeInstalar, type Marca } from "@/lib/marca";

// Layout do Sinarm CAC nas cores da logo da Passarinho (dourado e preto). VERDE/VERDE_CLARO ficaram com o nome antigo,
// mas são o dourado da logo
const VERDE = "#d4a730", VERDE_CLARO = "#f2c230", CABECALHO = "#2a2418", FUNDO = "#17140f", BORDA = "#3a3222";
const TEXTO = "#ede7d9", APAGADO = "#9a8c76", FONT = "Roboto, 'Segoe UI', system-ui, sans-serif";
const PRETO = "#0b0908", CARTAO = "#131110";

interface Processo {
  protocolo: string; servico: string; descricao: string; status: string;
  data_solicitacao?: string; status_desde?: string; consultado_em?: string;
  // origem: "sinarm" (Sinarm CAC, servicos.pf.gov.br) ou "portal" (Portal PF); motivo, GRU e fila só vêm do Sinarm CAC
  origem?: string; motivo?: string; gru?: string; posicao_fila?: string;
}
interface Dados { id?: string; nome: string; etapa?: string; processos: Processo[]; carteira?: string | null;
  // documentos prontos que a Passarinho pôs na carteira; sem a carteira paga, só abrem depois do pagamento
  documentos?: { protocolo: string; tipo: string; em: string }[]; carteira_paga?: boolean;
}
const NOME_DOC: Record<string, string> = { gt: "Sua guia de tráfego", craf: "Seu CRAF", cr: "Seu CR" };

// Etapa do cliente no escritório (o status do card em Clientes Armas), só enquanto não há nada lido da PF
const ETAPAS: Record<string, string> = {
  doc: "Reunindo os documentos do CR",
  docaut: "Reunindo os documentos da Autorização de Compra",
  analise: "CR em análise na Polícia Federal",
  deferido: "CR deferido",
  autor: "Autorização de Compra em análise",
  doccraf: "Reunindo os documentos do CRAF",
  craf: "CRAF em análise",
  docrencraf: "Reunindo os documentos da renovação do CRAF",
  rencraf: "Renovação do CRAF em análise",
  gt: "Reunindo os documentos da Guia de Tráfego",
  gtanalise: "Guia de Tráfego em análise",
  completo: "Processo concluído",
};

// "Fluxo de Processo" do Sinarm CAC
// (o último é "Finalizado (Deferido/Indeferido)" no Sinarm; curto aqui para caber na tela do celular)
const FLUXO = ["Pendente", "Iniciado", "Pronto para Análise", "Em Análise", "Restituído", "Finalizado"];
const sem = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
function passoDoStatus(status: string) {
  const s = sem(status);
  if (/deferid|indeferid|conclu|finaliz|cancelad|arquivad/.test(s)) return 5;
  if (/restitu/.test(s)) return 4;
  if (/em analise|processament/.test(s)) return 3;
  if (/pronto/.test(s)) return 2;
  if (/iniciad/.test(s)) return 1;
  return 0; // Pendente, "Aguardando documentação" (Portal PF)...
}
function corDoStatus(status: string) {
  const s = sem(status);
  if (/indeferid|cancelad|arquivad|negad|reprovad/.test(s)) return { cor: "#ff8a80", fundo: "rgba(255,138,128,0.14)" };
  if (/deferid|conclu|emitid|aprovad|finalizad/.test(s)) return { cor: "#4ade80", fundo: "rgba(74,222,128,0.14)" };
  if (/analise|processament|tramit|pronto|iniciad/.test(s)) return { cor: "#60a5fa", fundo: "rgba(96,165,250,0.14)" };
  if (/aguardand|pendent|exigenc|restitu/.test(s)) return { cor: "#fbbf24", fundo: "rgba(251,191,36,0.14)" };
  return { cor: VERDE, fundo: "rgba(212,167,48,0.14)" };
}

const dataHora = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

function Fluxo({ passo }: { passo: number }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", padding: "14px 6px 6px" }}>
      {FLUXO.map((rotulo, i) => {
        const feito = i < passo, atual = i === passo;
        return (
          <div key={rotulo} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", position: "relative" }}>
            {i > 0 && (
              <div style={{ position: "absolute", top: 11, right: "50%", width: "100%", height: 2, background: i <= passo ? VERDE : "#4a4238" }} />
            )}
            <div style={{
              position: "relative", width: 24, height: 24, borderRadius: "50%", fontSize: 12, fontWeight: 700,
              display: "flex", alignItems: "center", justifyContent: "center", color: atual || feito ? PRETO : "#d6cfc2",
              background: atual ? VERDE_CLARO : feito ? VERDE : "#4a4238",
              boxShadow: atual ? `0 0 0 4px rgba(242,194,48,0.28)` : "none",
            }}>{i + 1}</div>
            <div style={{ fontSize: 10, marginTop: 6, textAlign: "center", lineHeight: 1.2, padding: "0 2px",
              color: atual ? VERDE_CLARO : APAGADO, fontWeight: atual ? 700 : 400 }}>{rotulo}</div>
          </div>
        );
      })}
    </div>
  );
}

// Evento do Chrome do Android que permite abrir a janela "Instalar aplicativo"
interface InstalarEvento extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }>; }

// Desenhos dos botões do Safari, para o cliente reconhecer na tela
function IconeCompartilhar() {
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="#0a84ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10 12H8a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V13a1 1 0 0 0-1-1h-2" />
      <path d="M15 4v15M10.5 8.5 15 4l4.5 4.5" />
    </svg>
  );
}
function IconeAdicionar() {
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="#ede7d9" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <rect x="5" y="5" width="20" height="20" rx="5" />
      <path d="M15 10v10M10 15h10" />
    </svg>
  );
}
function PassoIphone({ n, figura, children, ultimo }: { n: number; figura: ReactNode; children: ReactNode; ultimo?: boolean }) {
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 0", borderBottom: ultimo ? "none" : `1px solid ${BORDA}` }}>
      <div style={{ width: 22, height: 22, borderRadius: "50%", background: VERDE, color: PRETO, fontSize: 12, fontWeight: 700,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{n}</div>
      <div style={{ width: 46, height: 46, borderRadius: 10, background: "#1f1b15", border: `1px solid ${BORDA}`,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{figura}</div>
      <p style={{ fontSize: 13, lineHeight: 1.45 }}>{children}</p>
    </div>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor?: string }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(110px, 38%) 1fr", borderTop: `1px solid ${BORDA}` }}>
      <div style={{ background: CABECALHO, padding: "9px 10px", fontSize: 12, fontWeight: 500, color: TEXTO }}>{rotulo}</div>
      <div style={{ background: FUNDO, padding: "9px 10px", fontSize: 13, color: TEXTO, wordBreak: "break-word" }}>{valor || "—"}</div>
    </div>
  );
}

// Quanto falta para poder consultar de novo; no fim da contagem vira o botão (2026-12-29, o usuário pediu 2 minutos)
function ProximaConsulta({ liberaEm, aoConsultar }: { liberaEm: number; aoConsultar: () => void }) {
  const [agora, setAgora] = useState(Date.now);
  const falta = Math.max(0, Math.ceil((liberaEm - agora) / 1000));
  useEffect(() => {
    if (!falta) return;
    const t = setInterval(() => setAgora(Date.now()), 500);
    return () => clearInterval(t);
  }, [!falta]); // eslint-disable-line react-hooks/exhaustive-deps
  if (falta) return (
    <span style={{ color: APAGADO, whiteSpace: "nowrap" }}>
      Próxima consulta em <b style={{ color: TEXTO, fontVariantNumeric: "tabular-nums" }}>{Math.floor(falta / 60)}:{String(falta % 60).padStart(2, "0")}</b>
    </span>
  );
  return (
    <button onClick={aoConsultar} style={{ background: VERDE_CLARO, color: PRETO, border: "none", borderRadius: 999, padding: "7px 14px",
      fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
      Consultar de novo
    </button>
  );
}

export default function AcompanhamentoCliente() {
  const { id } = useParams();
  const [dados, setDados] = useState<Dados | null>(null);
  useEffect(manterAtualizado, []); // versão nova do site entra sozinha no app instalado
  const [marca, setMarca] = useState<Marca>(MARCA_NEUTRA);
  const [marcaPronta, setMarcaPronta] = useState(false); // a tela só abre com a logo certa
  useEffect(() => { if (id) marcaDoCliente(id, SUPABASE_URL, SUPABASE_ANON).then(m => { if (m) setMarca(m); setMarcaPronta(true); }); }, [id]);
  // ícone do passo a passo de instalar: o da marca da conta, senão o da Passarinho
  const iconePasso = marca.propria ? marca.logo : "/carteira-icon5.png";
  const [estado, setEstado] = useState<"carregando" | "ok" | "erro">("carregando");
  const [avisos, setAvisos] = useState<"?" | "ativo" | "inativo" | "ocupado">("?");
  const [msgAviso, setMsgAviso] = useState("");
  const chaveLocal = `acompanhamento-avisos-${id}`;
  // Aberto pelo "Acompanhar processo ›" da Carteira Digital: os avisos do processo são ligados junto com os da carteira
  // (um aviso só, na carteira), então aqui não aparece sininho, pergunta nem faixa de instalar
  const daCarteira = new URLSearchParams(window.location.search).has("carteira");

  useEffect(() => {
    document.title = "Acompanhamento do processo";
    if (!id) { setEstado("erro"); return; }
    fetch(`${SUPABASE_URL}/rest/v1/rpc/get_acompanhamento_ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
      body: JSON.stringify({ p_ref: id }), // aceita o link curto (iniciais, ex.: rmc) ou o id antigo
    })
      .then(r => r.json())
      .then(j => {
        // O link do cliente agora é o da Carteira Digital (o usuário pediu, 2026-11-22; todo cliente tem carteira): o link
        // de acompanhamento antigo abre a carteira, que tem o "Acompanhar processo ›". Vindo da própria carteira
        // (?carteira=1) fica aqui, senão voltaria para ela sem parar.
        if (j?.carteira && !daCarteira) { window.location.replace(`${import.meta.env.BASE_URL}carteira/${j.carteira}`); return; }
        if (j?.nome) { setDados(j); setEstado("ok"); } else setEstado("erro");
      })
      .catch(() => setEstado("erro"));

    // o Chrome do Android também exige o service worker registrado para oferecer a instalação
    navigator.serviceWorker?.register("/sw-avisos.js", { scope: "/" }).catch(() => {});

    // avisos: ativo se este aparelho tem inscrição e ativou neste link
    (async () => {
      let marcado = false;
      try { marcado = localStorage.getItem(chaveLocal) === "1"; } catch { /* sem armazenamento */ }
      const sub = await inscricaoAtual().catch(() => null);
      setAvisos(sub && marcado ? "ativo" : "inativo");
      marcarAvisoAberto(sub);
    })();

    return () => {
      document.title = "RW Investimentos Financeiros";
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // espera a marca: o ícone de instalar é o da conta do cliente
  useEffect(() => {
    // Instalar na tela de início (no iPhone é o único jeito de receber aviso): abre direto neste link
    const criados: Element[] = [], doSite: Element[] = [];
    document.querySelectorAll('link[rel="manifest"]').forEach(l => { doSite.push(l); l.remove(); });
    let saiu = false, manifesto = "";
    if (marcaPronta) iconeInstalar(marca).then(icone => {
    if (saiu) return;
    manifesto = URL.createObjectURL(new Blob([JSON.stringify({
      name: "Acompanhamento do processo", short_name: "Meu processo", start_url: window.location.href, lang: "pt-BR", dir: "ltr",
      display: "standalone", background_color: "#000000", theme_color: "#000000",
      // o Chrome do Android só oferece "Instalar aplicativo" com ícone de 192 e de 512
      icons: [{ src: icone, sizes: "192x192", type: "image/png", purpose: "any" },
              { src: icone, sizes: "512x512", type: "image/png", purpose: "any" }],
    })], { type: "application/manifest+json" }));
    const add = (tag: string, attrs: Record<string, string>) => {
      const el = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      document.head.appendChild(el); criados.push(el);
    };
    add("link", { rel: "manifest", href: manifesto });
    add("link", { rel: "apple-touch-icon", href: icone });
    add("meta", { name: "apple-mobile-web-app-capable", content: "yes" });
    add("meta", { name: "apple-mobile-web-app-title", content: "Meu processo" });
    add("meta", { name: "theme-color", content: "#000000" });
    usarIconeDaMarca(marca);
    });
    return () => {
      saiu = true;
      criados.forEach(e => e.remove());
      doSite.forEach(e => document.head.appendChild(e));
      if (manifesto) URL.revokeObjectURL(manifesto);
    };
  }, [id, marcaPronta, marca.nome, marca.logo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Atualizar pelo celular (2026-11-25): abrir a página pede uma atualização, com 2 minutos de
  // espera depois da última (2026-12-29, o usuário pediu; quem conta é o banco, em pedir_atualizacao).
  // A Passarinho no computador do escritório entra no Portal PF, lê o status e grava; aqui fica conferindo e recarrega.
  // Deu erro: o cliente pode tentar de novo na hora; depois de mais de 2 erros avisa que o escritório vai consultar, mas
  // continua deixando tentar (o usuário pediu, 2026-11-25)
  // Computador do escritório desligado (2026-11-26): o pedido fica guardado e é atendido quando ele ligar; esperando há mais
  // de 2 minutos, a página para de girar e diz que a consulta ficou marcada (continua conferindo, mais devagar)
  const [atualizacao, setAtualizacao] = useState<{ status: string; mensagem?: string; atualizado_em?: string; pedido_em?: string; erros?: number; online?: boolean; liberaEm?: number } | null>(null);
  const timerAtualizar = useRef<ReturnType<typeof setTimeout>>();
  const vivoAtualizar = useRef(true);
  const rodadaAtualizar = useRef(0);
  const pedirAtualizacao = useCallback(async (soVer: boolean, tentativas = 0, falhas = 0) => {
    if (!id) return;
    clearTimeout(timerAtualizar.current);
    const minha = ++rodadaAtualizar.current; // só vale a resposta da última pergunta
    const vale = () => vivoAtualizar.current && minha === rodadaAtualizar.current;
    // undefined = a internet falhou (ou travou por 12 s)
    const chamar = (fn: string, corpo: object) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout?.(12000),
    }).then(r => (r.ok ? r.json() : undefined)).catch(() => undefined);
    const r = await chamar("pedir_atualizacao", { p_ref: id, p_so_ver: soVer });
    if (!vale()) return;
    // Uma falha não pode parar a conferência: a tela ficava em "Consultando" até puxar para baixo (2026-12-29)
    if (r === undefined) {
      if (falhas < 200) timerAtualizar.current = setTimeout(() => pedirAtualizacao(soVer, tentativas, falhas + 1), falhas < 10 ? 6000 : 30000);
      return;
    }
    if (!r?.status) return;
    setAtualizacao({ ...r, liberaEm: Date.now() + (r.espera ?? 0) * 1000 });
    if ((r.status === "pendente" || r.status === "rodando") && tentativas < 600) {
      const naFila = r.status === "pendente" && (r.online === false || (r.pedido_em && Date.now() - new Date(r.pedido_em).getTime() > 40 * 1000));
      timerAtualizar.current = setTimeout(() => pedirAtualizacao(true, tentativas + 1), naFila ? 30000 : 6000);
    } else if (r.status === "feito") {
      for (let i = 0; i < 6 && vale(); i++) {
        const j = await chamar("get_acompanhamento_ref", { p_ref: id });
        if (!vale()) return;
        if (j?.nome) { setDados(j); return; }
        await new Promise(ok => setTimeout(ok, 5000));
      }
    }
  }, [id]);
  useEffect(() => {
    if (!id || estado !== "ok") return;
    vivoAtualizar.current = true;
    pedirAtualizacao(false);
    const parar = aoVoltarParaOApp(() => pedirAtualizacao(false)); // voltar para o app vale como abrir a página
    return () => { parar(); vivoAtualizar.current = false; clearTimeout(timerAtualizar.current); };
  }, [id, estado, pedirAtualizacao]);

  // Puxar para baixo: mostra na hora o que já está guardado e pede a consulta na PF (se já passaram os 2 minutos)
  const [atualizando, setAtualizando] = useState(false);
  const puxar = async () => {
    setAtualizando(true);
    pedirAtualizacao(false);
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_acompanhamento_ref`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
        body: JSON.stringify({ p_ref: id }),
        signal: AbortSignal.timeout(10000),
      });
      const j = await r.json();
      if (j?.nome) setDados(j);
    } catch { /* sem internet: fica o que está na tela */ }
    setAtualizando(false);
  };

  // Android (Chrome): o navegador avisa que dá para instalar; guardamos o pedido para o botão "Instalar aplicativo"
  const [pedidoInstalar, setPedidoInstalar] = useState<InstalarEvento | null>(null);
  const [instalado, setInstalado] = useState(false);
  const [mostrarComoInstalar, setMostrarComoInstalar] = useState(false);
  useEffect(() => {
    const aoPoder = (e: Event) => { e.preventDefault(); setPedidoInstalar(e as InstalarEvento); };
    const aoInstalar = () => { setInstalado(true); setPedidoInstalar(null); };
    window.addEventListener("beforeinstallprompt", aoPoder);
    window.addEventListener("appinstalled", aoInstalar);
    return () => { window.removeEventListener("beforeinstallprompt", aoPoder); window.removeEventListener("appinstalled", aoInstalar); };
  }, []);
  // Pergunta sozinha se quer os avisos: aberto pelo ícone instalado (iPhone) ou no Android, com os avisos desligados.
  // A permissão do celular só pode ser pedida depois de um toque, então é uma janelinha com "Ativar avisos".
  // "Agora não" deixa 3 dias sem perguntar de novo; permissão bloqueada no aparelho não pergunta.
  const [perguntarAvisos, setPerguntarAvisos] = useState(false);
  const chaveAgoraNao = `acompanhamento-avisos-depois-${id}`;
  const avisosAoAbrir = useRef<string | null>(null);
  useEffect(() => {
    // só o estado logo ao abrir o link conta: quem desligou no sininho agora não leva a pergunta em seguida
    if (avisos === "?" || avisosAoAbrir.current !== null) return;
    avisosAoAbrir.current = avisos;
    if (avisos !== "inativo" || !pushSuportado()) return;
    if (!(abertoComoApp() || /android/i.test(navigator.userAgent))) return;
    if (typeof Notification !== "undefined" && Notification.permission === "denied") return;
    let depois = 0;
    try { depois = Number(localStorage.getItem(chaveAgoraNao) || 0); } catch { /* sem armazenamento */ }
    if (Date.now() - depois < 3 * 24 * 3600 * 1000) return;
    const t = setTimeout(() => setPerguntarAvisos(true), 900);
    return () => clearTimeout(t);
  }, [avisos]); // eslint-disable-line react-hooks/exhaustive-deps
  const agoraNao = () => {
    try { localStorage.setItem(chaveAgoraNao, String(Date.now())); } catch { /* sem armazenamento */ }
    setPerguntarAvisos(false);
  };

  const instalarAndroid = async () => {
    if (!pedidoInstalar) return;
    await pedidoInstalar.prompt();
    const r = await pedidoInstalar.userChoice.catch(() => null);
    if (r?.outcome === "accepted") setInstalado(true);
    setPedidoInstalar(null);
  };

  const rpc = (fn: string, corpo: object) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
    body: JSON.stringify(corpo),
  }).then(r => { if (!r.ok) throw new Error(`rpc ${r.status}`); });

  // confirmação curta embaixo do sininho, que some sozinha
  const avisoRapido = (texto: string) => { setMsgAviso(texto); setTimeout(() => setMsgAviso(""), 3500); };
  const ativarAvisos = async () => {
    setAvisos("ocupado"); setMsgAviso("");
    try {
      const sub = await ativarPush();
      await rpc("salvar_push_acompanhamento", { p_cliente: dados?.id ?? id, p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth });
      try { localStorage.setItem(chaveLocal, "1"); } catch { /* sem armazenamento */ }
      setAvisos("ativo");
      avisoRapido("🔔 Avisos ligados: você recebe uma notificação quando o status mudar.");
    } catch (e) {
      const m = (e as Error).message;
      setMsgAviso(m === "bloqueado"
        ? "As notificações estão bloqueadas para este site. Libere nas configurações do navegador e tente de novo."
        : "Não foi possível ativar os avisos neste aparelho.");
      setTimeout(() => setMsgAviso(""), 6000);
      setAvisos("inativo");
    }
  };
  const desativarAvisos = async () => {
    setAvisos("ocupado");
    try {
      const sub = await inscricaoAtual();
      // só tira deste link: a mesma inscrição pode estar servindo os avisos da Carteira CAC
      if (sub) await rpc("remover_push_acompanhamento", { p_cliente: dados?.id ?? id, p_endpoint: sub.endpoint });
    } catch { /* sem rede: fica para a próxima */ }
    try { localStorage.removeItem(chaveLocal); } catch { /* sem armazenamento */ }
    setAvisos("inativo");
    avisoRapido("Avisos desligados. Toque no sininho para ligar de novo.");
  };

  const tela: CSSProperties = { minHeight: "100vh", background: PRETO, color: TEXTO, fontFamily: FONT };

  if (estado === "carregando" || !marcaPronta) return (
    <div style={{ ...tela, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <p style={{ color: APAGADO, fontSize: 14 }}>Carregando…</p>
    </div>
  );
  if (estado === "erro" || !dados) return (
    <div style={{ ...tela, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 16 }}>
      <div>
        <p style={{ fontSize: 16, fontWeight: 600 }}>Link não encontrado</p>
        <p style={{ color: APAGADO, fontSize: 13, marginTop: 6 }}>Confira o link com {marca.nome}.</p>
      </div>
    </div>
  );

  // Rascunho é pedido que o escritório ainda está montando: não mostra um por um (pode haver vários)
  const enviados = dados.processos.filter(p => !/rascunho/i.test(p.descricao));
  const temRascunho = dados.processos.some(p => /rascunho/i.test(p.descricao));
  const etapa = dados.etapa && enviados.length === 0 ? ETAPAS[dados.etapa] : "";
  const iphoneSemApp = ehIOS() && !abertoComoApp();
  const androidSemApp = /android/i.test(navigator.userAgent) && !abertoComoApp() && !instalado;

  // Documento pronto que entrou na carteira (2026-12-23, o usuário pediu): avisa no topo no primeiro dia e fica no processo
  const documentos = dados.carteira ? dados.documentos ?? [] : [];
  const novos = documentos.filter(d => Date.now() - new Date(d.em).getTime() < 24 * 60 * 60 * 1000);
  const abrirCarteira = (
    <a href={`${import.meta.env.BASE_URL}carteira/${dados.carteira}`}
      style={{ display: "inline-block", background: VERDE_CLARO, color: PRETO, borderRadius: 999, padding: "8px 16px", fontSize: 13,
        fontWeight: 700, textDecoration: "none", whiteSpace: "nowrap" }}>
      {dados.carteira_paga ? "Ver na carteira" : "Abrir a carteira"}
    </a>
  );

  const caixa: CSSProperties = { background: CARTAO, borderRadius: 6, border: `1px solid ${BORDA}`, overflow: "hidden" };

  return (
    <div style={tela}>
      <PuxarParaAtualizar atualizando={atualizando} aoPuxar={puxar} />
      {/* Topo: logo da Passarinho (fundo preto, igual ao da imagem) e o nome do cliente em dourado */}
      <div style={{ position: "relative", background: "#000", borderBottom: `2px solid ${VERDE}`, padding: "12px 16px 14px", textAlign: "center" }}>
        {/* Sininho dos avisos no celular, no canto de cima à direita: dourado = ligados; apagado = desligados.
            Um toque liga ou desliga (no iPhone só aparece aberto pelo ícone da tela inicial, quando o aviso funciona) */}
        {!daCarteira && pushSuportado() && avisos !== "?" && (
          <button
            onClick={avisos === "ativo" ? desativarAvisos : ativarAvisos}
            disabled={avisos === "ocupado"}
            aria-label={avisos === "ativo" ? "Avisos ligados. Toque para desligar" : "Ativar avisos no celular"}
            title={avisos === "ativo" ? "Avisos ligados (toque para desligar)" : "Ativar avisos no celular"}
            style={{ position: "absolute", top: 12, right: 12, width: 40, height: 40, borderRadius: "50%", cursor: "pointer",
              display: "flex", alignItems: "center", justifyContent: "center", padding: 0,
              border: `1px solid ${avisos === "ativo" ? VERDE : BORDA}`,
              background: avisos === "ativo" ? "rgba(212,167,48,0.18)" : "transparent",
              color: avisos === "ativo" ? VERDE_CLARO : APAGADO, opacity: avisos === "ocupado" ? 0.5 : 1 }}>
            {avisos === "ativo" ? <Bell size={19} fill="currentColor" /> : <BellOff size={19} />}
          </button>
        )}
        {msgAviso && (
          <p style={{ position: "absolute", top: 56, right: 12, maxWidth: 210, fontSize: 11, lineHeight: 1.35, textAlign: "right",
            background: CARTAO, border: `1px solid ${BORDA}`, borderRadius: 6, padding: "6px 8px", color: TEXTO, zIndex: 2 }}>
            {msgAviso}
          </p>
        )}
        {/* marca padrão: a logo larga do topo; marca de outra conta: a logo dela, ou o nome se não tiver logo */}
        {!marca.propria
          ? <img src="/logo-passarinho-topo.jpg" alt={marca.nome} style={{ display: "block", margin: "0 auto", width: "min(260px, 70vw)", height: "auto" }} />
          : marca.logo
            ? <img src={marca.logo} alt={marca.nome} style={{ display: "block", margin: "0 auto", maxWidth: "min(260px, 70vw)", maxHeight: 120, objectFit: "contain" }} />
            : <p style={{ fontSize: 18, fontWeight: 700, color: VERDE_CLARO }}>{marca.nome}</p>}
        <p style={{ fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: APAGADO, marginTop: 6 }}>Acompanhamento do processo</p>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: "4px 0 2px", lineHeight: 1.2, color: VERDE_CLARO }}>{dados.nome}</h1>
      </div>

      <div style={{ maxWidth: 760, margin: "0 auto", padding: "16px 16px 32px", display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Instalar no celular: só uma faixa de uma linha chamando atenção; o passo a passo abre numa janela por cima.
            No Android, quando o Chrome permite, o toque já abre a instalação dele. */}
        {!daCarteira && (androidSemApp || iphoneSemApp) && (
          <button
            onClick={() => (androidSemApp && pedidoInstalar ? instalarAndroid() : setMostrarComoInstalar(true))}
            className="faixa-instalar"
            style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", cursor: "pointer",
              background: "rgba(212,167,48,0.12)", border: `1px solid ${VERDE}`, borderRadius: 999, padding: "8px 14px",
              color: TEXTO, fontFamily: FONT }}>
            <span style={{ fontSize: 18 }}>📲</span>
            <span style={{ flex: 1, fontSize: 13, lineHeight: 1.3 }}>Instale no celular para receber os avisos</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: PRETO, background: VERDE_CLARO, borderRadius: 999, padding: "4px 10px", whiteSpace: "nowrap" }}>
              {androidSemApp && pedidoInstalar ? "Instalar" : "Ver como"}
            </span>
          </button>
        )}
        <style>{`@keyframes brilhoFaixa { 0%,100% { box-shadow: 0 0 0 0 rgba(242,194,48,0) } 50% { box-shadow: 0 0 0 5px rgba(242,194,48,0.25) } }
          .faixa-instalar { animation: brilhoFaixa 2.4s ease-in-out 3 }`}</style>

        {!daCarteira && perguntarAvisos && avisos !== "ativo" && !mostrarComoInstalar && (
          <div onClick={agoraNao}
            style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Ativar avisos"
              style={{ background: CARTAO, border: `1px solid ${VERDE}`, borderRadius: 16, width: "100%", maxWidth: 360, padding: "22px 18px 16px", textAlign: "center" }}>
              <div style={{ width: 54, height: 54, borderRadius: "50%", margin: "0 auto 10px", background: "rgba(212,167,48,0.18)",
                display: "flex", alignItems: "center", justifyContent: "center", color: VERDE_CLARO }}>
                <Bell size={26} fill="currentColor" />
              </div>
              <p style={{ fontSize: 16, fontWeight: 700, color: VERDE_CLARO }}>Receber avisos do seu processo?</p>
              <p style={{ fontSize: 13, color: APAGADO, margin: "6px 0 16px", lineHeight: 1.45 }}>
                Avisamos no seu celular quando o status do seu processo na Polícia Federal mudar.
              </p>
              <button onClick={async () => { setPerguntarAvisos(false); await ativarAvisos(); }}
                style={{ width: "100%", background: VERDE_CLARO, color: PRETO, border: "none", borderRadius: 8, padding: "11px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
                Ativar avisos
              </button>
              <button onClick={agoraNao}
                style={{ width: "100%", marginTop: 6, background: "none", border: "none", color: APAGADO, padding: "9px", fontSize: 13, cursor: "pointer" }}>
                Agora não
              </button>
            </div>
          </div>
        )}

        {mostrarComoInstalar && (
          <div onClick={() => setMostrarComoInstalar(false)}
            style={{ position: "fixed", inset: 0, zIndex: 50, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Como instalar"
              style={{ background: CARTAO, border: `1px solid ${BORDA}`, borderRadius: "16px 16px 0 0", width: "100%", maxWidth: 520,
                maxHeight: "85vh", overflowY: "auto", padding: "16px 16px calc(16px + env(safe-area-inset-bottom))" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: VERDE_CLARO }}>{iphoneSemApp ? "Instalar no iPhone" : "Instalar no Android"}</p>
                <button onClick={() => setMostrarComoInstalar(false)} aria-label="Fechar"
                  style={{ background: "none", border: "none", color: APAGADO, fontSize: 22, lineHeight: 1, cursor: "pointer" }}>×</button>
              </div>
              {iphoneSemApp ? (
                <>
                  <p style={{ fontSize: 12, color: APAGADO, marginBottom: 6 }}>
                    Use o <b>Safari</b>. Se abriu dentro do WhatsApp, toque em <b>Abrir no Safari</b> primeiro.
                  </p>
                  <PassoIphone n={1} figura={<IconeCompartilhar />}>
                    Toque em <b>Compartilhar</b>, na barra do Safari (ou em <b>•••</b> e depois <b>Compartilhar</b>).
                  </PassoIphone>
                  <PassoIphone n={2} figura={<IconeAdicionar />}>
                    Role para baixo e toque em <b>Adicionar à Tela de Início</b>.
                  </PassoIphone>
                  <PassoIphone n={3} figura={<span style={{ fontSize: 10, fontWeight: 700, color: "#0a84ff" }}>Adicionar</span>}>
                    Toque em <b>Adicionar</b>, no canto de cima.
                  </PassoIphone>
                  <PassoIphone n={4} figura={<img src={iconePasso} alt="" style={{ width: 34, height: 34, borderRadius: 8, objectFit: "contain", background: "#0f172a" }} />} ultimo>
                    Abra pelo ícone <b>Meu processo</b> e toque no <b>sininho 🔔</b>.
                  </PassoIphone>
                </>
              ) : (
                <>
                  <PassoIphone n={1} figura={<span style={{ fontSize: 22, fontWeight: 700, color: TEXTO }}>⋮</span>}>
                    Toque no menu <b>⋮</b> do navegador, no canto de cima.
                  </PassoIphone>
                  <PassoIphone n={2} figura={<IconeAdicionar />}>
                    Toque em <b>Instalar aplicativo</b> ou <b>Adicionar à tela inicial</b>.
                  </PassoIphone>
                  <PassoIphone n={3} figura={<img src={iconePasso} alt="" style={{ width: 34, height: 34, borderRadius: 8, objectFit: "contain", background: "#0f172a" }} />} ultimo>
                    Abra pelo ícone <b>Meu processo</b> e toque no <b>sininho 🔔</b>.
                  </PassoIphone>
                </>
              )}
              <button onClick={() => setMostrarComoInstalar(false)}
                style={{ marginTop: 12, width: "100%", background: VERDE_CLARO, color: PRETO, border: "none", borderRadius: 8, padding: "11px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
                Entendi
              </button>
            </div>
          </div>
        )}

        {atualizacao && (() => {
          const rodando = atualizacao.status === "pendente" || atualizacao.status === "rodando";
          const erro = atualizacao.status === "erro";
          const feito = atualizacao.status === "feito";
          if (!rodando && !feito && !erro) return null;
          const consultarDeNovo = () => { setAtualizacao({ status: "pendente" }); pedirAtualizacao(false); };
          // erros seguidos, contando o deste pedido: mais de 2, avisa que o escritório vai consultar
          const muitosErros = (atualizacao.erros ?? 0) > 2;
          // computador do escritório desligado (sem sinal da Passarinho: online === false) ou ninguém pegou o pedido em 40 s
          // (ligada, ela pega em até 30 s): mostra na hora que ficou marcada (2026-11-27: 2 minutos era muito para esperar)
          const naFila = atualizacao.status === "pendente" && (atualizacao.online === false || (!!atualizacao.pedido_em
            && Date.now() - new Date(atualizacao.pedido_em).getTime() > 40 * 1000));
          const texto = naFila ? "📌 Sua consulta ficou marcada e será feita assim que o escritório abrir. Você recebe o aviso no celular quando o status for atualizado."
            : atualizacao.status === "rodando" ? "Consultando seu processo na Polícia Federal… leva cerca de 1 minuto."
            : rodando ? "Atualizando seu processo com a Polícia Federal…"
            : feito ? `✓ Status atualizado (${dataHora(atualizacao.atualizado_em)}).`
            // a Passarinho viu o site da PF fora do ar (2026-12-01, o usuário pediu)
            : /fora do ar/i.test(atualizacao.mensagem || "") ? "⚠️ O sistema da Polícia Federal está fora do ar no momento. Não é problema no seu processo. Tente de novo mais tarde."
            : muitosErros ? "Não conseguimos atualizar agora. O escritório vai fazer a consulta e o status aparece aqui. Se quiser, pode tentar de novo."
            : "Não foi possível atualizar agora. Toque em Tentar de novo.";
          return (
            <div style={{ ...caixa, padding: "10px 14px", fontSize: 13, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
              color: erro ? TEXTO : VERDE_CLARO, borderColor: rodando || erro ? VERDE : BORDA }}>
              {rodando && !naFila && <span className="giro-atualizar" style={{ width: 16, height: 16, borderRadius: "50%", flexShrink: 0,
                border: `2px solid ${VERDE}`, borderTopColor: "transparent" }} />}
              <span style={{ lineHeight: 1.4, flex: "1 1 180px" }}>{texto}</span>
              {erro && (
                <button onClick={consultarDeNovo}
                  style={{ background: VERDE_CLARO, color: PRETO, border: "none", borderRadius: 999, padding: "7px 14px",
                    fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
                  Tentar de novo
                </button>
              )}
              {feito && <ProximaConsulta key={atualizacao.liberaEm} liberaEm={atualizacao.liberaEm ?? 0} aoConsultar={consultarDeNovo} />}
              <style>{`@keyframes giroAtualizar { to { transform: rotate(360deg) } } .giro-atualizar { animation: giroAtualizar 0.9s linear infinite }`}</style>
            </div>
          );
        })()}

        {novos.length > 0 && (
          <div role="status" style={{ ...caixa, padding: 14, borderColor: VERDE_CLARO }}>
            {novos.map(d => (
              <p key={d.protocolo + d.tipo + d.em} style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.35, color: VERDE_CLARO }}>
                📄 {NOME_DOC[d.tipo] ?? "Seu documento"} já está na sua carteira!
              </p>
            ))}
            <p style={{ fontSize: 13, lineHeight: 1.45, margin: "6px 0 12px" }}>
              {dados.carteira_paga
                ? "O processo foi concluído na Polícia Federal e o documento foi guardado na sua carteira automaticamente."
                : "O processo foi concluído na Polícia Federal e o documento já foi guardado. Ele abre assim que o pagamento da carteira for feito."}
            </p>
            {abrirCarteira}
          </div>
        )}

        {etapa && (
          <div style={{ ...caixa, padding: 14 }}>
            <p style={{ fontSize: 11, color: APAGADO, textTransform: "uppercase", letterSpacing: "0.08em" }}>Etapa atual</p>
            <p style={{ fontSize: 16, fontWeight: 600, marginTop: 4, color: VERDE }}>{etapa}</p>
          </div>
        )}

        {enviados.length === 0 ? (
          <div style={{ ...caixa, padding: 14, fontSize: 14, color: APAGADO }}>
            {temRascunho
              ? "O pedido está sendo preparado pelo escritório e ainda não foi enviado à Polícia Federal."
              : "Ainda não há solicitação registrada. Assim que o escritório consultar o sistema da Polícia Federal, o status aparece aqui."}
          </div>
        ) : enviados.map(p => {
          const c = corDoStatus(p.status);
          const doc = documentos.find(d => d.protocolo === p.protocolo);
          return (
            <div key={p.protocolo} style={caixa}>
              <div style={{ background: `linear-gradient(90deg, ${VERDE}, ${VERDE_CLARO})`, color: PRETO, padding: "10px 14px" }}>
                <p style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", opacity: 0.85 }}>
                  {p.origem === "sinarm" ? "Sinarm CAC" : "Portal PF"}
                </p>
                <p style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.3, marginTop: 2 }}>{p.servico || "Solicitação"}</p>
              </div>
              <p style={{ fontSize: 12, color: VERDE_CLARO, padding: "12px 14px 0", fontWeight: 500 }}>Fluxo de Processo</p>
              <Fluxo passo={passoDoStatus(p.status)} />
              <div style={{ margin: "10px 0 0" }}>
                <Linha rotulo="Nr Protocolo" valor={p.protocolo} />
                <Linha rotulo="Data de Entrada" valor={p.data_solicitacao} />
                <div style={{ display: "grid", gridTemplateColumns: "minmax(110px, 38%) 1fr", borderTop: `1px solid ${BORDA}` }}>
                  <div style={{ background: CABECALHO, padding: "9px 10px", fontSize: 12, fontWeight: 500 }}>Situação do Processo</div>
                  <div style={{ background: FUNDO, padding: "7px 10px" }}>
                    <span style={{ display: "inline-block", padding: "3px 10px", borderRadius: 12, fontSize: 13, fontWeight: 600, color: c.cor, background: c.fundo }}>
                      {p.status || "Sem status"}
                    </span>
                  </div>
                </div>
                {/* Motivo e posição na fila ficam gravados, mas não aparecem para o cliente (pedido do escritório) */}
                {p.origem === "sinarm" && <Linha rotulo="Situação da GRU" valor={p.gru} />}
              </div>
              {doc && !novos.includes(doc) && (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: `1px solid ${BORDA}` }}>
                  <span style={{ flex: "1 1 160px", fontSize: 13, lineHeight: 1.4 }}>
                    📄 {NOME_DOC[doc.tipo] ?? "Seu documento"} está na sua carteira{dados.carteira_paga ? "." : " e abre depois do pagamento."}
                  </span>
                  {abrirCarteira}
                </div>
              )}
              {p.consultado_em && (
                // última vez que o escritório abriu a lista na conta gov do cliente: muda a cada consulta,
                // mesmo sem mudança de status (o cliente vê que o processo está sendo acompanhado)
                <p style={{ fontSize: 11, color: APAGADO, padding: "8px 14px 10px", background: "rgba(212,167,48,0.08)" }}>
                  Status conferido na Polícia Federal em {dataHora(p.consultado_em)}
                </p>
              )}
            </div>
          );
        })}

        <p style={{ color: APAGADO, fontSize: 11, lineHeight: 1.5 }}>
          O status é atualizado a cada consulta ao sistema da Polícia Federal. Dúvidas? Fale com {marca.nome}.
        </p>
      </div>
    </div>
  );
}
