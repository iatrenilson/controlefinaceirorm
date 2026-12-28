import { quando } from "@/components/PainelCacEmDia";
import { cicloHabitualidade } from "@/lib/habitualidade";

// Habitualidade no CAC em Dia (2026-12-28). Baixinho, a pedido do usuário: diz a data do CR, quanto tempo falta
// e até quando treinar; a partir de 90 dias cobra o cliente (os avisos no celular começam no mesmo dia).
const AMARELO = "#f59e0b", VERMELHO = "#ef4444";
export function Habitualidade({ docs }: { docs: { tipo: string; data_expedicao?: string; data_validade?: string }[] }) {
  const c = cicloHabitualidade(docs);
  if (!c) return null;
  const perto = c.dias <= 90, cor = c.dias <= 30 ? VERMELHO : AMARELO;
  const falta = c.dias === 0 ? "último dia!" : c.dias === 1 ? "só até amanhã!" : perto ? `faltam ${c.dias} dias!` : `você tem ${quando(c.dias).replace("em ", "")}`;
  return (
    <div id="tipo-hab" data-painel="habitualidade" style={{ background: "#131110", borderRadius: 12, padding: "4px 12px 5px", marginBottom: 6, lineHeight: 1.25, overflowWrap: "anywhere",
      fontFamily: "'Space Grotesk', system-ui, sans-serif", border: `1px solid ${perto ? cor : "rgba(212,167,48,0.22)"}` }}>
      <p style={{ margin: 0, color: perto ? cor : "#d4a730", fontSize: 13, fontWeight: 700 }}>🎯 {perto ? "Habitualidade vencendo" : "Habitualidade"}: {falta}</p>
      <p style={{ margin: 0, color: perto ? "#ede7d9" : "#a89a84", fontSize: 11.5, fontWeight: perto ? 600 : 400 }}>Treine até {c.fim}{c.saiu ? ` · seu CR é de ${c.saiu}` : ""}</p>
    </div>
  );
}
