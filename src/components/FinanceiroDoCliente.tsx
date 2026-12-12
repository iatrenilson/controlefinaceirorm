import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { usuarioAtual } from "@/lib/usuarioAtual";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { PiggyBank, Trash2, ChevronDown, ChevronRight } from "lucide-react";

// Financeiro dentro do cadastro do cliente (2026-12-12, o usuário: "na hora do cadastro do cliente já conseguir
// cadastrar tudo; a aba Financeiro é só para ver tudo"). "Cadastrar" põe o valor na lista; o botão de salvar do
// próprio cadastro grava tudo junto (salvarLancamentos). Mesma tabela da tela Financeiro (cliente_lancamentos).
export type TipoLanc = "recebido" | "custo";
export interface LancPendente { chave: number; tipo: TipoLanc; categoria: string; descricao: string; valor: number; data: string }
interface LancSalvo { id: string; tipo: TipoLanc; categoria: string; descricao: string; valor: number; data: string }

export const SERVICOS = ["CR", "Registro de arma", "Autorização de compra", "Renovação de CRAF", "Guia de tráfego", "Outro serviço"];
export const GASTOS = ["Exame psicológico", "Clube de tiro", "Exame de tiro", "Laudo", "GRU", "Outro"];
export const FORMAS_PAGAMENTO = ["PIX", "Cartão", "Transferência", "Dinheiro", "Outros"];
const NOME: Record<TipoLanc, string> = { recebido: "Recebido", custo: "Gasto" };
const COR: Record<TipoLanc, string> = { recebido: "text-green-500", custo: "text-red-500" };

export const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const lerValor = (t: string): number | null => {
  const s = t.replace(/[R$\s]/g, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const hoje = () => new Date().toLocaleDateString("sv-SE");
const fmtData = (d: string) => d.split("-").reverse().join("/");

// Preço guardado de cada gasto (tabela cliente_precos, 2026-12-12): não some quando os lançamentos são apagados.
// Gasto que ainda não tem preço guardado usa o último lançamento dele.
export async function carregarPrecosGastos(): Promise<Map<string, number>> {
  const u = await usuarioAtual();
  const m = new Map<string, number>();
  if (!u) return m;
  const [p, l] = await Promise.all([
    supabase.from("cliente_precos" as any).select("categoria,valor").eq("owner_id", u.id), // eslint-disable-line @typescript-eslint/no-explicit-any
    supabase.from("cliente_lancamentos" as any).select("categoria,valor") // eslint-disable-line @typescript-eslint/no-explicit-any
      .eq("owner_id", u.id).eq("tipo", "custo").order("data", { ascending: false }).order("created_at", { ascending: false }).limit(300),
  ]);
  for (const x of (p.data || []) as any[]) if (x.categoria) m.set(x.categoria, Number(x.valor)); // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const x of (l.data || []) as any[]) if (x.categoria && !m.has(x.categoria)) m.set(x.categoria, Number(x.valor)); // eslint-disable-line @typescript-eslint/no-explicit-any
  return m;
}

// grava a lista de uma vez (com o id do cliente já salvo) e guarda o preço de cada gasto cadastrado
export async function salvarLancamentos(clienteId: string, lista: LancPendente[]): Promise<string | null> {
  if (!lista.length) return null;
  const { error } = await supabase.from("cliente_lancamentos" as any).insert( // eslint-disable-line @typescript-eslint/no-explicit-any
    lista.map(p => ({ cliente_id: clienteId, tipo: p.tipo, categoria: p.categoria, descricao: p.descricao, valor: p.valor, data: p.data })));
  if (error) return error.message;
  const precos = new Map<string, number>();
  for (const p of lista) if (p.tipo === "custo" && p.categoria) precos.set(p.categoria, p.valor); // o último da lista vale
  if (precos.size) {
    await supabase.from("cliente_precos" as any).upsert( // eslint-disable-line @typescript-eslint/no-explicit-any
      [...precos].map(([categoria, valor]) => ({ categoria, valor, updated_at: new Date().toISOString() })), { onConflict: "owner_id,categoria" });
  }
  return null;
}

export function FinanceiroDoCliente({ clienteId, pendentes, onPendentes }: {
  clienteId: string | null;                 // null = cliente novo (ainda sem lançamentos salvos)
  pendentes: LancPendente[];
  onPendentes: (p: LancPendente[]) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [salvos, setSalvos] = useState<LancSalvo[]>([]);
  const [ultimoGasto, setUltimoGasto] = useState<Map<string, number>>(new Map());
  const [tipo, setTipo] = useState<TipoLanc>("recebido");
  const [cat, setCat] = useState("");
  const [forma, setForma] = useState("PIX");
  const [desc, setDesc] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje());

  useEffect(() => {
    let vivo = true;
    (async () => {
      const u = await usuarioAtual();
      if (!u) return;
      // preço guardado de cada gasto, para já preencher
      const m = await carregarPrecosGastos();
      if (vivo) setUltimoGasto(m);
      if (!clienteId) { if (vivo) setSalvos([]); return; }
      const { data: ls } = await supabase.from("cliente_lancamentos" as any) // eslint-disable-line @typescript-eslint/no-explicit-any
        .select("id,tipo,categoria,descricao,valor,data").eq("cliente_id", clienteId).eq("owner_id", u.id);
      const lista = ((ls || []) as any[]).map(x => ({ ...x, tipo: x.tipo === "cobrado" ? "recebido" : x.tipo, valor: Number(x.valor) })); // eslint-disable-line @typescript-eslint/no-explicit-any
      if (vivo) setSalvos(lista); // começa sempre fechado (o usuário: "fica meio que oculto, um botão")
    })();
    return () => { vivo = false; };
  }, [clienteId]);

  const todos = useMemo(() => [
    ...salvos.map(s => ({ ...s, pendente: false as const, chave: 0 })),
    ...pendentes.map(p => ({ ...p, id: "", pendente: true as const })),
  ].sort((a, b) => (a.tipo === "recebido" ? 0 : 1) - (b.tipo === "recebido" ? 0 : 1) || b.data.localeCompare(a.data)), [salvos, pendentes]);
  const rec = todos.filter(l => l.tipo === "recebido").reduce((s, l) => s + l.valor, 0);
  const gas = todos.filter(l => l.tipo === "custo").reduce((s, l) => s + l.valor, 0);

  const escolher = (c: string) => {
    if (cat === c) { setCat(""); return; }
    setCat(c);
    const v = tipo === "custo" ? ultimoGasto.get(c) : undefined;
    if (v !== undefined) setValor(v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  };
  const cadastrar = () => {
    const v = lerValor(valor);
    if (tipo === "recebido" && !cat) { toast.error("Escolha o serviço (CR, Registro de arma…)."); return; }
    if (v === null || v <= 0) { toast.error("Digite o valor (ex.: 1.900,00)."); return; }
    if (!data) { toast.error("Escolha a data."); return; }
    onPendentes([...pendentes, { chave: Date.now() + Math.random(), tipo, categoria: cat || (tipo === "custo" ? "Outro" : ""),
      descricao: (tipo === "recebido" ? [forma, desc.trim()] : [desc.trim()]).filter(Boolean).join(" — "), valor: v, data }]);
    setCat(""); setDesc(""); setValor("");
  };
  const apagarSalvo = async (l: LancSalvo) => {
    if (!confirm(`Apagar ${NOME[l.tipo].toLowerCase()} de ${reais(l.valor)} (${fmtData(l.data)})?`)) return;
    const { error } = await supabase.from("cliente_lancamentos" as any).delete().eq("id", l.id); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (error) { toast.error("Não consegui apagar: " + error.message); return; }
    setSalvos(s => s.filter(x => x.id !== l.id));
  };

  const chip = (ativo: boolean, verde = false) =>
    `rounded-full border px-2.5 py-1 text-xs ${ativo ? (verde ? "bg-green-600 text-white border-green-600" : "bg-primary text-primary-foreground border-primary") : "hover:bg-muted"}`;

  return (
    <div className="rounded-lg border mt-3">
      <button type="button" className="w-full flex items-center gap-2 px-3 py-2 text-sm font-semibold" onClick={() => setAberto(a => !a)}>
        {aberto ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <PiggyBank className="h-4 w-4 text-primary" />Financeiro deste cliente
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          Lucro <b className={`font-mono ${rec - gas >= 0 ? "text-primary" : "text-red-500"}`}>{reais(rec - gas)}</b>
          {pendentes.length > 0 && <span className="ml-2 text-amber-500">({pendentes.length} a salvar)</span>}
        </span>
      </button>
      {aberto && (
        <div className="px-3 pb-3 space-y-3">
          <div className="rounded-md border px-3 py-2 text-sm space-y-0.5">
            <div className="flex justify-between"><span>Recebido</span><span className="font-mono text-green-500">{reais(rec)}</span></div>
            <div className="flex justify-between"><span>− Gastos</span><span className="font-mono text-red-500">{reais(gas)}</span></div>
            <div className="flex justify-between font-semibold border-t pt-0.5"><span>= Lucro</span>
              <span className={`font-mono ${rec - gas >= 0 ? "text-primary" : "text-red-500"}`}>{reais(rec - gas)}</span></div>
          </div>

          {todos.length > 0 && (
            <div className="rounded-md border divide-y text-sm">
              {todos.map(l => (
                <div key={l.pendente ? "p" + l.chave : l.id} className="flex items-center gap-2 px-2 py-1">
                  <span className="w-20 text-muted-foreground font-mono text-xs">{fmtData(l.data)}</span>
                  <span className={`w-16 font-semibold ${COR[l.tipo]}`}>{NOME[l.tipo]}</span>
                  <span className="flex-1 truncate">{[l.categoria, l.descricao].filter(Boolean).join(" — ")}
                    {l.pendente && <span className="ml-1 text-[10px] text-amber-500">(a salvar)</span>}</span>
                  <span className={`font-mono ${COR[l.tipo]}`}>{reais(l.valor)}</span>
                  <button type="button" className="text-destructive px-1" title={l.pendente ? "Tirar da lista" : "Apagar"}
                    onClick={() => l.pendente ? onPendentes(pendentes.filter(x => x.chave !== l.chave)) : apagarSalvo(l)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {(["recebido", "custo"] as TipoLanc[]).map(t => (
              <Button key={t} type="button" size="sm" variant={tipo === t ? "default" : "outline"} onClick={() => { setTipo(t); setCat(""); setValor(""); }}>
                {NOME[t]}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(tipo === "recebido" ? SERVICOS : GASTOS).map(c => (
              <button key={c} type="button" onClick={() => escolher(c)} className={chip(cat === c)}>
                {c}{tipo === "custo" && ultimoGasto.has(c) && <b className="ml-1 font-mono">{reais(ultimoGasto.get(c)!)}</b>}
              </button>
            ))}
          </div>
          {tipo === "recebido" && (
            <div>
              <p className="text-xs text-muted-foreground mb-1">Forma de pagamento</p>
              <div className="flex flex-wrap gap-1.5">
                {FORMAS_PAGAMENTO.map(fp => <button key={fp} type="button" onClick={() => setForma(fp)} className={chip(forma === fp, true)}>{fp}</button>)}
              </div>
            </div>
          )}
          <Input className="h-9 text-sm" placeholder="Observação (opcional)" value={desc} onChange={e => setDesc(e.target.value)} />
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Input className="h-9 text-sm" placeholder="Valor (ex.: 150,00)" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); cadastrar(); } }} />
            <Input className="h-9 text-sm" type="date" value={data} onChange={e => setData(e.target.value)} />
            <Button type="button" size="sm" variant="outline" className="h-9" onClick={cadastrar}>Cadastrar</Button>
          </div>
          <p className="text-[11px] text-muted-foreground">Cadastre os valores e clique no botão de salvar do cliente, embaixo, para gravar tudo junto.</p>
        </div>
      )}
    </div>
  );
}
