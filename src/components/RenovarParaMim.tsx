import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";

// "Renovar para mim" (2026-12-22): o cliente escolhe o que renovar, o pedido chega para a assessoria (sininho e
// WhatsApp) e ele acompanha aqui. O andamento é marcado em CAC em Dia (components/PedidosRenovacao).
const OURO = "#d4a730", BORDA = "rgba(212,167,48,0.22)", TEXTO = "#ede7d9", APAGADO = "#a89a84", VERDE = "#22c55e", FONTE = "'Space Grotesk', system-ui, sans-serif";
export interface ItemRenovar { ids: string[]; nome: string; prazo: string; cor: string; }
interface Pedido { id: string; doc_ids: string[]; itens: string; status: "pedido" | "fazendo" | "pronto"; criado_em: string; }
const PASSOS = ["Pedido", "Fazendo", "Pronto"];
const PASSO: Record<string, number> = { pedido: 0, fazendo: 1, pronto: 2 };
const FRASE: Record<string, string> = { pedido: "Recebemos seu pedido e vamos falar com você", fazendo: "Estamos cuidando da sua renovação", pronto: "Renovação pronta" };
const botao = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 46, padding: "12px 10px", borderRadius: 12, border: "none", background: OURO, color: "#1a1408", fontSize: 14, fontWeight: 800, textAlign: "center", textDecoration: "none", cursor: "pointer", fontFamily: FONTE } as const;

export function RenovarParaMim({ itens, idCarteira, url, chave, linkWhats }: { itens: ItemRenovar[]; idCarteira: string; url: string; chave: string; linkWhats: string }) {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null); // null: não deu para consultar (sem internet), fica o WhatsApp
  const [aberto, setAberto] = useState(false);
  const [fora, setFora] = useState<string[]>([]); // desmarcados
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const rpc = useCallback(async (fn: string, corpo: object) => {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", apikey: chave, Authorization: `Bearer ${chave}` }, body: JSON.stringify(corpo) });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }, [url, chave]);
  const carregar = useCallback(() => rpc("renovacoes_da_carteira", { p_ref: idCarteira }).then(j => { if (Array.isArray(j)) setPedidos(j); }).catch(() => { /* sem internet */ }), [rpc, idCarteira]);
  useEffect(() => { carregar(); }, [carregar]);

  const jaPedidos = new Set((pedidos ?? []).filter(p => p.status !== "pronto").flatMap(p => p.doc_ids));
  const livres = itens.map(i => ({ ...i, ids: i.ids.filter(id => !jaPedidos.has(id)) })).filter(i => i.ids.length);
  const escolhidos = livres.filter(i => !fora.includes(i.ids[0]));
  const pedir = async () => {
    if (enviando || !escolhidos.length) return;
    setEnviando(true); setErro("");
    try {
      const j = await rpc("pedir_renovacao", { p_ref: idCarteira, p_docs: escolhidos.flatMap(i => i.ids) });
      if (!j?.ok) throw new Error(j?.erro || "erro");
      await carregar(); setAberto(false); setFora([]);
    } catch { setErro("Não consegui enviar agora. Tente de novo ou peça pelo WhatsApp."); await carregar(); }
    finally { setEnviando(false); }
  };

  return (
    <>
      {(pedidos ?? []).map(p => {
        const passo = PASSO[p.status] ?? 0;
        return (
          <div key={p.id} data-pedido={p.status} style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${BORDA}` }}>
            <p style={{ margin: 0, color: TEXTO, fontSize: 13, fontWeight: 700 }}>{p.status === "pronto" ? "✅ " : "🔄 "}{FRASE[p.status]}</p>
            <p style={{ margin: "2px 0 8px", color: APAGADO, fontSize: 12, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{p.itens}</p>
            <div style={{ display: "flex", gap: 6 }}>
              {PASSOS.map((n, i) => (
                <div key={n} aria-current={i === passo ? "step" : undefined} style={{ flex: 1 }}>
                  <span aria-hidden style={{ display: "block", height: 5, borderRadius: 3, background: i <= passo ? (passo === 2 ? VERDE : OURO) : "rgba(255,255,255,0.12)" }} />
                  <span style={{ display: "block", marginTop: 4, fontSize: 11, color: i === passo ? (passo === 2 ? VERDE : OURO) : APAGADO, fontWeight: i === passo ? 700 : 400 }}>{n}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {livres.length > 0 && (pedidos === null
        ? <a href={linkWhats} target="_blank" rel="noopener noreferrer" style={{ ...botao, marginTop: 14 }}>Pedir renovação no WhatsApp</a>
        : <button onClick={() => { setErro(""); setAberto(true); }} style={{ ...botao, marginTop: 14 }}>{jaPedidos.size ? "Renovar outro documento" : "Renovar para mim"}</button>)}
      {aberto && (
        <div data-ocupado role="dialog" aria-modal="true" aria-label="Renovar para mim" onClick={e => { if (e.target === e.currentTarget && !enviando) setAberto(false); }}
          style={{ position: "fixed", inset: 0, zIndex: 900, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div style={{ width: "100%", maxWidth: 480, boxSizing: "border-box", maxHeight: "88vh", overflowY: "auto", background: "#171412", border: `1px solid ${BORDA}`, borderRadius: "18px 18px 0 0", padding: "14px 18px calc(18px + env(safe-area-inset-bottom))", fontFamily: FONTE }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h2 style={{ flex: 1, margin: 0, color: TEXTO, fontSize: 18, fontWeight: 800 }}>O que você quer renovar?</h2>
              <button onClick={() => setAberto(false)} aria-label="Fechar" disabled={enviando} style={{ width: 44, height: 44, marginRight: -10, display: "flex", alignItems: "center", justifyContent: "center", border: "none", background: "none", color: APAGADO, cursor: "pointer" }}><X size={22} /></button>
            </div>
            {livres.map(i => {
              const marcado = !fora.includes(i.ids[0]);
              return (
                <label key={i.ids[0]} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "8px 12px", marginTop: 8, borderRadius: 12, border: `1px solid ${marcado ? OURO : BORDA}`, background: marcado ? "rgba(212,167,48,0.10)" : "none", cursor: "pointer" }}>
                  <input type="checkbox" checked={marcado} disabled={enviando} onChange={() => setFora(f => marcado ? [...f, i.ids[0]] : f.filter(x => x !== i.ids[0]))} style={{ width: 20, height: 20, accentColor: OURO, flexShrink: 0 }} />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", color: TEXTO, fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" }}>{i.nome}</span>
                    <span style={{ display: "block", color: i.cor, fontSize: 12, fontWeight: 600 }}>{i.prazo}</span>
                  </span>
                </label>
              );
            })}
            <p style={{ margin: "12px 0", color: APAGADO, fontSize: 12, lineHeight: 1.5 }}>Nada é cobrado agora. A assessoria recebe o pedido e combina tudo com você antes de começar.</p>
            {erro && <p role="alert" style={{ margin: "0 0 10px", color: "#ef4444", fontSize: 13 }}>{erro} <a href={linkWhats} target="_blank" rel="noopener noreferrer" style={{ color: OURO }}>Abrir o WhatsApp</a></p>}
            <button onClick={pedir} disabled={enviando || !escolhidos.length} style={{ ...botao, opacity: enviando || !escolhidos.length ? 0.55 : 1 }}>{enviando ? "Enviando…" : "Pedir renovação"}</button>
          </div>
        </div>
      )}
    </>
  );
}
