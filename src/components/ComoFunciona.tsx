import { useEffect, useState } from "react";
import { Bell, ChevronRight, FolderOpen } from "lucide-react";
import { GUIAS_DIREITO, GUIAS_INCLUSO } from "@/lib/guiasCarteira";

// Página de venda do CAC em Dia (2026-12-22): o celular mostra o serviço acontecendo, com as telas do próprio aplicativo
// e dados inventados. Passa sozinho pelos passos; tocar num passo para nele. Sem logo: serve também para os parceiros.
const OURO = "#d4a730", BORDA = "rgba(212,167,48,0.24)", TEXTO = "#ede7d9", APAGADO = "#a89a84", VERDE = "#22c55e", AMARELO = "#f59e0b";
const PASSOS = [
  { titulo: "A gente avisa antes de vencer", texto: "O aviso chega no seu celular. A guia de tráfego, por exemplo, vence a cada 6 meses." },
  { titulo: "Você toca, a gente renova", texto: `${GUIAS_DIREITO[0].toUpperCase()}${GUIAS_DIREITO.slice(1)}, com ${GUIAS_INCLUSO}.` },
  { titulo: "Você acompanha e fica em dia", texto: "O andamento aparece no aplicativo até ficar pronto." },
  { titulo: "Tudo em um só lugar", texto: "CR, CRAF e guia da arma juntos no celular, até sem internet." },
];

function Situacao({ cor, frase, apoio, barras }: { cor: string; frase: string; apoio: string; barras: string[] }) {
  return (
    <>
      <p style={{ margin: 0, color: TEXTO, fontSize: 18, fontWeight: 700 }}><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: cor, marginRight: 8 }} />{frase}</p>
      <p style={{ margin: "2px 0 0", color: APAGADO, fontSize: 12 }}>{apoio}</p>
      <div style={{ display: "flex", gap: 4, marginTop: 10 }}>{barras.map((b, i) => <span key={i} style={{ flex: 1, height: 5, borderRadius: 3, background: b }} />)}</div>
    </>
  );
}
function Andamento({ passo }: { passo: number }) {
  return (
    <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
      {["Pedido", "Fazendo", "Pronto"].map((n, i) => (
        <span key={n} style={{ flex: 1, color: i === passo ? OURO : APAGADO, fontSize: 11, fontWeight: i === passo ? 700 : 400 }}>
          <span style={{ display: "block", height: 5, borderRadius: 3, marginBottom: 4, background: i <= passo ? OURO : "rgba(255,255,255,0.12)" }} />{n}
        </span>
      ))}
    </div>
  );
}
const quadro = (cor = BORDA) => ({ background: "#131110", border: `1px solid ${cor}`, borderRadius: 14, padding: "14px 14px", marginTop: 10 } as const);

function Tela({ passo }: { passo: number }) {
  if (passo === 0) return (<>
    <div style={{ ...quadro(), background: "#1d1916", display: "flex", gap: 10, alignItems: "flex-start" }}>
      <Bell size={18} color={OURO} style={{ flexShrink: 0, marginTop: 1 }} />
      <p style={{ margin: 0, color: TEXTO, fontSize: 13, lineHeight: 1.4 }}><b>Sua guia vence em 18 dias</b><br /><span style={{ color: APAGADO }}>Pistola 9mm</span></p>
    </div>
    <div style={quadro(AMARELO)}>
      <Situacao cor={AMARELO} frase="1 vence em breve" apoio="2 de 3 no prazo" barras={[AMARELO, VERDE, VERDE]} />
      <p style={{ margin: "12px 0 0", color: TEXTO, fontSize: 13 }}>Guia de tráfego<span style={{ display: "block", color: AMARELO, fontSize: 12, fontWeight: 600 }}>vence em 18 dias</span></p>
    </div>
  </>);
  if (passo === 1) return (
    <div style={quadro(AMARELO)}>
      <Situacao cor={AMARELO} frase="1 vence em breve" apoio="2 de 3 no prazo" barras={[AMARELO, VERDE, VERDE]} />
      <p style={{ margin: "12px 0 0", color: TEXTO, fontSize: 13 }}>Guia de tráfego<span style={{ display: "block", color: AMARELO, fontSize: 12, fontWeight: 600 }}>vence em 18 dias</span></p>
      <p className="cf-toque" style={{ margin: "14px 0 0", padding: "12px 0", borderRadius: 11, background: OURO, color: "#1a1408", fontSize: 14, fontWeight: 700, textAlign: "center" }}>Renovar para mim</p>
    </div>
  );
  if (passo === 2) return (<>
    <div style={quadro()}>
      <p style={{ margin: 0, color: TEXTO, fontSize: 14, fontWeight: 700 }}>Estamos cuidando da sua renovação</p>
      <p style={{ margin: "2px 0 0", color: APAGADO, fontSize: 12 }}>Guia de tráfego, Pistola 9mm</p>
      <Andamento passo={1} />
    </div>
    <div style={quadro(VERDE)}><Situacao cor={VERDE} frase="Tudo em dia" apoio="Quando fica pronto, o quadro volta ao verde" barras={[VERDE, VERDE, VERDE]} /></div>
  </>);
  return (<>
    <div style={{ ...quadro(OURO), display: "flex", alignItems: "center", gap: 10 }}>
      <FolderOpen size={20} color={OURO} /><span style={{ flex: 1, color: TEXTO, fontSize: 14, fontWeight: 700 }}>Pistola 9mm</span><ChevronRight size={16} color={OURO} />
    </div>
    {["CR", "CRAF", "Guia de tráfego"].map(n => (
      <div key={n} style={{ ...quadro(), padding: "10px 14px", display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ width: 38, height: 27, borderRadius: 4, border: `3px double ${n === "CRAF" ? "#7fa6d6" : "#7dbb8b"}`, background: "#fbfaf6", flexShrink: 0 }} />
        <span style={{ color: TEXTO, fontSize: 13, fontWeight: 600 }}>{n}<span style={{ display: "block", color: VERDE, fontSize: 11, fontWeight: 600 }}>No prazo</span></span>
      </div>
    ))}
  </>);
}

export function ComoFunciona() {
  const [passo, setPasso] = useState(0);
  const [parado, setParado] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (parado) return;
    const t = setInterval(() => setPasso(p => (p + 1) % PASSOS.length), 3800);
    return () => clearInterval(t);
  }, [parado]);
  return (
    <section className="cf" aria-label="Como funciona">
      <style>{`
        .cf{display:grid;gap:20px;justify-items:center}
        .cf-cel{width:268px;height:372px;box-sizing:border-box;padding:16px 14px;border-radius:34px;border:7px solid #2a2520;background:#0b0908;overflow:hidden}
        .cf-tela{animation:cf-entra .35s ease-out}
        .cf-toque{animation:cf-aperta 1.9s ease-in-out .7s}
        @keyframes cf-entra{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        @keyframes cf-aperta{0%,35%,60%,100%{transform:none}45%{transform:scale(.95)}}
        .cf-passos{width:100%;margin:0;padding:0;list-style:none}
        @media(min-width:860px){.cf{grid-template-columns:300px 1fr;gap:48px;align-items:center}}
        @media(prefers-reduced-motion:reduce){.cf-tela,.cf-toque{animation:none}}
      `}</style>
      <div className="cf-cel" aria-hidden>
        <p style={{ margin: 0, color: APAGADO, fontSize: 11 }}>CAC em Dia</p>
        <p style={{ margin: 0, color: TEXTO, fontSize: 19, fontWeight: 700 }}>CARLOS</p>
        <div key={passo} className="cf-tela" data-tela={passo}><Tela passo={passo} /></div>
      </div>
      <ol className="cf-passos">
        {PASSOS.map((p, i) => (
          <li key={p.titulo}>
            <button onClick={() => { setPasso(i); setParado(true); }} aria-pressed={i === passo}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "11px 14px", border: "none", borderRadius: 12, cursor: "pointer", fontFamily: "inherit", background: i === passo ? "rgba(212,167,48,0.10)" : "transparent", transition: "background .25s" }}>
              <span style={{ display: "block", color: i === passo ? OURO : TEXTO, fontSize: 16, fontWeight: 700 }}>{p.titulo}</span>
              <span style={{ display: "block", color: APAGADO, fontSize: 14, lineHeight: 1.5, marginTop: 2 }}>{p.texto}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
