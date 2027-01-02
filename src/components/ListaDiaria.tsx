// Lista dos dias pagos do empréstimo diário (2026-12-29): a mesma mensagem que ele fazia na mão, com ✅ ❌ ⏳. O comprovante
// do Pix que chega no WhatsApp marca o dia sozinho e a lista volta para quem pagou; dia sem pagamento: cobrança em texto às 9h do dia
// seguinte (desde 2027-01-02, antes era a lista com ❌). As regras estão no banco: supabase/migrations/20261229090000_listas_diarias_pix.sql. Não mexe no saldo.
import { useCallback, useEffect, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { ListChecks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoTelefone } from "@/components/CampoTelefone";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { getSafeErrorMessage } from "@/lib/safe-error";
import { telefoneOk, vaiParaCarlos } from "@/components/AvisosCarlos";
import { cn } from "@/lib/utils";

type Modo = "desligado" | "teste" | "ligado";
interface Lista { cliente_id: string; modo: Modo; telefone: string; recebedor: string; valor: number; primeiro: string; total: number; pagos: string[]; x_ate: string | null; conta_de?: string | null; grupo?: string | null; pula_domingo?: boolean; olhado_em: string | null; }
interface Comprovante { id: string; valor: number | null; pago_em: string | null; motivo: string; criada_em: string; }
interface Props { cliente: { id: string; nome: string; telefone: string; dias: number; valor: number; inicio: string }; userId: string; onFechar: () => void; }

const MODOS: { id: Modo; nome: string; oque: string }[] = [
  { id: "desligado", nome: "Desligado", oque: "Não lê comprovante e não manda nada." },
  { id: "teste", nome: "Teste", oque: "Lê o comprovante, marca o dia e avisa você. Não manda nada no WhatsApp." },
  { id: "ligado", nome: "Ligado", oque: "Lê, marca e manda a lista sozinho. Dia sem pagamento: cobrança em texto às 9h do dia seguinte." },
];
const iso = (d: Date) => format(d, "yyyy-MM-dd");
// os dias da lista (a mesma conta de lista_diaria_dias, no banco): a do grupo pula o domingo
const diasDa = (l: Lista) => {
  const r: string[] = [];
  for (let d = parseISO(l.primeiro); r.length < l.total; d = addDays(d, 1)) if (!l.pula_domingo || d.getDay() !== 0) r.push(iso(d));
  return r;
};
const reais = (v: number) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hojeManaus = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
const tabela = (t: string) => supabase.from(t as any) as any;

export function ListaDiaria({ cliente, userId, onFechar }: Props) {
  const { toast } = useToast();
  const [l, setL] = useState<Lista | null>(null);
  const [nova, setNova] = useState(false);
  const [conferir, setConferir] = useState<Comprovante[]>([]);
  const [salvando, setSalvando] = useState(false);
  const erro = useCallback((titulo: string, e: unknown) => toast({ title: titulo, description: getSafeErrorMessage(e), variant: "destructive" }), [toast]);

  const ler = useCallback(async () => {
    const [a, b] = await Promise.all([
      tabela("listas_diarias").select("*").eq("cliente_id", cliente.id).maybeSingle(),
      tabela("comprovantes_pix").select("id,valor,pago_em,motivo,criada_em").eq("cliente_id", cliente.id).eq("situacao", "conferir").order("criada_em"),
    ]);
    if (a.error || b.error) { erro("Não consegui abrir a lista", a.error || b.error); return; }
    setConferir(b.data ?? []);
    if (a.data) { setL({ ...a.data, valor: Number(a.data.valor) }); setNova(false); return; }
    let telefone = cliente.telefone || "";
    if (vaiParaCarlos(cliente.nome)) {
      const { data } = await tabela("emprestimo_cobranca_config").select("telefone_carlos").eq("user_id", userId).maybeSingle();
      telefone = data?.telefone_carlos ?? "";
    }
    setNova(true);
    setL({ cliente_id: cliente.id, modo: "desligado", telefone, recebedor: "", valor: Math.round(cliente.valor * 100) / 100, primeiro: iso(addDays(parseISO(cliente.inicio), 1)), total: cliente.dias, pagos: [], x_ate: null, olhado_em: null });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente.id, userId]);
  useEffect(() => { ler(); }, [ler]);

  const gravar = async (muda: Partial<Lista>) => {
    if (!l) return;
    const n = { ...l, ...muda };
    if (n.modo !== "desligado") {
      if (!telefoneOk(n.telefone)) { toast({ title: "Falta o WhatsApp de quem paga", description: "Coloque o número com o DDD.", variant: "destructive" }); return; }
      if (n.recebedor.trim().length < 5) { toast({ title: "Falta o nome de quem recebe o Pix", description: "É o nome que aparece em Destino, no comprovante.", variant: "destructive" }); return; }
    }
    const ligando = l.modo === "desligado" && n.modo !== "desligado";
    const linha: Record<string, unknown> = { cliente_id: n.cliente_id, modo: n.modo, telefone: n.telefone.trim(), recebedor: n.recebedor.trim(), valor: n.valor, primeiro: n.primeiro, total: n.total, pagos: n.pagos, x_ate: n.x_ate };
    // ligou agora: comprovante de antes não conta, e o ❌ dos dias que já passaram não é mandado
    if (ligando) { linha.desde = new Date().toISOString(); linha.x_ate = iso(addDays(parseISO(hojeManaus()), -1)); linha.olhado_em = null; }
    setSalvando(true);
    // só o que mudou, para não desfazer uma baixa que entrou enquanto a tela estava aberta
    const campos = Object.fromEntries(Object.entries(linha).filter(([k]) => k in muda || (ligando && ["desde", "x_ate", "olhado_em", "telefone", "recebedor"].includes(k)) || (k === "modo" && "modo" in muda)));
    const { error } = nova ? await tabela("listas_diarias").insert(linha) : await tabela("listas_diarias").update(campos).eq("cliente_id", l.cliente_id);
    setSalvando(false);
    if (error) { erro("Não salvou", error); return; }
    await ler();
  };
  const tocarDia = async (dia: string) => {
    if (!l || salvando) return;
    // lê de novo antes: um comprovante pode ter dado baixa agora
    let pagos = l.pagos;
    if (!nova) { const { data, error } = await tabela("listas_diarias").select("pagos").eq("cliente_id", l.cliente_id).maybeSingle(); if (error) { erro("Não salvou", error); return; } pagos = data?.pagos ?? pagos; }
    await gravar({ pagos: l.pagos.includes(dia) ? pagos.filter(d => d !== dia) : [...new Set([...pagos, dia])].sort() });
  };
  const resolver = async (id: string, pago: boolean) => {
    setSalvando(true);
    const { data, error } = await supabase.rpc("comprovante_resolver" as any, { p_id: id, p_pago: pago } as any);
    setSalvando(false);
    if (error || !(data as any)?.ok) { erro("Não consegui marcar", error || new Error("tente de novo")); return; }
    toast({ title: pago ? "Dia marcado como pago ✅" : "Certo, não é pagamento", description: (data as any).enviou ? "A lista foi para quem pagou." : undefined });
    ler();
  };
  const enviarAgora = async () => {
    setSalvando(true);
    const { data, error } = await supabase.rpc("lista_diaria_enviar" as any, { p_cliente: cliente.id } as any);
    setSalvando(false);
    if (error || !data) erro("Não enviou", error || new Error("confira o telefone")); else toast({ title: "A lista vai sair no WhatsApp" });
  };

  const [confirma, setConfirma] = useState(false);
  return (
    <Dialog open onOpenChange={o => { if (!o) onFechar(); }}>
      <DialogContent className="w-[94vw] sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ListChecks className="h-5 w-5 text-primary" /> Dias pagos</DialogTitle>
          <DialogDescription>{cliente.nome}. Toque em um dia para marcar ou desmarcar. Não muda o saldo nem as parcelas de Empréstimos.</DialogDescription>
        </DialogHeader>
        {!l ? <p className="text-sm text-muted-foreground">Carregando...</p> : <>
          {conferir.map(c => (
            <div key={c.id} className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-3 text-sm space-y-2">
              <p><b>Comprovante para conferir{c.valor ? ` de R$ ${reais(Number(c.valor))}` : ""}</b>, recebido {format(parseISO(c.criada_em), "dd/MM 'às' HH:mm")}. Motivo: {c.motivo}.</p>
              <div className="flex gap-2">
                <Button size="sm" disabled={salvando} onClick={() => resolver(c.id, true)}>É pagamento</Button>
                <Button size="sm" variant="outline" disabled={salvando} onClick={() => resolver(c.id, false)}>Não é</Button>
              </div>
            </div>
          ))}
          <div className="rounded-lg border p-3">
            <p className="text-sm font-semibold mb-1">{l.total}x{reais(l.valor)}💰{l.pula_domingo ? " · sem domingo" : ""}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
              {diasDa(l).map((d, i) => (
                <button key={d} type="button" disabled={salvando} onClick={() => tocarDia(d)}
                  className="flex items-center justify-between rounded px-2 py-1 text-sm hover:bg-muted text-left">
                  <span>{i + 1}°. {format(parseISO(d), "dd/MM/yyyy")}</span>
                  <span>{l.pagos.includes(d) ? "✅" : l.x_ate && d <= l.x_ate && d >= (l.conta_de || l.primeiro) ? "❌" : "⏳"}</span>
                </button>
              ))}
            </div>
          </div>
          {l.conta_de && l.conta_de > l.primeiro && <p className="text-xs text-muted-foreground">O comprovante e o ❌ valem do dia {format(parseISO(l.conta_de), "dd/MM")} em diante. Os dias antes, marque na mão.</p>}
          <div className="space-y-1.5">
            <Label htmlFor="ld-tel">WhatsApp de quem paga</Label>
            <CampoTelefone id="ld-tel" value={l.telefone} onChange={v => setL({ ...l, telefone: v })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ld-rec">Quem recebe o Pix (nome que sai no comprovante)</Label>
            <Input id="ld-rec" value={l.recebedor} onChange={e => setL({ ...l, recebedor: e.target.value })} />
          </div>
          <Button variant="outline" size="sm" disabled={salvando} onClick={() => gravar({ telefone: l.telefone, recebedor: l.recebedor })}>Salvar telefone e nome</Button>
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">Comprovante no WhatsApp</p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {MODOS.map(m => (
                <button key={m.id} type="button" aria-pressed={l.modo === m.id} disabled={salvando} onClick={() => { if (l.modo !== m.id) gravar({ modo: m.id }); }}
                  className={cn("rounded-md py-1.5 text-sm", l.modo === m.id ? "bg-background font-semibold shadow" : "text-muted-foreground")}>{m.nome}</button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{MODOS.find(m => m.id === l.modo)!.oque}</p>
            {l.modo !== "desligado" && <p className="text-xs text-muted-foreground">{l.olhado_em ? `WhatsApp conferido às ${format(parseISO(l.olhado_em), "HH:mm 'de' dd/MM")}.` : "O WhatsApp ainda não foi conferido."}</p>}
          </div>
          {!nova && (confirma
            ? <div className="flex gap-2"><Button size="sm" disabled={salvando} onClick={() => { setConfirma(false); enviarAgora(); }}>Sim, enviar agora</Button><Button size="sm" variant="outline" onClick={() => setConfirma(false)}>Cancelar</Button></div>
            : <Button size="sm" variant="outline" disabled={salvando} onClick={() => setConfirma(true)}>Mandar a lista agora</Button>)}
        </>}
      </DialogContent>
    </Dialog>
  );
}
