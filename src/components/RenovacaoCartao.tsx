import { useEffect, useRef, useState } from "react";

// CAC em Dia: cartão de crédito todo mês (2026-12-30, o usuário pediu). O cartão é digitado na página do Mercado Pago; aqui
// o cliente só informa o e-mail. Na volta (ou quando o aplicativo volta para a frente) a tela confere e libera sozinha.
const C = { GOLD: "#d4a730", BORDA: "rgba(212,167,48,0.22)", FG: "#ede7d9", MUTED: "#807060", FONT: "'Space Grotesk', system-ui, sans-serif" };
type Props = { idCarteira: string; url: string; chave: string };
const chamar = ({ idCarteira, url, chave }: Props, corpo: object) => fetch(`${url}/functions/v1/create-payment`, {
  method: "POST", headers: { "Content-Type": "application/json", apikey: chave }, body: JSON.stringify({ carteira: idCarteira, ...corpo }),
}).then(r => r.json());
const LS = (id: string) => `carteira_cartao_${id}`;
const abriuHaPouco = (id: string) => { try { return Date.now() - Number(localStorage.getItem(LS(id)) || 0) < 3600000; } catch { return false; } };
const esquecer = (id: string) => { try { localStorage.removeItem(LS(id)); } catch { /* sem espaço: tudo bem */ } };

const botaoLinha = { width: "100%", minHeight: 44, borderRadius: 12, border: `1px solid ${C.GOLD}`, background: "transparent", color: C.GOLD, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: C.FONT, padding: "6px 10px" } as const;
const texto = { margin: "8px 0 0", color: C.MUTED, fontSize: 11, textAlign: "center", lineHeight: 1.6, fontFamily: C.FONT } as const;

export function AssinarCartao({ aoPagar, pagaAte, ...p }: Props & { aoPagar: () => void; pagaAte?: string | null }) {
  const voltou = new URLSearchParams(window.location.search).has("preapproval_id");
  const [aberto, setAberto] = useState(false);
  const [email, setEmail] = useState("");
  const [estado, setEstado] = useState<"" | "abrindo" | "conferindo" | "analise" | "ok">(voltou || abriuHaPouco(p.idCarteira) ? "conferindo" : "");
  const [erro, setErro] = useState("");
  const feito = useRef(false);
  const jaPaga = !!pagaAte && Date.parse(pagaAte) - 2 * 86400000 > Date.now();

  // confere por 1 minuto; se o cliente desistiu na página do Mercado Pago, os botões voltam
  useEffect(() => {
    if (estado !== "conferindo" && estado !== "analise") return;
    let vezes = 0, vivo = true, t = 0;
    const olhar = async () => {
      try {
        const j = await chamar(p, { assinatura: true });
        if (!vivo) return;
        if (j?.ativa && !j.pago) { setEstado("analise"); vezes = 0; } // cartão aceito, cobrança ainda em análise
        else if (j?.ativa) {
          feito.current = true; esquecer(p.idCarteira); setEstado("ok");
          setTimeout(aoPagar, 1800); return;
        }
      } catch { /* sem internet: tenta de novo */ }
      if (!vivo) return;
      if (++vezes >= 12) { setEstado(""); return; }
      t = window.setTimeout(olhar, 5000);
    };
    void olhar();
    return () => { vivo = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);
  useEffect(() => {
    const voltar = () => { if (document.visibilityState === "visible" && !feito.current && abriuHaPouco(p.idCarteira)) setEstado("conferindo"); };
    document.addEventListener("visibilitychange", voltar);
    return () => document.removeEventListener("visibilitychange", voltar);
  }, [p.idCarteira]);

  const assinar = async () => {
    const e = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) { setErro("Digite um e-mail válido."); return; }
    setErro(""); setEstado("abrindo");
    try {
      const j = await chamar(p, { assinar: "cartao", email: e });
      if (j?.erro === "ja_tem") { setEstado("ok"); setTimeout(aoPagar, 1200); return; }
      if (!j?.link) throw new Error();
      try { localStorage.setItem(LS(p.idCarteira), String(Date.now())); } catch { /* sem espaço: tudo bem */ }
      window.location.href = j.link;
    } catch { setEstado(""); setErro("Não consegui abrir agora. Tente de novo."); }
  };

  if (estado === "ok") return <p style={{ ...texto, color: "#22c55e", fontSize: 14, fontWeight: 700 }}>✅ Cartão cadastrado! Renova sozinho todo mês.</p>;
  if (estado === "analise") return <p data-ocupado style={{ ...texto, color: C.FG, fontSize: 12 }}>✅ Cartão cadastrado. ⏳ Esperando o Mercado Pago confirmar a cobrança. Assim que confirmar, libera sozinho.</p>;
  if (estado === "conferindo") return (
    <div data-ocupado>
      <p style={{ ...texto, color: C.FG, fontSize: 12 }}>⏳ Conferindo o seu cartão…</p>
      <button type="button" onClick={() => { esquecer(p.idCarteira); setEstado(""); }} style={{ display: "block", margin: "4px auto 0", background: "none", border: "none", color: C.GOLD, fontSize: 12, cursor: "pointer", textDecoration: "underline", fontFamily: C.FONT }}>Não terminei, quero tentar de novo</button>
    </div>
  );
  if (!aberto) return (
    <button type="button" onClick={() => setAberto(true)} style={{ ...botaoLinha, marginTop: 8 }}>
      💳 Cartão de crédito todo mês
      <span style={{ display: "block", fontSize: 11, fontWeight: 500, color: C.MUTED }}>Renova sozinho. Cancele quando quiser.</span>
    </button>
  );
  return (
    <div data-ocupado style={{ marginTop: 10, borderRadius: 12, border: `1px solid ${C.BORDA}`, padding: 12, fontFamily: C.FONT }}>
      <label style={{ color: C.FG, fontSize: 12, fontWeight: 700 }}>Seu e-mail
        <input value={email} onChange={e => setEmail(e.target.value)} type="email" inputMode="email" autoComplete="email" placeholder="nome@email.com" autoFocus
          style={{ width: "100%", height: 42, marginTop: 4, borderRadius: 10, border: `1px solid ${C.BORDA}`, background: "rgba(255,255,255,0.03)", color: C.FG, fontSize: 16, padding: "0 12px", fontFamily: C.FONT }} />
      </label>
      <p style={{ ...texto, textAlign: "left", margin: "6px 0 10px" }}>Se você tem conta no Mercado Pago, use o mesmo e-mail dela.</p>
      <button type="button" onClick={assinar} disabled={estado === "abrindo"} style={{ ...botaoLinha, border: "none", background: C.GOLD, color: "#1a1408", fontWeight: 800, opacity: estado === "abrindo" ? 0.6 : 1 }}>
        {estado === "abrindo" ? "Abrindo…" : "Continuar no Mercado Pago"}
      </button>
      {erro && <p style={{ ...texto, color: "#ef4444", fontSize: 12 }}>{erro}</p>}
      <p style={texto}>R$ 29,99 a cada 30 dias no cartão{jaPaga ? `, a partir de ${new Date(Date.parse(pagaAte!) - 2 * 86400000).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}. Hoje não cobra nada.` : ". A primeira cobrança é agora."} Você cancela quando quiser em "Meus dados".</p>
    </div>
  );
}

// carteira já paga: o cliente volta do Mercado Pago com "Meus dados" fechado, então confere aqui, sem mostrar nada
export function ConferirVolta({ aoLigar, ...p }: Props & { aoLigar: () => void }) {
  useEffect(() => {
    const olhar = async () => {
      if (document.visibilityState !== "visible" || !(abriuHaPouco(p.idCarteira) || new URLSearchParams(window.location.search).has("preapproval_id"))) return;
      try { const j = await chamar(p, { assinatura: true }); if (j?.ativa) { esquecer(p.idCarteira); aoLigar(); } } catch { /* confere na próxima */ }
    };
    void olhar();
    document.addEventListener("visibilitychange", olhar);
    return () => document.removeEventListener("visibilitychange", olhar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.idCarteira]);
  return null;
}

// em "Meus dados": quem tem cartão cadastrado vê e cancela; quem está com a carteira paga pode cadastrar
export function RenovacaoAutomatica({ ligada, pagaAte, aoMudar, ...p }: Props & { ligada: boolean; pagaAte?: string | null; aoMudar: () => void }) {
  const [passo, setPasso] = useState<"" | "perguntar" | "cancelando" | "cancelada" | "erro">("");
  const cancelar = async () => {
    setPasso("cancelando");
    try { const j = await chamar(p, { cancelar_assinatura: true }); if (!j?.ok) throw new Error(); setPasso("cancelada"); esquecer(p.idCarteira); setTimeout(aoMudar, 2500); }
    catch { setPasso("erro"); }
  };
  const ate = pagaAte ? new Date(pagaAte).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" }) : "";
  return (
    <div style={{ borderTop: `1px solid ${C.BORDA}`, paddingTop: 10, fontFamily: C.FONT }}>
      <p style={{ margin: 0, color: C.FG, fontSize: 13, fontWeight: 700 }}>Renovação automática</p>
      {!ligada ? <AssinarCartao {...p} pagaAte={pagaAte} aoPagar={aoMudar} />
        : passo === "cancelada" ? <p style={{ ...texto, textAlign: "left", color: "#22c55e", fontSize: 12 }}>✅ Cancelada. Seu cartão não será mais cobrado.{ate && ` O CAC em Dia continua até ${ate}.`}</p>
        : <>
          <p style={{ ...texto, textAlign: "left", margin: "4px 0 8px" }}>💳 Ligada no seu cartão: R$ 29,99 a cada 30 dias.</p>
          {passo === "perguntar" || passo === "cancelando"
            ? <div style={{ display: "flex", gap: 8 }}>
                <button type="button" onClick={cancelar} disabled={passo === "cancelando"} style={{ ...botaoLinha, border: "1px solid #ef4444", color: "#ef4444", fontSize: 13 }}>{passo === "cancelando" ? "Cancelando…" : "Sim, cancelar"}</button>
                <button type="button" onClick={() => setPasso("")} disabled={passo === "cancelando"} style={{ ...botaoLinha, fontSize: 13 }}>Manter</button>
              </div>
            : <button type="button" onClick={() => setPasso("perguntar")} style={{ background: "none", border: "none", padding: 0, color: C.GOLD, fontSize: 12, cursor: "pointer", textDecoration: "underline", fontFamily: C.FONT }}>Cancelar a renovação automática</button>}
          {passo === "erro" && <p style={{ ...texto, textAlign: "left", color: "#ef4444", fontSize: 12 }}>Não consegui cancelar agora. Tente de novo.</p>}
        </>}
    </div>
  );
}
