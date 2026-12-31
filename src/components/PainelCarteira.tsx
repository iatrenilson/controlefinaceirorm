// Carteira aberta com um clique (2026-12-26, o usuário: "eu clico, abro o documento e posso editar, não tem que apertar de
// editar carteira"). Clicar no cliente ou no documento abre aqui: o documento aparece na tela e os campos ao lado já estão
// prontos para mudar. Vale para o administrador e para cada conta com os seus clientes (as regras do banco já separam).
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ExternalLink, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { carregarPDFJS } from "@/lib/crColorido";
import { extrairDatasDocPDF } from "@/lib/datasDocCarteira";
import { CarteiraDias, Validade, diaCarteira, estaPaga, liberar30, mudarDias, zerarDias } from "@/lib/acoesCarteira";

// os tipos gerados do Supabase estão atrasados (não têm estas tabelas)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const BUCKET = "carteira-docs";
const ACEITA = "application/pdf,image/*";
export type TipoCarteira = "cr" | "craf" | "gt" | "cert";
const TIPOS: { key: TipoCarteira; label: string }[] = [
  { key: "cr", label: "CR" }, { key: "craf", label: "CRAF" }, { key: "gt", label: "Guia" }, { key: "cert", label: "Certificado" },
];
export interface DocPainel { id: string; tipo: TipoCarteira; arquivo_path: string; arquivo_nome: string; data_expedicao?: string; data_validade?: string; numero_serie?: string; nome_arma?: string; sort_order?: number }
export interface ClientePainel { id: string; nome: string; telefone?: string; cpf?: string; senha_gov?: string | null; paga_ate?: string | null; codigo?: string | null; docs?: DocPainel[] }

const url = (p: string) => supabase.storage.from(BUCKET).getPublicUrl(p).data.publicUrl;
const ehPdf = (d: DocPainel) => /\.pdf$/i.test(d.arquivo_path) || /\.pdf$/i.test(d.arquivo_nome || "");
const data = (v: string) => (/^\d{8}$/.test(v) ? `${v.slice(0, 2)}/${v.slice(2, 4)}/${v.slice(4)}` : v);
const rotulo = (d: DocPainel) => `${TIPOS.find(t => t.key === d.tipo)?.label ?? d.tipo}${d.nome_arma?.trim() ? " · " + d.nome_arma.trim() : ""}`;
const emOrdem = (docs: DocPainel[]) => TIPOS.flatMap(t => docs.filter(d => d.tipo === t.key).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)));

// PDF desenhado na própria tela (no celular o navegador não mostra PDF dentro da página)
function VerDocumento({ doc }: { doc: DocPainel }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<"abrindo" | "ok" | "erro">("abrindo");
  const pdf = ehPdf(doc), endereco = url(doc.arquivo_path);
  useEffect(() => {
    if (!pdf) return;
    let vale = true;
    setEstado("abrindo");
    caixa.current?.replaceChildren();
    (async () => {
      try {
        const r = await fetch(endereco);
        if (!r.ok) throw new Error(String(r.status));
        const lib = await carregarPDFJS();
        const arq = await lib.getDocument({ data: new Uint8Array(await r.arrayBuffer()) }).promise;
        try {
          for (let i = 1; i <= arq.numPages && vale; i++) {
            const pag = await arq.getPage(i);
            const largura = (caixa.current?.clientWidth || 600) * Math.min(window.devicePixelRatio || 1, 2);
            const vista = pag.getViewport({ scale: largura / pag.getViewport({ scale: 1 }).width });
            const tela = document.createElement("canvas");
            tela.width = vista.width; tela.height = vista.height;
            tela.style.cssText = "width:100%;display:block;margin-bottom:8px;border-radius:6px;background:#fff";
            await pag.render({ canvasContext: tela.getContext("2d")!, viewport: vista }).promise;
            if (vale) { caixa.current?.appendChild(tela); setEstado("ok"); }
          }
        } finally { await arq.destroy(); }
      } catch { if (vale) setEstado("erro"); }
    })();
    return () => { vale = false; };
  }, [pdf, endereco]);
  if (!pdf) return <img src={endereco} alt={doc.arquivo_nome} className="w-full rounded-md" />;
  return (
    <>
      {estado === "abrindo" && <p className="py-16 text-center text-sm text-muted-foreground">Abrindo o documento…</p>}
      {estado === "erro" && <p className="py-16 text-center text-sm text-muted-foreground">Não consegui mostrar aqui. <a className="text-primary underline" href={endereco} target="_blank" rel="noopener noreferrer">Abrir em outra aba</a></p>}
      <div ref={caixa} />
    </>
  );
}

export function PainelCarteira({ cliente, tipoInicial, onMudou, onClose }: {
  cliente: ClientePainel; tipoInicial?: TipoCarteira;
  onMudou: (mudanca: Partial<ClientePainel>) => void; onClose: () => void;
}) {
  const docs = emOrdem(cliente.docs ?? []);
  const [aberto, setAberto] = useState<string | null>(() => (tipoInicial ? docs.find(d => d.tipo === tipoInicial) : docs[0])?.id ?? null);
  const [novoTipo, setNovoTipo] = useState<TipoCarteira>(tipoInicial ?? "cr");
  const [ocupado, setOcupado] = useState(false);
  const [verGov, setVerGov] = useState(false);
  const doc = docs.find(d => d.id === aberto) ?? null;

  const [val, setVal] = useState(""), [serie, setSerie] = useState(""), [arma, setArma] = useState("");
  useEffect(() => { setVal(doc?.data_validade ?? ""); setSerie(doc?.numero_serie ?? ""); setArma(doc?.nome_arma ?? ""); },
    [doc?.id, doc?.data_validade, doc?.numero_serie, doc?.nome_arma]);
  const [nome, setNome] = useState(cliente.nome), [tel, setTel] = useState(cliente.telefone ?? ""), [cpf, setCpf] = useState(cliente.cpf ?? "");
  const mudouDoc = !!doc && (val !== (doc.data_validade ?? "") || serie !== (doc.numero_serie ?? "") || arma !== (doc.nome_arma ?? ""));
  const mudouCliente = nome !== cliente.nome || tel !== (cliente.telefone ?? "") || cpf !== (cliente.cpf ?? "");
  const mudou = mudouDoc || mudouCliente;

  const salvar = async (): Promise<boolean> => {
    if (!mudou) return true;
    if (!nome.trim()) { toast.error("Informe o nome do cliente."); return false; }
    setOcupado(true);
    try {
      const mudanca: Partial<ClientePainel> = {};
      if (doc && mudouDoc) {
        const campos = { data_validade: data(val.trim()), numero_serie: serie.trim(), nome_arma: arma.trim() };
        const { data: ok, error } = await db.from("carteira_docs").update(campos).eq("id", doc.id).select("id");
        if (error || !ok?.length) throw new Error(error?.message || "sem permissão");
        mudanca.docs = docs.map(d => (d.id === doc.id ? { ...d, ...campos } : d));
        setVal(campos.data_validade); setSerie(campos.numero_serie); setArma(campos.nome_arma);
      }
      if (mudouCliente) {
        const campos = { nome: nome.trim(), telefone: tel.trim() || null, cpf: cpf.trim() || null };
        const { data: ok, error } = await db.from("carteira_clientes").update(campos).eq("id", cliente.id).select("id");
        if (error || !ok?.length) { if (mudanca.docs) onMudou(mudanca); throw new Error(error?.message || "sem permissão"); }
        Object.assign(mudanca, { nome: campos.nome, telefone: campos.telefone ?? undefined, cpf: campos.cpf ?? undefined });
        setNome(campos.nome); setTel(campos.telefone ?? ""); setCpf(campos.cpf ?? "");
      }
      onMudou(mudanca);
      toast.success("Salvo.");
      return true;
    } catch (e) { toast.error("Não consegui salvar: " + (e as Error).message); return false; }
    finally { setOcupado(false); }
  };

  // antes de sair do documento com algo mudado: pergunta, para não perder nem gravar sem querer
  const podeSair = async () => !mudou || (confirm("Salvar o que você mudou?") ? await salvar() : (setNome(cliente.nome), setTel(cliente.telefone ?? ""), setCpf(cliente.cpf ?? ""), true));
  const irPara = async (id: string | null, tipo?: TipoCarteira) => { if (await podeSair()) { setAberto(id); if (tipo) setNovoTipo(tipo); } };
  const fechar = async () => { if (!ocupado && await podeSair()) onClose(); };

  const enviar = async (f: File, trocar: DocPainel | null) => {
    if (ocupado) return;
    if (!/^(application\/pdf|image\/)/.test(f.type)) { toast.error("Envie em PDF ou foto."); return; }
    if (!(await podeSair())) return;
    setOcupado(true);
    const tipo = trocar?.tipo ?? novoTipo;
    const path = `${cliente.id}/${tipo}/${Date.now()}.${f.name.split(".").pop() || "pdf"}`;
    try {
      const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type });
      if (error) throw error;
      const lido = f.type === "application/pdf" ? await extrairDatasDocPDF(f).catch(() => ({ exp: "", val: "", serie: "" })) : { exp: "", val: "", serie: "" };
      const campos = { arquivo_path: path, arquivo_nome: f.name, data_expedicao: lido.exp, data_validade: lido.val, numero_serie: lido.serie || trocar?.numero_serie || "" };
      const r = trocar
        ? await db.from("carteira_docs").update(campos).eq("id", trocar.id).select().single()
        : await db.from("carteira_docs").insert({ carteira_cliente_id: cliente.id, tipo, nome_arma: "", ...campos }).select().single();
      if (r.error || !r.data) { await supabase.storage.from(BUCKET).remove([path]); throw r.error ?? new Error("sem permissão"); }
      const novo = r.data as DocPainel;
      if (trocar) await supabase.storage.from(BUCKET).remove([trocar.arquivo_path]); // o antigo só sai depois do novo gravado
      onMudou({ docs: trocar ? docs.map(d => (d.id === trocar.id ? novo : d)) : [...docs, novo] });
      setAberto(novo.id);
      toast.success(novo.data_validade ? "Documento enviado. Confira os dados ao lado." : "Documento enviado. Escreva a validade ao lado.");
    } catch (e) { toast.error("Não consegui enviar: " + (e as Error).message); }
    finally { setOcupado(false); }
  };

  const excluir = async () => {
    if (!doc || ocupado || !confirm(`Excluir ${rotulo(doc)} de ${cliente.nome}?`)) return;
    setOcupado(true);
    try {
      const { data: ok, error } = await db.from("carteira_docs").delete().eq("id", doc.id).select("id");
      if (error || !ok?.length) throw new Error(error?.message || "sem permissão");
      await supabase.storage.from(BUCKET).remove([doc.arquivo_path]);
      const resto = docs.filter(d => d.id !== doc.id);
      onMudou({ docs: resto });
      setNovoTipo(doc.tipo);
      setAberto((resto.find(d => d.tipo === doc.tipo) ?? resto[0])?.id ?? null);
      toast.success("Documento excluído.");
    } catch (e) { toast.error("Não consegui excluir: " + (e as Error).message); }
    finally { setOcupado(false); }
  };

  // Esc fecha e Ctrl+S salva
  const atual = useRef({ salvar, fechar });
  atual.current = { salvar, fechar };
  const tecla = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") atual.current.fechar();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); atual.current.salvar(); }
  }, []);
  useEffect(() => {
    window.addEventListener("keydown", tecla);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", tecla); document.body.style.overflow = antes; };
  }, [tecla]);

  const campo = "w-full px-3 py-2 text-sm rounded-lg border bg-background border-border focus:outline-none focus:ring-2 focus:ring-primary/30";
  const acao = "flex items-center justify-center gap-1.5 rounded-lg border border-border px-2 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary";
  // dias e renovação (2026-12-30, o usuário: ao editar tem que aparecer tudo, "dias, renovar, etc")
  const paga = estaPaga(cliente), resta = paga ? Math.ceil((Date.parse(cliente.paga_ate!) - Date.now()) / 86400000) : 0;
  const dias = (f: (c: CarteiraDias) => Promise<Validade>) => async () => {
    if (ocupado) return;
    setOcupado(true);
    try { const v = await f(cliente); if (v !== undefined) onMudou({ paga_ate: v }); } finally { setOcupado(false); }
  };
  // no computador fica na coluna ao lado; no celular vai para baixo do documento
  const dadosCliente = (
    <div className="space-y-3">
      <p className="text-sm font-semibold">Dados do cliente</p>
      <label className="block text-xs text-muted-foreground">Nome<input value={nome} onChange={e => setNome(e.target.value)} className={campo + " mt-1 text-foreground"} /></label>
      <label className="block text-xs text-muted-foreground">WhatsApp<input value={tel} onChange={e => setTel(e.target.value)} placeholder="(92) 99999-9999" className={campo + " mt-1 text-foreground"} /></label>
      <label className="block text-xs text-muted-foreground">CPF<input value={cpf} onChange={e => setCpf(e.target.value)} placeholder="000.000.000-00" className={campo + " mt-1 text-foreground"} /></label>
              {cliente.senha_gov && (
                <label className="block text-xs text-muted-foreground">Senha gov.br (o cliente informou)
                  <div className="mt-1 flex items-center gap-1.5">
                    <input readOnly value={verGov ? (cliente.senha_gov || "") : "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"} className={campo + " flex-1 text-foreground"} />
                    <button type="button" onClick={() => setVerGov(v => !v)} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted-foreground hover:text-primary">{verGov ? "Ocultar" : "Ver"}</button>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(cliente.senha_gov || ""); toast.success("Senha copiada."); }} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted-foreground hover:text-primary">Copiar</button>
                  </div>
                </label>
              )}
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 sm:p-4" role="dialog" aria-modal="true" aria-label={`Carteira de ${cliente.nome}`}
      onMouseDown={e => e.target === e.currentTarget && fechar()}>
      <div className="flex h-full w-full max-w-5xl flex-col overflow-hidden border-border bg-card shadow-2xl sm:h-[92vh] sm:rounded-2xl sm:border">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="min-w-0 truncate text-base font-semibold">{cliente.nome}</h2>
          <button onClick={fechar} aria-label="Fechar" className="rounded p-2 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5">
          {docs.map(d => (
            <button key={d.id} onClick={() => d.id !== aberto && irPara(d.id)}
              className={`max-w-[240px] truncate rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${d.id === aberto ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
              {rotulo(d)}
            </button>
          ))}
          <button onClick={() => irPara(null, doc?.tipo)}
            className={`flex items-center gap-1 rounded-full border border-dashed px-3 py-1.5 text-xs font-semibold ${!doc ? "border-primary bg-primary/15 text-primary" : "border-primary/50 text-primary hover:bg-primary/10"}`}>
            <Plus className="h-3 w-3" />Adicionar
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto md:flex md:overflow-hidden">
          <div className="p-4 md:order-2 md:w-72 md:flex-shrink-0 md:overflow-y-auto md:border-l md:border-border">
            <div className="mb-5 space-y-2">
              <p className="flex items-baseline justify-between gap-2 text-sm font-semibold">Dias da carteira
                <span className={`text-xs ${paga ? "text-green-400" : "text-red-400"}`}>{paga ? `${resta} ${resta === 1 ? "dia" : "dias"} · até ${diaCarteira(cliente.paga_ate!)}` : "Não paga"}</span></p>
              <div className={`grid gap-1.5 ${paga ? "grid-cols-3" : "grid-cols-2"}`}>
                <button type="button" onClick={dias(liberar30)} disabled={ocupado} className={acao + " !border-primary/40 !text-primary"}>+30 dias</button>
                <button type="button" onClick={dias(mudarDias)} disabled={ocupado} className={acao}>Dar / tirar</button>
                {paga && <button type="button" onClick={dias(zerarDias)} disabled={ocupado} className={acao + " hover:!border-red-500/40 hover:!text-red-400"}>Zerar</button>}
              </div>
            </div>
            {doc && (
              <div className="mb-5 space-y-3">
                <p className="text-sm font-semibold">Dados do documento</p>
                <label className="block text-xs text-muted-foreground">Validade
                  <input value={val} onChange={e => setVal(data(e.target.value))} placeholder="dd/mm/aaaa" className={campo + " mt-1 text-foreground"} /></label>
                {(doc.tipo === "craf" || doc.tipo === "gt" || arma) && <label className="block text-xs text-muted-foreground">Arma
                  <input value={arma} onChange={e => setArma(e.target.value)} placeholder="Ex.: Pistola Taurus G2C" className={campo + " mt-1 text-foreground"} /></label>}
                {(doc.tipo === "craf" || doc.tipo === "gt" || serie) && <label className="block text-xs text-muted-foreground">Nº de série
                  <input value={serie} onChange={e => setSerie(e.target.value)} placeholder="Ex.: AB123456" className={campo + " mt-1 text-foreground"} /></label>}
                <div className="grid grid-cols-3 gap-1.5">
                  <label className={acao + (ocupado ? " pointer-events-none opacity-50" : " cursor-pointer")}><RefreshCw className="h-3.5 w-3.5" />Trocar
                    <input type="file" accept={ACEITA} className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) enviar(f, doc); }} /></label>
                  <a href={url(doc.arquivo_path)} target="_blank" rel="noopener noreferrer" className={acao}><ExternalLink className="h-3.5 w-3.5" />Ampliar</a>
                  <button onClick={excluir} disabled={ocupado} className={acao + " hover:!border-red-500/40 hover:!text-red-400"}><Trash2 className="h-3.5 w-3.5" />Excluir</button>
                </div>
              </div>
            )}
            <div className="hidden md:block">{dadosCliente}</div>
          </div>
          <div className="bg-black/20 p-3 md:order-1 md:flex-1 md:overflow-y-auto">
            {doc ? <VerDocumento key={doc.arquivo_path} doc={doc} /> : (
              <div className="mx-auto max-w-sm py-6">
                <p className="mb-2 text-sm font-semibold">Qual documento você vai colocar?</p>
                <div className="mb-4 grid grid-cols-2 gap-1.5">
                  {TIPOS.map(t => <button key={t.key} onClick={() => setNovoTipo(t.key)}
                    className={`rounded-lg border px-3 py-2.5 text-sm font-semibold ${novoTipo === t.key ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>{t.label}</button>)}
                </div>
                <ArrastarArquivo aceitar={ACEITA} desativado={ocupado} onArquivos={fs => fs[0] && enviar(fs[0], null)}>
                  <label className="block cursor-pointer rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 px-4 py-10 text-center">
                    <span className="block text-sm font-semibold text-primary">{ocupado ? "Enviando…" : "Escolher arquivo (PDF ou foto)"}</span>
                    <span className="text-xs text-muted-foreground">ou arraste para cá</span>
                    <input type="file" accept={ACEITA} disabled={ocupado} className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) enviar(f, null); }} />
                  </label>
                </ArrastarArquivo>
              </div>
            )}
          </div>
          <div className="p-4 md:hidden">{dadosCliente}</div>
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
          <button onClick={fechar} className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-accent">Fechar</button>
          <button onClick={salvar} disabled={!mudou || ocupado} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
            {ocupado ? "Aguarde…" : "Salvar alterações"}
          </button>
        </div>
      </div>
    </div>
  );
}
