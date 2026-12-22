import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, FolderOpen, X } from "lucide-react";
import { ultimaData } from "@/lib/avisosCarteira";
import { paginasDoPdf } from "@/lib/carteiraOffline";
import { docColorido } from "@/lib/crColorido";
import { lerSerie, maisNovoPrimeiro, montarArmas, type Arma, type DocArma } from "@/lib/armasCarteira";

// Modo abordagem (2026-12-22): a pessoa escolhe a arma e mostra CR, CRAF e guia dela juntos, em tela cheia. Funciona sem
// internet com os documentos guardados no aparelho. CR e CRAF seguem a chave "Em cores" (2026-12-22, o usuário pediu).
const OURO = "#d4a730", BORDA = "rgba(212,167,48,0.28)", CARTAO = "#131110", FUNDO = "#0b0908", TEXTO = "#ede7d9", APAGADO = "#a89a84";
const VERDE = "#22c55e", VERMELHO = "#ef4444", FONTE = "'Space Grotesk', system-ui, sans-serif";

export function BotaoAbordagem({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, padding: "14px 18px", marginBottom: 12, background: CARTAO, borderRadius: 16,
      border: `1px solid ${OURO}`, cursor: "pointer", textAlign: "left", fontFamily: FONTE }}>
      <FolderOpen size={26} color={OURO} style={{ flexShrink: 0 }} aria-hidden />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", color: TEXTO, fontSize: 16, fontWeight: 700 }}>Tudo em um só lugar</span>
        <span style={{ display: "block", color: APAGADO, fontSize: 12, marginTop: 1 }}>CR, CRAF e guia da arma juntos</span>
      </span>
      <ChevronRight size={20} color={OURO} aria-hidden />
    </button>
  );
}

function situacao(d?: DocArma): { cor: string; texto: string; ok: boolean; vencido: boolean } {
  const u = ultimaData(d?.data_validade || "");
  if (!u) return { cor: APAGADO, texto: "Sem data de validade no sistema", ok: false, vencido: false };
  const [dia, mes, ano] = u.split("/").map(Number);
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const vencido = new Date(ano, mes - 1, dia) < hoje;
  return vencido ? { cor: VERMELHO, texto: `Venceu em ${u}`, ok: false, vencido } : { cor: VERDE, texto: `Válido até ${u}`, ok: true, vencido };
}

const ehImagem = (nome: string) => /\.(png|jpe?g|gif|webp)$/i.test(nome);
const paginasProntas = new Map<string, Promise<string[]>>();
// tira a sobra de papel branco em volta, para o documento aparecer grande (tocando nele abre a folha inteira).
// cartao (CR e CRAF): a linha tracejada de corte, que vai até a beira da folha, não conta como conteúdo.
async function semSobra(src: string, cartao: boolean): Promise<string> {
  try {
    const img = new Image(); img.src = src; await img.decode();
    const L = 600, A = Math.round(L * img.naturalHeight / img.naturalWidth), c = document.createElement("canvas");
    c.width = L; c.height = A;
    const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(img, 0, 0, L, A);
    const px = x.getImageData(0, 0, L, A).data, cols = new Array(L).fill(0), lins = new Array(A).fill(0);
    for (let y = 0; y < A; y++) for (let k = 0; k < L; k++) { const i = (y * L + k) * 4; if (Math.min(px[i], px[i + 1], px[i + 2]) < 240) { cols[k]++; lins[y]++; } }
    const conta = (n: number) => n > (cartao ? 12 : 0), ult = (v: number[], ok: (n: number) => boolean) => { let i = v.length - 1; while (i >= 0 && !ok(v[i])) i--; return i; };
    const x0 = cols.findIndex(conta), x1 = ult(cols, conta), y0 = lins.findIndex(n => n > 0), y1 = ult(lins, n => n > 0);
    if (x0 < 0 || x1 - x0 < 60 || y1 - y0 < 30) return src;
    const e = img.naturalWidth / L, m = 8, sx = Math.max(0, x0 - m) * e, sy = Math.max(0, y0 - m) * e;
    const w = Math.min(img.naturalWidth, (x1 + m) * e) - sx, h = Math.min(img.naturalHeight, (y1 + m) * e) - sy;
    c.width = w; c.height = h; c.getContext("2d")!.drawImage(img, sx, sy, w, h, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.92);
  } catch { return src; }
}
// em cores quando dá; PDF fora do modelo da PF sai no original
async function abrirPaginas(url: string, cartao: boolean, modelo?: "cr" | "craf"): Promise<string[]> {
  const r = modelo ? await docColorido(url, modelo).catch(() => null) : null;
  return Promise.all((r ? [r.previa] : await paginasDoPdf(url)).map(p => semSobra(p, cartao)));
}
function Folha({ doc, url, semInternet, colorir, onAbrir }: { doc: DocArma; url: string; semInternet: boolean; colorir: boolean; onAbrir: () => void }) {
  const [paginas, setPaginas] = useState<string[] | "erro" | null>(null);
  const naoGuardado = semInternet && !url.startsWith("blob:");
  useEffect(() => {
    if (naoGuardado) return;
    let vivo = true; setPaginas(null);
    if (ehImagem(doc.arquivo_nome)) { setPaginas([url]); return; }
    const modelo = colorir && (doc.tipo === "cr" || doc.tipo === "craf") ? doc.tipo : undefined;
    const chave = `${modelo ?? ""}|${url}`;
    if (!paginasProntas.has(chave)) paginasProntas.set(chave, abrirPaginas(url, doc.tipo !== "gt", modelo));
    paginasProntas.get(chave)!.then(p => { if (vivo) setPaginas(p); }, () => { paginasProntas.delete(chave); if (vivo) setPaginas("erro"); });
    return () => { vivo = false; };
  }, [url, naoGuardado, doc.arquivo_nome, doc.tipo, colorir]);
  const aviso = (t: string) => <p style={{ margin: 0, padding: "22px 12px", color: APAGADO, fontSize: 13, textAlign: "center" }}>{t}</p>;
  if (naoGuardado) return aviso("Este documento não foi salvo neste celular. Abra uma vez com internet para salvar.");
  if (!paginas) return aviso("Abrindo o documento…");
  if (paginas === "erro") return <button onClick={onAbrir} style={{ width: "100%", minHeight: 48, background: "none", border: "none", color: OURO, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: FONTE }}>Abrir o documento</button>;
  return (
    <button onClick={onAbrir} aria-label={`Ampliar ${doc.arquivo_nome}`} style={{ display: "block", width: "100%", padding: 0, border: "none", background: "#fff", cursor: "zoom-in" }}>
      {paginas.map((src, i) => <img key={i} src={src} alt="" style={{ display: "block", width: "100%", height: "auto" }} />)}
    </button>
  );
}

export function ModoAbordagem({ docs, urlDoc, semInternet, colorir, onAbrir, onFechar }: {
  docs: DocArma[]; urlDoc: (path: string) => string; semInternet: boolean; colorir: boolean; onAbrir: (doc: DocArma) => void; onFechar: () => void;
}) {
  const [grupos, setGrupos] = useState<{ armas: Arma[]; soltos: DocArma[] } | null>(null);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const [guiaSel, setGuiaSel] = useState(0);
  const corpo = useRef<HTMLDivElement>(null);
  const fechar = useRef(onFechar); fechar.current = onFechar;

  // lê o número de série dos PDFs e separa por arma (no máximo 12 s: com sinal ruim, segue com o que deu)
  useEffect(() => {
    let vivo = true;
    const series: Record<string, string | null> = {};
    const lista = docs.filter(d => (d.tipo === "craf" || d.tipo === "gt") && !ehImagem(d.arquivo_nome) && !(semInternet && !urlDoc(d.arquivo_path).startsWith("blob:")));
    const ler = Promise.all(lista.map(async d => { series[d.arquivo_path] = await lerSerie(d.arquivo_path, urlDoc(d.arquivo_path)); }));
    Promise.race([ler, new Promise(r => setTimeout(r, 12000))]).then(() => { if (vivo) setGrupos(montarArmas(docs, { ...series })); });
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // o "voltar" do celular fecha o modo em vez de sair do aplicativo; a tela não apaga enquanto está aberto
  useEffect(() => {
    window.history.pushState({ ...window.history.state, abordagem: true }, "");
    const voltar = () => fechar.current();
    window.addEventListener("popstate", voltar);
    const antes = document.body.style.overflow; document.body.style.overflow = "hidden";
    let trava: { release: () => Promise<void> } | null = null, saiu = false;
    (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen")
      .then(t => { if (saiu) t.release().catch(() => {}); else trava = t; }).catch(() => { /* sem suporte */ });
    return () => { saiu = true; window.removeEventListener("popstate", voltar); document.body.style.overflow = antes; trava?.release().catch(() => {}); };
  }, []);

  const armas = grupos?.armas ?? [], soltos = grupos?.soltos ?? [];
  const arma = armas.find(a => a.chave === escolhida) ?? (armas.length === 1 && !soltos.length ? armas[0] : null);
  const escolher = (chave: string | null) => { setEscolhida(chave); setGuiaSel(0); corpo.current?.scrollTo(0, 0); };
  const cr = docs.filter(d => d.tipo === "cr").sort(maisNovoPrimeiro)[0];
  const craf = arma?.crafs[0];
  // guias no prazo; se nenhuma estiver, só a que venceu por último
  const noPrazo = (arma?.guias ?? []).filter(g => situacao(g).ok), semData = (arma?.guias ?? []).filter(g => !ultimaData(g.data_validade || ""));
  const guias = noPrazo.length || semData.length ? [...noPrazo, ...semData] : (arma?.guias ?? []).slice(0, 1);
  const guia = guias[guiaSel] ?? guias[0];
  const partes = [{ nome: "CR", doc: cr }, { nome: "CRAF", doc: craf }, { nome: "Guia de tráfego", doc: guia }];
  const faltando = partes.filter(p => !p.doc).map(p => p.nome), vencidos = partes.filter(p => p.doc && situacao(p.doc).vencido).map(p => p.nome);
  // há documento que não deu para ligar a uma arma: o que falta pode ser ele, então não afirma que falta
  const incerto = soltos.length > 0 || armas.some(a => !a.serie);
  const tudoOk = partes.every(p => p.doc && situacao(p.doc).ok) && !arma?.confira;
  const resumo = vencidos.length ? { cor: VERMELHO, t: `Atenção: ${vencidos.join(" e ")} fora do prazo` }
    : faltando.length && incerto && cr ? { cor: OURO, t: `Não achei: ${faltando.join(" e ")}. Veja também os outros documentos da lista` }
    : faltando.length ? { cor: VERMELHO, t: `Falta nesta arma: ${faltando.join(" e ")}` }
    : tudoOk ? { cor: VERDE, t: "Os três documentos estão no prazo" }
    : { cor: OURO, t: arma?.confira ? "Confira se o CRAF e a guia são desta arma" : "Confira a validade nos documentos" };

  const bloco = (nome: string, doc: DocArma | undefined, extra?: ReactNode) => {
    const s = situacao(doc);
    return (
      <section key={nome} data-doc={nome} style={{ background: CARTAO, border: `1px solid ${doc ? BORDA : VERMELHO}`, borderRadius: 14, overflow: "hidden", marginBottom: 14 }}>
        <div style={{ padding: "11px 14px" }}>
          <h2 style={{ margin: 0, color: TEXTO, fontSize: 16, fontWeight: 700 }}>{nome}</h2>
          <p style={{ margin: "1px 0 0", color: doc ? s.cor : VERMELHO, fontSize: 13, fontWeight: 600 }}>{doc ? s.texto : "Este documento não está no aplicativo"}</p>
          {extra}
        </div>
        {doc && <Folha doc={doc} url={urlDoc(doc.arquivo_path)} semInternet={semInternet} colorir={colorir} onAbrir={() => onAbrir(doc)} />}
      </section>
    );
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Tudo em um só lugar" data-ocupado style={{ position: "fixed", inset: 0, zIndex: 900, background: FUNDO, display: "flex", flexDirection: "column", fontFamily: FONTE }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "calc(10px + env(safe-area-inset-top)) 12px 10px", borderBottom: `1px solid ${BORDA}`, flexShrink: 0 }}>
        {arma && (armas.length > 1 || soltos.length > 0) && (
          <button onClick={() => escolher(null)} aria-label="Trocar de arma" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", color: OURO, cursor: "pointer", flexShrink: 0 }}><ChevronLeft size={26} /></button>
        )}
        <div style={{ flex: 1, minWidth: 0, paddingLeft: 4 }}>
          <p style={{ margin: 0, color: TEXTO, fontSize: 17, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{arma ? arma.nome : "Tudo em um só lugar"}</p>
          {arma?.serie && <p style={{ margin: 0, color: APAGADO, fontSize: 13 }}>Série {arma.serie}</p>}
        </div>
        <button onClick={() => window.history.back()} aria-label="Fechar" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 10, background: "none", border: `1px solid ${BORDA}`, color: OURO, cursor: "pointer", flexShrink: 0 }}><X size={22} /></button>
      </div>

      <div ref={corpo} style={{ flex: 1, overflowY: "auto", padding: "14px 12px calc(24px + env(safe-area-inset-bottom))" }}>
        <div style={{ maxWidth: 640, margin: "0 auto" }}>
          {!grupos ? <p style={{ color: APAGADO, fontSize: 14, textAlign: "center", marginTop: 48 }}>Separando os documentos de cada arma…</p>
          : arma ? (
            <>
              <p role="status" style={{ margin: "0 0 14px", padding: "11px 14px", borderRadius: 12, border: `1px solid ${resumo.cor}`, color: TEXTO, fontSize: 14, fontWeight: 600 }}>
                <span aria-hidden style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: resumo.cor, marginRight: 8 }} />{resumo.t}
              </p>
              {bloco("CR", cr)}
              {bloco("CRAF", craf)}
              {bloco("Guia de tráfego", guia, guias.length > 1 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                  <p style={{ margin: 0, color: APAGADO, fontSize: 12 }}>Esta arma tem {guias.length} guias. Toque na que você vai mostrar:</p>
                  {guias.map((g, i) => (
                    <button key={g.id ?? g.arquivo_path} aria-pressed={g === guia} onClick={() => setGuiaSel(i)}
                      style={{ minHeight: 44, padding: "8px 12px", borderRadius: 10, textAlign: "left", cursor: "pointer", fontFamily: FONTE, fontSize: 13, overflowWrap: "anywhere",
                        border: `1px solid ${g === guia ? OURO : BORDA}`, background: g === guia ? "rgba(212,167,48,0.14)" : "none", color: g === guia ? OURO : TEXTO, fontWeight: g === guia ? 700 : 400 }}>
                      {g.arquivo_nome.replace(/\.[^.]+$/, "")}
                      <span style={{ display: "block", color: APAGADO, fontSize: 12, fontWeight: 400 }}>{situacao(g).texto}</span>
                    </button>
                  ))}
                </div>
              ))}
            </>
          ) : (
            <>
              {armas.length > 0 && <p style={{ color: APAGADO, fontSize: 14, margin: "4px 0 12px" }}>Qual arma está com você?</p>}
              {armas.map(a => (
                <button key={a.chave} data-arma onClick={() => escolher(a.chave)} style={{ width: "100%", minHeight: 64, display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", marginBottom: 10, borderRadius: 14,
                  border: `1px solid ${BORDA}`, background: CARTAO, cursor: "pointer", textAlign: "left", fontFamily: FONTE }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", color: TEXTO, fontSize: 17, fontWeight: 700, overflowWrap: "anywhere" }}>{a.nome}</span>
                    {a.serie && <span style={{ display: "block", color: APAGADO, fontSize: 13 }}>Série {a.serie}</span>}
                  </span>
                  <ChevronRight size={22} color={OURO} aria-hidden />
                </button>
              ))}
              {!armas.length && bloco("CR", cr)}
              {soltos.length > 0 && <p style={{ color: APAGADO, fontSize: 13, margin: "18px 0 10px" }}>Não consegui saber de qual arma são estes:</p>}
              {soltos.map(d => (
                <button key={d.id ?? d.arquivo_path} data-solto onClick={() => onAbrir(d)} style={{ width: "100%", minHeight: 52, padding: "10px 16px", marginBottom: 8, borderRadius: 12, border: `1px solid ${BORDA}`, background: "none", cursor: "pointer", textAlign: "left", fontFamily: FONTE }}>
                  <span style={{ display: "block", color: TEXTO, fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>{d.tipo === "craf" ? "CRAF" : "Guia"}: {d.arquivo_nome}</span>
                  <span style={{ display: "block", color: situacao(d).cor, fontSize: 12 }}>{situacao(d).texto}</span>
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
