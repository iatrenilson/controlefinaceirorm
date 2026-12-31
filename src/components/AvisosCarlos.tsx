// Cobrança automática dos empréstimos no WhatsApp (2026-12-27): avisos diários para o Carlos (Natanael, Erlon e o valor fixo
// dos clientes já inclusos na diária) e a lista do que vai sair nos próximos dias. Quem é cobrado é o botão de cada cliente
// (clientes.cobrar_whats). O envio é feito no banco: supabase/migrations/20261227010000_cobranca_emprestimos.sql
import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { ListChecks, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoTelefone } from "@/components/CampoTelefone";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { getSafeErrorMessage } from "@/lib/safe-error";
import { ListaDiaria } from "@/components/ListaDiaria";

// a cobrança sai pelo WhatsApp da Passarinho: só esta conta tem
export const CONTA_COBRANCA = "20021508-9edb-4f51-868d-75ebb2ae0215";
// a diária destes dois vai para o Carlos, não para o cliente (a mesma regra está no banco)
export const vaiParaCarlos = (nome: string) => /^\s*(natana?e?l|erlon)\b.*carlos/i.test(nome);
export const telefoneOk = (t: string) => /^(55)?\d{10,11}$/.test(t.replace(/\D/g, "").replace(/^0+/, ""));

type Grupo = { cliente_id: string; grupo: string; valor: number; primeiro: string; total: number; modo: string };
type Previa = { dia: string; para: string; tem_numero: boolean; ja_saiu: boolean; texto: string; hora: number };

export function AvisosCarlos({ aberto, onAberto, userId }: { aberto: boolean; onAberto: (v: boolean) => void; userId: string }) {
  const { toast } = useToast();
  const [carregou, setCarregou] = useState(false);
  const [telefone, setTelefone] = useState("");
  const [valor, setValor] = useState("");
  const [ligado, setLigado] = useState(false);
  const [previa, setPrevia] = useState<Previa[] | null>(null);
  const [salvando, setSalvando] = useState(false);
  // segundo WhatsApp, o do Mozilla (2026-12-30): cobra os clientes; o Carlos continua no número de sempre
  const [outro, setOutro] = useState<{ numero: string | null; ligado: boolean; visto: string | null }>({ numero: null, ligado: true, visto: null });
  // lista de dias pagos de um grupo de clientes (2026-12-30): uma diária só para todos, com baixa pelo comprovante
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [grupoAberto, setGrupoAberto] = useState<Grupo | null>(null);
  const lerGrupos = async () => {
    const { data } = await supabase.from("listas_diarias" as any).select("cliente_id,grupo,valor,primeiro,total,modo").not("grupo", "is", null).order("primeiro");
    setGrupos(((data as any) ?? []) as Grupo[]);
  };

  const lerPrevia = async () => {
    const { data, error } = await supabase.rpc("emprestimo_cobrancas_previa" as any);
    if (error) toast({ title: "Não consegui ler as mensagens", description: getSafeErrorMessage(error), variant: "destructive" });
    setPrevia(((data as any) ?? []) as Previa[]);
  };
  useEffect(() => {
    if (!aberto) return;
    setCarregou(false); setPrevia(null);
    (async () => {
      const { data, error } = await supabase.from("emprestimo_cobranca_config" as any).select("*").eq("user_id", userId).maybeSingle();
      if (error) { toast({ title: "Não consegui abrir", description: getSafeErrorMessage(error), variant: "destructive" }); return; }
      const d = data as any;
      setTelefone(d?.telefone_carlos ?? ""); setValor(d ? String(d.valor_diaria).replace(".", ",") : ""); setLigado(!!d?.ligado);
      setOutro({ numero: d?.numero_cobranca ?? null, ligado: d?.pelo_outro !== false, visto: d?.cobranca_visto_em ?? null });
      setCarregou(true);
      lerPrevia(); lerGrupos();
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, userId]);

  const salvar = async () => {
    const v = Number(valor.includes(",") ? valor.replace(/\./g, "").replace(",", ".") : valor);
    if (telefone.trim() && !telefoneOk(telefone)) { toast({ title: "Confira o telefone do Carlos", description: "Coloque com o DDD.", variant: "destructive" }); return; }
    if (!(v >= 0)) { toast({ title: "Confira o valor da diária", variant: "destructive" }); return; }
    setSalvando(true);
    const { error } = await supabase.from("emprestimo_cobranca_config" as any)
      .upsert({ user_id: userId, telefone_carlos: telefone.trim(), valor_diaria: v, ligado, updated_at: new Date().toISOString() } as any);
    setSalvando(false);
    if (error) { toast({ title: "Não salvou", description: getSafeErrorMessage(error), variant: "destructive" }); return; }
    toast({ title: "Salvo!" });
    lerPrevia();
  };

  const trocarNumero = async (liga: boolean) => {
    setOutro(o => ({ ...o, ligado: liga }));
    const { error } = await supabase.from("emprestimo_cobranca_config" as any).update({ pelo_outro: liga } as any).eq("user_id", userId);
    if (error) { setOutro(o => ({ ...o, ligado: !liga })); toast({ title: "Não salvou", description: getSafeErrorMessage(error), variant: "destructive" }); }
  };
  const conectado = !!outro.visto && Date.now() - Date.parse(outro.visto) < 5 * 60000;

  return (<>
    {grupoAberto && <ListaDiaria cliente={{ id: grupoAberto.cliente_id, nome: grupoAberto.grupo, telefone, dias: grupoAberto.total, valor: Number(grupoAberto.valor), inicio: grupoAberto.primeiro }} userId={userId} onFechar={() => { setGrupoAberto(null); lerGrupos(); lerPrevia(); }} />}
    <Dialog open={aberto} onOpenChange={onAberto}>
      <DialogContent className="w-[94vw] sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MessageCircle className="h-5 w-5 text-[#25D366]" /> Cobrança no WhatsApp</DialogTitle>
          <DialogDescription>Sai sozinha às 9h, 3 dias antes do vencimento, e todo dia depois que vence. Só para os clientes que você marcar no ícone do WhatsApp. Os avisos do Carlos saem às 15h e às 21h.</DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="pelo-outro" className="text-sm font-semibold">Cobrar os clientes pelo WhatsApp do Mozilla</Label>
            <Switch id="pelo-outro" checked={outro.ligado} disabled={!carregou} onCheckedChange={trocarNumero} />
          </div>
          {carregou && <p className={`text-xs ${!outro.ligado || (outro.numero && conectado) ? "text-muted-foreground" : "text-amber-500"}`}>
            {!outro.ligado ? "Desligado: a cobrança sai pelo número de sempre."
              : !outro.numero ? "Ainda não achei esse WhatsApp. Abra o WhatsApp Web no Mozilla, com este site aberto lá também. Até lá, a cobrança sai pelo número de sempre."
              : conectado ? `Conectado: final ${outro.numero.slice(-4)}. O cliente manda o comprovante, eu agradeço e você confirma a baixa no sino.`
              : `O final ${outro.numero.slice(-4)} não está conectado agora${outro.visto ? ` (visto ${format(parseISO(outro.visto), "dd/MM 'às' HH:mm")})` : ""}. A cobrança espera até ele abrir.`}
          </p>}
        </div>
        <div className="rounded-lg border p-3 space-y-3">
          <p className="text-sm font-semibold">Avisos do Carlos</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tel-carlos">Telefone do Carlos</Label>
              <CampoTelefone id="tel-carlos" placeholder="(92) 99999-9999" value={telefone} disabled={!carregou} onChange={setTelefone} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="valor-diaria">Diária dos já inclusos (R$)</Label>
              <Input id="valor-diaria" inputMode="decimal" placeholder="164,88" value={valor} disabled={!carregou} onChange={(e) => setValor(e.target.value)} />
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="liga-diaria" className="text-sm font-normal">Mandar essa diária todo dia</Label>
            <Switch id="liga-diaria" checked={ligado} disabled={!carregou} onCheckedChange={setLigado} />
          </div>
          <Button className="w-full" disabled={!carregou || salvando} onClick={salvar}>{salvando ? "Salvando..." : "Salvar"}</Button>
          {grupos.map(g => (
            <div key={g.cliente_id} className="space-y-1.5 border-t pt-3">
              <Button variant="outline" className="w-full" onClick={() => setGrupoAberto(g)}><ListChecks className="h-4 w-4" /> Dias pagos: {g.grupo}</Button>
              <p className="text-xs text-muted-foreground">{g.total} dias de {Number(g.valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}, começando em {format(parseISO(g.primeiro), "dd/MM/yyyy")}.{g.modo === "ligado" ? " A partir desse dia, vale no lugar da diária acima." : " Está sem envio: abra para ligar."}</p>
            </div>
          ))}
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold">O que vai sair nos próximos 7 dias</p>
          {previa === null ? <p className="text-xs text-muted-foreground">Carregando...</p>
            : previa.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma mensagem. Marque os clientes no ícone do WhatsApp.</p>
            : previa.map((p, i) => (
              <details key={i} className="rounded-lg border px-3 py-2 text-sm">
                <summary className="cursor-pointer">
                  <span className="font-mono">{format(parseISO(p.dia), "dd/MM")}</span> · {p.para}
                  <span className={p.ja_saiu ? "text-green-500" : p.tem_numero ? "text-muted-foreground" : "text-destructive"}>{" · "}{p.ja_saiu ? "já foi para a fila" : p.tem_numero ? `às ${p.hora ?? 9}h` : "falta o telefone"}</span>
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{p.texto}</p>
              </details>
            ))}
        </div>
      </DialogContent>
    </Dialog>
  </>);
}
