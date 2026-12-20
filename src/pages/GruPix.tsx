// GRU por Pix (2026-12-20, o usuário pediu, como o usecac.com.br/gru): arrasta o PDF da GRU, confere os dados e a
// Passarinho abre o formulário oficial do PagTesouro (Tesouro Nacional) já preenchido. Lá o usuário clica em
// "Iniciar Pagamento" e escolhe Pix: compensa na hora (o boleto leva 3 a 4 dias). Nada é pago pelo sistema.
import { useState } from "react";
import { Copy, ExternalLink, FileUp, Loader2, QrCode, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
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

export default function GruPix() {
  const [etapa, setEtapa] = useState<1 | 2 | 3>(1);
  const [lendo, setLendo] = useState(false);
  const [gru, setGru] = useState<DadosGru | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  // Pix gerado pela Passarinho direto no PagTesouro (2026-12-20): copia e cola, QR Code e validade
  const [pix, setPix] = useState<{ conteudo: string; imagem: string; validade: string } | null>(null);
  const [gerando, setGerando] = useState(false);
  const [erroPix, setErroPix] = useState("");
  const [editando, setEditando] = useState(false);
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
    } catch {
      toast.error("Não consegui abrir esse arquivo. Envie o PDF original da GRU.");
    } finally { setLendo(false); }
  };

  const mudar = (m: Partial<DadosGru>) => setGru(g => (g ? { ...g, ...m } : g));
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
  const gerarPix = () => {
    const dados = dadosParaTesouro();
    if (!dados || bloqueio) return;
    if (!temPassarinho) { pagar(); return; }
    setGerando(true); setErroPix("");
    // o PagTesouro abre escondido DENTRO desta tela (quadro invisível); a Passarinho (9.5+) roda dentro dele, avisa que
    // está pronta e gera o Pix lá mesmo: nenhuma aba nova abre (o usuário, 2026-12-20: "o deles não aparece abrindo outra
    // página"). Se o quadro não avisar, cai no jeito antigo (a Passarinho abre o PagTesouro numa aba e fecha).
    const TESOURO = "https://pagtesouro.tesouro.gov.br";
    const quadro = document.createElement("iframe");
    quadro.src = TESOURO + "/portal-gru/";
    quadro.setAttribute("aria-hidden", "true"); quadro.tabIndex = -1;
    quadro.style.cssText = "position:fixed;left:-9999px;top:0;width:10px;height:10px;border:0;opacity:0;pointer-events:none";
    let pediu = false;
    const pelaAba = () => { if (pediu) return; pediu = true; clearTimeout(tq); window.postMessage({ passarinho: "gruPixGerar", dados }, window.location.origin); };
    const tq = setTimeout(pelaAba, 15000);
    quadro.onload = () => { clearTimeout(tq); setTimeout(pelaAba, 5000); };
    const fim = (e: MessageEvent) => {
      const doQuadro = e.source === quadro.contentWindow && e.origin === TESOURO;
      if (doQuadro && e.data?.passarinho === "gruPixQuadroPronto") {
        if (!pediu) { pediu = true; clearTimeout(tq); quadro.contentWindow?.postMessage({ passarinho: "gruPixQuadro", dados }, TESOURO); }
        return;
      }
      if (!(doQuadro && e.data?.passarinho === "gruPixQuadroResp") && !(e.source === window && e.data?.passarinho === "gruPixGerarResp")) return;
      window.removeEventListener("message", fim); clearTimeout(t); clearTimeout(tq); setGerando(false); quadro.remove();
      if (e.data.ok && e.data.conteudo) { setPix({ conteudo: e.data.conteudo, imagem: e.data.imagem || "", validade: e.data.validade || "" }); setEtapa(3); }
      else setErroPix(e.data.erro || "Não consegui gerar o Pix agora.");
    };
    const t = setTimeout(() => { window.removeEventListener("message", fim); setGerando(false); quadro.remove(); clearTimeout(tq); setErroPix("O Tesouro demorou para responder. Tente de novo ou abra no PagTesouro."); }, 45000);
    window.addEventListener("message", fim);
    document.body.appendChild(quadro);
  };
  const recomecar = () => { setGru(null); setPix(null); setErroPix(""); setEditando(false); setEtapa(1); };
  const passos = ["Envie o PDF do boleto da GRU", "Confira os dados e gere o Pix", "Copie o código e pague no seu banco"];

  return (
    <div className="min-h-full">
      {/* topo escuro */}
      <div className="bg-zinc-950 px-5 pb-24 pt-10 sm:px-10">
        <div className="mx-auto max-w-4xl space-y-3">
          <h1 className="text-3xl font-extrabold leading-tight text-white sm:text-5xl">Pague a GRU por <span className="text-primary">Pix</span> e compense na hora</h1>
          <p className="max-w-2xl text-base text-zinc-300 sm:text-lg">O boleto da GRU leva 3 a 4 dias para compensar. Envie o PDF aqui, receba o Pix copia e cola e pague no app do seu banco.</p>
        </div>
      </div>

      <div className="mx-auto -mt-16 max-w-4xl space-y-4 px-5 pb-10 sm:px-0">
        {/* passos */}
        <div className="grid gap-3 sm:grid-cols-3">
          {passos.map((p, i) => (
            <div key={p} className={`rounded-2xl border bg-card p-4 shadow-sm ${etapa === i + 1 ? "border-primary ring-1 ring-primary" : ""}`}>
              <div className="text-xs font-bold text-primary">{i + 1}</div>
              <div className="text-sm">{p}</div>
            </div>
          ))}
        </div>

        {/* 1. enviar */}
        {etapa === 1 && (
          <div className="rounded-2xl border bg-card p-5 shadow-lg sm:p-6">
            <h2 className="mb-4 text-xl font-bold">Envie o boleto da GRU</h2>
            <ArrastarArquivo onArquivos={receber} aceitar=".pdf,application/pdf" desativado={lendo}>
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-muted-foreground/30 bg-muted/30 px-4 py-12 text-center hover:bg-muted/50">
                {lendo ? <Loader2 className="h-7 w-7 animate-spin text-primary" /> : <FileUp className="h-7 w-7 text-primary" />}
                <span className="text-lg font-bold">{lendo ? "Lendo a GRU…" : "Clique para escolher o PDF"}</span>
                <span className="text-sm text-muted-foreground">ou arraste o arquivo para cá. Use o PDF original gerado no site do Tesouro.</span>
                <input type="file" accept=".pdf,application/pdf" className="hidden" disabled={lendo}
                  onChange={e => { receber(Array.from(e.target.files || [])); e.target.value = ""; }} />
              </label>
            </ArrastarArquivo>
          </div>
        )}

        {/* 2. conferir (igual ao usecac: lista dos dados, valor grande e os dois botões; "Corrigir dados" abre os campos) */}
        {etapa >= 2 && gru && !pix && (
          <div className="space-y-4 rounded-2xl border bg-card p-5 shadow-lg sm:p-6">
            <h2 className="text-xl font-bold">Confira os dados do boleto</h2>
            {vencida && <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-300">Este boleto venceu em {gru.vencimento}. O Tesouro pode recusar; se recusar, gere uma GRU nova.</div>}
            {!editando ? (
              <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm sm:text-base">
                <dt className="text-muted-foreground">Contribuinte</dt><dd className="font-semibold">{gru.nome || "—"}</dd>
                <dt className="text-muted-foreground">CPF/CNPJ</dt><dd className="font-semibold">{cpfBonito(gru.cpf) || "—"}</dd>
                <dt className="text-muted-foreground">Serviço</dt><dd className="font-semibold">{gru.instrucoes || servico?.nome || "—"}</dd>
                <dt className="text-muted-foreground">Referência</dt><dd className="font-semibold">{gru.referencia || "—"}</dd>
                <dt className="text-muted-foreground">Vencimento</dt><dd className="font-semibold">{gru.vencimento || "—"}</dd>
                <dt className="self-center text-muted-foreground">Valor total</dt><dd className="text-3xl font-extrabold">{reais(total)}</dd>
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
            <button onClick={temPassarinho ? gerarPix : pagar} disabled={!!bloqueio || abrindo || gerando}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3.5 text-base font-bold text-primary-foreground shadow disabled:opacity-40">
              {gerando || abrindo ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {temPassarinho ? (gerando ? "Gerando o Pix…" : "Gerar Pix copia e cola") : "Abrir o PagTesouro"}
            </button>
            <button onClick={recomecar} className="w-full rounded-xl border-2 border-foreground/70 py-3 text-base font-bold hover:bg-muted">Enviar outro boleto</button>
            <button onClick={() => setEditando(e => !e)} className="mx-auto block text-xs text-muted-foreground underline hover:text-foreground">
              {editando ? "Voltar ao resumo" : "Algum dado errado? Corrigir"}
            </button>
            {!temPassarinho && !bloqueio && <p className="text-xs text-muted-foreground">Sem a Passarinho neste computador: o PagTesouro abre vazio. Use "Corrigir" para copiar cada dado.</p>}
          </div>
        )}

        {/* 3. Pix pronto (gerado pela Passarinho) */}
        {etapa === 3 && pix && (
          <div className="space-y-4 rounded-2xl border bg-card p-5 shadow-lg sm:p-6">
            <h2 className="text-xl font-bold">Seu Pix está pronto</h2>
            <div className="rounded-xl border border-green-500/40 bg-green-500/10 px-4 py-3 text-sm text-green-300">
              Valor: {reais(total)}.{pix.validade ? ` O código vale até ${pix.validade}.` : ""}
            </div>
            {pix.imagem && (
              <div className="flex justify-center">
                <div className="rounded-2xl border bg-white p-4"><img src={`data:image/png;base64,${pix.imagem}`} alt="QR Code do Pix" className="h-56 w-56" /></div>
              </div>
            )}
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">Pix copia e cola:</div>
              <textarea readOnly value={pix.conteudo} rows={3} onFocus={e => e.target.select()}
                className="w-full resize-none rounded-xl border bg-muted/40 p-3 font-mono text-xs" />
            </div>
            <button onClick={() => copiar(pix.conteudo)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 font-bold text-primary-foreground shadow">
              <Copy className="h-4 w-4" />Copiar código Pix
            </button>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Abra o app do seu banco e escolha Pix.</li>
              <li>Escolha "Pix copia e cola" (ou leia o QR Code).</li>
              <li>Confira o valor e o recebedor (Tesouro Nacional) e pague.</li>
            </ol>
            <button onClick={recomecar} className="w-full rounded-xl border py-3 font-bold hover:bg-muted">Gerar para outro boleto</button>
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

        <p className="px-1 text-xs text-muted-foreground">O boleto é lido neste computador e não é guardado. Por enquanto atende a GRU da Taxa de Fiscalização de Produtos Controlados do Exército.</p>
      </div>
    </div>
  );
}
