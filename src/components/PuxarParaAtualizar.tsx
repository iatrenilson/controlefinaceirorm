import { useEffect, useRef, useState } from "react";

// Puxar a tela para baixo (no topo) atualiza: carteira do cliente e, desde 2026-12-23 (o usuário pediu), tela do processo
const LIMITE = 70;
export default function PuxarParaAtualizar({ atualizando, aoPuxar }: { atualizando: boolean; aoPuxar: () => void }) {
  const [puxado, setPuxado] = useState(0);
  const acao = useRef(aoPuxar);
  acao.current = aoPuxar;
  useEffect(() => {
    let inicio: number | null = null, dist = 0;
    const comecar = (e: TouchEvent) => { inicio = window.scrollY <= 0 ? e.touches[0].clientY : null; dist = 0; };
    const mover = (e: TouchEvent) => {
      if (inicio === null) return;
      dist = Math.max(0, e.touches[0].clientY - inicio);
      setPuxado(Math.min(dist, LIMITE * 1.4));
    };
    const soltar = () => {
      if (inicio !== null && dist >= LIMITE) acao.current();
      inicio = null; dist = 0; setPuxado(0);
    };
    window.addEventListener("touchstart", comecar, { passive: true });
    window.addEventListener("touchmove", mover, { passive: true });
    window.addEventListener("touchend", soltar);
    return () => { window.removeEventListener("touchstart", comecar); window.removeEventListener("touchmove", mover); window.removeEventListener("touchend", soltar); };
  }, []);
  if (!puxado && !atualizando) return null;
  return (
    <div style={{ position:"fixed", top: atualizando ? 14 : Math.min(puxado, 90) - 30, left:"50%", transform:"translateX(-50%)", zIndex:1100,
      padding:"6px 14px", borderRadius:999, background:"#131110", border:"1px solid rgba(212,167,48,0.22)", color:"#d4a730", fontSize:12, fontWeight:600,
      fontFamily:"'Space Grotesk', system-ui, sans-serif", boxShadow:"0 6px 18px rgba(0,0,0,0.5)", pointerEvents:"none", whiteSpace:"nowrap" }}>
      {atualizando ? "⟳ Atualizando…" : puxado >= LIMITE ? "↻ Solte para atualizar" : "↓ Puxe para atualizar"}
    </div>
  );
}
