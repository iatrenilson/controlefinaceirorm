// Cadastro aberto da Carteira CAC (2026-12-21, o usuário: link externo para quem não é cliente). A pessoa põe o nome
// completo e o WhatsApp (DDD + 9 + 8 números, obrigatório) e cai direto na carteira nova para pagar o Pix.
// A carteira é criada pela função do banco criar_carteira_publica (na conta da Passarinho, bloqueada até pagar).
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { usarIconeDaMarca } from "@/lib/marca";
import { contaDoLink, nomeNoLink } from "@/lib/vendedores";
import { ComoFunciona } from "@/components/ComoFunciona";

const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const WHATS_PASSARINHO = "5592993161828";
const DDDS = new Set([11,12,13,14,15,16,17,18,19,21,22,24,27,28,31,32,33,34,35,37,38,41,42,43,44,45,46,47,48,49,51,53,54,55,
  61,62,63,64,65,66,67,68,69,71,73,74,75,77,79,81,82,83,84,85,86,87,88,89,91,92,93,94,95,96,97,98,99]);
const LS_MINHAS = "carteira_cadastros_aparelho";

const C = { BG: "#0b0908", GOLD: "#d4a730", GOLD_DIM: "rgba(212,167,48,0.12)", BORDA: "rgba(212,167,48,0.22)", CARD: "#131110", FG: "#ede7d9", MUTED: "#a89a84", ERRO: "#ef4444", FONT: "'Space Grotesk', system-ui, sans-serif" };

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
const soCpf = (v: string) => v.replace(/\D/g, "").slice(0, 11);
const mascaraCpf = (d: string) => d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
function erroCpf(d: string): string {
  if (!d) return "Digite o seu CPF.";
  if (d.length < 11) return "Faltam números: o CPF tem 11.";
  const dig = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); return ((s * 10) % 11) % 10; };
  if (/^(\d)\1+$/.test(d) || dig(9) !== Number(d[9]) || dig(10) !== Number(d[10])) return "Esse CPF não existe. Confira os números.";
  return "";
}
const minhas = (): string[] => { try { return JSON.parse(localStorage.getItem(LS_MINHAS) || "[]"); } catch { return []; } };

export default function CarteiraCadastro() {
  const navegar = useNavigate();
  // link de um vendedor (/carteira-cac/<nome>, ou o código da conta nos antigos): página com a logo e o nome dele; a carteira nasce na conta dele
  const { conta } = useParams();
  const contaOk = contaDoLink(conta);
  const linkErrado = !!conta && !contaOk; // nunca cai na página da Passarinho: o cliente é de um parceiro
  // link antigo, com o código: a barra de endereço passa a mostrar o nome curto
  useEffect(() => {
    if (contaOk && conta !== nomeNoLink(contaOk)) navegar(`/carteira-cac/${nomeNoLink(contaOk)}`, { replace: true });
  }, [conta, contaOk]); // eslint-disable-line react-hooks/exhaustive-deps
  const [marca, setMarca] = useState<{ nome: string; logo: string; whatsapp: string } | null>(contaOk ? null : { nome: "Passarinho Assessoria Bélica", logo: "/logo-passarinho.png", whatsapp: WHATS_PASSARINHO });
  useEffect(() => {
    if (!contaOk) return;
    fetch(`${SUPABASE_URL}/rest/v1/rpc/marca_da_conta`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` }, body: JSON.stringify({ p_conta: contaOk }) })
      .then(r => r.json()).then(j => {
        const w = String(j?.whatsapp || "").replace(/\D/g, "");
        setMarca({ nome: j?.nome || "CAC em Dia", logo: j?.logo_url || "", whatsapp: w ? (w.length > 11 && w.startsWith("55") ? w : "55" + w) : "" });
      })
      .catch(() => setMarca({ nome: "CAC em Dia", logo: "", whatsapp: "" }));
  }, [contaOk]);
  // aba do navegador: título e ícone da conta, não os do site
  useEffect(() => { document.title = "CAC em Dia"; }, []);
  useEffect(() => { if (contaOk && marca) usarIconeDaMarca({ ...marca, propria: true }); }, [contaOk, marca]);
  const [nome, setNome] = useState("");
  const [tel, setTel] = useState("");
  const [cpf, setCpf] = useState("");
  const [tocou, setTocou] = useState({ nome: false, tel: false, cpf: false });
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<"" | "existe" | "enviado" | "limite" | "geral">("");
  const jaFeitas = minhas();
  const formulario = useRef<HTMLDivElement>(null);
  const eNome = erroNome(nome), eTel = erroTelefone(tel), eCpf = erroCpf(cpf);

  const criar = async () => {
    setTocou({ nome: true, tel: true, cpf: true });
    if (eNome || eTel || eCpf || enviando) return;
    if (jaFeitas.length >= 3) { setErro("limite"); return; }
    setEnviando(true); setErro("");
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/criar_carteira_publica`, {
        method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON, Authorization: `Bearer ${SUPABASE_ANON}` },
        body: JSON.stringify({ p_nome: nome, p_telefone: tel, p_conta: contaOk || null, p_cpf: cpf }),
      });
      const j = await r.json().catch(() => null);
      if (j?.ok && j.codigo) {
        try { localStorage.setItem(LS_MINHAS, JSON.stringify([...jaFeitas, j.codigo])); } catch { /* sem armazenamento */ }
        navegar(`/carteira/${j.codigo}`);
        return;
      }
      setErro(["existe", "enviado", "limite"].includes(j?.erro) ? j.erro : "geral");
    } catch { setErro("geral"); }
    setEnviando(false);
  };

  const campo = (comErro: boolean) => ({ width: "100%", height: 48, borderRadius: 12, border: `1px solid ${comErro ? C.ERRO : C.BORDA}`, background: "rgba(255,255,255,0.03)",
    color: C.FG, fontSize: 16, padding: "0 14px", fontFamily: C.FONT, outline: "none" } as const);
  const zap = (texto: string) => `https://wa.me/${marca?.whatsapp}?text=${encodeURIComponent(texto)}`;
  const nomeMarca = marca?.nome || "";
  const PERGUNTAS = [
    { p: "Preciso já ser cliente?", r: "Não. Qualquer CAC pode criar o seu, mesmo que os documentos tenham sido feitos em outro lugar." },
    { p: "Como eu pago?", r: "Por Pix, dentro do próprio aplicativo. São R$ 29,99 por mês. Libera na hora e vale 30 dias a partir do pagamento." },
    { p: "O que está incluído?", r: "1 renovação de guia de tráfego a cada 6 meses de uso, com taxa e serviço. Outros serviços, como renovação de CR e CRAF, são combinados com você antes." },
    { p: "Preciso baixar na loja?", r: "Não. Abre por um link e você coloca na tela do celular em poucos toques, no Android e no iPhone." },
  ];

  if (linkErrado) return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: C.BG, fontFamily: C.FONT, textAlign: "center" }}>
      <div style={{ maxWidth: 360 }}>
        <h1 style={{ color: C.FG, fontSize: 22, fontWeight: 700, margin: "0 0 8px" }}>Link não encontrado</h1>
        <p style={{ color: C.MUTED, fontSize: 15, lineHeight: 1.55, margin: 0 }}>Confira se o endereço está completo ou peça o link de novo para quem enviou.</p>
      </div>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", fontFamily: C.FONT, background: `radial-gradient(ellipse at 10% 0%, rgba(212,167,48,0.08) 0%, transparent 50%), ${C.BG}`, padding: "0 0 40px" }}>
      <style>{`
        .venda{max-width:980px;margin:0 auto;padding:22px 16px 0}
        .venda-topo{text-align:center;max-width:620px;margin:0 auto}
        .venda h1{font-size:clamp(30px,7.4vw,46px);line-height:1.1;letter-spacing:-0.02em;font-weight:700;margin:14px 0 10px;text-wrap:balance}
        .venda-baixo{display:grid;gap:28px;margin-top:36px}
        .venda-perg summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;gap:12px;padding:14px 0;font-size:15px;font-weight:600}
        .venda-perg summary::-webkit-details-marker{display:none}
        .venda-perg summary::after{content:"+";color:#d4a730;font-size:20px;line-height:1}
        .venda-perg details[open] summary::after{content:"–"}
        .venda button:focus-visible,.venda a:focus-visible,.venda summary:focus-visible,.venda input:focus-visible{outline:2px solid #d4a730;outline-offset:2px}
        @media(min-width:860px){.venda{padding-top:36px}.venda-baixo{grid-template-columns:1fr 1fr;gap:56px;margin-top:56px;align-items:start}}
      `}</style>
      <div className="venda">
        <header className="venda-topo">
          {marca?.logo ? <img src={marca.logo} alt={nomeMarca} style={{ height: 92, maxWidth: "70%", objectFit: "contain", display: "block", margin: "0 auto" }} />
            : <div style={{ height: marca ? 0 : 92 }} />}
          <h1 style={{ color: C.FG }}>Seu CAC em dia, sem você correr atrás</h1>
          <p style={{ color: C.MUTED, fontSize: 16, lineHeight: 1.55, margin: "0 auto", maxWidth: 460 }}>A gente avisa antes de cada documento vencer e renova a sua guia de tráfego. <b style={{ color: C.FG, whiteSpace: "nowrap" }}>R$ 29,99 por mês.</b></p>
          <button onClick={() => { formulario.current?.scrollIntoView({ behavior: "smooth", block: "start" }); setTimeout(() => formulario.current?.querySelector("input")?.focus({ preventScroll: true }), 600); }}
            style={{ minHeight: 50, margin: "18px 0 30px", padding: "0 30px", borderRadius: 12, border: "none", background: C.GOLD, color: "#1a1408", fontSize: 16, fontWeight: 700, cursor: "pointer", fontFamily: C.FONT }}>Quero o meu</button>
        </header>

        <ComoFunciona />

        <div className="venda-baixo">
        <div ref={formulario} style={{ scrollMarginTop: 16 }}>
        <div style={{ background: C.CARD, borderRadius: 16, padding: "20px 18px", border: `1px solid ${C.BORDA}` }}>
          <h2 style={{ color: C.FG, fontSize: 17, fontWeight: 800, margin: "0 0 4px" }}>Crie o seu agora</h2>
          <p style={{ color: C.MUTED, fontSize: 13, lineHeight: 1.5, margin: "0 0 16px" }}>R$ 29,99 por mês. Cada pagamento vale 30 dias.</p>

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

          <label style={{ display: "block", color: C.FG, fontSize: 13, fontWeight: 600, margin: "16px 0 6px" }}>CPF *</label>
          <input value={mascaraCpf(cpf)} onChange={e => setCpf(soCpf(e.target.value))} onBlur={() => setTocou(t => ({ ...t, cpf: true }))}
            placeholder="000.000.000-00" inputMode="numeric" autoComplete="off" style={campo(tocou.cpf && !!eCpf)} />
          {tocou.cpf && eCpf
            ? <p style={{ color: C.ERRO, fontSize: 12, margin: "6px 0 0" }}>{eCpf}</p>
            : <p style={{ color: C.MUTED, fontSize: 11, margin: "6px 0 0" }}>Serve para juntar com o seu processo, se ele for feito com a gente.</p>}

          {erro === "enviado" && (
            <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 12, background: "rgba(95,218,138,0.10)", border: "1px solid rgba(95,218,138,0.4)", color: C.FG, fontSize: 13, lineHeight: 1.6 }}>
              Você já tem o CAC em Dia. O seu link vai chegar no seu WhatsApp, é só tocar nele para entrar.
              {marca?.whatsapp && <a href={zap("Olá! Já tenho o CAC em Dia e preciso do meu link.")} style={{ display: "block", marginTop: 8, color: "#5fda8a", fontWeight: 700, textDecoration: "none" }}>Não chegou? Falar no WhatsApp</a>}
            </div>
          )}
          {erro === "existe" && (
            <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 12, background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.4)", color: C.FG, fontSize: 13, lineHeight: 1.6 }}>
              Este número já tem o CAC em Dia. Fale com {nomeMarca || "a assessoria"} no WhatsApp para receber o seu link.
              {marca?.whatsapp && <a href={zap("Olá! Já tenho o CAC em Dia e preciso do meu link.")} style={{ display: "block", marginTop: 8, color: "#5fda8a", fontWeight: 700, textDecoration: "none" }}>📱 Falar no WhatsApp</a>}
            </div>
          )}
          {erro === "limite" && <p style={{ color: C.ERRO, fontSize: 13, margin: "14px 0 0" }}>Muitos cadastros agora. Tente de novo mais tarde ou fale com {nomeMarca || "a assessoria"} no WhatsApp.</p>}
          {erro === "geral" && <p style={{ color: C.ERRO, fontSize: 13, margin: "14px 0 0" }}>Não consegui criar agora. Confira a internet e tente de novo.</p>}

          <button onClick={criar} disabled={enviando}
            style={{ width: "100%", height: 50, marginTop: 18, borderRadius: 12, border: "none", background: C.GOLD, color: "#1a1408", fontSize: 15, fontWeight: 800, cursor: enviando ? "wait" : "pointer", opacity: enviando ? 0.6 : 1, fontFamily: C.FONT }}>
            {enviando ? "Criando…" : "Criar meu CAC em Dia"}
          </button>
          <p style={{ color: C.MUTED, fontSize: 11, textAlign: "center", margin: "10px 0 0" }}>O próximo passo é o Pix. Libera na hora.</p>
        </div>

        {jaFeitas.length > 0 && (
          <a href={`/carteira/${jaFeitas[jaFeitas.length - 1]}`} style={{ display: "block", marginTop: 12, textAlign: "center", color: C.GOLD, fontSize: 13, fontWeight: 600, textDecoration: "none" }}>
            Já tenho o meu: abrir ›
          </a>
        )}
        </div>

        <section className="venda-perg" aria-label="Perguntas">
          <h2 style={{ color: C.FG, fontSize: 20, fontWeight: 700, margin: "0 0 6px" }}>Perguntas</h2>
          {PERGUNTAS.map(q => (
            <details key={q.p} style={{ borderBottom: `1px solid ${C.BORDA}`, color: C.FG }}>
              <summary>{q.p}</summary>
              <p style={{ color: C.MUTED, fontSize: 14, lineHeight: 1.6, margin: "0 0 14px" }}>{q.r}</p>
            </details>
          ))}
          {marca?.whatsapp && <a href={zap("Olá! Tenho uma dúvida sobre o CAC em Dia.")} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, marginTop: 10, color: "#5fda8a", fontSize: 14, fontWeight: 600, textDecoration: "none" }}>
            Outra dúvida? Chame no WhatsApp ›
          </a>}
        </section>
        </div>
      </div>
    </div>
  );
}
