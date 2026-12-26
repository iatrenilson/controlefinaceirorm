import { useEffect, useRef, useState } from "react";
import { PedidosRenovacao } from "@/components/PedidosRenovacao";
import { useSearchParams } from "react-router-dom";
import { norm } from "@/lib/utils";
import { nomeNoLink, ofertaComLink } from "@/lib/vendedores";
import { buscarClientes, casaComBusca } from "@/lib/buscaCliente";
import { supabase } from "@/integrations/supabase/client";
import { Copy, Check, ExternalLink, Wallet, Plus, Trash2, FileText, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { mensagemCarteira } from "@/components/BotaoCarteira";
import { useMarca } from "@/lib/marca";
import { extrairDatasDocPDF } from "@/lib/datasDocCarteira";
import { PainelCarteira } from "@/components/PainelCarteira";

const BUCKET = "carteira-docs";
const SUPABASE_URL = "https://qubkmecpxbsdphtmwvvw.supabase.co";

const TIPOS = [
  { key: "cr",   label: "CR",           desc: "Certificado de Registro" },
  { key: "craf", label: "CRAF da Arma", desc: "Certificado de Registro de Arma de Fogo" },
  { key: "gt",   label: "GT",           desc: "Guia de Tráfego" },
  { key: "cert", label: "CERTIFICADOS", desc: "Certificados" },
] as const;

type TipoKey = "cr" | "craf" | "gt" | "cert";

interface CartDoc { id: string; tipo: TipoKey; arquivo_path: string; arquivo_nome: string; data_expedicao?: string; data_validade?: string; numero_serie?: string; nome_arma?: string; sort_order?: number; }
interface CartCliente { id: string; codigo?: string; nome: string; telefone?: string; cpf?: string; paga_ate?: string | null; origem?: string | null; owner_id?: string; telArmas?: string; cpf_informado?: string | null; nomeArmas?: string; duas?: boolean; envio?: { etapa: string; em: string }; docs?: CartDoc[]; }

function publicUrl(path: string) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}



function CopyLinkBtn({ clienteId }: { clienteId: string }) {
  const marca = useMarca();
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}${import.meta.env.BASE_URL}carteira/${clienteId}`;
  const copy = () => {
    navigator.clipboard.writeText(mensagemCarteira(link, marca.nome)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  };
  return (
    <div className="flex items-center gap-1">
      <button onClick={copy} title="Copiar link" className="flex items-center gap-1 px-2 py-1 rounded text-xs text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors">
        {copied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? "Copiado!" : "Link"}
      </button>
      <a href={`${window.location.origin}${import.meta.env.BASE_URL}carteira/${clienteId}`} target="_blank" rel="noopener noreferrer"
        className="p-1 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors" title="Abrir carteira">
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

function DocItem({ doc, index, total, onRemove, onSaveDatas, hideArma }: {
  doc: CartDoc; index: number; total: number; hideArma?: boolean;
  onRemove: (doc: CartDoc) => void;
  onSaveDatas: (doc: CartDoc, exp: string, val: string, serie: string, nomeArma: string) => void;
}) {
  const [val, setVal] = useState(doc.data_validade ?? "");
  const [serie, setSerie] = useState(doc.numero_serie ?? "");
  const nomeArma = doc.nome_arma ?? "";
  const dirty = val !== (doc.data_validade ?? "") || serie !== (doc.numero_serie ?? "");
  return (
    <div className="px-3 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground truncate">{total > 1 ? `${index + 1}. ` : ""}{doc.arquivo_nome}</p>
          {doc.data_validade && <p className="text-[10px] text-amber-500 mt-0.5">Val: {doc.data_validade}</p>}
        </div>
        <div className="flex items-center gap-0.5 flex-shrink-0">
          <a href={publicUrl(doc.arquivo_path)} target="_blank" rel="noopener noreferrer"
            className="p-1.5 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors" title="Ver">
            <ExternalLink className="h-3 w-3" />
          </a>
          <button onClick={() => onRemove(doc)} className="p-1.5 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Remover">
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <label className="text-[10px] text-muted-foreground block mb-0.5">Validade</label>
          <input value={val} onChange={e => setVal(e.target.value)} placeholder="dd/mm/aaaa"
            className="w-full px-2 py-1 text-xs rounded border bg-background border-border focus:outline-none focus:ring-1 focus:ring-primary/30" />
        </div>
        <div className="flex-1">
          <label className="text-[10px] text-muted-foreground block mb-0.5">Nº Série</label>
          <input value={serie} onChange={e => setSerie(e.target.value)} placeholder="Ex: AB123456"
            className="w-full px-2 py-1 text-xs rounded border bg-background border-border focus:outline-none focus:ring-1 focus:ring-primary/30" />
        </div>
        <button onClick={() => onSaveDatas(doc, doc.data_expedicao ?? "", val, serie, nomeArma)} disabled={!dirty}
          className="mt-4 px-2 py-1 text-xs rounded bg-primary/10 hover:bg-primary/20 text-primary transition-colors disabled:opacity-30 flex-shrink-0">
          Salvar
        </button>
      </div>
    </div>
  );
}

interface SinarmCliente { id: string; nome: string; cpf?: string; telefone?: string; }

interface DialogProps {
  cliente?: CartCliente | null;
  // Nova carteira aberta pelo botão da carteira no card do cliente (Clientes Armas): já vem com o cliente escolhido
  preset?: SinarmCliente | null;
  onClose: () => void;
  onSaved: () => void;
}

function ClienteDialog({ cliente, preset, onClose, onSaved }: DialogProps) {
  const isNew = !cliente?.id;
  const [nome, setNome] = useState(cliente?.nome ?? preset?.nome ?? "");
  const [telefone, setTelefone] = useState(cliente?.telefone ?? preset?.telefone ?? "");
  const [cpf, setCpf] = useState(cliente?.cpf ?? preset?.cpf ?? "");
  const [docs, setDocs] = useState<CartDoc[]>(cliente?.docs ?? []);
  const [uploading, setUploading] = useState<TipoKey | null>(null);
  const [saving, setSaving] = useState(false);
  // Arquivos pendentes para novo cliente (ref = não perde entre renders)
  const pendingFilesRef = useRef<Partial<Record<TipoKey, File[]>>>({});
  const [pendingNames, setPendingNames] = useState<Partial<Record<TipoKey, string[]>>>({});
  // Refs para inputs de arquivo (edit mode)
  const refEditCr = useRef<HTMLInputElement>(null);
  const refEditCraf = useRef<HTMLInputElement>(null);
  const refEditGt = useRef<HTMLInputElement>(null);
  const refEditCert = useRef<HTMLInputElement>(null);
  const refs: Record<TipoKey, React.RefObject<HTMLInputElement>> = { cr: refEditCr, craf: refEditCraf, gt: refEditGt, cert: refEditCert };
  // Refs para inputs de arquivo (new mode)
  const refNewCr = useRef<HTMLInputElement>(null);
  const refNewCraf = useRef<HTMLInputElement>(null);
  const refNewGt = useRef<HTMLInputElement>(null);
  const refNewCert = useRef<HTMLInputElement>(null);
  const pendingRefs: Record<TipoKey, React.RefObject<HTMLInputElement>> = { cr: refNewCr, craf: refNewCraf, gt: refNewGt, cert: refNewCert };

  const [expandedArmas, setExpandedArmas] = useState<Record<string, boolean>>({});
  const [pendingArmas, setPendingArmas] = useState<string[]>([]);
  const [addingArma, setAddingArma] = useState(false);
  const [newArmaInput, setNewArmaInput] = useState("");
  const [uploadingForArma, setUploadingForArma] = useState<string | null>(null);
  // Novo cliente: GTs escolhidas por arma (como na edição), enviadas ao salvar o cliente
  const [gtPendentes, setGtPendentes] = useState<{ arma: string; file: File }[]>([]);
  const [gtArmaAlvo, setGtArmaAlvo] = useState<string | null>(null);
  const refGtUpload = useRef<HTMLInputElement>(null);
  const [renamingArma, setRenamingArma] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const dragDocRef = useRef<string | null>(null);
  const [dragOverDocId, setDragOverDocId] = useState<string | null>(null);

  // Sinarm CAC selector
  const [sinarmList, setSinarmList] = useState<SinarmCliente[]>([]);
  const [sinarmBusca, setSinarmBusca] = useState(preset ? preset.nome + (preset.cpf ? ` · ${preset.cpf}` : "") : "");
  const [sinarmOpen, setSinarmOpen] = useState(false);
  const sinarmRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isNew) return;
    supabase.from("declaracao_clientes").select("id, nome, cpf").order("nome").then(({ data }) => {
      if (data) setSinarmList(data as SinarmCliente[]);
    });
  }, [isNew]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (sinarmRef.current && !sinarmRef.current.contains(e.target as Node)) setSinarmOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const sinarmFiltrados = buscarClientes(sinarmList, sinarmBusca);

  const selecionarSinarm = (c: SinarmCliente) => {
    setNome(c.nome);
    setCpf(c.cpf ?? "");
    setSinarmBusca(c.nome + (c.cpf ? ` · ${c.cpf}` : ""));
    setSinarmOpen(false);
  };

  const uploadFile = async (clienteId: string, tipo: TipoKey, file: File, nomeArma?: string): Promise<CartDoc | null> => {
    const ext = file.name.split('.').pop() || 'pdf';
    const path = `${clienteId}/${tipo}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type });
    if (error) { toast.error("Erro ao enviar " + tipo.toUpperCase() + ": " + error.message); return null; }
    let data_expedicao = "", data_validade = "", numero_serie = "";
    if (file.type === "application/pdf") {
      const datas = await extrairDatasDocPDF(file);
      data_expedicao = datas.exp; data_validade = datas.val; numero_serie = datas.serie;
    }
    const { data: newDoc } = await supabase.from("carteira_docs")
      .insert({ carteira_cliente_id: clienteId, tipo, arquivo_path: path, arquivo_nome: file.name, data_expedicao, data_validade, numero_serie, nome_arma: nomeArma ?? "" })
      .select().single();
    return newDoc as CartDoc | null;
  };

  const handleFile = async (tipo: TipoKey, file: File, nomeArma?: string) => {
    if (!cliente?.id) return;
    setUploading(tipo);
    const doc = await uploadFile(cliente.id, tipo, file, nomeArma);
    if (doc) {
      setDocs(d => [...d, doc]);
      const msg = (doc as CartDoc).data_validade
        ? `${tipo.toUpperCase()} enviado! Dados extraídos automaticamente.`
        : `${tipo.toUpperCase()} enviado! Preencha a validade manualmente.`;
      toast.success(msg);
    }
    setUploading(null);
  };

  const handleRemoveDoc = async (doc: CartDoc) => {
    await supabase.storage.from(BUCKET).remove([doc.arquivo_path]);
    await supabase.from("carteira_docs").delete().eq("id", doc.id);
    setDocs(d => d.filter(x => x.id !== doc.id));
    toast.success(`Documento removido.`);
  };

  const handleReorderGt = async (gtDocs: CartDoc[], fromId: string, toId: string) => {
    const fromIdx = gtDocs.findIndex(d => d.id === fromId);
    const toIdx = gtDocs.findIndex(d => d.id === toId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    const reordered = [...gtDocs];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    const updates = reordered.map((doc, i) => ({ id: doc.id, sort_order: i + 1 }));
    setDocs(d => d.map(x => {
      const u = updates.find(u => u.id === x.id);
      return u ? { ...x, sort_order: u.sort_order } : x;
    }));
    for (const u of updates) {
      await supabase.from("carteira_docs").update({ sort_order: u.sort_order }).eq("id", u.id);
    }
  };

  const handleRenameArma = async (oldName: string, newName: string, gtDocs: CartDoc[]) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) { setRenamingArma(null); return; }
    for (const doc of gtDocs) {
      await supabase.from("carteira_docs").update({ nome_arma: trimmed }).eq("id", doc.id);
    }
    setDocs(d => d.map(x => gtDocs.some(g => g.id === x.id) ? { ...x, nome_arma: trimmed } : x));
    setExpandedArmas(p => { const n = { ...p }; n[trimmed] = n[oldName] ?? true; delete n[oldName]; return n; });
    setPendingArmas(p => p.map(a => a === oldName ? trimmed : a));
    setRenamingArma(null);
    toast.success("Arma renomeada.");
  };

  const handleSaveDatas = async (doc: CartDoc, exp: string, val: string, serie: string, nomeArma: string) => {
    await supabase.from("carteira_docs").update({ data_expedicao: exp, data_validade: val, numero_serie: serie, nome_arma: nomeArma }).eq("id", doc.id);
    setDocs(d => d.map(x => x.id === doc.id ? { ...x, data_expedicao: exp, data_validade: val, numero_serie: serie, nome_arma: nomeArma } : x));
    toast.success("Salvo.");
  };

  const handleSave = async () => {
    if (!nome.trim()) { toast.error("Informe o nome do cliente."); return; }
    setSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!isNew) {
      await supabase.from("carteira_clientes").update({ nome: nome.trim(), telefone: telefone.trim() || null, cpf: cpf.trim() || null }).eq("id", cliente!.id);
      setSaving(false); onSaved(); onClose(); return;
    }
    // Criar cliente
    const { data, error } = await supabase.from("carteira_clientes")
      .insert({ nome: nome.trim(), telefone: telefone.trim() || null, cpf: cpf.trim() || null, owner_id: user?.id })
      .select().single();
    if (error || !data) { toast.error("Erro ao salvar: " + error?.message); setSaving(false); return; }
    // Upload dos arquivos pendentes ANTES de recarregar a lista
    const entries: [TipoKey, File][] = [];
    for (const [tipo, files] of Object.entries(pendingFilesRef.current) as [TipoKey, File[]][]) {
      for (const file of files) entries.push([tipo, file]);
    }
    for (const [tipo, file] of entries) {
      setUploading(tipo);
      await uploadFile(data.id, tipo, file);
    }
    // GTs de cada arma
    for (const { arma, file } of gtPendentes) {
      setUploading("gt");
      await uploadFile(data.id, "gt", file, arma);
    }
    setUploading(null);
    setSaving(false);
    if (entries.length > 0 || gtPendentes.length > 0) toast.success("Cliente e documentos cadastrados!");
    else toast.success("Cliente cadastrado!");
    onSaved(); // Recarregar lista APÓS uploads
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between p-5 border-b border-border">
          <h2 className="font-semibold text-base">{isNew ? "Novo Cliente" : "Editar Cliente"}</h2>
          <button onClick={onClose} className="p-1 rounded text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          {/* Seleção Sinarm CAC */}
          {isNew && sinarmList.length > 0 && (
            <div ref={sinarmRef} className="relative">
              <label className="text-xs text-muted-foreground mb-1 block">Selecionar cliente cadastrado</label>
              <input
                value={sinarmBusca}
                onChange={e => { setSinarmBusca(e.target.value); setSinarmOpen(true); }}
                onFocus={() => setSinarmOpen(true)}
                placeholder="— Selecionar cliente cadastrado —"
                className="w-full px-3 py-2 text-sm rounded-lg border bg-background border-border focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              {sinarmOpen && sinarmFiltrados.length > 0 && (
                <div className="absolute z-50 w-full mt-1 bg-card border border-border rounded-xl shadow-xl max-h-52 overflow-y-auto">
                  {sinarmFiltrados.map(c => (
                    <button key={c.id} type="button" onMouseDown={() => selecionarSinarm(c)}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-primary/10 transition-colors border-b border-border/50 last:border-0">
                      <span className="font-medium">{c.nome}</span>
                      {c.cpf && <span className="text-muted-foreground"> · {c.cpf}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Dados */}
          <div className="space-y-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Nome completo *</label>
              <input value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex: João da Silva"
                className="w-full px-3 py-2 text-sm rounded-lg border bg-background border-border focus:outline-none focus:ring-2 focus:ring-primary/30" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Telefone</label>
                <input value={telefone} onChange={e => setTelefone(e.target.value)} placeholder="(92) 99999-9999"
                  className="w-full px-3 py-2 text-sm rounded-lg border bg-background border-border focus:outline-none focus:ring-2 focus:ring-primary/30" />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">CPF</label>
                <input value={cpf} onChange={e => setCpf(e.target.value)} placeholder="000.000.000-00"
                  className="w-full px-3 py-2 text-sm rounded-lg border bg-background border-border focus:outline-none focus:ring-2 focus:ring-primary/30" />
              </div>
            </div>
          </div>

          {/* Documentos — novo cliente */}
          {isNew && (
            <div className="space-y-3 pt-2 border-t border-border">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Documentos (opcional)</p>
              {TIPOS.map(({ key, label, desc }) => {
                const names = pendingNames[key] ?? [];
                // GT no cadastro novo: igual à edição, por arma (cadastra a arma e adiciona as GTs dela)
                if (key === "gt") {
                  const armas = [...new Set([...pendingArmas, ...gtPendentes.map(g => g.arma)])];
                  return (
                    <div key={key} className="rounded-xl border bg-background/50 border-border overflow-hidden">
                      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/50">
                        <FileText className={`h-4 w-4 flex-shrink-0 ${gtPendentes.length > 0 ? "text-primary" : "text-muted-foreground"}`} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{label}</p>
                          <p className="text-[10px] text-muted-foreground">{desc}</p>
                        </div>
                      </div>
                      <input ref={refNewGt} type="file" accept="application/pdf,image/*" className="hidden"
                        onChange={e => {
                          const f = e.target.files?.[0];
                          if (f && gtArmaAlvo) setGtPendentes(p => [...p, { arma: gtArmaAlvo, file: f }]);
                          e.target.value = "";
                        }} />
                      {armas.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground/50 px-3 py-2">Nenhuma arma cadastrada</p>
                      ) : (
                        <div className="divide-y divide-border/30">
                          {armas.map(arma => {
                            const daArma = gtPendentes.filter(g => g.arma === arma);
                            return (
                              <ArrastarArquivo key={arma} aceitar="application/pdf,image/*"
                                onArquivos={([f]) => setGtPendentes(p => [...p, { arma, file: f }])}>
                                <div className="flex items-center gap-2 px-3 py-2">
                                  <span className="text-xs font-semibold text-foreground">🔫 {arma}</span>
                                  <span className="text-[10px] text-muted-foreground ml-auto">{daArma.length} GT{daArma.length !== 1 ? "s" : ""}</span>
                                  <button type="button" title="Tirar esta arma"
                                    onClick={() => { setPendingArmas(p => p.filter(a => a !== arma)); setGtPendentes(p => p.filter(g => g.arma !== arma)); }}
                                    className="p-1 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors">
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                                <div className="divide-y divide-border/20 bg-muted/20">
                                  {daArma.map((g, i) => (
                                    <div key={i} className="flex items-center justify-between gap-2 px-4 py-1.5">
                                      <p className="text-xs text-muted-foreground truncate flex-1">{daArma.length > 1 ? `${i + 1}. ` : ""}{g.file.name}</p>
                                      <button type="button" onClick={() => setGtPendentes(p => p.filter(x => x !== g))}
                                        className="p-1 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors flex-shrink-0">
                                        <X className="h-3 w-3" />
                                      </button>
                                    </div>
                                  ))}
                                  <div className="px-4 py-2">
                                    <button type="button" onClick={() => { setGtArmaAlvo(arma); refNewGt.current?.click(); }}
                                      className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors">
                                      <Plus className="h-3 w-3" />Adicionar GT
                                    </button>
                                  </div>
                                </div>
                              </ArrastarArquivo>
                            );
                          })}
                        </div>
                      )}
                      {/* Nova Arma */}
                      <div className="px-3 py-2 border-t border-border/30">
                        {addingArma ? (
                          <div className="flex items-center gap-2">
                            <input value={newArmaInput} onChange={e => setNewArmaInput(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === "Enter" && newArmaInput.trim()) {
                                  e.preventDefault();
                                  const name = newArmaInput.trim();
                                  setPendingArmas(p => p.includes(name) ? p : [...p, name]);
                                  setNewArmaInput(""); setAddingArma(false);
                                }
                                if (e.key === "Escape") { setNewArmaInput(""); setAddingArma(false); }
                              }}
                              placeholder="Nome da arma (Enter para confirmar)" autoFocus
                              className="flex-1 px-2 py-1 text-xs rounded border bg-background border-border focus:outline-none focus:ring-1 focus:ring-primary/30" />
                            <button type="button" onClick={() => { setNewArmaInput(""); setAddingArma(false); }} className="text-xs text-muted-foreground hover:text-foreground">✕</button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setAddingArma(true)} className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors">
                            <Plus className="h-3 w-3" />Nova Arma
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }
                return (
                  <ArrastarArquivo key={key} className="rounded-xl border bg-background/50 border-border overflow-hidden">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border/50">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className={`h-4 w-4 flex-shrink-0 ${names.length > 0 ? "text-primary" : "text-muted-foreground"}`} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{label}</p>
                          <p className="text-[10px] text-muted-foreground">{desc}</p>
                        </div>
                      </div>
                      <div className="flex-shrink-0">
                        <input ref={pendingRefs[key]} type="file" accept="application/pdf,image/*" className="hidden"
                          onChange={e => {
                            const f = e.target.files?.[0];
                            if (f) {
                              const prev = pendingFilesRef.current[key] ?? [];
                              pendingFilesRef.current = { ...pendingFilesRef.current, [key]: [...prev, f] };
                              setPendingNames(p => ({ ...p, [key]: [...(p[key] ?? []), f.name] }));
                            }
                            e.target.value = "";
                          }} />
                        <button type="button" onClick={() => pendingRefs[key].current?.click()}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-primary/10 hover:bg-primary/20 text-primary transition-colors">
                          <Plus className="h-3 w-3" />Adicionar
                        </button>
                      </div>
                    </div>
                    {names.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground/50 px-3 py-2">Nenhum arquivo selecionado</p>
                    ) : (
                      <div className="divide-y divide-border/30">
                        {names.map((name, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2">
                            <p className="text-xs text-muted-foreground truncate flex-1">{names.length > 1 ? `${idx + 1}. ` : ""}{name}</p>
                            <button type="button" onClick={() => {
                              const newFiles = [...(pendingFilesRef.current[key] ?? [])];
                              newFiles.splice(idx, 1);
                              pendingFilesRef.current = { ...pendingFilesRef.current, [key]: newFiles.length > 0 ? newFiles : [] };
                              setPendingNames(p => {
                                const n = [...(p[key] ?? [])]; n.splice(idx, 1);
                                return { ...p, [key]: n };
                              });
                            }} className="p-1 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors flex-shrink-0">
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </ArrastarArquivo>
                );
              })}
            </div>
          )}

          {/* Documentos — editar cliente: seção completa */}
          {!isNew && (
            <div className="space-y-3 pt-2 border-t border-border">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Documentos</p>
              {TIPOS.map(({ key, label, desc }) => {
                const tipoDocs = docs.filter(d => d.tipo === key);
                return (
                  <ArrastarArquivo key={key} className="rounded-xl border bg-background/50 border-border overflow-hidden"
                    desativado={key === "gt" || uploading === key}>
                    <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border/50">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className={`h-4 w-4 flex-shrink-0 ${tipoDocs.length > 0 ? "text-primary" : "text-muted-foreground"}`} />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{label}</p>
                          <p className="text-[10px] text-muted-foreground">{desc}</p>
                        </div>
                      </div>
                      {key !== "gt" && (
                        <div className="flex-shrink-0">
                          <input ref={refs[key]} type="file" accept="application/pdf,image/*" className="hidden"
                            onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(key, f); e.target.value = ""; }} />
                          <button onClick={() => refs[key].current?.click()} disabled={uploading === key}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-primary/10 hover:bg-primary/20 text-primary transition-colors disabled:opacity-50">
                            {uploading === key ? "..." : <><Plus className="h-3 w-3" />Adicionar</>}
                          </button>
                        </div>
                      )}
                    </div>
                    {key === "gt" ? (() => {
                      const grupos: Record<string, CartDoc[]> = {};
                      tipoDocs.forEach(d => { const g = d.nome_arma?.trim() || "Sem arma"; (grupos[g] ??= []).push(d); });
                      pendingArmas.forEach(a => { if (!grupos[a]) grupos[a] = []; });
                      const grupoEntries = Object.entries(grupos);
                      return (
                        <>
                          {/* input oculto para upload de GT */}
                          <input ref={refGtUpload} type="file" accept="application/pdf,image/*" className="hidden"
                            onChange={e => {
                              const f = e.target.files?.[0];
                              if (f && uploadingForArma) handleFile("gt", f, uploadingForArma);
                              e.target.value = "";
                            }} />
                          {grupoEntries.length === 0 ? (
                            <p className="text-[11px] text-muted-foreground/50 px-3 py-2">Nenhuma arma cadastrada</p>
                          ) : (
                            <div className="divide-y divide-border/30">
                              {grupoEntries.map(([arma, gtDocs]) => {
                                const expanded = expandedArmas[arma] ?? true;
                                return (
                                  <ArrastarArquivo key={arma} aceitar="application/pdf,image/*" desativado={uploading === "gt"}
                                    onArquivos={([f]) => { setUploadingForArma(arma); handleFile("gt", f, arma); }}>
                                    <div className="flex items-center">
                                      {renamingArma === arma ? (
                                        <input
                                          value={renameInput}
                                          onChange={e => setRenameInput(e.target.value)}
                                          onKeyDown={e => {
                                            if (e.key === "Enter") handleRenameArma(arma, renameInput, gtDocs);
                                            if (e.key === "Escape") setRenamingArma(null);
                                          }}
                                          onBlur={() => handleRenameArma(arma, renameInput, gtDocs)}
                                          autoFocus
                                          className="flex-1 px-3 py-2 text-xs font-semibold bg-transparent border-none focus:outline-none focus:ring-1 focus:ring-primary/30 rounded"
                                          placeholder="Nome da arma..."
                                        />
                                      ) : (
                                        <button
                                          onClick={() => setExpandedArmas(p => ({ ...p, [arma]: !expanded }))}
                                          className="flex-1 flex items-center gap-2 px-3 py-2 hover:bg-accent/30 transition-colors text-left">
                                          <span className="text-xs font-semibold text-foreground">🔫 {arma}</span>
                                          <span className="text-[10px] text-muted-foreground ml-auto">{expanded ? "▲" : "▼"} {gtDocs.length} GT{gtDocs.length !== 1 ? "s" : ""}</span>
                                        </button>
                                      )}
                                      <button
                                        onClick={() => { setRenamingArma(arma); setRenameInput(arma === "Sem arma" ? "" : arma); }}
                                        className="p-2 text-muted-foreground hover:text-primary transition-colors flex-shrink-0" title="Renomear arma">
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                    </div>
                                    {expanded && (
                                      <div className="divide-y divide-border/20 bg-muted/20">
                                        {[...gtDocs].sort((a,b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map((doc, i, sorted) => (
                                          <div key={doc.id}
                                            draggable
                                            onDragStart={() => { dragDocRef.current = doc.id; }}
                                            onDragOver={e => { e.preventDefault(); setDragOverDocId(doc.id); }}
                                            onDragLeave={() => setDragOverDocId(null)}
                                            onDrop={e => { e.preventDefault(); if (dragDocRef.current && dragDocRef.current !== doc.id) handleReorderGt(sorted, dragDocRef.current, doc.id); dragDocRef.current = null; setDragOverDocId(null); }}
                                            onDragEnd={() => { dragDocRef.current = null; setDragOverDocId(null); }}
                                            className={`flex items-start gap-1 ${dragOverDocId === doc.id ? "border-t-2 border-primary" : ""}`}>
                                            <span className="text-muted-foreground cursor-grab active:cursor-grabbing px-1 pt-3 select-none text-base leading-none" title="Arrastar para reordenar">⠿</span>
                                            <div className="flex-1 min-w-0">
                                              <DocItem doc={doc} index={i} total={sorted.length} onRemove={handleRemoveDoc} onSaveDatas={handleSaveDatas} hideArma />
                                            </div>
                                          </div>
                                        ))}
                                        <div className="px-4 py-2">
                                          <button
                                            onClick={() => { setUploadingForArma(arma); refGtUpload.current?.click(); }}
                                            disabled={uploading === "gt"}
                                            className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors disabled:opacity-50">
                                            <Plus className="h-3 w-3" />{uploading === "gt" && uploadingForArma === arma ? "Enviando..." : "Adicionar GT"}
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </ArrastarArquivo>
                                );
                              })}
                            </div>
                          )}
                          {/* Nova Arma */}
                          <div className="px-3 py-2 border-t border-border/30">
                            {addingArma ? (
                              <div className="flex items-center gap-2">
                                <input
                                  value={newArmaInput}
                                  onChange={e => setNewArmaInput(e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === "Enter" && newArmaInput.trim()) {
                                      const name = newArmaInput.trim();
                                      setPendingArmas(p => [...p, name]);
                                      setExpandedArmas(p => ({ ...p, [name]: true }));
                                      setNewArmaInput(""); setAddingArma(false);
                                    }
                                    if (e.key === "Escape") { setNewArmaInput(""); setAddingArma(false); }
                                  }}
                                  placeholder="Nome da arma (Enter para confirmar)"
                                  autoFocus
                                  className="flex-1 px-2 py-1 text-xs rounded border bg-background border-border focus:outline-none focus:ring-1 focus:ring-primary/30"
                                />
                                <button onClick={() => { setNewArmaInput(""); setAddingArma(false); }} className="text-xs text-muted-foreground hover:text-foreground">✕</button>
                              </div>
                            ) : (
                              <button onClick={() => setAddingArma(true)} className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors">
                                <Plus className="h-3 w-3" />Nova Arma
                              </button>
                            )}
                          </div>
                        </>
                      );
                    })() : tipoDocs.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground/50 px-3 py-2">Nenhum arquivo enviado</p>
                    ) : (
                      <div className="divide-y divide-border/30">
                        {tipoDocs.map((doc, i) => (
                          <DocItem key={doc.id} doc={doc} index={i} total={tipoDocs.length} onRemove={handleRemoveDoc} onSaveDatas={handleSaveDatas} />
                        ))}
                      </div>
                    )}
                  </ArrastarArquivo>
                );
              })}
            </div>
          )}
        </div>
        <div className="p-5 pt-0 flex gap-2 justify-end border-t border-border">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-border hover:bg-accent transition-colors">Cancelar</button>
          <button onClick={handleSave} disabled={saving || uploading !== null}
            className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 font-medium transition-colors disabled:opacity-60">
            {saving || uploading ? "Salvando..." : isNew ? "Cadastrar" : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CarteiraDIgital() {
  const [clientes, setClientes] = useState<CartCliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState("");
  const [dialog, setDialog] = useState<CartCliente | null | "novo">(null);
  // carteira aberta com um clique no cliente ou no documento
  const [painel, setPainel] = useState<{ id: string; tipo?: TipoKey } | null>(null);
  const [grupo, setGrupo] = useState<"todos" | "link" | "comtel" | "semtel">("todos");
  // separar por conta (2026-12-21, o usuário: as carteiras dos outros usuários separadas, com o nome de quem é)
  const [conta, setConta] = useState<string>("todas");
  const [nomesContas, setNomesContas] = useState<Map<string, string>>(new Map());
  const [euId, setEuId] = useState("");
  const marcaMinha = useMarca();
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEuId(data.user?.id || ""));
    supabase.rpc("nomes_contas" as never).then(({ data }) => {
      const m = new Map<string, string>();
      for (const r of ((data || []) as { owner_id: string; nome: string }[])) m.set(r.owner_id, r.nome);
      setNomesContas(m);
    });
  }, []);

  // Carteira paga por mês (2026-12-20, R$ 29,99): o Pix do cliente libera sozinho; aqui dá para liberar ou bloquear à mão
  const liberar30 = async (c: CartCliente) => {
    const base = c.paga_ate && new Date(c.paga_ate) > new Date() ? new Date(c.paga_ate) : new Date();
    // 30 dias, até o fim do dia em Manaus (UTC-4), igual ao Pix (2026-12-23; antes era todo dia 7)
    const loc = new Date(base.getTime() - 4 * 3600000);
    const novo = new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate() + 30, 27, 59, 59));
    if (!confirm(`Liberar a carteira de ${c.nome} até ${novo.toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}?`)) return;
    const { error } = await supabase.from("carteira_clientes").update({ paga_ate: novo.toISOString() } as never).eq("id", c.id);
    if (error) toast.error("Não consegui liberar: " + error.message); else { toast.success("Carteira liberada até " + novo.toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })); load(); }
  };
  // dias à mão (2026-12-20, o usuário: "uma forma de dias manual para dar mais alguns dias"): soma ao que já tem
  const darDias = async (c: CartCliente) => {
    const txt = prompt(`Quantos dias dar para a carteira de ${c.nome}?`, "7");
    if (txt === null) return;
    const dias = parseInt(txt.replace(/\D/g, ""), 10);
    if (!dias || dias < 1 || dias > 400) { toast.error("Digite um número de dias (1 a 400)."); return; }
    const base = c.paga_ate && new Date(c.paga_ate) > new Date() ? new Date(c.paga_ate) : new Date();
    const novo = new Date(base.getTime() + dias * 86400000);
    const { error } = await supabase.from("carteira_clientes").update({ paga_ate: novo.toISOString() } as never).eq("id", c.id);
    if (error) toast.error("Não consegui salvar: " + error.message);
    else { toast.success(`+${dias} ${dias === 1 ? "dia" : "dias"}: carteira liberada até ${novo.toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}`); load(); }
  };
  const bloquear = async (c: CartCliente) => {
    if (!confirm(`Bloquear a carteira de ${c.nome}? Ela fica só com a consulta do processo até pagar.`)) return;
    const { error } = await supabase.from("carteira_clientes").update({ paga_ate: null } as never).eq("id", c.id);
    if (error) toast.error("Não consegui bloquear: " + error.message); else { toast.success("Carteira bloqueada"); load(); }
  };

  const load = async () => {
    const { data: cs } = await supabase.from("carteira_clientes").select("id, codigo, nome, telefone, cpf, cpf_informado, paga_ate, origem, owner_id").order("nome");
    if (!cs) { setLoading(false); return; }
    const ids = cs.map(c => c.id);
    let ds: CartDoc[] | null = null;
    if (ids.length > 0) {
      const { data, error } = await supabase.from("carteira_docs")
        .select("id, carteira_cliente_id, tipo, arquivo_path, arquivo_nome, data_expedicao, data_validade, numero_serie, nome_arma, sort_order")
        .in("carteira_cliente_id", ids);
      if (error) {
        // fallback sem nome_arma caso a coluna ainda não exista no banco
        const { data: data2 } = await supabase.from("carteira_docs")
          .select("id, carteira_cliente_id, tipo, arquivo_path, arquivo_nome, data_expedicao, data_validade, numero_serie")
          .in("carteira_cliente_id", ids);
        ds = (data2 ?? []) as CartDoc[];
      } else {
        ds = (data ?? []) as CartDoc[];
      }
    } else {
      ds = [];
    }
    // telefone que falta na carteira mas existe no cadastro em Clientes Armas (mesmo CPF): a cobrança usa esse também
    const soNum = (v?: string | null) => String(v || "").replace(/\D/g, "");
    const { data: armas } = await supabase.from("declaracao_clientes").select("nome, cpf, telefone, owner_id");
    const telPorCpf = new Map(((armas || []) as { cpf?: string; telefone?: string }[]).filter(a => soNum(a.cpf) && soNum(a.telefone).length >= 10).map(a => [soNum(a.cpf), a.telefone!]));
    // cliente do link: de quem é o CPF que ele digitou, e se já existe outra carteira com o CPF dele
    const nomePorCpf = new Map(((armas || []) as { nome: string; cpf?: string; owner_id?: string }[]).filter(a => soNum(a.cpf)).map(a => [a.owner_id + soNum(a.cpf), a.nome]));
    const quantas = new Map<string, number>();
    for (const c of cs) if (soNum(c.cpf)) quantas.set(c.owner_id + soNum(c.cpf), (quantas.get(c.owner_id + soNum(c.cpf)) || 0) + 1);
    // última mensagem da carteira mandada pelo WhatsApp (oferta ou cobrança), para mostrar ao lado do nome
    const { data: envios } = await supabase.from("carteira_cobrancas" as never).select("carteira_id, etapa, enviada_em").order("enviada_em", { ascending: false });
    const ultimoEnvio = new Map<string, { etapa: string; em: string }>();
    for (const e of ((envios || []) as { carteira_id: string; etapa: string; enviada_em: string }[])) if (!ultimoEnvio.has(e.carteira_id)) ultimoEnvio.set(e.carteira_id, { etapa: e.etapa, em: e.enviada_em });
    setClientes(cs.map(c => ({ ...c, nomeArmas: c.cpf_informado ? nomePorCpf.get(c.owner_id + soNum(c.cpf_informado)) : undefined,
      duas: c.origem === "link" && (quantas.get(c.owner_id + soNum(c.cpf)) || 0) > 1, telArmas: soNum(c.cpf) ? telPorCpf.get(soNum(c.cpf)) : undefined, envio: ultimoEnvio.get(c.id), docs: ds!.filter(d => d.carteira_cliente_id === c.id) })));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  // Vindo do botão da carteira no card do cliente (Clientes Armas): ?editar=<id da carteira> abre a carteira
  // para editar; ?novo=<id do cliente> abre "Novo Cliente" já com o cliente escolhido
  const [params, setParams] = useSearchParams();
  const [preset, setPreset] = useState<SinarmCliente | null>(null);
  useEffect(() => {
    if (loading) return;
    const editar = params.get("editar"), novo = params.get("novo");
    if (!editar && !novo) return;
    setParams({}, { replace: true });
    if (editar) {
      const c = clientes.find(x => x.id === editar);
      if (c) setDialog(c); else toast.error("Carteira não encontrada.");
    } else if (novo) {
      supabase.from("declaracao_clientes").select("id, nome, cpf, telefone").eq("id", novo).maybeSingle()
        .then(({ data }) => { setPreset((data as SinarmCliente) ?? null); setDialog("novo"); });
    }
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // cliente do link: liga a carteira ao processo dele em Clientes Armas (e junta com a carteira automática, se houver)
  const ligar = async (c: CartCliente) => {
    if (!confirm(c.duas ? `Juntar as duas carteiras de ${c.nome}? Os documentos ficam todos nesta, e o link antigo continua abrindo.`
      : `${c.nome} é o mesmo cliente que ${c.nomeArmas}, de Clientes Armas? Ele vai passar a ver o processo na carteira.`)) return;
    const { data, error } = await supabase.rpc("ligar_carteira" as never, { p_id: c.id } as never);
    const r = data as { ok?: boolean; erro?: string } | null;
    if (error || !r?.ok) toast.error("Não consegui ligar: " + (r?.erro || error?.message)); else { toast.success("Carteira ligada ao processo."); load(); }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Remover este cliente e todos os documentos?")) return;
    await supabase.from("carteira_clientes").delete().eq("id", id);
    setClientes(c => c.filter(x => x.id !== id));
    toast.success("Cliente removido.");
  };

  // grupos (2026-12-21, o usuário: separar os do link, os que já têm número e os que falta cadastrar o número)
  const temTel = (c: CartCliente) => String(c.telefone || "").replace(/\D/g, "").length >= 10 || !!c.telArmas;
  const GRUPOS: { key: typeof grupo; label: string; teste: (c: CartCliente) => boolean }[] = [
    { key: "todos", label: "Todos", teste: () => true },
    { key: "link", label: "🔗 Pelo link", teste: c => c.origem === "link" },
    { key: "comtel", label: "📱 Com número", teste: temTel },
    { key: "semtel", label: "⚠️ Falta número", teste: c => !temTel(c) },
  ];
  // cada conta tem o seu link de cadastro (com a logo dela); o da Passarinho é o curto
  const ehPassarinho = euId === "20021508-9edb-4f51-868d-75ebb2ae0215";
  // parceiro nunca copia a oferta com o nome da Passarinho (marca ainda carregando ou não cadastrada)
  const copiarOferta = () => {
    if (!ehPassarinho && !marcaMinha.propria) { toast.error("Não achei o nome da sua assessoria. Tente de novo ou cadastre em Configurações → Minha marca."); return; }
    navigator.clipboard.writeText(ofertaComLink(marcaMinha.nome, linkCadastro)).then(() => toast.success("Oferta copiada com o seu link. É só colar no WhatsApp.")).catch(() => toast.error("Não consegui copiar. Tente de novo."));
  };
  const linkCadastro = ehPassarinho ? "https://rwinvestimentos.com.br/carteira-cac" : `https://rwinvestimentos.com.br/carteira-cac/${nomeNoLink(euId)}`;
  const daConta = (c: CartCliente) => conta === "todas" || (conta === "minhas" ? c.owner_id === euId : c.owner_id === conta);
  const outrasContas = [...new Set(clientes.map(c => c.owner_id).filter(o => o && o !== euId))] as string[];
  const nomeConta = (o?: string) => (o && nomesContas.get(o)) || "Outra conta";
  // sempre os pagos primeiro; dentro de cada parte, ordem alfabética (2026-12-22, o usuário pediu)
  const estaPaga = (c: CartCliente) => !!c.paga_ate && new Date(c.paga_ate) > new Date();
  const filtrados = clientes.filter(c => daConta(c) && (GRUPOS.find(g => g.key === grupo)?.teste ?? (() => true))(c) && casaComBusca(c.nome, c.cpf, busca))
    .sort((a, b) => Number(estaPaga(b)) - Number(estaPaga(a)) || a.nome.trim().localeCompare(b.nome.trim(), "pt-BR", { sensitivity: "base" }));

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto">
      <div className="flex flex-wrap items-center justify-between mb-5 gap-3">
        <div className="flex items-center gap-3">
          <Wallet className="h-5 w-5 text-primary flex-shrink-0" />
          <div>
            <h1 className="text-lg font-bold leading-tight">CAC em Dia</h1>
            <p className="text-xs text-muted-foreground">CR · CRAF da Arma · GT</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {/* link aberto de cadastro da Carteira CAC (2026-12-21): para quem ainda não é cliente */}
          {euId && <>
          <button onClick={copiarOferta}
            title="Copia a mensagem de oferta com o seu nome e o seu link, pronta para colar no WhatsApp"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-primary/40 text-primary text-xs font-semibold hover:bg-primary/10 transition-colors">
            <Copy className="h-3.5 w-3.5" />Copiar oferta
          </button>
          {/* abrir o link de cadastro direto (2026-12-21, o usuário pediu copiar E abrir) */}
          <a href={linkCadastro} target="_blank" rel="noopener noreferrer" title="Abrir a página de cadastro do CAC em Dia"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-primary/40 text-primary text-xs font-semibold hover:bg-primary/10 transition-colors">
            <ExternalLink className="h-3.5 w-3.5" />Abrir
          </a>
          </>}
          <button onClick={() => setDialog("novo")}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors">
            <Plus className="h-3.5 w-3.5" />Novo Cliente
          </button>
        </div>
      </div>

      {!loading && <PedidosRenovacao clientes={clientes} />}
      <input placeholder="Buscar cliente..." value={busca} onChange={e => setBusca(e.target.value)}
        className="w-full mb-3 px-3 py-2 text-sm rounded-lg border bg-card border-border focus:outline-none focus:ring-2 focus:ring-primary/30" />
      {outrasContas.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {[{ key: "todas", label: "Todas as contas" }, { key: "minhas", label: "🏠 Minhas" }, ...outrasContas.map(o => ({ key: o, label: "👥 " + nomeConta(o) }))].map(k => {
            const n = clientes.filter(c => k.key === "todas" || (k.key === "minhas" ? c.owner_id === euId : c.owner_id === k.key)).length;
            return (
              <button key={k.key} onClick={() => setConta(k.key)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${conta === k.key ? "border-violet-400 bg-violet-500/15 text-violet-300" : "border-border text-muted-foreground hover:text-foreground"}`}>
                {k.label} <span className="opacity-70">({n})</span>
              </button>
            );
          })}
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-1.5">
        {GRUPOS.map(g => {
          const n = clientes.filter(c => daConta(c) && g.teste(c)).length;
          return (
            <button key={g.key} onClick={() => setGrupo(g.key)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${grupo === g.key ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
              {g.label} <span className="opacity-70">({n})</span>
            </button>
          );
        })}
      </div>
      {grupo === "semtel" && <p className="-mt-2 mb-3 text-xs text-muted-foreground">Estes não recebem a cobrança nem a oferta pelo WhatsApp. Cadastre o número no ✏️ de cada um.</p>}

      {loading ? (
        <p className="text-muted-foreground text-sm text-center py-10">Carregando...</p>
      ) : filtrados.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Wallet className="h-10 w-10 mx-auto mb-3 opacity-20" />
          <p className="text-sm">Nenhum cliente no CAC em Dia.</p>
          <p className="text-xs mt-1">Clique em "Novo Cliente" para começar.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtrados.map(c => {
            const docsOk = TIPOS.filter(t => c.docs?.some(d => d.tipo === t.key));
            return (
              <div key={c.id} className="p-3 rounded-xl border bg-card border-border hover:border-primary/30 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button onClick={() => setPainel({ id: c.id })} title="Abrir a carteira" className="min-w-0 truncate text-left text-sm font-medium hover:text-primary hover:underline">{c.nome}</button>
                      {c.owner_id && euId && c.owner_id !== euId && (
                        <span className="shrink-0 rounded border border-violet-400/40 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">👥 {nomeConta(c.owner_id)}</span>
                      )}
                      {/* mensagem da carteira já mandada pelo WhatsApp (2026-12-21, o usuário pediu para saber ao lado do nome) */}
                      {c.envio && (
                        <span title={`Mandada pelo WhatsApp em ${new Date(c.envio.em).toLocaleString("pt-BR", { timeZone: "America/Manaus" })}`}
                          className="shrink-0 rounded border border-green-500/40 bg-green-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-green-400">
                          📨 {({ oferta: "Oferta", antes: "Cobrança (3 dias antes)", dia: "Cobrança (no dia)", depois: "Cobrança (vencida)" } as Record<string, string>)[c.envio.etapa] || "Mensagem"} enviada {new Date(c.envio.em).toLocaleDateString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit" })}
                        </span>
                      )}
                    </div>
                    {c.telefone
                      ? <p className="text-xs text-muted-foreground">{c.telefone}{c.origem === "link" && <span className="ml-1.5 rounded border border-sky-500/40 bg-sky-500/10 px-1 text-[10px] font-semibold text-sky-400">pelo link</span>}</p>
                      : c.telArmas
                        ? <p className="text-xs text-muted-foreground">{c.telArmas} <span className="text-[10px] opacity-70">(do cadastro Clientes Armas)</span></p>
                        : <p className="text-xs font-semibold text-amber-500">⚠️ Sem número de WhatsApp</p>}
                    {(c.duas || (c.nomeArmas && !c.cpf)) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-2 text-xs">
                        <span className="min-w-0 flex-1 basis-40">{c.duas ? "Este cliente tem duas carteiras com o mesmo CPF." : <>Digitou o CPF de <b>{c.nomeArmas}</b>, com outro celular. Confirme com ele.</>}</span>
                        <button onClick={() => ligar(c)} className="rounded-md bg-sky-500/20 px-2.5 py-1.5 font-semibold text-sky-300 hover:bg-sky-500/30">{c.duas ? "Juntar" : "É ele mesmo"}</button>
                      </div>
                    )}
                    {(() => {
                      const paga = estaPaga(c);
                      return (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className={`rounded border px-1.5 py-0.5 font-semibold ${paga ? "border-green-500/40 bg-green-500/10 text-green-400" : "border-red-500/40 bg-red-500/10 text-red-400"}`}>
                            {paga ? `Paga até ${new Date(c.paga_ate!).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}` : "Não paga (só processo)"}
                          </span>
                          <button onClick={() => liberar30(c)} className="rounded border px-1.5 py-0.5 text-muted-foreground hover:border-primary/40 hover:text-primary">+30 dias</button>
                          <button onClick={() => darDias(c)} className="rounded border px-1.5 py-0.5 text-muted-foreground hover:border-primary/40 hover:text-primary">+ dias…</button>
                          {paga && <button onClick={() => bloquear(c)} className="rounded border px-1.5 py-0.5 text-muted-foreground hover:border-red-500/40 hover:text-red-400">Bloquear</button>}
                        </div>
                      );
                    })()}
                    <div className="flex gap-1 mt-1.5 flex-wrap">
                      {TIPOS.map(t => {
                        const ok = c.docs?.some(d => d.tipo === t.key);
                        return (
                          <button key={t.key} onClick={() => setPainel({ id: c.id, tipo: t.key })} title={ok ? `Abrir e editar: ${t.desc}` : `Colocar: ${t.desc}`}
                            className={`text-[11px] font-semibold px-2 py-1 rounded border transition-colors ${ok ? "text-primary bg-primary/10 border-primary/30 hover:bg-primary/25" : "text-muted-foreground/60 bg-muted/20 border-muted/20 hover:border-primary/40 hover:text-primary"}`}>
                            {ok ? "" : "+ "}{t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 flex-shrink-0">
                    <CopyLinkBtn clienteId={c.codigo || c.id} />
                    <button onClick={() => setDialog(c)} className="p-1.5 rounded text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors" title="Editar">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => handleDelete(c.id)} className="p-1.5 rounded text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Remover">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {painel && clientes.some(c => c.id === painel.id) && (
        <PainelCarteira key={painel.id} cliente={clientes.find(c => c.id === painel.id)!} tipoInicial={painel.tipo}
          onMudou={m => setClientes(l => l.map(c => (c.id === painel.id ? { ...c, ...m } : c)))} onClose={() => setPainel(null)} />
      )}

      {dialog !== null && (
        <ClienteDialog
          cliente={dialog === "novo" ? null : dialog}
          preset={dialog === "novo" ? preset : null}
          onClose={() => { setDialog(null); setPreset(null); }}
          onSaved={() => { load(); if (dialog === "novo") { setDialog(null); setPreset(null); } }}
        />
      )}
    </div>
  );
}
