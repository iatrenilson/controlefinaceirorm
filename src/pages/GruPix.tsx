// GRU por Pix (2026-12-20, o usuário pediu, como o usecac.com.br/gru): arrasta o PDF da GRU, confere os dados e a
// Passarinho abre o formulário oficial do PagTesouro (Tesouro Nacional) já preenchido. Lá o usuário clica em
// "Iniciar Pagamento" e escolhe Pix: compensa na hora (o boleto leva 3 a 4 dias). Nada é pago pelo sistema.
import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Copy, ExternalLink, FileUp, Loader2, QrCode, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { ListaGrus, dataHora } from "@/components/ListaGrus";
import { atualizarSituacao, cobrancaDoPix, guardarGru, procurarGru, type GruGuardada } from "@/lib/gruGuardadas";
import { lerGru, servicoDaGru, type DadosGru } from "@/lib/lerGru";

const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const cpfBonito = (c: string) => c.length === 11 ? c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
  : c.length === 14 ? c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : c;

const copiar = (v: string) => { navigator.clipboard.writeText(v).then(() => toast.success("Copiado.")).catch(() => {}); };

// fora do componente: definido dentro, o campo perdia o foco a cada letra
function Campo({ rotulo, valor, onChange, largo, mono, copiavel }: { rotulo: string; valor: string; onChange: (v: string) => void; largo?: boolean; mono?: boolean; copiavel?: boolean }) {
  return (
    <label className={`space-y-1 ${largo ? "sm:col-span-2" : ""}`}>
      <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{rotulo}</span>
      <div className="flex gap-1">
        <input value={valor} onChange={e => onChange(e.target.value)}
          className={`h-10 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary ${mono ? "font-mono" : ""}`} />
        {copiavel && <button type="button" title="Copiar" onClick={() => copiar(valor)} className="rounded-lg border px-2 text-muted-foreground hover:text-foreground"><Copy className="h-4 w-4" /></button>}
      </div>
    </label>
  );
}
// valor em reais: o texto fica como a pessoa digita e só vira número ao sair do campo
function Valor({ rotulo, n, mudar, copiavel }: { rotulo: string; n: number; mudar: (n: number) => void; copiavel?: boolean }) {
  const [txt, setTxt] = useState<string | null>(null);
  const mostrado = txt ?? n.toFixed(2).replace(".", ",");
  return (
    <label className="space-y-1" onBlur={() => { if (txt != null) { mudar(Number(txt.replace(/[^\d,]/g, "").replace(",", ".")) || 0); setTxt(null); } }}>
      <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{rotulo}</span>
      <div className="flex gap-1">
        <input value={mostrado} inputMode="decimal" onChange={e => setTxt(e.target.value)}
          className="h-10 w-full rounded-lg border bg-background px-3 font-mono text-sm outline-none focus:ring-2 focus:ring-primary" />
        {copiavel && <button type="button" title="Copiar" onClick={() => copiar(mostrado)} className="rounded-lg border px-2 text-muted-foreground hover:text-foreground"><Copy className="h-4 w-4" /></button>}
      </div>
    </label>
  );
}

// Falha de conexão chega em inglês técnico: o usuário pediu em português claro (2026-12-23)
const erroClaro = (m: string) =>
  /^Sem resposta do Tesouro/i.test(m) ? "O site do Tesouro não está respondendo no momento. Nada foi cobrado. Tente de novo daqui a pouco."
  : /failed to fetch|networkerror|load failed/i.test(m) ? "Sem conexão com a internet. Confira e tente de novo."
  : m;

export default function GruPix({ aberta = false }: { aberta?: boolean }) {
  const [etapa, setEtapa] = useState<1 | 2 | 3>(1);
  const [lendo, setLendo] = useState(false);
  const [gru, setGru] = useState<DadosGru | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  // Pix gerado pela Passarinho direto no PagTesouro (2026-12-20): copia e cola, QR Code e validade
  const [pix, setPix] = useState<{ conteudo: string; imagem: string; validade: string } | null>(null);
  const [gerando, setGerando] = useState(false);
  const [erroPix, setErroPix] = useState("");
  const [editando, setEditando] = useState(false);
  // Dentro do sistema (não na página aberta /gru), o site guarda cada Pix e avisa se a GRU já foi paga (2026-12-23)
  const [anterior, setAnterior] = useState<GruGuardada | null>(null);
  const [conferida, setConferida] = useState<"" | "conferindo" | "ok" | "erro">("");
  const [versao, setVersao] = useState(0);
  const conferir = async (d: Pick<DadosGru, "cpf" | "referencia">): Promise<GruGuardada | null | "erro"> => {
    if (aberta || !d.cpf || !d.referencia) return null;
    setConferida("conferindo");
    try { const g = await procurarGru(d.cpf, d.referencia); setAnterior(g); setConferida("ok"); return g; }
    catch { setAnterior(null); setConferida("erro"); return "erro"; }
  };
  const abrirAnterior = (g: GruGuardada) => {
    setAnterior(g); setPix({ conteudo: g.conteudo || "", imagem: g.imagem || "", validade: g.validade || "" }); setEtapa(3);
  };
  // Pix na tela: pergunta ao Tesouro a cada 15 s (por 10 minutos) e mostra na hora quando o pagamento entrar
  const vigiar = etapa === 3 && pix && anterior?.situacao === "aguardando" ? anterior.id : null;
  useEffect(() => {
    if (!vigiar || !anterior) return;
    let vivo = true, vezes = 0;
    const t = setInterval(async () => {
      if (++vezes > 40) { clearInterval(t); return; }
      try {
        const [g] = await atualizarSituacao([anterior]);
        if (vivo && g.situacao !== "aguardando") { setAnterior(g); setVersao(v => v + 1); }
      } catch { /* sem internet: tenta na próxima */ }
    }, 15000);
    return () => { vivo = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vigiar]);
  const temPassarinho = typeof document !== "undefined" && !!document.documentElement.dataset.passarinho;

  const receber = async (arqs: File[]) => {
    const f = arqs[0];
    if (!f) return;
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { toast.error("Envie o PDF da GRU (não foto nem print)."); return; }
    if (f.size > 2 * 1024 * 1024) { toast.error("O arquivo é grande demais. O PDF da GRU tem menos de 1 MB."); return; }
    setLendo(true);
    try {
      const d = await lerGru(f);
      if (!d.cpf && !d.principal && !d.codigo) { toast.error("Não consegui ler essa GRU. Envie o PDF original gerado no site do Tesouro."); return; }
      setGru(d); setEtapa(2);
      void conferir(d);
    } catch {
      toast.error("Não consegui abrir esse arquivo. Envie o PDF original da GRU.");
    } finally { setLendo(false); }
  };

  const mudar = (m: Partial<DadosGru>) => {
    setGru(g => (g ? { ...g, ...m } : g));
    if ("cpf" in m || "referencia" in m) { setAnterior(null); setConferida(""); } // outra GRU: confere de novo ao gerar
  };
  const servico = gru ? servicoDaGru(gru) : null;
  const total = gru ? gru.principal - gru.desconto - gru.deducoes + gru.mora + gru.juros + gru.acrescimos : 0;
  const vencida = (() => {
    const m = gru?.vencimento.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? new Date(+m[3], +m[2] - 1, +m[1], 23, 59) < new Date() : false;
  })();
  const bloqueio = !gru ? "" : !servico ? "Esta GRU ainda não é atendida aqui. Por enquanto: Taxa de Fiscalização de Produtos Controlados do Exército (código 11300-0, UG 167086)."
    : gru.deducoes || gru.acrescimos ? "Esta GRU tem \"outras deduções ou acréscimos\", que o PagTesouro não aceita neste serviço."
    : !gru.cpf || !gru.nome.trim() || !gru.referencia || !gru.principal ? "Preencha CPF/CNPJ, nome, número de referência e valor." : "";

  const pagar = () => {
    if (!gru || !servico || bloqueio) return;
    const dados = { servico: servico.servico, cpf: gru.cpf, nome: gru.nome.trim(), referencia: gru.referencia,
      competencia: gru.competencia, vencimento: gru.vencimento, principal: gru.principal, desconto: gru.desconto, mora: gru.mora, juros: gru.juros };
    const url = `https://pagtesouro.tesouro.gov.br/portal-gru/#/pagamento-gru/formulario?servico=${servico.servico}`;
    if (!temPassarinho) { window.open(url, "_blank", "noopener"); setEtapa(3); return; }
    setAbrindo(true);
    const fim = (e: MessageEvent) => {
      if (e.source !== window || e.data?.passarinho !== "gruPixResp") return;
      window.removeEventListener("message", fim); clearTimeout(t); setAbrindo(false);
      if (e.data.ok) setEtapa(3);
      else { toast.error(e.data.erro || "A Passarinho não abriu o PagTesouro."); window.open(url, "_blank", "noopener"); setEtapa(3); }
    };
    const t = setTimeout(() => { window.removeEventListener("message", fim); setAbrindo(false); window.open(url, "_blank", "noopener"); setEtapa(3); }, 6000);
    window.addEventListener("message", fim);
    window.postMessage({ passarinho: "gruPix", dados }, window.location.origin);
  };

  const dadosParaTesouro = () => gru && servico ? { servico: servico.servico, cpf: gru.cpf, nome: gru.nome.trim(), referencia: gru.referencia,
    competencia: gru.competencia, vencimento: gru.vencimento, principal: gru.principal, desconto: gru.desconto, mora: gru.mora, juros: gru.juros } : null;
  // igual ao UseCAC: a função gru-pix (servidor do sistema) pede o Pix ao PagTesouro e devolve o QR Code e o copia e cola.
  // Não abre aba nenhuma e não precisa da Passarinho (2026-12-20, o usuário autorizou criar a função).
  const gerarPix = async (mesmoAssim = false) => {
    const dados = dadosParaTesouro();
    if (!dados || bloqueio || gerando) return;
    setGerando(true); setErroPix("");
    try {
      if (!mesmoAssim) {
        const g = await conferir(gru!);
        if (g === "erro") {
          if (!window.confirm("Não consegui conferir se esta GRU já foi paga. Gerar o Pix mesmo assim?")) return;
        } else if (g?.situacao === "paga") return; // o aviso verde aparece na tela
        else if (g) { abrirAnterior(g); return; }
      }
      const k = Object.keys(localStorage).find(x => /^sb-.*-auth-token$/.test(x));
      const tok = k ? JSON.parse(localStorage.getItem(k) || "null")?.access_token || "" : "";
      // página aberta (/gru): sem login vai com a chave pública; a função só aceita pedidos do nosso site
      const chave = tok || (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string);
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
      const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gru-pix`, { method: "POST", signal: ctl.signal,
        headers: { "Content-Type": "application/json", apikey: chave, ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify({ dados }) });
      clearTimeout(t);
      const j = await r.json().catch(() => null);
      if (j?.ok && j.conteudo) {
        setPix({ conteudo: j.conteudo, imagem: j.imagem || "", validade: j.validade || "" }); setEtapa(3);
        if (!aberta) {
          setAnterior(null);
          try {
            setAnterior(await guardarGru({ cpf: gru!.cpf, nome: gru!.nome, referencia: gru!.referencia, vencimento: gru!.vencimento, valor: total,
              cobranca: cobrancaDoPix(j.conteudo), conteudo: j.conteudo, imagem: j.imagem || null, validade: j.validade || null }));
            setVersao(v => v + 1);
          } catch { toast.warning("O Pix saiu, mas não consegui guardar na lista. O site não vai avisar quando ele for pago."); }
        }
      }
      else setErroPix(erroClaro(j?.erro || `Não consegui gerar o Pix agora (${r.status}).`));
    } catch (e) {
      setErroPix((e as Error)?.name === "AbortError" ? "O Tesouro demorou para responder. Tente de novo ou abra no PagTesouro." : erroClaro(String((e as Error)?.message || e)));
    } finally { setGerando(false); }
  };
  const marcarJaPaga = async () => {
    if (!gru || !window.confirm(`Marcar a GRU de ${gru.nome} como já paga?\n\nUse só se você tem certeza (boleto ou Pix feito em outro lugar).`)) return;
    try {
      setAnterior(await guardarGru({ cpf: gru.cpf, nome: gru.nome, referencia: gru.referencia, vencimento: gru.vencimento, valor: total,
        situacao: "paga", paga_em: new Date().toISOString(), marcada_a_mao: true }));
      setConferida("ok"); setVersao(v => v + 1);
    } catch { toast.error("Não consegui marcar. Tente de novo."); }
  };
  const recomecar = () => { setAnterior(null); setConferida(""); setGru(null); setPix(null); setErroPix(""); setEditando(false); setEtapa(1); };
  const passos = ["Envie o PDF do boleto da GRU", "Confira os dados e gere o Pix", "Copie o código e pague no seu banco"];

  return (
    <div className={`mx-auto max-w-2xl space-y-3 px-4 py-5 ${aberta ? "min-h-screen" : ""}`}>
      {aberta && (
        <div className="flex justify-center pb-1">
          <img src="/logo-passarinho.png" alt="Passarinho Assessoria Bélica" className="h-24 w-auto object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.4)] sm:h-28" />
        </div>
      )}
      {/* topo compacto (o usuário, 2026-12-20: "essa tela tá muito grande, deixa mais compacta") */}
      <div>
        <h1 className="text-xl font-extrabold leading-tight sm:text-2xl">Pague a GRU por <span className="text-primary">Pix</span> e compense na hora</h1>
        <p className="text-xs text-muted-foreground sm:text-sm">O boleto leva 3 a 4 dias para compensar. Envie o PDF, gere o Pix e pague no app do banco.</p>
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        {passos.map((p, i) => (
          <span key={p} className={`rounded-full border px-2.5 py-1 ${etapa === i + 1 ? "border-primary bg-primary/10 font-semibold text-primary" : "text-muted-foreground"}`}>{i + 1}. {p}</span>
        ))}
      </div>

        {/* 1. enviar */}
        {etapa === 1 && (
          <div className="rounded-xl border bg-card p-4 shadow-sm">
            <ArrastarArquivo onArquivos={receber} aceitar=".pdf,application/pdf" desativado={lendo}>
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-muted-foreground/30 bg-muted/30 px-4 py-6 text-center hover:bg-muted/50">
                {lendo ? <Loader2 className="h-7 w-7 animate-spin text-primary" /> : <FileUp className="h-6 w-6 text-primary" />}
                <span className="text-base font-bold">{lendo ? "Lendo a GRU…" : "Clique para escolher o PDF"}</span>
                <span className="text-xs text-muted-foreground">ou arraste o arquivo para cá. Use o PDF original gerado no site do Tesouro.</span>
                <input type="file" accept=".pdf,application/pdf" className="hidden" disabled={lendo}
                  onChange={e => { receber(Array.from(e.target.files || [])); e.target.value = ""; }} />
              </label>
            </ArrastarArquivo>
          </div>
        )}

        {/* 2. conferir (igual ao usecac: lista dos dados, valor grande e os dois botões; "Corrigir dados" abre os campos) */}
        {etapa >= 2 && gru && !pix && (
          <div className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            {anterior?.situacao === "paga" && (
              <div className="flex items-start gap-3 rounded-lg border border-green-500/60 bg-green-500/10 p-3">
                <CheckCircle2 className="h-7 w-7 shrink-0 text-green-400" />
                <div>
                  <p className="text-lg font-extrabold text-green-400">Esta GRU já foi paga</p>
                  <p className="text-sm">{anterior.nome} · {reais(Number(anterior.valor))}</p>
                  <p className="text-xs text-muted-foreground">{anterior.marcada_a_mao ? `Marcada por você como paga em ${dataHora(anterior.paga_em)}.` : `Pagamento confirmado no Tesouro, visto em ${dataHora(anterior.paga_em)}.`}</p>
                </div>
              </div>
            )}
            {anterior?.situacao === "aguardando" && (
              <div className="flex items-start gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
                <Clock className="h-6 w-6 shrink-0 text-amber-300" />
                <div>
                  <p className="font-bold text-amber-300">Aguardando pagamento</p>
                  <p className="text-xs text-muted-foreground">O Pix desta GRU foi gerado em {dataHora(anterior.created_at)} e {anterior.semResposta ? "o Tesouro não respondeu agora se ele já foi pago" : "ainda não foi pago"}. Vamos usar o mesmo, sem criar outro.</p>
                </div>
              </div>
            )}
            {conferida === "conferindo" && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Conferindo se já foi paga…</p>}
            {conferida === "erro" && <p className="text-sm text-amber-300">Não consegui conferir agora se esta GRU já foi paga.</p>}
            {conferida === "ok" && !anterior && (
              <p className="text-xs text-muted-foreground">Não encontrei pagamento desta GRU feito por aqui. Se ela foi paga por boleto ou em outro site, não tenho como saber.{" "}
                <button onClick={marcarJaPaga} className="underline hover:text-foreground">Marcar como já paga</button></p>
            )}
            <h2 className="text-base font-bold">Confira os dados do boleto</h2>
            {vencida && <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-300">Este boleto venceu em {gru.vencimento}. O Tesouro pode recusar; se recusar, gere uma GRU nova.</div>}
            {!editando ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Contribuinte</dt><dd className="font-semibold">{gru.nome || "—"}</dd>
                <dt className="text-muted-foreground">CPF/CNPJ</dt><dd className="font-semibold">{cpfBonito(gru.cpf) || "—"}</dd>
                <dt className="text-muted-foreground">Serviço</dt><dd className="font-semibold">{gru.instrucoes || servico?.nome || "—"}</dd>
                <dt className="text-muted-foreground">Referência</dt><dd className="font-semibold">{gru.referencia || "—"}</dd>
                <dt className="text-muted-foreground">Vencimento</dt><dd className="font-semibold">{gru.vencimento || "—"}</dd>
                <dt className="self-center text-muted-foreground">Valor total</dt><dd className="text-2xl font-extrabold">{reais(total)}</dd>
              </dl>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo copiavel={!temPassarinho} rotulo="Nome do contribuinte" valor={gru.nome} onChange={v => mudar({ nome: v })} largo />
                <Campo copiavel={!temPassarinho} rotulo="CPF / CNPJ" valor={cpfBonito(gru.cpf)} onChange={v => mudar({ cpf: v.replace(/\D/g, "").slice(0, 14) })} mono />
                <Campo copiavel={!temPassarinho} rotulo="Número de referência" valor={gru.referencia} onChange={v => mudar({ referencia: v.replace(/\D/g, "") })} mono />
                <Campo copiavel={!temPassarinho} rotulo="Competência (MM/AAAA)" valor={gru.competencia} onChange={v => mudar({ competencia: v })} mono />
                <Campo copiavel={!temPassarinho} rotulo="Vencimento" valor={gru.vencimento} onChange={v => mudar({ vencimento: v })} mono />
                <Valor copiavel={!temPassarinho} rotulo="Valor principal" n={gru.principal} mudar={n => mudar({ principal: n })} />
                <Valor copiavel={!temPassarinho} rotulo="(-) Desconto" n={gru.desconto} mudar={n => mudar({ desconto: n })} />
                <Valor copiavel={!temPassarinho} rotulo="(+) Mora / multa" n={gru.mora} mudar={n => mudar({ mora: n })} />
                <Valor copiavel={!temPassarinho} rotulo="(+) Juros / encargos" n={gru.juros} mudar={n => mudar({ juros: n })} />
              </div>
            )}
            {bloqueio && <p className="text-sm text-red-400">{bloqueio}</p>}
            {erroPix && (
              <div className="space-y-2 rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-sm">
                <p className="text-red-300">{erroPix}</p>
                <button onClick={pagar} className="flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs hover:bg-muted"><ExternalLink className="h-3.5 w-3.5" />Abrir no PagTesouro (preenchido)</button>
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
            {anterior?.situacao === "paga" ? (
              <button onClick={() => { if (window.confirm("Esta GRU já foi paga. Gerar outro Pix pode fazer você pagar duas vezes. Gerar mesmo assim?")) void gerarPix(true); }} disabled={!!bloqueio || gerando}
                className="w-full rounded-lg border py-2.5 text-sm text-muted-foreground hover:bg-muted disabled:opacity-40">{gerando ? "Gerando o Pix…" : "Gerar outro Pix mesmo assim"}</button>
            ) : (
            <button onClick={() => gerarPix()} disabled={!!bloqueio || abrindo || gerando || conferida === "conferindo"}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-bold text-primary-foreground shadow disabled:opacity-40">
              {gerando || abrindo ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {gerando ? "Gerando o Pix…" : anterior ? "Abrir o mesmo Pix" : "Gerar Pix copia e cola"}
            </button>
            )}
            <button onClick={recomecar} className="w-full rounded-lg border-2 border-foreground/70 py-2.5 text-sm font-bold hover:bg-muted">Enviar outro boleto</button>
            </div>
            <button onClick={() => setEditando(e => !e)} className="mx-auto block text-xs text-muted-foreground underline hover:text-foreground">
              {editando ? "Voltar ao resumo" : "Algum dado errado? Corrigir"}
            </button>
          </div>
        )}

        {/* 3. Pix pronto: QR Code ao lado do código, tudo numa caixa só */}
        {etapa === 3 && pix && (
          <div className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="text-base font-bold">{anterior?.situacao === "paga" ? "Pagamento confirmado" : "Seu Pix está pronto"}</h2>
              <span className="text-xs text-green-400">{reais(total)}{pix.validade ? ` · vale até ${pix.validade}` : ""}</span>
            </div>
            {anterior?.situacao === "paga" ? (
              <div className="flex items-center gap-3 rounded-lg border border-green-500/60 bg-green-500/10 p-4">
                <CheckCircle2 className="h-9 w-9 shrink-0 text-green-400" />
                <div><p className="text-lg font-extrabold text-green-400">GRU paga</p><p className="text-sm">{anterior.nome} · {reais(Number(anterior.valor))}. O Tesouro confirmou o pagamento.</p></div>
              </div>
            ) : (<>
            {anterior?.situacao === "aguardando" && <p className="flex items-center gap-2 text-sm text-amber-300"><Clock className="h-4 w-4" />Aguardando pagamento. Depois de pagar, esta tela avisa sozinha.</p>}
            <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-stretch">
              {pix.imagem && <div className="shrink-0 rounded-lg border bg-white p-2"><img src={`data:image/png;base64,${pix.imagem}`} alt="QR Code do Pix" className="h-36 w-36" /></div>}
              <div className="flex w-full min-w-0 flex-col gap-2">
                <textarea readOnly value={pix.conteudo} rows={3} onFocus={e => e.target.select()}
                  className="w-full flex-1 resize-none rounded-lg border bg-muted/40 p-2 font-mono text-[11px]" />
                <button onClick={() => copiar(pix.conteudo)} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-bold text-primary-foreground shadow">
                  <Copy className="h-4 w-4" />Copiar código Pix
                </button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">No app do banco: Pix → "Pix copia e cola" (ou leia o QR Code) → confira o valor e o recebedor (Tesouro Nacional) e pague.</p>
            </>)}
            <button onClick={recomecar} className="w-full rounded-lg border py-2 text-sm font-bold hover:bg-muted">Gerar para outro boleto</button>
          </div>
        )}

        {/* 3. pagar no PagTesouro (sem Passarinho, ou se o Pix não saiu aqui) */}
        {etapa === 3 && !pix && (
          <div className="space-y-2 rounded-2xl border border-primary/50 bg-primary/5 p-5 text-sm">
            <h2 className="text-lg font-bold">Agora, no PagTesouro (aba que abriu):</h2>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Confira os dados {temPassarinho ? "que a Passarinho preencheu" : "(cole os que copiou daqui)"}.</li>
              <li>Clique em <b>Iniciar Pagamento</b>.</li>
              <li>Escolha <b>Pix</b> e pague pelo QR Code ou pelo <b>Pix copia e cola</b> no app do seu banco.</li>
            </ol>
            <p className="text-xs text-muted-foreground">O pagamento vai direto para o Tesouro Nacional e compensa na hora. Este sistema não paga nada e não guarda o boleto.</p>
          </div>
        )}

        {!aberta && <ListaGrus versao={versao} />}

        <p className="px-1 text-[11px] text-muted-foreground">O boleto é lido neste computador e não é guardado.{!aberta && " O site guarda só os dados do Pix gerado (nome, CPF, referência, valor e situação)."} Por enquanto atende a GRU da Taxa de Fiscalização de Produtos Controlados do Exército.</p>
    </div>
  );
}
