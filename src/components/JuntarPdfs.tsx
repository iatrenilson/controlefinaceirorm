import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowLeft, ArrowUp, Download, FileText, Paperclip, Trash2, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { juntarArquivos, paginasDoArquivo } from "@/lib/juntarPdfs";
import { cn } from "@/lib/utils";

type Item = { id: number; file: File; paginas: string[] | null; erro?: boolean };
const ACEITA = ".pdf,.jpg,.jpeg,.png";
// uma cor por arquivo, para ver de qual PDF é cada página
const CORES = ["border-sky-400 text-sky-300", "border-amber-400 text-amber-300", "border-emerald-400 text-emerald-300", "border-fuchsia-400 text-fuchsia-300"];
let proximoId = 1;

// "Juntar PDFs assinados": mostra as páginas na ordem em que vão ficar e junta em um PDF só. Com onPronto, entrega o PDF
// para anexar no cadastro do cliente; sem ele, baixa.
export function JuntarPdfs({ iniciais, onPronto, onFechar }: {
  iniciais?: File[]; onPronto?: (f: File) => Promise<void>; onFechar: () => void;
}) {
  const [itens, setItens] = useState<Item[]>([]);
  const [nome, setNome] = useState("Documentos juntos");
  const [juntando, setJuntando] = useState(false);
  const [ampliada, setAmpliada] = useState<{ url: string; titulo: string } | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const iniciou = useRef(false);

  const incluir = async (files: File[]) => {
    const novos: Item[] = files.map(file => ({ id: proximoId++, file, paginas: null }));
    setItens(v => [...v, ...novos]);
    for (const n of novos) {
      let pronto: Partial<Item>;
      try { pronto = { paginas: await paginasDoArquivo(n.file) }; }
      catch { pronto = { paginas: [], erro: true }; }
      setItens(v => v.map(x => x.id === n.id ? { ...x, ...pronto } : x));
    }
  };
  useEffect(() => {
    if (iniciou.current) return;
    iniciou.current = true;
    if (iniciais?.length) void incluir(iniciais);
  }, [iniciais]);

  const mover = (i: number, d: number) => setItens(v => {
    const n = [...v];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    return n;
  });
  const juntar = async () => {
    setJuntando(true);
    try {
      const nomeArq = `${nome.trim().replace(/\.pdf$/i, "").replace(/[/\\?%*:|"<>]/g, "-") || "Documentos juntos"}.pdf`;
      const { file } = await juntarArquivos(itens.map(i => i.file), nomeArq);
      if (onPronto) await onPronto(file);
      else {
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url; a.download = nomeArq; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        toast.success("PDF único baixado!");
      }
      onFechar();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não consegui juntar os PDFs."); }
    finally { setJuntando(false); }
  };

  // páginas na ordem final, numeradas de ponta a ponta
  const paginas = itens.flatMap((it, i) => (it.paginas ?? []).map(url => ({ url, arquivo: i, nome: it.file.name })));
  const abrindo = itens.some(i => !i.paginas);
  const cor = (i: number) => CORES[i % CORES.length];

  return (
    <Dialog open onOpenChange={v => { if (v || juntando) return; if (ampliada) setAmpliada(null); else onFechar(); }}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto grid-cols-[minmax(0,1fr)]" onInteractOutside={e => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="text-sm flex items-center gap-2"><FileText className="h-4 w-4 text-primary" />{ampliada ? ampliada.titulo : "Juntar PDFs assinados"}</DialogTitle>
        </DialogHeader>
        {ampliada ? (
          <>
            <Button type="button" variant="outline" size="sm" className="justify-self-start gap-1.5" onClick={() => setAmpliada(null)}><ArrowLeft className="h-4 w-4" />Voltar</Button>
            <img src={ampliada.url} alt={ampliada.titulo} className="w-full rounded bg-white" />
          </>
        ) : (
          <>
            <ArrastarArquivo onArquivos={incluir} aceitar={ACEITA} varios desativado={juntando}>
              <button type="button" disabled={juntando} onClick={() => ref.current?.click()}
                className={cn("w-full flex items-center justify-center gap-2 rounded-lg border border-dashed border-primary/40 px-3 text-xs text-primary hover:bg-primary/5", itens.length ? "py-2.5" : "py-6")}>
                <Upload className="h-4 w-4" />{itens.length ? "Acrescentar outro PDF" : "Clique ou arraste os PDFs para cá"}
              </button>
            </ArrastarArquivo>
            <input ref={ref} type="file" accept={ACEITA} multiple className="hidden"
              onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (fs.length) void incluir(fs); }} />
            {itens.map((it, i) => (
              <div key={it.id} className={cn("flex items-center gap-2 rounded-lg border-l-4 bg-muted/20 px-2 py-1.5", cor(i))}>
                <span className="w-4 text-right text-xs font-semibold">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-foreground" title={it.file.name}>{it.file.name}</p>
                  <p className={cn("text-[10px]", it.erro ? "text-destructive" : "text-muted-foreground")}>
                    {it.erro ? "Não consegui mostrar as páginas deste arquivo" : !it.paginas ? "Abrindo..." : it.paginas.length === 1 ? "1 página" : `${it.paginas.length} páginas`}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-foreground" title="Colocar antes" disabled={i === 0 || juntando} onClick={() => mover(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-foreground" title="Colocar depois" disabled={i === itens.length - 1 || juntando} onClick={() => mover(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" title="Tirar" disabled={juntando} onClick={() => setItens(v => v.filter(x => x.id !== it.id))}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            {paginas.length > 0 && (
              <div>
                <p className="mb-2 text-xs text-muted-foreground">Vai ficar assim. Clique em uma página para ver grande.</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {paginas.map((p, n) => (
                    <button key={n} type="button" title={p.nome} onClick={() => setAmpliada({ url: p.url, titulo: `Página ${n + 1}` })} className={cn("text-center", cor(p.arquivo))}>
                      <img src={p.url} alt={`Página ${n + 1}`} className="aspect-[210/297] w-full rounded border-2 border-inherit bg-white object-contain" />
                      <span className="mt-1 block text-xs font-semibold">Página {n + 1}</span>
                      <span className="block truncate text-[10px] text-muted-foreground">{p.nome}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!onPronto && itens.length > 0 && (
              <div className="space-y-1">
                <Label className="text-xs">Nome do arquivo</Label>
                <Input value={nome} onChange={e => setNome(e.target.value)} disabled={juntando} />
              </div>
            )}
            <Button type="button" onClick={juntar} disabled={itens.length < (onPronto ? 1 : 2) || abrindo || juntando} className="gap-2">
              {onPronto ? <Paperclip className="h-4 w-4" /> : <Download className="h-4 w-4" />}
              {juntando ? "Juntando..." : onPronto ? "Juntar e anexar" : "Juntar e baixar"}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
