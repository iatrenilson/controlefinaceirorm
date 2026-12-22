// Cadastro aberto da Carteira CAC (2026-12-21, o usuário: link externo para quem não é cliente). A pessoa põe o nome
// completo e o WhatsApp (DDD + 9 + 8 números, obrigatório) e cai direto na carteira nova para pagar o Pix.
// A carteira é criada pela função do banco criar_carteira_publica (na conta da Passarinho, bloqueada até pagar).
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { usarIconeDaMarca } from "@/lib/marca";
import { GUIAS_DIREITO, GUIAS_INCLUSO } from "@/lib/guiasCarteira";

const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const WHATS_PASSARINHO = "5592993161828";
const DDDS = new Set([11,12,13,14,15,16,17,18,19,21,22,24,27,28,31,32,33,34,35,37,38,41,42,43,44,45,46,47,48,49,51,53,54,55,
  61,62,63,64,65,66,67,68,69,71,73,74,75,77,79,81,82,83,84,85,86,87,88,89,91,92,93,94,95,96,97,98,99]);
const LS_MINHAS = "carteira_cadastros_aparelho";

const C = { BG: "#0b0908", GOLD: "#d4a730", GOLD_DIM: "rgba(212,167,48,0.12)", BORDA: "rgba(212,167,48,0.22)", CARD: "#131110", FG: "#ede7d9", MUTED: "#807060", ERRO: "#ef4444", FONT: "'Space Grotesk', system-ui, sans-serif" };

const soNumeros = (v: string) => v.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "").slice(0, 11);
const mascara = (d: string) => d.length <= 2 ? (d ? `(${d}` : "") : d.length <= 7 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
function erroTelefone(d: string): string {
  if (!d) return "Digite o seu WhatsApp com DDD.";
  if (d.length < 11) return "Faltam números: é DDD + 9 + 8 números. Ex.: (92) 99316-1828";
  if (!DDDS.has(Number(d.slice(0, 2)))) return "Esse DDD não existe. Confira os 2 primeiros números.";
  if (d[2] !== "9") return "O número de celular começa com 9 depois do DDD. Ex.: (92) 99316-1828";
  return "";
}
function erroNome(n: string): string {
  const t = n.trim().replace(/\s+/g, " ");
  if (!t) return "Digite o seu nome completo.";
  if (/\d/.test(t)) return "O nome não pode ter números.";
  if (t.split(" ").length < 2 || t.length < 5) return "Digite o nome completo, com sobrenome.";
  return "";
}
const minhas = (): string[] => { try { return JSON.parse(localStorage.getItem(LS_MINHAS) || "[]"); } catch { return []; } };

export default function CarteiraCadastro() {
  const navegar = useNavigate();
  // link de um vendedor (/carteira-cac/<conta>, 2026-12-21): página com a logo e o nome dele; a carteira nasce na conta dele
  const { conta } = useParams();
  const contaOk = conta && /^[0-9a-f-]{36}$/i.test(conta) ? conta : "";
  const [marca, setMarca] = useState<{ nome: string; logo: string; whatsapp: string } | null>(contaOk ? null : { nome: "Passarinho Assessoria Bélica", logo: "/logo-passarinho.png", whatsapp: WHATS_PASSARINHO });
  useEffect(() => {
    if (!contaOk) return;
    fetch(`${SUPABASE_URL}/rest/v1/rpc/marca_da_conta`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` }, body: JSON.stringify({ p_conta: contaOk }) })
      .then(r => r.json()).then(j => {
        const w = String(j?.whatsapp || "").replace(/\D/g, "");
        setMarca({ nome: j?.nome || "Carteira CAC", logo: j?.logo_url || "", whatsapp: w ? (w.startsWith("55") ? w : "55" + w) : WHATS_PASSARINHO });
      })
      .catch(() => setMarca({ nome: "Carteira CAC", logo: "", whatsapp: WHATS_PASSARINHO }));
  }, [contaOk]);
  // aba do navegador: título e ícone da conta, não os do site
  useEffect(() => { document.title = "Carteira CAC"; }, []);
  useEffect(() => { if (contaOk && marca) usarIconeDaMarca({ ...marca, propria: true }); }, [contaOk, marca]);
  const [nome, setNome] = useState("");
  const [tel, setTel] = useState("");
  const [tocou, setTocou] = useState({ nome: false, tel: false });
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<"" | "existe" | "limite" | "geral">("");
  const jaFeitas = minhas();
  const eNome = erroNome(nome), eTel = erroTelefone(tel);

  const criar = async () => {
    setTocou({ nome: true, tel: true });
    if (eNome || eTel || enviando) return;
    if (jaFeitas.length >= 3) { setErro("limite"); return; }
    setEnviando(true); setErro("");
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/criar_carteira_publica`, {
        method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
        body: JSON.stringify({ p_nome: nome, p_telefone: tel, p_conta: contaOk || null }),
      });
      const j = await r.json().catch(() => null);
      if (j?.ok && j.codigo) {
        try { localStorage.setItem(LS_MINHAS, JSON.stringify([...jaFeitas, j.codigo])); } catch { /* sem armazenamento */ }
        navegar(`/carteira/${j.codigo}`);
        return;
      }
      setErro(j?.erro === "existe" ? "existe" : j?.erro === "limite" ? "limite" : "geral");
    } catch { setErro("geral"); }
    setEnviando(false);
  };

  const campo = (comErro: boolean) => ({ width: "100%", height: 48, borderRadius: 12, border: `1px solid ${comErro ? C.ERRO : C.BORDA}`, background: "rgba(255,255,255,0.03)",
    color: C.FG, fontSize: 16, padding: "0 14px", fontFamily: C.FONT, outline: "none" } as const);
  const zap = (texto: string) => `https://wa.me/${marca?.whatsapp || WHATS_PASSARINHO}?text=${encodeURIComponent(texto)}`;
  const nomeMarca = marca?.nome || "";

  return (
    <div style={{ minHeight: "100vh", fontFamily: C.FONT, background: `radial-gradient(ellipse at 10% 0%, rgba(212,167,48,0.08) 0%, transparent 50%), ${C.BG}`, padding: "0 0 40px" }}>
      <div style={{ background: "linear-gradient(180deg, rgba(212,167,48,0.10) 0%, transparent 100%)", borderBottom: `1px solid ${C.BORDA}`, padding: "24px 16px 18px", textAlign: "center", marginBottom: 18 }}>
        {marca?.logo ? <img src={marca.logo} alt={nomeMarca} style={{ height: 120, maxWidth: "80%", objectFit: "contain", display: "block", margin: "0 auto 8px", filter: "drop-shadow(0 4px 20px rgba(212,167,48,0.40))" }} />
          : <div style={{ height: marca ? 0 : 120 }} />}
        <p style={{ color: C.GOLD, fontSize: 10, margin: 0, letterSpacing: "0.20em", fontWeight: 700 }}>{nomeMarca.toUpperCase()}</p>
      </div>

      <div style={{ maxWidth: 440, margin: "0 auto", padding: "0 14px" }}>
        <div style={{ background: C.CARD, borderRadius: 16, padding: "20px 18px", border: `1px solid ${C.BORDA}`, marginBottom: 12 }}>
          <p style={{ color: C.GOLD, fontSize: 10, margin: "0 0 8px", textTransform: "uppercase", letterSpacing: "0.18em", fontWeight: 700 }}>✦ Carteira CAC</p>
          <h1 style={{ color: C.FG, fontSize: 22, fontWeight: 800, margin: "0 0 8px" }}>Seus documentos de CAC no celular</h1>
          <p style={{ color: C.MUTED, fontSize: 13, margin: 0, lineHeight: 1.7 }}>
            A <b style={{ color: C.FG }}>guia de tráfego vence a cada 6 meses</b>. Com a Carteira CAC você não perde nenhum prazo:<br />
            ✅ <b style={{ color: C.FG }}>{GUIAS_DIREITO}</b> (2 por ano), com {GUIAS_INCLUSO}<br />
            🔔 Aviso no celular antes de cada documento vencer<br />
            📄 CR, CRAF e guia de tráfego sempre com você, até sem internet<br />
            📤 Você mesmo adiciona seus documentos<br />
            💳 <b style={{ color: C.GOLD }}>R$ 29,99 por mês</b> (vence todo dia 7; o primeiro pagamento é só dos dias até o dia 7)
          </p>
        </div>

        <div style={{ background: C.CARD, borderRadius: 16, padding: "20px 18px", border: `1px solid ${C.BORDA}` }}>
          <h2 style={{ color: C.FG, fontSize: 17, fontWeight: 800, margin: "0 0 14px" }}>Crie sua carteira</h2>

          <label style={{ display: "block", color: C.FG, fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Nome completo *</label>
          <input value={nome} onChange={e => setNome(e.target.value)} onBlur={() => setTocou(t => ({ ...t, nome: true }))}
            placeholder="Ex.: João da Silva Souza" autoComplete="name" maxLength={120} style={campo(tocou.nome && !!eNome)} />
          {tocou.nome && eNome && <p style={{ color: C.ERRO, fontSize: 12, margin: "6px 0 0" }}>{eNome}</p>}

          <label style={{ display: "block", color: C.FG, fontSize: 13, fontWeight: 600, margin: "16px 0 6px" }}>WhatsApp com DDD *</label>
          <input value={mascara(tel)} onChange={e => setTel(soNumeros(e.target.value))} onBlur={() => setTocou(t => ({ ...t, tel: true }))}
            placeholder="(92) 99316-1828" inputMode="tel" autoComplete="tel-national" style={campo(tocou.tel && !!eTel)} />
          {tocou.tel && eTel
            ? <p style={{ color: C.ERRO, fontSize: 12, margin: "6px 0 0" }}>{eTel}</p>
            : <p style={{ color: C.MUTED, fontSize: 11, margin: "6px 0 0" }}>É por este número que você recebe os avisos e a cobrança. DDD + 9 + 8 números.</p>}

          {erro === "existe" && (
            <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 12, background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.4)", color: C.FG, fontSize: 13, lineHeight: 1.6 }}>
              Este número já tem uma Carteira CAC. Fale com {nomeMarca || "a assessoria"} no WhatsApp para receber o link da sua carteira.
              <a href={zap("Olá! Já tenho a Carteira CAC e preciso do link da minha carteira.")} style={{ display: "block", marginTop: 8, color: "#5fda8a", fontWeight: 700, textDecoration: "none" }}>📱 Falar no WhatsApp</a>
            </div>
          )}
          {erro === "limite" && <p style={{ color: C.ERRO, fontSize: 13, margin: "14px 0 0" }}>Muitos cadastros agora. Tente de novo mais tarde ou fale com {nomeMarca || "a assessoria"} no WhatsApp.</p>}
          {erro === "geral" && <p style={{ color: C.ERRO, fontSize: 13, margin: "14px 0 0" }}>Não consegui criar agora. Confira a internet e tente de novo.</p>}

          <button onClick={criar} disabled={enviando}
            style={{ width: "100%", height: 50, marginTop: 18, borderRadius: 12, border: "none", background: C.GOLD, color: "#1a1408", fontSize: 15, fontWeight: 800, cursor: enviando ? "wait" : "pointer", opacity: enviando ? 0.6 : 1, fontFamily: C.FONT }}>
            {enviando ? "Criando sua carteira…" : "Criar minha carteira"}
          </button>
          <p style={{ color: C.MUTED, fontSize: 11, textAlign: "center", margin: "10px 0 0" }}>Depois você paga por Pix e a carteira libera na hora.</p>
        </div>

        {jaFeitas.length > 0 && (
          <a href={`/carteira/${jaFeitas[jaFeitas.length - 1]}`} style={{ display: "block", marginTop: 12, textAlign: "center", color: C.GOLD, fontSize: 13, fontWeight: 600, textDecoration: "none" }}>
            Já criei a minha: abrir minha carteira ›
          </a>
        )}
        <a href={zap("Olá! Tenho uma dúvida sobre a Carteira CAC.")} style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14, padding: "14px 18px", background: "rgba(37,211,102,0.08)",
          borderRadius: 16, textDecoration: "none", border: "1px solid rgba(37,211,102,0.25)" }}>
          <span style={{ fontSize: 22 }}>📱</span>
          <span><span style={{ display: "block", fontWeight: 700, fontSize: 14, color: "#5fda8a" }}>Dúvidas? WhatsApp</span>
            <span style={{ display: "block", fontSize: 11, color: "#3a7a52" }}>{nomeMarca}</span></span>
        </a>
      </div>
    </div>
  );
}
