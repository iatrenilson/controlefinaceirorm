import { AssinarCartao, ConferirVolta, RenovacaoAutomatica } from "@/components/RenovacaoCartao";
import React, { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Bell, Trash2 } from "lucide-react";
import PuxarParaAtualizar from "@/components/PuxarParaAtualizar";
import { aoVoltarParaOApp, manterAtualizado } from "@/lib/atualizarApp";
import { GUIAS_DIREITO, GUIAS_INCLUSO } from "@/lib/guiasCarteira";
import { docColorido, type DocColorido, type ModeloDoc } from "@/lib/crColorido";
import { ROTULO_TIPO_CARTEIRA, situacaoDoc, ultimaData, textoPrazo, ordemAvisos } from "@/lib/avisosCarteira";
import { pushSuportado, inscricaoAtual, ativarPush, desativarPush, abertoComoApp, ehIOS, marcarAvisoAberto } from "@/lib/avisosPush";
import { useEscComPdf } from "@/hooks/useEscComPdf";
import { guardarCopia, lerCopia, urlsDaCopia, paginasDoPdf, registrarServiceWorker } from "@/lib/carteiraOffline";

const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
// marca do escritório deste cliente (logo, nome e WhatsApp — Configurações → Minha marca, 2026-12-04)
import { BotaoAbordagem, ModoAbordagem } from "@/components/ModoAbordagem";
import { PainelPrazos, ProcessosAndamento } from "@/components/PainelCacEmDia";
import { Habitualidade } from "@/components/Habitualidade";
import { cicloHabitualidade } from "@/lib/habitualidade";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { extrairDatasDocPDF } from "@/lib/datasDocCarteira";
import { MARCA_NEUTRA, marcaDoCliente, usarIconeDaMarca, iconeInstalar, fichaDoParceiro, type Marca } from "@/lib/marca";
const BUCKET = "carteira-docs";

const TIPOS = [
  { key: "cr",   label: "CR",           desc: "Certificado de Registro",                emoji: "📄" },
  { key: "craf", label: "CRAF da Arma", desc: "Certificado de Registro de Arma de Fogo", emoji: "🔫" },
  { key: "gt",   label: "GT",           desc: "Guia de Tráfego",                         emoji: "📋" },
  { key: "cert", label: "CERTIFICADOS", desc: "Certificados",                             emoji: "📜" },
] as const;

interface CartDoc { id?: string; tipo: string; arquivo_path: string; arquivo_nome: string; data_expedicao?: string; data_validade?: string; numero_serie?: string; nome_arma?: string; sort_order?: number; }
// deferidos: processos que mudaram para Deferido nos últimos 2 dias (get_carteira_v2); ficam no sininho e somem sozinhos
interface CarteiraData { id: string; nome: string; cpf?: string; telefone?: string; cpf_informado?: string; tem_gov?: boolean; pago?: boolean; paga_ate?: string | null; assinatura?: string | null; acompanhamento?: string | null; deferidos?: { id: string; servico: string | null; quando: string }[]; docs: CartDoc[]; }

function publicUrl(path: string) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}

function primeiroNome(nome: string) {
  return nome.trim().split(/\s+/)[0] || nome;
}


// Entrega o arquivo ao aparelho. No iPhone o "baixar" do navegador não funciona com a carteira instalada na Tela de
// Início (nem com arquivo gerado aqui, como a cópia sem internet ou o colorido): abre o compartilhar do iPhone, onde
// tem "Salvar em Arquivos", WhatsApp etc. Nos outros aparelhos, baixa
async function entregarArquivo(blob: Blob, nome: string) {
  if (ehIOS()) {
    const arquivo = new File([blob], nome, { type: blob.type || (nome.toLowerCase().endsWith(".pdf") ? "application/pdf" : "image/png") });
    if (navigator.canShare?.({ files: [arquivo] })) {
      try { await navigator.share({ files: [arquivo], title: nome }); return; }
      catch (e) { if ((e as Error)?.name === "AbortError") return; /* outro erro: tenta baixar */ }
    }
  }
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}

async function baixarArquivo(url: string, nomeArquivo: string) {
  // com internet, no iPhone abre o documento numa aba (de lá dá para salvar); a cópia guardada (blob:) vai pelo compartilhar
  if (ehIOS() && !url.startsWith("blob:")) {
    window.open(url, "_blank");
    return;
  }
  try {
    const res = await fetch(url);
    await entregarArquivo(await res.blob(), nomeArquivo);
  } catch {
    window.open(url, "_blank");
  }
}

const ehImagem = (nome: string) => /\.(png|jpg|jpeg|gif|webp)$/i.test(nome);

// Com modelo (chave Colorir ligada), baixa o PDF colorido; se o PDF não for do SisGCorp, baixa o original
async function baixarDoc(url: string, nome: string, modelo?: ModeloDoc) {
  if (modelo && !ehImagem(nome)) {
    const r = await docColorido(url, modelo).catch(() => null);
    if (r) {
      await entregarArquivo(r.pdf, `${nome.replace(/\.[^.]+$/, "")} - colorido.pdf`);
      return;
    }
  }
  await baixarArquivo(url, nome);
}

function ChaveColorir({ ligada, onChange }: { ligada: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!ligada)} aria-pressed={ligada} title={ligada ? "Voltar aos originais" : "Ver CR e CRAF em cores"}
      style={{ display:"flex", alignItems:"center", gap:8, padding:"5px 11px", borderRadius:999, cursor:"pointer", fontSize:11, fontWeight:700, whiteSpace:"nowrap",
        border:`1px solid ${ligada ? "#009c3b" : "rgba(255,255,255,0.22)"}`, background: ligada ? "rgba(0,156,59,0.18)" : "transparent", color: ligada ? "#3ddc84" : "#cfcfcf" }}>
      <span style={{ position:"relative", width:30, height:16, borderRadius:999, background: ligada ? "#009c3b" : "rgba(255,255,255,0.25)", flexShrink:0 }}>
        <span style={{ position:"absolute", top:2, left: ligada ? 16 : 2, width:12, height:12, borderRadius:"50%", background:"#fff", transition:"left .15s" }} />
      </span>
      🎨 Em cores
    </button>
  );
}

// Lixeira vermelha: na lista de documentos (2026-12-21, os clientes não achavam dentro do Expandir) e no Expandir. Sempre confirma
function LixeiraDoc({ nome, onExcluir, lado = 32 }: { nome: string; onExcluir: () => Promise<void>; lado?: number }) {
  const [apagando, setApagando] = useState(false);
  return (
    <button title="Apagar este documento" aria-label={`Apagar ${nome}`} disabled={apagando}
      onClick={async () => {
        if (!confirm(`Apagar "${nome}" da sua carteira?\n\nIsso não dá para desfazer.`)) return;
        setApagando(true);
        try { await onExcluir(); } catch (e) { alert(String((e as Error)?.message || e)); }
        setApagando(false);
      }}
      style={{ width:lado, height:lado, padding:0, flexShrink:0, borderRadius:8, background:"rgba(239,68,68,0.12)", border:"1px solid rgba(239,68,68,0.45)", color:"#ef4444", cursor: apagando ? "wait" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", opacity: apagando ? 0.5 : 1 }}>
      <Trash2 size={16} />
    </button>
  );
}

function PreviewModal({ url, nome, modelo, colorir, onColorir, onClose, semInternet = false, onExcluir }: {
  url: string; nome: string; modelo?: ModeloDoc; colorir: boolean; onColorir: (v: boolean) => void; onClose: () => void; semInternet?: boolean;
  onExcluir?: () => Promise<void>; // lixeira (só carteira paga, com internet)
}) {
  const isPdf = nome.toLowerCase().endsWith(".pdf") || url.toLowerCase().includes(".pdf") || (!nome.match(/\.(png|jpg|jpeg|gif|webp)$/i) && !url.match(/\.(png|jpg|jpeg|gif|webp)(\?|$)/i));
  const viewerUrl = isPdf
    ? `https://docs.google.com/viewer?url=${encodeURIComponent(url)}&embedded=true`
    : url;
  // sem internet, documento que não ficou guardado no aparelho só mostra o aviso (a internet ficaria carregando sem fim)
  const naoGuardado = semInternet && !url.startsWith("blob:");
  const podeColorir = !!modelo && isPdf && !naoGuardado;
  const [colorido, setColorido] = useState<DocColorido | "erro" | null>(null);

  // CR/CRAF: original e colorido saem do mesmo renderizador, na mesma escala, para a chave só trocar as cores
  useEffect(() => {
    if (!podeColorir || !modelo) return;
    let vivo = true;
    docColorido(url, modelo).then(r => { if (vivo) setColorido(r ?? "erro"); }, () => { if (vivo) setColorido("erro"); });
    return () => { vivo = false; };
  }, [url, modelo, podeColorir]);

  const usarRender = podeColorir && colorido !== "erro";
  const mostrarColorido = usarRender && colorir;
  // Sem internet o documento vem da cópia do aparelho (blob:), que o leitor do Google não abre: desenha as páginas aqui
  const pdfDaCopia = isPdf && url.startsWith("blob:") && !usarRender;
  const [paginas, setPaginas] = useState<string[] | "erro" | null>(null);
  useEffect(() => {
    if (!pdfDaCopia) return;
    let vivo = true;
    paginasDoPdf(url).then(p => { if (vivo) setPaginas(p); }, () => { if (vivo) setPaginas("erro"); });
    return () => { vivo = false; };
  }, [url, pdfDaCopia]);
  const janela = useRef<HTMLDivElement>(null);
  useEscComPdf(janela); // Esc fecha mesmo depois de clicar no PDF
  return (
    <div ref={janela} tabIndex={-1} data-ocupado
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position:"fixed", inset:0, zIndex:1000, background:"rgba(0,0,0,0.88)", display:"flex", flexDirection:"column", padding:0, outline:"none" }}
    >
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px 16px", background:"#0d0e13", borderBottom:"1px solid rgba(201,162,39,0.28)", flexShrink:0, gap:12 }}>
        <p style={{ color:"#e8d5a0", fontSize:13, fontWeight:600, margin:0, minWidth:0, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{nome}</p>
        <div style={{ display:"flex", gap:8, flexShrink:0, alignItems:"center" }}>
          {usarRender && <ChaveColorir ligada={colorir} onChange={onColorir} />}
          <button onClick={() => baixarDoc(url, nome, mostrarColorido ? modelo : undefined)}
            style={{ padding:"6px 14px", background:"#c9a227", color:"#0a0b0f", borderRadius:8, border:"none", fontSize:12, fontWeight:700, cursor:"pointer" }}>
            ⬇ Baixar
          </button>
          {onExcluir && !semInternet && <LixeiraDoc nome={nome} onExcluir={onExcluir} />}
          <button onClick={onClose}
            style={{ width:32, height:32, borderRadius:8, background:"rgba(201,162,39,0.10)", border:"1px solid rgba(201,162,39,0.28)", color:"#c9a227", cursor:"pointer", fontSize:18, display:"flex", alignItems:"center", justifyContent:"center" }}>
            ✕
          </button>
        </div>
      </div>
      <div style={{ flex:1, overflow: usarRender || pdfDaCopia ? "auto" : "hidden", display:"flex", flexDirection: pdfDaCopia ? "column" : "row", gap:8, alignItems: usarRender ? "flex-start" : "center", justifyContent: pdfDaCopia ? "flex-start" : "center", padding:8 }}>
        {naoGuardado
          ? <p style={{ color:"#e8d5a0", fontSize:13, margin:"auto", textAlign:"center", padding:16 }}>Este documento ainda não foi salvo neste celular. Abra a carteira com internet uma vez para salvar.</p>
        : pdfDaCopia
          ? paginas === "erro"
            ? <p style={{ color:"#e8d5a0", fontSize:13, margin:"auto" }}>Não consegui abrir este PDF sem internet.</p>
            : paginas
              ? paginas.map((src, i) => <img key={i} src={src} alt={`${nome} – página ${i + 1}`} style={{ width:"100%", height:"auto", display:"block", borderRadius:4, background:"#fff" }} />)
              : <p style={{ color:"#e8d5a0", fontSize:13, margin:"auto" }}>Carregando...</p>
        : usarRender
          ? colorido
            ? <img src={colorir ? colorido.previa : colorido.previaOriginal} alt={colorir ? `${nome} em cores` : nome}
                style={{ width:"100%", height:"auto", display:"block", borderRadius:4, background:"#fff" }} />
            : <p style={{ color:"#e8d5a0", fontSize:13, margin:"auto" }}>{colorir ? "Preparando..." : "Carregando..."}</p>
          : isPdf
            ? <iframe src={viewerUrl} title={nome} style={{ width:"100%", height:"100%", border:"none", borderRadius:8, background:"#fff" }} />
            : <img src={url} alt={nome} style={{ maxWidth:"100%", maxHeight:"100%", borderRadius:8, objectFit:"contain" }} />
        }
      </div>
    </div>
  );
}

export default function CarteiraCliente() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<CarteiraData | null>(null);
  // marca do escritório (a última vista fica guardada para abrir sem internet)
  // (guardada por carteira: um celular que já abriu a carteira de outro escritório não mostra a logo errada)
  const chaveMarca = `marca_carteira_${id}`;
  // marcaPronta: a tela só abre depois de saber de quem é o cliente, para nunca passar pela logo de outra conta
  const marcaGuardada = (): Marca | null => { try { return JSON.parse(localStorage.getItem(chaveMarca) || "") || null; } catch { return null; } };
  const [marca, setMarca] = useState<Marca>(() => marcaGuardada() ?? MARCA_NEUTRA);
  const [marcaPronta, setMarcaPronta] = useState(() => !!marcaGuardada());
  useEffect(() => {
    if (!id) return;
    marcaDoCliente(id, SUPABASE_URL, SUPABASE_ANON).then(m => {
      setMarcaPronta(true);
      if (!m) return; // sem internet: fica a guardada
      setMarca(m); try { localStorage.setItem(chaveMarca, JSON.stringify(m)); } catch { /* sem espaço */ }
    });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(false);
  const [preview, setPreview] = useState<{ url: string; nome: string; modelo?: ModeloDoc; docId?: string } | null>(null);
  // Sem internet: data e hora da cópia mostrada, e os documentos guardados no aparelho (endereço original → blob:)
  const [salvoEm, setSalvoEm] = useState<number | null>(null);
  const [docsDaCopia, setDocsDaCopia] = useState<Record<string, string>>({});
  const urlDoc = (path: string) => docsDaCopia[publicUrl(path)] ?? publicUrl(path);
  const [expandedArmas, setExpandedArmas] = useState<Record<string, boolean>>({});
  // A chave fica lembrada neste aparelho até ser desligada
  const [colorir, setColorirEstado] = useState<boolean>(() => {
    try { return localStorage.getItem("carteira_colorir") === "1"; } catch { return false; }
  });
  const setColorir = (v: boolean) => {
    setColorirEstado(v);
    try { localStorage.setItem("carteira_colorir", v ? "1" : "0"); } catch { /* armazenamento bloqueado: vale só nesta visita */ }
  };
  const [baixando, setBaixando] = useState<string | null>(null);
  const [abordagem, setAbordagem] = useState(false);
  const [enviarAberto, setEnviarAberto] = useState(false);
  const [configAberto, setConfigAberto] = useState(false);
  // Sininho de avisos: documentos vencidos ou perto de vencer, com a mesma regra e os mesmos prazos do sininho do site
  // (lib/avisosCarteira). O número some depois que o cliente abre a lista; volta quando surge aviso novo.
  const [avisosAberto, setAvisosAberto] = useState(false);
  // Instalar como aplicativo: no Android (Chrome, Edge, Samsung) o botão abre o "Instalar" do próprio navegador e o app
  // vai para a tela inicial abrindo direto esta carteira; no iPhone a Apple não deixa instalar por botão, então ele
  // mostra os toques do Safari. Aberto já como aplicativo, o botão não aparece.
  const [pedidoInstalar, setPedidoInstalar] = useState<any>(null);
  const [instalado, setInstalado] = useState(() =>
    window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true);
  const [ajudaInstalar, setAjudaInstalar] = useState(false);
  useEffect(() => {
    const aoPedir = (e: Event) => { e.preventDefault(); setPedidoInstalar(e); };
    const aoInstalar = () => { setInstalado(true); setPedidoInstalar(null); };
    window.addEventListener("beforeinstallprompt", aoPedir);
    window.addEventListener("appinstalled", aoInstalar);
    return () => { window.removeEventListener("beforeinstallprompt", aoPedir); window.removeEventListener("appinstalled", aoInstalar); };
  }, []);
  // Avisos de vencimento no celular (notificação push, lib/avisosPush): enviados às 9h, 13h e 18h enquanto houver
  // documento vencido. "sem": navegador sem suporte (no iPhone, só a carteira instalada na Tela de Início recebe)
  const [pushEstado, setPushEstado] = useState<"carregando" | "ativo" | "inativo" | "bloqueado" | "sem" | "erro">("carregando");
  const [pushOcupado, setPushOcupado] = useState(false);
  // Aberta como aplicativo (instalada na tela de início) e com os avisos desligados: pergunta logo ao abrir, de novo a
  // cada abertura do aplicativo enquanto estiverem desligados ("Agora não" vale até fechar o aplicativo). Ligar sozinho
  // não dá (o celular sempre pede a permissão ao dono); o toque em "Ativar avisos" é o que o iPhone exige para mostrar
  // o "Permitir".
  const chavePerguntouAvisos = `carteira_avisos_perguntado_${id}`;
  const [perguntarAvisos, setPerguntarAvisos] = useState(false);
  useEffect(manterAtualizado, []); // versão nova do site entra sozinha no app instalado
  // O usuário pediu: enquanto não ativar, pergunta TODA vez que o cliente entra (abrir a carteira ou voltar para ela),
  // mesmo que tenha respondido "Agora não" antes
  useEffect(() => {
    if (!pushSuportado()) { setPushEstado("sem"); return; }
    const conferir = () => {
      if (Notification.permission === "denied") { setPushEstado("bloqueado"); return; }
      inscricaoAtual().then(sub => {
        setPushEstado(sub ? "ativo" : "inativo");
        marcarAvisoAberto(sub);
        // permissão já dada (está ativando agora): não pergunta por cima
        if (!sub && Notification.permission !== "granted") setPerguntarAvisos(true);
      }).catch(() => setPushEstado("inativo"));
    };
    conferir();
    const aoVoltar = () => { if (document.visibilityState === "visible") conferir(); };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
  }, []);
  const chaveAvisosVistos = `carteira_avisos_vistos_${id}`;
  const [avisosVistos, setAvisosVistos] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(`carteira_avisos_vistos_${id}`) || "[]"); } catch { return []; }
  });

  useEffect(() => {
    if (!id) return;
    const addedEls: HTMLElement[] = [];
    const addToHead = (el: HTMLElement) => { document.head.appendChild(el); addedEls.push(el); };
    let manifestBlobUrl = "";
    let iconBlobUrl = "";

    // Space Grotesk font — igual ao site principal
    const fontLink = document.createElement("link");
    fontLink.rel = "stylesheet";
    fontLink.href = "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@300;400;500;600;700;800&display=swap";
    addToHead(fontLink);

    const manifestosDoSite: Element[] = [];
    let saiu = false;
    const applyPWA = (iconUrl: string) => {
      // o manifesto do site (o do admin, em index.html) não vale aqui: a carteira instala com o dela, que abre neste link
      document.querySelectorAll('link[rel="manifest"]').forEach(l => { manifestosDoSite.push(l); l.remove(); });
      const manifest = {
        name: "CAC em Dia",
        short_name: "CAC em Dia",
        description: marca.nome,
        id: `${window.location.origin}/carteira/${id}`,
        start_url: `${window.location.origin}/carteira/${id}?app=1`, // ?app=1: aberta pelo aplicativo da própria carteira
        display: "standalone",
        background_color: "#0f172a",
        theme_color: "#c9a227",
        icons: [{ src: iconUrl, sizes: "512x512", type: "image/png", purpose: "any" }]
      };
      const mBlob = new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" });
      manifestBlobUrl = URL.createObjectURL(mBlob);
      const linkEl = document.createElement("link"); linkEl.rel = "manifest"; linkEl.href = manifestBlobUrl;
      addToHead(linkEl);
      const appleIcon = document.createElement("link"); appleIcon.rel = "apple-touch-icon"; appleIcon.href = iconUrl;
      addToHead(appleIcon);
      const appleMeta = document.createElement("meta"); appleMeta.name = "apple-mobile-web-app-capable"; appleMeta.content = "yes";
      addToHead(appleMeta);
      const appleTitle = document.createElement("meta"); appleTitle.name = "apple-mobile-web-app-title"; appleTitle.content = "CAC em Dia";
      addToHead(appleTitle);
      const themeColor = document.createElement("meta"); themeColor.name = "theme-color"; themeColor.content = "#c9a227";
      addToHead(themeColor);
      document.title = "CAC em Dia";
    };

    // sem o manifesto do site enquanto a marca não chega (instalar nesse intervalo levaria o ícone da Passarinho)
    document.querySelectorAll('link[rel="manifest"]').forEach(l => { manifestosDoSite.push(l); l.remove(); });
    if (marcaPronta) iconeInstalar(marca).then(icone => { if (!saiu) { applyPWA(icone); usarIconeDaMarca(marca); corrigirAppAntigo(); } });
    // Link aberto dentro do aplicativo "Passarinho" que o cliente do parceiro já tinha instalado: mostra primeiro a ficha
    // dele com a logo do parceiro, para o Android atualizar o aplicativo sozinho; depois volta a da carteira. Nunca com
    // alguém logado (o celular do admin abrindo a carteira de um parceiro trocaria a logo do aplicativo dele)
    const corrigirAppAntigo = async () => {
      if (!marca.propria || !window.matchMedia?.("(display-mode: standalone)").matches) return;
      if (new URLSearchParams(window.location.search).has("app")) return;
      if (Object.keys(localStorage).some(k => /^sb-.*-auth-token/.test(k))) return;
      const ficha = await fichaDoParceiro(marca);
      const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
      if (!ficha || saiu || !link) return;
      link.href = ficha;
      setTimeout(() => { if (!saiu && manifestBlobUrl) { link.href = manifestBlobUrl; usarIconeDaMarca(marca); } }, 15000);
    };

    return () => {
      saiu = true;
      addedEls.forEach(el => { try { document.head.removeChild(el); } catch {} });
      manifestosDoSite.forEach(l => document.head.appendChild(l));
      if (manifestBlobUrl) URL.revokeObjectURL(manifestBlobUrl);
      document.title = "RW Investimentos Financeiros";
    };
  }, [id, marcaPronta, marca.nome, marca.logo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Puxar a tela para baixo (no topo) recarrega a carteira: recarga muda e a busca roda de novo
  const [recarga, setRecarga] = useState(0);
  const [atualizando, setAtualizando] = useState(false);

  useEffect(() => {
    if (!id) { setErro(true); setLoading(false); return; }
    registrarServiceWorker();
    // Sem resposta em 10 s (sinal fraco na rua) conta como sem internet
    const parar = new AbortController();
    const tempo = setTimeout(() => parar.abort(), 10000);
    // o link pode ser o primeiro nome (/carteira/carlos, carlos2…) ou o id antigo: get_carteira_ref aceita os dois
    fetch(`${SUPABASE_URL}/rest/v1/rpc/get_carteira_ref`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_ANON, "Authorization": `Bearer ${SUPABASE_ANON}` },
      body: JSON.stringify({ p_ref: id }),
      signal: parar.signal,
    })
      .then(r => r.json())
      .then(json => {
        if (!json || !json.nome) setErro(true);
        // carteira juntada com outra do mesmo cliente: o link antigo leva para a que ficou
        else if (json.abrir) { window.location.replace(`${import.meta.env.BASE_URL}carteira/${json.abrir}${window.location.search}`); return; }
        else {
          setData(json);
          guardarCopia(id, json, (json.docs ?? []).map((d: CartDoc) => publicUrl(d.arquivo_path)));
        }
        setLoading(false);
      })
      .catch(async () => {
        const copia = lerCopia<CarteiraData>(id);
        if (copia) {
          setDocsDaCopia(await urlsDaCopia((copia.data.docs ?? []).map(d => publicUrl(d.arquivo_path))));
          setData(copia.data);
          setSalvoEm(copia.salvoEm);
        } else setErro(true);
        setLoading(false);
      })
      .finally(() => { clearTimeout(tempo); setAtualizando(false); });
  }, [id, recarga]);
  useEffect(() => aoVoltarParaOApp(() => setRecarga(n => n + 1)), []); // app instalado: documento novo aparece ao voltar

  // Fecha preview com ESC
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") setPreview(null); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Ao ligar a chave, já colore CR e CRAF em segundo plano para Expandir/Baixar abrirem na hora
  useEffect(() => {
    if (!colorir || !data) return;
    for (const d of data.docs ?? []) {
      if ((d.tipo === "cr" || d.tipo === "craf") && !ehImagem(d.arquivo_nome)) docColorido(urlDoc(d.arquivo_path), d.tipo).catch(() => {});
    }
  }, [colorir, data]);

  // Cores idênticas ao site principal (index.css .dark)
  const BG = "#0b0908";          // hsl(20 12% 4%)
  const GOLD = "#d4a730";        // hsl(42 82% 52%)
  const GOLD_DIM = "rgba(212,167,48,0.12)";
  const GOLD_BORDER = "rgba(212,167,48,0.22)";
  const CARD_BG = "#131110";     // hsl(20 10% 7%)
  // Um aviso só, na carteira: quem já tinha ligado os avisos da carteira passa a receber também os do andamento do
  // processo (cliente com o mesmo CPF em Clientes Armas), sem ativar nada de novo. Fica antes dos "return" da página.
  useEffect(() => {
    if (pushEstado !== "ativo" || !data?.acompanhamento) return;
    inscricaoAtual().then(s => {
      const j = s?.toJSON();
      if (!j?.endpoint || !j.keys?.p256dh || !j.keys?.auth) return;
      fetch(`${SUPABASE_URL}/rest/v1/rpc/salvar_push_acompanhamento`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "apikey": SUPABASE_ANON, "Authorization": `Bearer ${SUPABASE_ANON}` },
        body: JSON.stringify({ p_cliente: data.acompanhamento, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }),
      }).catch(() => {});
    }).catch(() => {});
  }, [pushEstado, data?.acompanhamento]);

  const FONT = "'Space Grotesk', system-ui, sans-serif";
  const FG = "#ede7d9";          // hsl(45 18% 90%)
  const FG_MUTED = "#807060";    // hsl(40 6% 50%)

  const FULL_BG = {
    background: `radial-gradient(ellipse at 10% 0%, rgba(212,167,48,0.08) 0%, transparent 50%), radial-gradient(ellipse at 90% 100%, rgba(212,167,48,0.05) 0%, transparent 50%), ${BG}`,
    minHeight: "100vh",
    fontFamily: FONT,
  };

  if (loading || !marcaPronta) return (
    <div style={{ ...FULL_BG, display:"flex", alignItems:"center", justifyContent:"center" }}>
      <div style={{ textAlign:"center", color:FG_MUTED }}>
        <div style={{ width:40, height:40, border:`3px solid ${GOLD_BORDER}`, borderTopColor:GOLD, borderRadius:"50%", animation:"spin 0.8s linear infinite", margin:"0 auto 16px" }} />
        <p style={{ fontSize:14, fontFamily:FONT }}>Carregando carteira...</p>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    </div>
  );

  if (erro || !data) return (
    <div style={{ ...FULL_BG, display:"flex", alignItems:"center", justifyContent:"center", padding:24 }}>
      <div style={{ textAlign:"center", color:FG_MUTED, maxWidth:320 }}>
        <div style={{ fontSize:48, marginBottom:16 }}>🔍</div>
        <h2 style={{ color:FG, fontSize:18, marginBottom:8, fontFamily:FONT }}>{navigator.onLine ? "Carteira não encontrada" : "Sem internet"}</h2>
        <p style={{ fontSize:14, fontFamily:FONT }}>{navigator.onLine
          ? "Este link pode estar incorreto ou expirado."
          : "Esta carteira ainda não foi aberta com internet neste celular, então não há cópia salva. Conecte-se e abra uma vez."}</p>
        <a href={`https://wa.me/${marca.whatsapp}`} style={{ display:"inline-block", marginTop:20, padding:"10px 20px", background:"#25d366", color:"#fff", borderRadius:8, textDecoration:"none", fontSize:14, fontWeight:600, fontFamily:FONT }}>
          📱 Falar com a Assessoria
        </a>
      </div>
    </div>
  );

  const docsMap: Record<string, CartDoc[]> = {};
  (data.docs ?? [])
    .slice()
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .forEach(d => { (docsMap[d.tipo] ??= []).push(d); });

  const avisos = (data.docs ?? []).flatMap(d => {
    const sit = situacaoDoc(d.tipo, d.data_validade || "");
    if (!sit) return [];
    // CRAF e GT: o nome da arma (ou o número de série) diz de qual arma é
    const arma = d.tipo === "craf" || d.tipo === "gt" ? (d.nome_arma || (d.numero_serie ? `nº ${d.numero_serie}` : "")) : "";
    return [{ ...sit, tipo: d.tipo, arma, rotulo: ROTULO_TIPO_CARTEIRA[d.tipo] ?? d.tipo.toUpperCase(),
      validade: ultimaData(d.data_validade || ""), chave: `${d.id ?? d.arquivo_path}|${d.data_validade}${sit.vencido ? "" : "|a"}` }];
  });
  // habitualidade (2026-12-28): entra no sininho faltando 90 dias para fechar o prazo dos treinos
  const hab = cicloHabitualidade(data.docs ?? []);
  if (hab && hab.dias <= 90) avisos.push({ dias: hab.dias, vencido: false, tipo: "hab", arma: "faça seus treinos", rotulo: "Habitualidade", validade: hab.fim, chave: `hab|${hab.fim}` });
  avisos.sort(ordemAvisos);
  const avisosNovos = avisos.filter(a => !avisosVistos.includes(a.chave)).length;
  // o filtro de 2 dias também aqui: a cópia sem internet pode ser de dias atrás
  const deferidos = (data.deferidos ?? []).filter(p => Date.now() - new Date(p.quando).getTime() < 2 * 86400000);
  const totalSino = avisos.length + deferidos.length;
  const ehIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const instalarApp = async () => {
    if (pedidoInstalar) {
      pedidoInstalar.prompt();
      const escolha = await pedidoInstalar.userChoice.catch(() => null);
      if (escolha?.outcome === "accepted") setInstalado(true);
      setPedidoInstalar(null); // o pedido do navegador só vale uma vez
      return;
    }
    setAjudaInstalar(v => !v);
  };
  const rpcCarteira = (fn: string, corpo: object) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "apikey": SUPABASE_ANON, "Authorization": `Bearer ${SUPABASE_ANON}` },
    body: JSON.stringify(corpo),
  }).then(r => { if (!r.ok) throw new Error(`rpc ${r.status}`); });
  const ativarAvisosCelular = async () => {
    if (!id) return;
    setPushOcupado(true);
    try {
      const sub = await ativarPush();
      // o link pode ser o primeiro nome (/carteira/carlos): o aviso precisa do id de verdade da carteira
      await rpcCarteira("salvar_push_carteira", { p_carteira: data?.id || id, p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth });
      // um aviso só: o mesmo "Ativar avisos" liga também os avisos do andamento do processo
      if (data?.acompanhamento) await rpcCarteira("salvar_push_acompanhamento", { p_cliente: data.acompanhamento, p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth }).catch(() => {});
      setPushEstado("ativo");
    } catch (e) {
      const motivo = e instanceof Error ? e.message : "";
      setPushEstado(motivo === "bloqueado" ? "bloqueado" : motivo === "sem permissao" ? "inativo" : "erro");
    } finally { setPushOcupado(false); }
  };
  const responderPerguntaAvisos = (ativar: boolean) => {
    setPerguntarAvisos(false);
    try { sessionStorage.setItem(chavePerguntouAvisos, "1"); } catch { /* armazenamento bloqueado */ }
    if (ativar) ativarAvisosCelular();
  };
  const desativarAvisosCelular = async () => {
    setPushOcupado(true);
    try {
      const endpoint = await desativarPush();
      if (endpoint) await rpcCarteira("remover_push", { p_endpoint: endpoint }).catch(() => {});
      if (endpoint && data?.acompanhamento) await rpcCarteira("remover_push_acompanhamento", { p_cliente: data.acompanhamento, p_endpoint: endpoint }).catch(() => {});
      setPushEstado("inativo");
    } finally { setPushOcupado(false); }
  };
  const alternarAvisos = () => {
    const abrir = !avisosAberto;
    setAvisosAberto(abrir);
    if (abrir && avisosNovos > 0) {
      const todos = avisos.map(a => a.chave);
      setAvisosVistos(todos);
      try { localStorage.setItem(chaveAvisosVistos, JSON.stringify(todos)); } catch { /* armazenamento bloqueado */ }
    }
  };

  // o cliente apaga um documento da própria carteira (só carteira paga, com internet)
  const excluirDoc = async (docId: string) => {
    const fd = new FormData(); fd.append("acao", "excluir"); fd.append("carteira", id!); fd.append("doc_id", docId);
    const r = await fetch(`${SUPABASE_URL}/functions/v1/carteira-enviar`, { method: "POST", headers: { apikey: SUPABASE_ANON }, body: fd });
    const j = await r.json().catch(() => null);
    if (!j?.ok) throw new Error(j?.erro || "Não consegui apagar agora.");
    setRecarga(n => n + 1);
  };
  const podeApagar = !!data?.pago && !salvoEm;

  return (
    <>
      {/* Puxar para baixo: setinha que vira "Atualizando…" */}
      <PuxarParaAtualizar atualizando={atualizando} aoPuxar={() => { setAtualizando(true); setRecarga(n => n + 1); }} />
      {abordagem && <ModoAbordagem docs={data.docs ?? []} urlDoc={urlDoc} semInternet={!!salvoEm} colorir={colorir} onFechar={() => { setAbordagem(false); setPreview(null); }}
        onAbrir={d => setPreview({ url: urlDoc(d.arquivo_path), nome: d.arquivo_nome, modelo: d.tipo === "cr" || d.tipo === "craf" ? d.tipo : undefined })} />}
      {configAberto && data && <MeusDados refCarteira={id!} data={data} onSalvo={() => setRecarga(n => n + 1)} onClose={() => setConfigAberto(false)} />}
      {preview && <PreviewModal url={preview.url} nome={preview.nome} modelo={preview.modelo} colorir={colorir} onColorir={setColorir} onClose={() => setPreview(null)} semInternet={!!salvoEm}
        onExcluir={data?.pago && preview.docId ? async () => { await excluirDoc(preview.docId!); setPreview(null); } : undefined} />}
      {perguntarAvisos && pushEstado === "inativo" && (
        <div role="dialog" aria-modal="true" aria-labelledby="pergunta-avisos-titulo"
          style={{ position:"fixed", inset:0, zIndex:1000, background:"rgba(0,0,0,0.72)", display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
          <div style={{ width:"100%", maxWidth:360, padding:"26px 22px 16px", background:CARD_BG, borderRadius:18, border:`1px solid ${GOLD_BORDER}`,
            boxShadow:"0 20px 50px rgba(0,0,0,0.6)", textAlign:"center", fontFamily:FONT }}>
            <div style={{ fontSize:40, lineHeight:1, marginBottom:12 }}>🔔</div>
            <h2 id="pergunta-avisos-titulo" style={{ margin:"0 0 8px", color:FG, fontSize:18, fontWeight:700 }}>Ativar avisos de vencimento?</h2>
            <p style={{ margin:"0 0 20px", color:"rgba(237,231,217,0.72)", fontSize:13, lineHeight:1.6 }}>
              Receba uma notificação neste celular às 9h, 13h e 18h quando algum documento da sua carteira vencer
              {data.acompanhamento ? ", e sempre que o andamento do seu processo mudar." : "."}
            </p>
            <button onClick={() => responderPerguntaAvisos(true)}
              style={{ width:"100%", padding:"13px 16px", background:GOLD, color:BG, border:"none", borderRadius:12, fontSize:15, fontWeight:700, cursor:"pointer", fontFamily:FONT }}>
              Ativar avisos
            </button>
            <button onClick={() => responderPerguntaAvisos(false)}
              style={{ width:"100%", marginTop:6, padding:"10px 16px", background:"transparent", color:FG_MUTED, border:"none", fontSize:13, cursor:"pointer", fontFamily:FONT }}>
              Agora não
            </button>
          </div>
        </div>
      )}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } } * { box-sizing: border-box; }`}</style>

      <div style={{ ...FULL_BG, padding:"0 0 40px" }}>

        {/* Header com glow dourado */}
        <div style={{
          background:"linear-gradient(180deg, rgba(212,167,48,0.10) 0%, transparent 100%)",
          borderBottom:`1px solid ${GOLD_BORDER}`,
          padding:"28px 16px 24px",
          textAlign:"center",
          marginBottom:20,
        }}>
          {marca.logo && <img
            src={marca.logo.startsWith("/") ? "https://rwinvestimentos.com.br" + marca.logo : marca.logo}
            alt={marca.nome}
            style={{ height:104, objectFit:"contain", display:"block", margin:"0 auto 8px", filter:"drop-shadow(0 4px 20px rgba(212,167,48,0.40))" }}
            onError={e => { (e.target as HTMLImageElement).style.display = "none"; }}
          />}
          <p style={{ color:GOLD, fontSize:10, margin:0, letterSpacing:"0.20em", fontWeight:700, fontFamily:FONT }}>{marca.nome.toUpperCase()}</p>
        </div>

        <div style={{ maxWidth:440, margin:"0 auto", padding:"0 14px" }}>

          {salvoEm && (
            <div style={{ background:"rgba(212,167,48,0.10)", border:`1px solid ${GOLD_BORDER}`, borderRadius:12, padding:"10px 14px", marginBottom:12, color:FG, fontSize:12, lineHeight:1.5, fontFamily:FONT }}>
              📴 <b>Sem internet.</b> Mostrando os documentos salvos neste celular em{" "}
              {new Date(salvoEm).toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" }).replace(",", " às")}.
            </div>
          )}

          {/* Card cliente */}
          <div style={{ position:"relative", background:CARD_BG, borderRadius:16, padding:"18px 20px", marginBottom:12, border:`1px solid ${GOLD_BORDER}`, backdropFilter:"blur(12px)" }}>
            <div style={{ paddingRight:100 }}>
              <p style={{ color:GOLD, fontSize:10, margin:"0 0 4px", textTransform:"uppercase", letterSpacing:"0.18em", fontWeight:700, fontFamily:FONT }}>✦ CAC em Dia</p>
              <h1 style={{ color:FG, fontSize:24, fontWeight:800, margin:0, fontFamily:FONT }}>{primeiroNome(data.nome)}</h1>
              <p style={{ color:FG_MUTED, fontSize:12, margin:"4px 0 0", fontFamily:FONT }}>{data.nome}</p>
              {data.pago && data.paga_ate && <p style={{ color:FG_MUTED, fontSize:11, margin:"2px 0 0", fontFamily:FONT }}>Ativa até {new Date(data.paga_ate).toLocaleDateString("pt-BR", { timeZone:"America/Manaus" })}{data.assinatura ? " · renova sozinho no cartão" : ""}</p>}
            </div>
            {/* atalhos pequenos numa linha só (2026-12-22, o usuário: "ficou tudo muito embolado") */}
            <div data-atalhos style={{ display:"flex", flexWrap:"wrap", gap:8, marginTop: data.acompanhamento || !instalado ? 12 : 0 }}>
              {/* Link de acompanhamento do processo (status na PF), pelo cliente com o mesmo CPF em Clientes Armas */}
              {data.acompanhamento && (
                <a href={`${import.meta.env.BASE_URL}acompanhamento/${data.acompanhamento}?carteira=1`}
                  style={{ display:"inline-flex", alignItems:"center", minHeight:36, padding:"0 13px", borderRadius:999, border:`1px solid ${GOLD_BORDER}`,
                    color:GOLD, fontSize:12, fontWeight:600, fontFamily:FONT, textDecoration:"none" }}>
                  Acompanhar processo ›
                </a>
              )}
              {!instalado && (
                <button onClick={instalarApp} aria-expanded={ajudaInstalar} style={{ display:"inline-flex", alignItems:"center", minHeight:36, padding:"0 13px", borderRadius:999, border:`1px solid ${GOLD_BORDER}`,
                    color:GOLD, fontSize:12, fontWeight:600, fontFamily:FONT, background:"transparent", cursor:"pointer" }}>
                  📲 Instalar o app
                </button>
              )}
            </div>
              {/* o acompanhar também baixa os documentos para a carteira (2026-12-26, o usuário pediu avisar) */}
            {data.acompanhamento && data.pago !== false && (
              <p style={{ margin:"8px 0 0", color:FG_MUTED, fontSize:11, lineHeight:1.5, fontFamily:FONT }}>
                No <b style={{ color:FG }}>Acompanhar processo</b> a gente consulta o andamento na Polícia Federal e <b style={{ color:FG }}>traz os documentos prontos</b> (guia de tráfego, CR e CRAF) para a sua carteira.
              </p>
            )}
            {/* carteira não paga: deixa claro que o acompanhamento é grátis (o usuário pediu, 2026-12-20) */}
              {data.acompanhamento && data.pago === false && (
                <p style={{ margin:"8px 0 0", color:"#5fda8a", fontSize:11, lineHeight:1.5, fontFamily:FONT }}>
                  ☝️ Processo feito pela nossa assessoria: você acompanha <b>grátis</b> aqui pelo sistema, sem pagar o CAC em Dia.
                </p>
              )}
            {!instalado && ajudaInstalar && (
              <div style={{ marginTop:12, paddingTop:12, borderTop:`1px solid ${GOLD_BORDER}`, color:FG, fontSize:12, lineHeight:1.7, fontFamily:FONT }}>
                {ehIOS ? (
                  <>No iPhone, pelo <b>Safari</b>:<br />1. Toque em <b>Compartilhar</b> (o quadrado com a seta ↑)<br />2. Toque em <b>Adicionar à Tela de Início</b><br />3. Toque em <b>Adicionar</b></>
                ) : (
                  <>Toque no menu <b>⋮</b> do navegador e depois em <b>Instalar aplicativo</b> (ou <b>Adicionar à tela inicial</b>).</>
                )}
              </div>
            )}

            {/* engrenagem de configurações (2026-12-26): ao lado do sininho, abre "Meus dados" numa janelinha */}
            {!salvoEm && (
              <button onClick={() => setConfigAberto(true)} aria-label="Meus dados" title="Meus dados"
                style={{ position:"absolute", top:16, right:60, width:38, height:38, borderRadius:"50%", border:`1px solid ${GOLD_BORDER}`,
                  background:"transparent", color:GOLD, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", padding:0, fontSize:17, fontFamily:FONT }}>⚙️</button>
            )}
            {/* Sininho: documentos vencidos ou perto de vencer */}
            <button onClick={alternarAvisos} aria-label="Avisos de vencimento" title="Avisos de vencimento" aria-expanded={avisosAberto}
              style={{ position:"absolute", top:16, right:16, width:38, height:38, borderRadius:"50%", border:`1px solid ${GOLD_BORDER}`,
                background: avisosAberto ? GOLD_DIM : "transparent", color:GOLD, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", padding:0 }}>
              {/* avisos ligados: sininho cheio, todo amarelo; desligados: só o contorno */}
              <Bell size={18} fill={pushEstado === "ativo" ? "currentColor" : "none"} />
              {/* número no sininho: quantos documentos estão vencidos ou vencendo (fica enquanto houver) */}
              {totalSino > 0 && (
                <span style={{ position:"absolute", top:-5, right:-5, minWidth:18, height:18, padding:"0 4px", borderRadius:9, background:"#ef4444", color:"#fff",
                  fontSize:10, fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:FONT }}>{totalSino}</span>
              )}
            </button>
            {avisosAberto && (
              <div style={{ marginTop:14, paddingTop:12, borderTop:`1px solid ${GOLD_BORDER}` }}>
                {/* Processo deferido (últimos 2 dias): toque abre o acompanhamento */}
                {deferidos.length > 0 && (
                  <div style={{ marginBottom:8 }}>
                    <p style={{ color:"#22c55e", fontSize:10, margin:"0 0 4px", textTransform:"uppercase", letterSpacing:"0.15em", fontWeight:700, fontFamily:FONT }}>Processo deferido</p>
                    {deferidos.map(p => (
                      <a key={p.id} href={`${import.meta.env.BASE_URL}acompanhamento/${data.acompanhamento}?carteira=1`}
                        style={{ display:"flex", alignItems:"flex-start", gap:8, padding:"6px 0", textDecoration:"none", fontFamily:FONT }}>
                        <span style={{ width:8, height:8, borderRadius:"50%", background:"#22c55e", marginTop:5, flexShrink:0 }} />
                        <span style={{ minWidth:0 }}>
                          <span style={{ display:"block", color:FG, fontSize:13, fontWeight:700 }}>✅ {p.servico || "Processo"} deferido!</span>
                          <span style={{ display:"block", color:FG_MUTED, fontSize:11, marginTop:1 }}>Toque para ver o acompanhamento</span>
                        </span>
                      </a>
                    ))}
                  </div>
                )}
                {avisos.length === 0 ? (
                  deferidos.length === 0 && <p style={{ color:FG_MUTED, fontSize:12, margin:0, fontFamily:FONT }}>Nenhum documento vencido ou perto de vencer.</p>
                ) : (
                  <>
                    {[{ vencido: true, titulo: "Vencidos", cor: "#ef4444" }, { vencido: false, titulo: "Vencem em breve", cor: "#f59e0b" }].map(sec => {
                      const lista = avisos.filter(a => a.vencido === sec.vencido);
                      if (!lista.length) return null;
                      return (
                        <div key={sec.titulo} style={{ marginBottom:8 }}>
                          <p style={{ color:sec.cor, fontSize:10, margin:"0 0 4px", textTransform:"uppercase", letterSpacing:"0.15em", fontWeight:700, fontFamily:FONT }}>{sec.titulo}</p>
                          {lista.map(a => (
                            <button key={a.chave}
                              onClick={() => { setAvisosAberto(false); document.getElementById(`tipo-${a.tipo}`)?.scrollIntoView({ behavior:"smooth", block:"center" }); }}
                              style={{ display:"flex", alignItems:"flex-start", gap:8, width:"100%", textAlign:"left", background:"transparent", border:"none", padding:"6px 0", cursor:"pointer", fontFamily:FONT }}>
                              <span style={{ width:8, height:8, borderRadius:"50%", background:sec.cor, marginTop:5, flexShrink:0 }} />
                              <span style={{ minWidth:0 }}>
                                <span style={{ display:"block", color:FG, fontSize:13, fontWeight:700 }}>{a.rotulo}{a.arma ? ` — ${a.arma}` : ""}</span>
                                <span style={{ display:"block", color:FG_MUTED, fontSize:11, marginTop:1 }}>{textoPrazo(a.validade, a.dias, a.vencido)}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      );
                    })}
                    <a href={`https://wa.me/${marca.whatsapp}`} style={{ display:"block", marginTop:4, color:"#5fda8a", fontSize:12, fontWeight:600, textDecoration:"none", fontFamily:FONT }}>
                      📱 Para renovar, fale com {marca.nome} no WhatsApp
                    </a>
                  </>
                )}
                {/* Avisos de vencimento no celular: no rodapé do sininho, igual ao sino do admin no site */}
                {/* ligados: não mostra nada (o usuário achou desnecessário); só aparece para ativar ou explicar por que não dá */}
                {pushEstado !== "carregando" && pushEstado !== "ativo" && (
                  <div style={{ marginTop:10, paddingTop:10, borderTop:`1px solid ${GOLD_BORDER}`, fontFamily:FONT }}>
                    {pushEstado === "sem" ? (
                      <p style={{ margin:0, color:FG_MUTED, fontSize:11, lineHeight:1.6 }}>
                        {ehIOS && !abertoComoApp()
                          ? "Avisos no iPhone: instale o aplicativo (botão \"Instalar o app\", aqui em cima) e ative por ele."
                          : "Este navegador não recebe notificações. Abra o link no Chrome para ativar os avisos."}
                      </p>
                    ) : pushEstado === "bloqueado" ? (
                      <p style={{ margin:0, color:FG_MUTED, fontSize:11, lineHeight:1.6 }}>
                        🔕 Notificações bloqueadas para esta carteira nas configurações do celular.
                      </p>
                    ) : (
                      <button onClick={ativarAvisosCelular} disabled={pushOcupado}
                        style={{ width:"100%", height:34, borderRadius:10, border:`1px solid ${GOLD_BORDER}`, background:"transparent", color:GOLD,
                          fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:FONT }}>
                        🔔 {pushOcupado ? "Ativando…" : pushEstado === "erro" ? "Não deu certo — tentar de novo" : "Receber avisos de vencimento no celular"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Situação e linha do tempo dos prazos (só carteira paga: sem pagar os documentos nem vêm do banco) */}
          {data.pago !== false && <PainelPrazos docs={data.docs ?? []} whatsapp={marca.whatsapp} nome={data.nome} idCarteira={id!} url={SUPABASE_URL} chave={SUPABASE_ANON} />}
          {data.pago !== false && <Habitualidade docs={data.docs ?? []} />}
          {(docsMap.cr || docsMap.craf || docsMap.gt) && data.pago !== false && <BotaoAbordagem onClick={() => setAbordagem(true)} />}
          {data.acompanhamento && !salvoEm && <ProcessosAndamento acompanhamento={data.acompanhamento} url={SUPABASE_URL} chave={SUPABASE_ANON} />}

          {/* Carteira paga por mês (2026-12-20, R$ 29,99): sem pagar, só a consulta do processo; os documentos nem vêm do banco */}
          {data.pago === false ? (
            <PagarCarteira idCarteira={data.id} nomeMarca={marca.nome} aoPagar={() => setRecarga(n => n + 1)} />
          ) : (<>
          {data.paga_ate && <AvisoValidadeCarteira pagaAte={data.paga_ate} noCartao={!!data.assinatura} idCarteira={data.id} nomeMarca={marca.nome} aoPagar={() => setRecarga(n => n + 1)} />}
          {!data.assinatura && data.paga_ate && <ConferirVolta idCarteira={data.id} url={SUPABASE_URL} chave={SUPABASE_ANON} aoLigar={() => setRecarga(n => n + 1)} />}
          {/* Documentos */}
          <div style={{ background:CARD_BG, borderRadius:16, padding:"16px 18px", marginBottom:12, border:`1px solid ${GOLD_BORDER}` }}>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:8, margin:"0 0 14px" }}>
              <p style={{ color:GOLD, fontSize:14, margin:0, flex:"1 1 90px", fontWeight:700, fontFamily:FONT }}>Documentos</p>
              {data.pago && !salvoEm && (
                <button data-enviar-doc onClick={() => setEnviarAberto(v => !v)} aria-expanded={enviarAberto} style={{ minHeight:32, padding:"0 12px", borderRadius:999, border:`1px solid ${GOLD_BORDER}`,
                  background: enviarAberto ? GOLD_DIM : "transparent", color:GOLD, fontSize:12, fontWeight:700, cursor:"pointer", whiteSpace:"nowrap", fontFamily:FONT }}>+ Enviar</button>
              )}
              {(docsMap.cr?.length || docsMap.craf?.length) ? <ChaveColorir ligada={colorir} onChange={setColorir} /> : null}
            </div>
            {data.pago && !salvoEm && enviarAberto && <EnviarDocCarteira idCarteira={id!} aoEnviar={() => setRecarga(n => n + 1)} aoFechar={() => setEnviarAberto(false)} />}
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {TIPOS.map(({ key, label, desc, emoji }) => {
                const docList = docsMap[key] ?? [];
                const temDocs = docList.length > 0;
                return (
                  <div key={key} id={`tipo-${key}`} style={{
                    borderRadius:12,
                    border: temDocs ? `1px solid ${GOLD_BORDER}` : "1px solid rgba(255,255,255,0.06)",
                    background: temDocs ? "rgba(201,162,39,0.05)" : "rgba(255,255,255,0.02)",
                    overflow:"hidden",
                  }}>
                    {/* Cabeçalho do tipo */}
                    <div style={{ display:"flex", alignItems:"center", gap:8, padding:"12px 14px", borderBottom: temDocs ? `1px solid ${GOLD_BORDER}` : "none" }}>
                      <span style={{ fontSize:18, flexShrink:0 }}>{emoji}</span>
                      <div style={{ minWidth:0, flex:1 }}>
                        <p style={{ color: temDocs ? FG : FG_MUTED, fontSize:13, fontWeight:700, margin:0, fontFamily:FONT }}>{label}</p>
                        <p style={{ color:"#50412d", fontSize:10, margin:0, fontFamily:FONT }}>{desc}</p>
                        {temDocs && key !== "gt" && docList.some(d => d.data_validade) && (() => {
                          const comVal = docList.filter(d => d.data_validade);
                          const ultimaData = (s: string) => (s.match(/\d{2}\/\d{2}\/\d{4}/g) ?? []).pop() ?? s;
                          const diasRestantes = (dateStr: string): number => {
                            const [dv, mv, yv] = dateStr.split("/").map(Number);
                            const val = new Date(yv, mv - 1, dv);
                            const hoje = new Date(); hoje.setHours(0,0,0,0);
                            return Math.ceil((val.getTime() - hoje.getTime()) / 86400000);
                          };
                          return (
                            <p style={{ color:"#8b7d5a", fontSize:10, margin:"3px 0 0", lineHeight:1.6 }}>
                              {comVal.map((doc, i) => {
                                const last = ultimaData(doc.data_validade as string);
                                const [dv, mv, yv] = last.split("/").map(Number);
                                const valColor = new Date(yv, mv - 1, dv) < new Date() ? "#ef4444" : GOLD;
                                const dias = diasRestantes(last);
                                const diasLabel = dias < 0 ? `vencido há ${Math.abs(dias)}d` : `vence em (${dias}d)`;
                                return (
                                  <span key={doc.id ?? i} style={{ display:"block", marginTop: i === 0 ? 0 : 2, fontFamily:FONT }}>
                                    <span style={{ color:FG_MUTED, fontWeight: 400 }}>{diasLabel} </span>
                                    <span style={{ color: valColor, fontWeight: 700 }}>{doc.data_validade}</span>
                                    {doc.numero_serie && <span style={{ color:FG_MUTED }}> ({doc.numero_serie})</span>}
                                  </span>
                                );
                              })}
                            </p>
                          );
                        })()}
                      </div>
                      {!temDocs && (
                        <span style={{ flexShrink:0, padding:"5px 12px", background:"rgba(255,255,255,0.03)", color:"#3d3020", borderRadius:8, fontSize:11, border:"1px solid rgba(255,255,255,0.07)", fontFamily:FONT }}>
                          Pendente
                        </span>
                      )}
                    </div>
                    {/* Lista de arquivos — GT agrupado por arma */}
                    {key === "gt" && docList.length > 0 ? (() => {
                      const grupos: Record<string, CartDoc[]> = {};
                      docList.forEach(d => {
                        const g = d.nome_arma?.trim() || "Sem arma";
                        (grupos[g] ??= []).push(d);
                      });
                      return Object.entries(grupos).map(([arma, rawGtDocs], gi) => {
                        const gtDocs = [...rawGtDocs].sort((a,b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
                        const expanded = expandedArmas[arma] ?? false;
                        return (
                          <div key={arma} style={{ borderTop: gi > 0 ? "1px solid rgba(201,162,39,0.10)" : undefined }}>
                            {/* Cabeçalho da arma — clicável */}
                            <button
                              onClick={() => setExpandedArmas(prev => ({ ...prev, [arma]: !expanded }))}
                              style={{ width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", background:"none", border:"none", cursor:"pointer", textAlign:"left", fontFamily:FONT }}>
                              <span style={{ color:FG, fontSize:13, fontWeight:700 }}>🔫 {arma}</span>
                              <span style={{ color:GOLD, fontSize:12, fontWeight:600 }}>{expanded ? "▲" : "▼"} {gtDocs.length} GT{gtDocs.length > 1 ? "s" : ""}</span>
                            </button>
                            {/* GTs desta arma */}
                            {expanded && gtDocs.map((doc, i) => {
                              const url = urlDoc(doc.arquivo_path);
                              return (
                                <div key={doc.id ?? i} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:"6px 10px", padding:"8px 14px 8px 24px", borderTop:"1px solid rgba(201,162,39,0.06)" }}>
                                  <div style={{ minWidth:0, flex:"1 1 110px" }}>
                                    <p style={{ color:FG, fontSize:12, margin:0, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", fontFamily:FONT }}>
                                      {gtDocs.length > 1 ? `${i+1}. ` : ""}{doc.arquivo_nome}
                                    </p>
                                    {doc.data_validade && (() => {
                                      const [dv, mv, yv] = doc.data_validade.split("/").map(Number);
                                      const dias = Math.round((new Date(yv, mv-1, dv).getTime() - Date.now()) / 86400000);
                                      const vencido = dias < 0;
                                      return (
                                        <p style={{ margin:"2px 0 0", fontSize:10, fontFamily:FONT }}>
                                          <span style={{ color:FG_MUTED }}>{vencido ? `vencido há ${Math.abs(dias)}d` : `vence em (${dias}d)`} </span>
                                          <span style={{ color: vencido ? "#ef4444" : GOLD, fontWeight:700 }}>{doc.data_validade}</span>
                                        </p>
                                      );
                                    })()}
                                  </div>
                                  <div style={{ display:"flex", gap:6, flexShrink:0, marginLeft:"auto" }}>
                                    <button onClick={() => setPreview({ url, nome: doc.arquivo_nome || label, docId: doc.id })}
                                      style={{ padding:"6px 10px", background:"rgba(201,162,39,0.12)", color:GOLD, borderRadius:7, border:`1px solid ${GOLD_BORDER}`, fontSize:11, fontWeight:600, cursor:"pointer" }}>
                                      ⛶ Expandir
                                    </button>
                                    <button onClick={() => baixarArquivo(url, doc.arquivo_nome || "GT.pdf")}
                                      style={{ padding:"6px 10px", background:GOLD, color:"#0a0b0f", borderRadius:7, border:"none", fontSize:11, fontWeight:700, cursor:"pointer" }}>
                                      ⬇ Baixar
                                    </button>
                                    {podeApagar && doc.id && <LixeiraDoc nome={doc.arquivo_nome || label} lado={30} onExcluir={() => excluirDoc(doc.id!)} />}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      });
                    })() : docList.map((doc, i) => {
                      const url = urlDoc(doc.arquivo_path);
                      const docKey = doc.id ?? `${key}-${i}`;
                      const modelo: ModeloDoc | undefined = key === "cr" || key === "craf" ? key : undefined;
                      const nomeDoc = doc.arquivo_nome || `${label}.pdf`;
                      return (
                        <div key={docKey} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:"6px 10px", padding:"10px 14px", borderBottom: i < docList.length - 1 ? "1px solid rgba(201,162,39,0.10)" : "none" }}>
                          <p style={{ color:FG, fontSize:12, margin:0, minWidth:0, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", flex:"1 1 110px", fontFamily:FONT }}>
                            {docList.length > 1 ? `${i+1}. ` : ""}{doc.arquivo_nome}
                          </p>
                          <div style={{ display:"flex", gap:6, flexShrink:0, marginLeft:"auto" }}>
                            <button onClick={() => setPreview({ url, nome: doc.arquivo_nome || label, modelo, docId: doc.id })}
                              style={{ padding:"6px 10px", background:"rgba(201,162,39,0.12)", color:GOLD, borderRadius:7, border:`1px solid ${GOLD_BORDER}`, fontSize:11, fontWeight:600, cursor:"pointer" }}>
                              ⛶ Expandir
                            </button>
                            <button disabled={baixando === docKey}
                              onClick={async () => {
                                setBaixando(docKey);
                                try { await baixarDoc(url, nomeDoc, colorir ? modelo : undefined); } finally { setBaixando(null); }
                              }}
                              style={{ padding:"6px 10px", background:GOLD, color:"#0a0b0f", borderRadius:7, border:"none", fontSize:11, fontWeight:700, cursor:"pointer", minWidth:72 }}>
                              {baixando === docKey ? "⏳" : "⬇ Baixar"}
                            </button>
                            {podeApagar && doc.id && <LixeiraDoc nome={doc.arquivo_nome || label} lado={30} onExcluir={() => excluirDoc(doc.id!)} />}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
          </>)}

          {/* Contato WhatsApp */}
          <a href={`https://wa.me/${marca.whatsapp}`} style={{
            display:"flex", alignItems:"center", gap:12, padding:"14px 18px",
            background:"rgba(37,211,102,0.08)", borderRadius:16, textDecoration:"none",
            color:"#fff", border:"1px solid rgba(37,211,102,0.25)",
          }}>
            <span style={{ fontSize:24 }}>📱</span>
            <div>
              <p style={{ margin:0, fontWeight:700, fontSize:14, color:"#5fda8a" }}>Dúvidas? WhatsApp</p>
              <p style={{ margin:0, fontSize:11, color:"#3a7a52" }}>{marca.nome}</p>
            </div>
          </a>

          {/* Rodapé: e-mail da assessoria (o usuário pediu no lugar do nome); é o da Passarinho, então só na marca padrão */}
          {!marca.propria && <p style={{ textAlign:"center", fontSize:10, marginTop:20, fontFamily:FONT, letterSpacing:"0.1em" }}>
            <a href="mailto:adm@passarinhoassessoriabelica.com.br" style={{ color:"#ffffff", textDecoration:"none" }}>
              adm@passarinhoassessoriabelica.com.br
            </a>
          </p>}
        </div>
      </div>
    </>
  );
}

// ---------- Carteira paga por mês (2026-12-20, o usuário: R$ 29,99/mês) ----------
// Pix gerado pelo Mercado Pago (função create-payment, igual à mensalidade do site); a carteira libera sozinha quando o
// pagamento é aprovado (aviso do Mercado Pago ou a conferência abaixo, a cada 5 s enquanto o Pix está na tela).
const VALOR_CARTEIRA = "R$ 29,99";
const reaisBR = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const C = { GOLD: "#d4a730", GOLD_DIM: "rgba(212,167,48,0.12)", BORDA: "rgba(212,167,48,0.22)", CARD: "#131110", FG: "#ede7d9", MUTED: "#807060", FONT: "'Space Grotesk', system-ui, sans-serif" };

function PixCarteira({ idCarteira, pagaAte, semCartao, aoPagar }: { idCarteira: string; pagaAte?: string | null; semCartao?: boolean; aoPagar: () => void }) {
  const [estado, setEstado] = useState<"parado" | "gerando" | "pronto" | "pago" | "erro">("parado");
  const [pix, setPix] = useState<{ id: string; codigo: string; imagem: string } | null>(null);
  const [copiou, setCopiou] = useState(false);
  const [cota, setCota] = useState<{ valor: number; ate: string; dias: number | null; renovacao: boolean } | null>(null);
  useEffect(() => {
    fetch(`${SUPABASE_URL}/functions/v1/create-payment`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON }, body: JSON.stringify({ carteira: idCarteira, cotar: true }),
    }).then(r => r.json()).then(j => { if (j?.valor) setCota(j); }).catch(() => {});
  }, [idCarteira]);
  const chamar = (corpo: object) => fetch(`${SUPABASE_URL}/functions/v1/create-payment`, {
    method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON }, body: JSON.stringify({ carteira: idCarteira, ...corpo }),
  }).then(r => r.json());
  const gerar = async () => {
    setEstado("gerando");
    try {
      const j = await chamar({});
      if (!j?.qr_code) throw new Error();
      setPix({ id: String(j.payment_id), codigo: j.qr_code, imagem: j.qr_code_base64 || "" }); setEstado("pronto");
    } catch { setEstado("erro"); }
  };
  useEffect(() => {
    if (estado !== "pronto" || !pix) return;
    const t = setInterval(async () => {
      try { const j = await chamar({ verificar: pix.id }); if (j?.pago) { setEstado("pago"); clearInterval(t); setTimeout(aoPagar, 1500); } } catch { /* tenta de novo */ }
    }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, pix]);
  const copiar = () => { navigator.clipboard?.writeText(pix?.codigo || "").then(() => { setCopiou(true); setTimeout(() => setCopiou(false), 2500); }).catch(() => {}); };
  const botao = { width: "100%", height: 44, borderRadius: 12, border: "none", background: C.GOLD, color: "#1a1408", fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: C.FONT } as const;

  if (estado === "pago") return <p style={{ margin: "12px 0 0", color: "#22c55e", fontSize: 14, fontWeight: 700, textAlign: "center", fontFamily: C.FONT }}>✅ Pagamento recebido! Liberando sua carteira…</p>;
  if (estado !== "pronto" || !pix) return (
    <div style={{ marginTop: 12 }}>
      {/* valor do servidor: cada pagamento vale 30 dias (pagando antes de vencer, soma ao que ainda tem) */}
      {cota && (
        <p style={{ margin: "0 0 8px", color: C.FG, fontSize: 12, textAlign: "center", lineHeight: 1.6, fontFamily: C.FONT }}>
          Mensalidade: <b style={{ color: C.GOLD }}>{reaisBR(cota.valor)}</b>
          <br /><span style={{ color: C.MUTED }}>Pagando hoje, vale até {new Date(cota.ate).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}.</span>
        </p>
      )}
      <button onClick={gerar} disabled={estado === "gerando"} style={{ ...botao, opacity: estado === "gerando" ? 0.6 : 1 }}>
        {estado === "gerando" ? "Gerando o Pix…" : `Pagar ${cota ? reaisBR(cota.valor) : ""} por Pix`.replace("  ", " ")}
      </button>
      {estado === "erro" && <p style={{ margin: "8px 0 0", color: "#ef4444", fontSize: 12, textAlign: "center", fontFamily: C.FONT }}>Não consegui gerar o Pix agora. Tente de novo.</p>}
      {!semCartao && <AssinarCartao idCarteira={idCarteira} url={SUPABASE_URL} chave={SUPABASE_ANON} pagaAte={pagaAte} aoPagar={aoPagar} />}
    </div>
  );
  return (
    <div data-ocupado style={{ marginTop: 12, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
      {pix.imagem && <div style={{ background: "#fff", borderRadius: 12, padding: 8 }}><img src={`data:image/png;base64,${pix.imagem}`} alt="QR Code do Pix" style={{ width: 170, height: 170, display: "block" }} /></div>}
      <textarea readOnly value={pix.codigo} rows={3} onFocus={e => e.target.select()}
        style={{ width: "100%", resize: "none", borderRadius: 10, border: `1px solid ${C.BORDA}`, background: "rgba(255,255,255,0.03)", color: C.FG, fontSize: 10, padding: 8, fontFamily: "monospace" }} />
      <button onClick={copiar} style={botao}>{copiou ? "✓ Código copiado" : "Copiar código Pix"}</button>
      <p style={{ margin: 0, color: C.MUTED, fontSize: 11, textAlign: "center", lineHeight: 1.6, fontFamily: C.FONT }}>
        Pague no app do seu banco (Pix → copia e cola ou QR Code).<br />⏳ Aguardando o pagamento… a carteira libera sozinha.
      </p>
    </div>
  );
}

function PagarCarteira({ idCarteira, nomeMarca, aoPagar }: { idCarteira: string; nomeMarca: string; aoPagar: () => void }) {
  return (
    <div style={{ background: C.CARD, borderRadius: 16, padding: "18px 18px", marginBottom: 12, border: `1px solid ${C.BORDA}`, fontFamily: C.FONT }}>
      <p style={{ color: C.GOLD, fontSize: 10, margin: "0 0 8px", textTransform: "uppercase", letterSpacing: "0.18em", fontWeight: 700 }}>🔒 CAC em Dia</p>
      <h2 style={{ color: C.FG, fontSize: 18, fontWeight: 800, margin: "0 0 6px" }}>A gente cuida dos seus prazos</h2>
      <p style={{ color: C.MUTED, fontSize: 12, margin: 0, lineHeight: 1.7 }}>
        Por <b style={{ color: C.GOLD }}>{VALOR_CARTEIRA} por mês</b> (30 dias a partir do pagamento) você tem:<br />
        ✅ <b style={{ color: C.FG }}>{GUIAS_DIREITO}</b> (2 por ano), com {GUIAS_INCLUSO}<br />
        📄 CR, CRAF e guia de tráfego sempre no celular, até sem internet<br />
        🔔 Aviso antes de cada documento vencer<br />
        🔎 Processo feito pela nossa assessoria: a consulta aqui no sistema é grátis, mesmo sem assinar
      </p>
      <PixCarteira idCarteira={idCarteira} aoPagar={aoPagar} />
      <p style={{ margin: "10px 0 0", color: C.MUTED, fontSize: 10, textAlign: "center" }}>Pagamento para Passarinho Assessoria Bélica. Cada pagamento vale 30 dias.</p>
    </div>
  );
}

// carteira paga: mostra até quando vale; nos últimos 5 dias, oferece pagar o próximo mês
function AvisoValidadeCarteira({ pagaAte, noCartao, idCarteira, nomeMarca, aoPagar }: { pagaAte: string; noCartao?: boolean; idCarteira: string; nomeMarca: string; aoPagar: () => void }) {
  const [aberto, setAberto] = useState(false);
  const ate = new Date(pagaAte);
  const dias = Math.ceil((ate.getTime() - Date.now()) / 86400000);
  const data = ate.toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });
  if (dias > 5) return null; // a data aparece no cartão do nome
  // cartão todo mês: a cobrança cai 2 dias antes; só aparece aqui se até a véspera ela não entrou
  if (noCartao && dias > 1) return null;
  return (
    <div style={{ background: C.GOLD_DIM, borderRadius: 14, padding: "12px 14px", marginBottom: 12, border: `1px solid ${C.BORDA}`, fontFamily: C.FONT }}>
      <p style={{ margin: 0, color: C.FG, fontSize: 13, fontWeight: 700 }}>⏳ Sua carteira vence {dias <= 0 ? "hoje" : `em ${dias} ${dias === 1 ? "dia" : "dias"}`} ({data})</p>
      {noCartao && <p style={{ margin: "4px 0 0", color: C.MUTED, fontSize: 12, lineHeight: 1.5 }}>Ainda não conseguimos cobrar no seu cartão. Vamos tentar de novo, ou pague por Pix agora.</p>}
      {!aberto
        ? <button onClick={() => setAberto(true)} style={{ marginTop: 8, width: "100%", height: 36, borderRadius: 10, border: `1px solid ${C.GOLD}`, background: "transparent", color: C.GOLD, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: C.FONT }}>Pagar o próximo mês ({VALOR_CARTEIRA})</button>
        : <PixCarteira idCarteira={idCarteira} pagaAte={pagaAte} semCartao={noCartao} aoPagar={aoPagar} />}
      <p style={{ margin: "8px 0 0", color: C.MUTED, fontSize: 10 }}>Pagamento para Passarinho Assessoria Bélica. São mais 30 dias a partir do vencimento atual.</p>
    </div>
  );
}

// ---------- Cliente envia o próprio documento (2026-12-20, só carteira paga) ----------
// Vai pela função carteira-enviar (confere se está paga, PDF/foto até 10 MB). Do PDF, lê validade e nº de série no
// próprio celular, igual ao envio pelo sistema, para os avisos de vencimento funcionarem. Entra direto na carteira.
const TIPOS_ENVIO = [
  { key: "cr", label: "CR" }, { key: "craf", label: "CRAF" }, { key: "gt", label: "Guia de tráfego" }, { key: "cert", label: "Certificado" },
];
// Cliente só da carteira (2026-12-26, o usuário: "eles são clientes somente da carteira"): a PF só mostra o processo para o
// gov.br do próprio dono, então o documento novo não chega sozinho. Aqui ele aprende a baixar e já coloca na carteira.
// Cliente só da carteira (2026-12-26, o usuário: eles fazem o login no próprio gov.br): quadro pequeno (ele achou grande
// demais). Um botão só de entrar; o passo a passo fica escondido e o Sinarm CAC é uma linha de texto. A senha fica no gov.
// Aba "Meus dados" (2026-12-26, o usuário: "ele mesmo ter uma aba de configuração"): o cliente vê e edita nome, WhatsApp e
// CPF. Pode, se quiser, informar a senha do gov.br para a assessoria consultar por ele — guardada só para a conta dona.
function MeusDados({ refCarteira, data, onSalvo, onClose }: { refCarteira: string; data: CarteiraData; onSalvo: () => void; onClose: () => void }) {
  const soNum = (v: string) => v.replace(/\D/g, "");
  const mascCpf = (d: string) => d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
  const [nome, setNome] = useState(data.nome || "");
  const [tel, setTel] = useState(data.telefone || "");
  const [cpf, setCpf] = useState(soNum(data.cpf || data.cpf_informado || ""));
  const [gov, setGov] = useState("");
  const [verGov, setVerGov] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const cpfConfirmado = !!data.cpf;
  const govObrig = !!data.pago && !data.acompanhamento; // cliente do link: precisa do gov para consultar
  const cpfValido = (d: string) => { if (!/^\d{11}$/.test(d) || /^(\d)\1+$/.test(d)) return false; const dig = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); return ((s * 10) % 11) % 10; }; return dig(9) === Number(d[9]) && dig(10) === Number(d[10]); };
  const campo = { width: "100%", height: 42, borderRadius: 10, border: `1px solid ${C.BORDA}`, background: "rgba(255,255,255,0.03)", color: C.FG, fontSize: 15, padding: "0 12px", fontFamily: C.FONT } as const;
  const salvar = async () => {
    if (!cpfConfirmado && !cpf) { setMsg({ ok: false, t: "Preencha o seu CPF para salvar." }); return; }
    if (!cpfConfirmado && !cpfValido(cpf)) { setMsg({ ok: false, t: "Esse CPF não existe. Confira os números." }); return; }
    if (govObrig && !data.tem_gov && !gov.trim()) { setMsg({ ok: false, t: "Informe a senha do gov.br para a gente consultar e trazer seus documentos." }); return; }
    setSalvando(true); setMsg(null);
    try {
      const corpo: Record<string, string> = { p_ref: refCarteira };
      if (nome.trim()) corpo.p_nome = nome.trim();
      if (tel.trim()) corpo.p_telefone = tel.trim();
      if (cpf && !cpfConfirmado) corpo.p_cpf = cpf;
      if (gov.trim()) corpo.p_senha_gov = gov.trim();
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/atualizar_dados_carteira`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` }, body: JSON.stringify(corpo) });
      const j = await r.json().catch(() => null);
      if (!j?.ok) { const e = j?.erro; setMsg({ ok: false, t: e === "cpf" ? "Esse CPF não existe. Confira os números." : e === "telefone" ? "WhatsApp inválido. Use DDD + 9 + número." : e === "nome" ? "Digite o nome completo." : "Não consegui salvar agora." }); }
      else { setMsg({ ok: true, t: "✅ Dados salvos." }); setGov(""); setTimeout(() => { onSalvo(); onClose(); }, 900); }
    } catch { setMsg({ ok: false, t: "Confira a internet e tente de novo." }); }
    finally { setSalvando(false); }
  };
  return (
    <div onMouseDown={e => e.target === e.currentTarget && onClose()} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, fontFamily: C.FONT }}>
      <div data-ocupado style={{ width: "100%", maxWidth: 420, maxHeight: "90vh", overflowY: "auto", background: C.CARD, borderRadius: 18, border: `1px solid ${C.BORDA}`, padding: "16px 18px 20px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <span style={{ color: C.FG, fontSize: 16, fontWeight: 800 }}>⚙️ Meus dados</span>
          <button onClick={onClose} aria-label="Fechar" style={{ background: "none", border: "none", color: C.MUTED, fontSize: 24, lineHeight: 1, cursor: "pointer", fontFamily: C.FONT }}>×</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <label style={{ color: C.MUTED, fontSize: 12 }}>Nome completo
            <input value={nome} onChange={e => setNome(e.target.value)} style={{ ...campo, marginTop: 4 }} /></label>
          <label style={{ color: C.MUTED, fontSize: 12 }}>WhatsApp
            <input value={tel} onChange={e => setTel(e.target.value)} placeholder="(92) 99999-9999" inputMode="tel" style={{ ...campo, marginTop: 4 }} /></label>
          <label style={{ color: C.MUTED, fontSize: 12 }}>CPF *
            <input value={mascCpf(cpf)} onChange={e => setCpf(soNum(e.target.value))} placeholder="000.000.000-00" inputMode="numeric" readOnly={cpfConfirmado} style={{ ...campo, marginTop: 4, opacity: cpfConfirmado ? 0.7 : 1 }} /></label>
          <p style={{ margin: "-4px 0 0", color: C.MUTED, fontSize: 11 }}>{cpfConfirmado ? "CPF ligado ao seu processo." : "Serve para a gente juntar com o seu processo."}</p>

          <div style={{ borderTop: `1px solid ${C.BORDA}`, paddingTop: 10 }}>
            <p style={{ margin: "0 0 6px", color: C.FG, fontSize: 13, fontWeight: 700 }}>Senha do gov.br {govObrig ? "*" : "(opcional)"}</p>
            <p style={{ margin: "0 0 8px", color: C.MUTED, fontSize: 11, lineHeight: 1.6 }}>O login do gov.br é o seu CPF (acima). {govObrig ? "Informe a senha para a assessoria consultar e trazer os seus documentos automaticamente." : "Se quiser, informe a senha para a assessoria consultar por você."} {data.tem_gov ? "Senha já informada — preencha de novo só se mudou." : "Fica guardada só com a assessoria."}</p>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={gov} onChange={e => setGov(e.target.value)} type={verGov ? "text" : "password"} placeholder="Senha do gov.br" autoComplete="off" style={{ ...campo, flex: 1 }} />
              <button onClick={() => setVerGov(v => !v)} type="button" style={{ ...campo, width: "auto", padding: "0 12px", color: C.GOLD, cursor: "pointer" }}>{verGov ? "Ocultar" : "Ver"}</button>
            </div>
          </div>

          {data.pago && data.paga_ate && <RenovacaoAutomatica idCarteira={data.id} url={SUPABASE_URL} chave={SUPABASE_ANON} ligada={!!data.assinatura} pagaAte={data.paga_ate} aoMudar={() => { onSalvo(); onClose(); }} />}

          <button onClick={salvar} disabled={salvando} style={{ height: 44, borderRadius: 10, border: "none", background: C.GOLD, color: "#1a1408", fontSize: 14, fontWeight: 800, cursor: salvando ? "wait" : "pointer", opacity: salvando ? 0.6 : 1, fontFamily: C.FONT }}>{salvando ? "Salvando…" : "Salvar"}</button>
          {msg && <p style={{ margin: 0, color: msg.ok ? "#22c55e" : "#ef4444", fontSize: 12, textAlign: "center" }}>{msg.t}</p>}
        </div>
      </div>
    </div>
  );
}
function EnviarDocCarteira({ idCarteira, aoEnviar, aoFechar }: { idCarteira: string; aoEnviar: () => void; aoFechar: () => void }) {
  const [tipo, setTipo] = useState("cr");
  const [arma, setArma] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const pedeArma = tipo === "craf" || tipo === "gt";
  const enviar = async (f: File) => {
    if (enviando) return;
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(f.type)) { setMsg({ ok: false, texto: "Envie em PDF ou foto (JPG/PNG)." }); return; }
    if (f.size > 10 * 1024 * 1024) { setMsg({ ok: false, texto: "Arquivo grande demais (máximo 10 MB)." }); return; }
    if (pedeArma && !arma.trim()) { setMsg({ ok: false, texto: "Escreva qual é a arma (ex.: Pistola Taurus G2C)." }); return; }
    setEnviando(true); setMsg(null);
    try {
      let datas = { exp: "", val: "", serie: "" };
      if (f.type === "application/pdf") datas = await extrairDatasDocPDF(f).catch(() => datas);
      const fd = new FormData();
      fd.append("carteira", idCarteira); fd.append("tipo", tipo); fd.append("arquivo", f);
      fd.append("nome_arma", pedeArma ? arma.trim() : ""); fd.append("data_expedicao", datas.exp); fd.append("data_validade", datas.val); fd.append("numero_serie", datas.serie);
      const r = await fetch(`${SUPABASE_URL}/functions/v1/carteira-enviar`, { method: "POST", headers: { apikey: SUPABASE_ANON }, body: fd });
      const j = await r.json().catch(() => null);
      if (!j?.ok) throw new Error(j?.erro || "Não consegui enviar agora.");
      setMsg({ ok: true, texto: "✅ Documento enviado! Ele já aparece na sua carteira." });
      setArma(""); setTimeout(aoEnviar, 1200);
    } catch (e) { setMsg({ ok: false, texto: String((e as Error)?.message || e) }); }
    finally { setEnviando(false); }
  };
  const campo = { width: "100%", height: 38, borderRadius: 10, border: `1px solid ${C.BORDA}`, background: "rgba(255,255,255,0.03)", color: C.FG, fontSize: 13, padding: "0 10px", fontFamily: C.FONT } as const;
  return (
    <div data-ocupado data-enviar-aberto style={{ background: C.CARD, borderRadius: 14, padding: "14px 16px", marginBottom: 12, border: `1px solid ${C.BORDA}`, fontFamily: C.FONT }}>
      <p style={{ color: C.GOLD, fontSize: 10, margin: "0 0 10px", textTransform: "uppercase", letterSpacing: "0.18em", fontWeight: 700 }}>📤 Enviar documento</p>
      <label style={{ display: "block", color: C.MUTED, fontSize: 11, marginBottom: 4 }}>Qual documento?</label>
      <select value={tipo} onChange={e => { setTipo(e.target.value); setMsg(null); }} style={{ ...campo, marginBottom: 10 }}>
        {TIPOS_ENVIO.map(t => <option key={t.key} value={t.key} style={{ background: "#131110" }}>{t.label}</option>)}
      </select>
      {pedeArma && (<>
        <label style={{ display: "block", color: C.MUTED, fontSize: 11, marginBottom: 4 }}>Qual arma?</label>
        <input value={arma} onChange={e => setArma(e.target.value)} placeholder="Ex.: Pistola Taurus G2C" maxLength={80} style={{ ...campo, marginBottom: 10 }} />
      </>)}
      <ArrastarArquivo onArquivos={fs => fs[0] && enviar(fs[0])} aceitar=".pdf,application/pdf,image/jpeg,image/png,image/webp" desativado={enviando}>
        <label style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "16px 10px", borderRadius: 12, border: `2px dashed ${C.BORDA}`,
          background: C.GOLD_DIM, cursor: enviando ? "wait" : "pointer", textAlign: "center" }}>
          <span style={{ color: C.GOLD, fontSize: 14, fontWeight: 700 }}>{enviando ? "Enviando…" : "Escolher arquivo (PDF ou foto)"}</span>
          <span style={{ color: C.MUTED, fontSize: 11 }}>ou arraste o arquivo para cá</span>
          <input type="file" accept=".pdf,application/pdf,image/jpeg,image/png,image/webp" style={{ display: "none" }} disabled={enviando}
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) enviar(f); }} />
        </label>
      </ArrastarArquivo>
      {msg && <p style={{ margin: "10px 0 0", color: msg.ok ? "#22c55e" : "#ef4444", fontSize: 12, textAlign: "center" }}>{msg.texto}</p>}
      <button onClick={aoFechar} style={{ display: "block", margin: "10px auto 0", background: "none", border: "none", color: C.MUTED, fontSize: 11, textDecoration: "underline", cursor: "pointer", fontFamily: C.FONT }}>Fechar</button>
    </div>
  );
}
