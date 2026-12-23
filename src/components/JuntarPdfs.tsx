import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Download, FileText, ShieldCheck, Trash2, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { juntarArquivos, pdfAssinado } from "@/lib/juntarPdfs";

type Item = { id: number; file: File; assinado: boolean };
const ACEITA = ".pdf,.jpg,.jpeg,.png";
let proximoId = 1;

// Ferramenta "Juntar PDFs assinados": vários PDFs viram um só, com os originais assinados guardados dentro
export function JuntarPdfs({ aberto, onFechar }: { aberto: boolean; onFechar: () => void }) {
  const [itens, setItens] = useState<Item[]>([]);
  const [nome, setNome] = useState("Documentos juntos");
  const [juntando, setJuntando] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  const incluir = async (files: File[]) => {
    try {
      const novos = await Promise.all(files.map(async file => ({
        id: proximoId++, file, assinado: pdfAssinado(new Uint8Array(await file.arrayBuffer())) })));
      setItens(v => [...v, ...novos]);
    } catch { toast.error("Não consegui ler o arquivo. Tente de novo."); }
  };
  const mover = (i: number, d: number) => setItens(v => {
    const n = [...v];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    return n;
  });
  const juntar = async () => {
    setJuntando(true);
    try {
      const nomeArq = `${nome.trim().replace(/\.pdf$/i, "").replace(/[/\\?%*:|"<>]/g, "-") || "Documentos juntos"}.pdf`;
      const { file, assinados } = await juntarArquivos(itens.map(i => i.file), nomeArq);
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url; a.download = nomeArq; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast.success("PDF único baixado!", { description: assinados ? "Os originais assinados estão nos anexos dele." : undefined });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não consegui juntar os PDFs."); }
    finally { setJuntando(false); }
  };

  return (
    <Dialog open={aberto} onOpenChange={v => { if (!v && !juntando) { setItens([]); onFechar(); } }}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)]" onInteractOutside={e => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="text-sm flex items-center gap-2"><FileText className="h-4 w-4 text-primary" />Juntar PDFs assinados</DialogTitle>
        </DialogHeader>
        <ArrastarArquivo onArquivos={incluir} aceitar={ACEITA} varios desativado={juntando}>
          <button type="button" disabled={juntando} onClick={() => ref.current?.click()}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-dashed border-primary/40 px-3 py-5 text-xs text-primary hover:bg-primary/5">
            <Upload className="h-4 w-4" />Clique ou arraste os PDFs para cá
          </button>
        </ArrastarArquivo>
        <input ref={ref} type="file" accept={ACEITA} multiple className="hidden"
          onChange={e => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (fs.length) incluir(fs); }} />
        {itens.map((it, i) => (
          <div key={it.id} className="flex items-center gap-2 rounded-lg bg-muted/20 px-2 py-1.5">
            <span className="w-4 text-right text-xs text-muted-foreground">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs" title={it.file.name}>{it.file.name}</p>
              {it.assinado && <p className="flex items-center gap-1 text-[10px] text-green-400"><ShieldCheck className="h-3 w-3" />Assinado: o original vai guardado dentro</p>}
            </div>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" title="Subir" disabled={i === 0 || juntando} onClick={() => mover(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" title="Descer" disabled={i === itens.length - 1 || juntando} onClick={() => mover(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" title="Tirar" disabled={juntando} onClick={() => setItens(v => v.filter(x => x.id !== it.id))}><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        ))}
        <div className="space-y-1">
          <Label className="text-xs">Nome do arquivo</Label>
          <Input value={nome} onChange={e => setNome(e.target.value)} disabled={juntando} />
        </div>
        {itens.some(i => i.assinado) && (
          <p className="text-[11px] text-amber-300">A assinatura não vale nas páginas juntas. Ela continua valendo nos originais, que vão anexados dentro do PDF. Guarde também os arquivos originais.</p>
        )}
        <Button type="button" onClick={juntar} disabled={itens.length < 2 || juntando} className="gap-2">
          <Download className="h-4 w-4" />{juntando ? "Juntando..." : "Juntar e baixar"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
