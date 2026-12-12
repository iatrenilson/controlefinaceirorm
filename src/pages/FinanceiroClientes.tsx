import { Fragment, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { usuarioAtual } from "@/lib/usuarioAtual";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Wallet, Plus, Trash2, ChevronDown, ChevronRight, Search } from "lucide-react";
import { carregarPrecosGastos, salvarLancamentos } from "@/components/FinanceiroDoCliente";

// Financeiro dos clientes do Banco de Dados (o usuário pediu, 2026-12-11): por cliente, o que foi COBRADO, o que o
// cliente já PAGOU (recebido) e o que o escritório GASTOU por ele (exame psicológico, clube de tiro, exame de tiro...).
// Lucro = recebido − gastos. 2026-12-12, o usuário: "o cobrado seria o recebido, não tem por que ter duas abas": ficou só
// Recebido (o valor do serviço) e Gasto; lançamentos antigos de "cobrado" contam como recebido. Cada conta vê só os seus lançamentos (tabela
// cliente_lancamentos, RLS pelo dono).
type Tipo = "recebido" | "custo";
interface Lancamento { id: string; cliente_id: string; tipo: Tipo; categoria: string; descricao: string; valor: number; data: string }
interface Cliente { id: string; nome: string }

const FORMAS_PAGAMENTO = ["PIX", "Cartão", "Transferência", "Dinheiro", "Outros"];
const CATEGORIAS: Record<Tipo, string[]> = {
  recebido: ["CR", "Registro de arma", "Autorização de compra", "Renovação de CRAF", "Guia de tráfego", "Outro serviço"],
  custo: ["Exame psicológico", "Clube de tiro", "Exame de tiro", "Laudo", "GRU", "Outro"],
};
const NOME_TIPO: Record<Tipo, string> = { recebido: "Recebido", custo: "Gasto" };
const COR_TIPO: Record<Tipo, string> = { recebido: "text-green-500", custo: "text-red-500" };

const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// "1.950,00", "1950,5", "1950.50" e "1950" viram número
const lerValor = (t: string): number | null => {
  const s = t.replace(/[R$\s]/g, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const hoje = () => new Date().toLocaleDateString("sv-SE"); // aaaa-mm-dd no horário daqui
const fmtData = (d: string) => d.split("-").reverse().join("/");
const nomeMes = (m: string) => {
  const [a, mm] = m.split("-").map(Number);
  const t = new Date(a, mm - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const somar = (ls: Lancamento[], tipo: Tipo) => ls.filter(l => l.tipo === tipo).reduce((s, l) => s + l.valor, 0);

export default function FinanceiroClientes() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [lancs, setLancs] = useState<Lancamento[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [mes, setMes] = useState<string>(hoje().slice(0, 7));
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);
  const [soComMovimento, setSoComMovimento] = useState(true);
  // janela de novo lançamento
  const [dlg, setDlg] = useState(false);
  const [fCliente, setFCliente] = useState<string>("");
  const [fBuscaCli, setFBuscaCli] = useState("");
  const [fTipo, setFTipo] = useState<Tipo>("custo");
  const [fCat, setFCat] = useState("");
  const [fDesc, setFDesc] = useState("");
  // forma de pagamento do Recebido (2026-12-12, o usuário pediu, embaixo do serviço). Vai na observação do lançamento
  const [fForma, setFForma] = useState("PIX");
  const [fValor, setFValor] = useState("");
  const [fData, setFData] = useState(hoje());
  const [salvando, setSalvando] = useState(false);
  // 2026-12-12, o usuário: "Cadastrar" põe o valor numa lista (ainda não grava); "Salvar" grava tudo de uma vez no fim
  type Pendente = { chave: number; tipo: Tipo; categoria: string; descricao: string; valor: number; data: string };
  const [pendentes, setPendentes] = useState<Pendente[]>([]);

  const carregar = async () => {
    const u = await usuarioAtual();
    if (!u) return;
    const [c, l] = await Promise.all([
      supabase.from("declaracao_clientes" as any).select("id,nome").eq("owner_id", u.id).order("nome"), // eslint-disable-line @typescript-eslint/no-explicit-any
      supabase.from("cliente_lancamentos" as any).select("id,cliente_id,tipo,categoria,descricao,valor,data") // eslint-disable-line @typescript-eslint/no-explicit-any
        .eq("owner_id", u.id).order("data", { ascending: false }),
    ]);
    if (c.error || l.error) toast.error("Não consegui carregar o financeiro. Aperte F5.");
    setClientes((c.data || []) as unknown as Cliente[]);
    setLancs(((l.data || []) as any[]).map(x => ({ ...x, tipo: x.tipo === "cobrado" ? "recebido" : x.tipo, valor: Number(x.valor) }))); // eslint-disable-line @typescript-eslint/no-explicit-any
    setCarregando(false);
  };
  useEffect(() => { carregar(); }, []);

  const meses = useMemo(() => {
    const s = new Set(lancs.map(l => l.data.slice(0, 7)));
    s.add(hoje().slice(0, 7));
    return [...s].sort().reverse();
  }, [lancs]);
  const doPeriodo = useMemo(() => mes === "todos" ? lancs : lancs.filter(l => l.data.startsWith(mes)), [lancs, mes]);

  const recebido = somar(doPeriodo, "recebido"), gastos = somar(doPeriodo, "custo");
  const porCliente = useMemo(() => {
    const m = new Map<string, Lancamento[]>();
    for (const l of lancs) m.set(l.cliente_id, [...(m.get(l.cliente_id) || []), l]);
    return m;
  }, [lancs]);
  const gastosPorCategoria = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of doPeriodo) if (l.tipo === "custo") m.set(l.categoria || "Outro", (m.get(l.categoria || "Outro") || 0) + l.valor);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [doPeriodo]);

  const linhas = useMemo(() => {
    const q = busca.trim().toUpperCase();
    return clientes
      .filter(c => !q || c.nome.toUpperCase().includes(q))
      .map(c => {
        const todos = porCliente.get(c.id) || [];
        const ls = mes === "todos" ? todos : todos.filter(l => l.data.startsWith(mes));
        const rec = somar(ls, "recebido"), gas = somar(ls, "custo");
        return { c, ls, rec, gas, lucro: rec - gas };
      })
      .filter(r => !soComMovimento || r.ls.length || q)
      .sort((a, b) => b.ls.length - a.ls.length || a.c.nome.localeCompare(b.c.nome));
  }, [clientes, porCliente, busca, mes, soComMovimento]);

  const abrirNovo = (clienteId = "", tipo: Tipo = "recebido") => {
    setFCliente(clienteId); setFBuscaCli(""); setFTipo(tipo); setFCat(""); setFDesc(""); setFValor(""); setFData(hoje());
    setPendentes([]);
    setDlg(true);
  };
  // o que está nos campos agora vira um item da lista (ou null, com o aviso do que falta)
  const itemDosCampos = (): Pendente | null => {
    const valor = lerValor(fValor);
    if (!fCliente) { toast.error("Escolha o cliente primeiro."); return null; }
    if (fTipo === "recebido" && !fCat) { toast.error("Escolha o serviço (CR, Registro de arma…)."); return null; }
    if (valor === null || valor <= 0) { toast.error("Digite o valor (ex.: 1.900,00)."); return null; }
    if (!fData) { toast.error("Escolha a data."); return null; }
    return { chave: Date.now() + Math.random(), tipo: fTipo, categoria: fCat || (fTipo === "custo" ? "Outro" : ""),
      descricao: (fTipo === "recebido" ? [fForma, fDesc.trim()] : [fDesc.trim()]).filter(Boolean).join(" — "), valor, data: fData };
  };
  const cadastrar = () => {
    const it = itemDosCampos();
    if (!it) return;
    setPendentes(p => [...p, it]);
    setFCat(""); setFDesc(""); setFValor("");
  };
  const salvar = async () => {
    // valor digitado e ainda não cadastrado também entra
    let lista = pendentes;
    if (fValor.trim()) { const it = itemDosCampos(); if (!it) return; lista = [...lista, it]; }
    if (!fCliente) { toast.error("Escolha o cliente primeiro."); return; }
    if (!lista.length) { toast.error("Cadastre pelo menos um valor antes de salvar."); return; }
    setSalvando(true);
    const erro = await salvarLancamentos(fCliente, lista); // também guarda o preço de cada gasto
    setSalvando(false);
    if (erro) { toast.error("Não consegui salvar: " + erro); return; }
    toast.success(lista.length === 1 ? "1 lançamento salvo." : `${lista.length} lançamentos salvos.`);
    setPendentes([]);
    setDlg(false);
    setAberto(fCliente);
    carregar();
  };
  const fecharJanela = (abrir: boolean) => {
    if (!abrir && pendentes.length && !confirm(`Você cadastrou ${pendentes.length} valor(es) e não salvou. Fechar e perder?`)) return;
    if (!abrir) setPendentes([]);
    setDlg(abrir);
  };
  const excluir = async (l: Lancamento) => {
    if (!confirm(`Apagar ${NOME_TIPO[l.tipo].toLowerCase()} de ${reais(l.valor)} (${fmtData(l.data)})?`)) return;
    const { error } = await supabase.from("cliente_lancamentos" as any).delete().eq("id", l.id); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (error) { toast.error("Não consegui apagar: " + error.message); return; }
    setLancs(ls => ls.filter(x => x.id !== l.id));
  };

  const clientesDoDialogo = useMemo(() => {
    const q = fBuscaCli.trim().toUpperCase();
    return (q ? clientes.filter(c => c.nome.toUpperCase().includes(q)) : clientes).slice(0, 40);
  }, [clientes, fBuscaCli]);
  // Valor guardado de cada tipo (2026-12-12, o usuário: "o valor tem que ir cadastrando ao clicar"): o último valor
  // lançado em cada categoria fica salvo e aparece no botão; clicar nele já preenche o valor
  // preço guardado de cada gasto (tabela cliente_precos; não some quando o lançamento é apagado)
  const [precos, setPrecos] = useState<Map<string, number>>(new Map());
  useEffect(() => { carregarPrecosGastos().then(setPrecos); }, [lancs]);
  const ultimoValor = useMemo(() => new Map([...precos].map(([c, v]) => ["custo|" + c, v] as [string, number])), [precos]);
  // clicar no tipo só marca. Gasto com valor guardado: já preenche o valor (dá para mudar). Serviço (Recebido): o valor
  // é sempre digitado (2026-12-12, o usuário: "não é pra ter preço aqui, o preço eu que escolho")
  const escolherCategoria = (c: string) => {
    if (fCat === c) { setFCat(""); return; }
    setFCat(c);
    const v = fTipo === "custo" ? ultimoValor.get("custo|" + c) : undefined;
    if (v !== undefined) setFValor(v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  };
  const nomeCliente = (id: string) => clientes.find(c => c.id === id)?.nome || "";

  const Cartao = ({ titulo, valor, cor, dica }: { titulo: string; valor: number; cor: string; dica?: string }) => (
    <Card><CardContent className="p-3">
      <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{titulo}</p>
      <p className={`text-lg sm:text-xl font-bold font-mono ${cor}`}>{reais(valor)}</p>
      {dica && <p className="text-[10px] text-muted-foreground">{dica}</p>}
    </CardContent></Card>
  );

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <h1 className="text-xl font-bold flex items-center gap-2"><Wallet className="h-5 w-5 text-primary" />Financeiro dos Clientes</h1>
          <p className="text-sm text-muted-foreground">O que você cobrou, recebeu e gastou com cada cliente. Só você vê.</p>
        </div>
        <select value={mes} onChange={e => setMes(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm">
          {meses.map(m => <option key={m} value={m}>{nomeMes(m)}</option>)}
          <option value="todos">Todos os meses</option>
        </select>
        <Button onClick={() => abrirNovo()} className="gap-1"><Plus className="h-4 w-4" />Lançamento</Button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Cartao titulo="Recebido" valor={recebido} cor="text-green-500" />
        <Cartao titulo="Gastos" valor={gastos} cor="text-red-500" />
        <Cartao titulo="Lucro" valor={recebido - gastos} cor={recebido - gastos >= 0 ? "text-primary" : "text-red-500"} dica="recebido − gastos" />
      </div>

      {gastosPorCategoria.length > 0 && (
        <Card><CardContent className="p-3">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2">Gastos por tipo {mes === "todos" ? "" : `— ${nomeMes(mes)}`}</p>
          <div className="flex flex-wrap gap-2">
            {gastosPorCategoria.map(([cat, v]) => (
              <span key={cat} className="rounded-md border px-2 py-1 text-sm">{cat}: <b className="font-mono text-red-500">{reais(v)}</b></span>
            ))}
          </div>
        </CardContent></Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8 h-9" placeholder="Procurar cliente…" value={busca} onChange={e => setBusca(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
          <input type="checkbox" checked={soComMovimento} onChange={e => setSoComMovimento(e.target.checked)} />
          Só clientes com lançamento
        </label>
      </div>

      <Card><CardContent className="p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-muted-foreground border-b">
            <tr>
              <th className="text-left p-2">Cliente</th>
              <th className="text-right p-2">Recebido</th>
              <th className="text-right p-2">Gastos</th>
              <th className="text-right p-2">Lucro</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {carregando && <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">Carregando…</td></tr>}
            {!carregando && !linhas.length && (
              <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">
                {soComMovimento ? "Nenhum lançamento neste período. Clique em \"Lançamento\" para anotar." : "Nenhum cliente encontrado."}
              </td></tr>
            )}
            {linhas.map(r => (<Fragment key={r.c.id}>
              <tr key={r.c.id} className="border-b hover:bg-muted/40 cursor-pointer" onClick={() => setAberto(aberto === r.c.id ? null : r.c.id)}>
                <td className="p-2 font-medium">
                  <span className="inline-flex items-center gap-1">
                    {aberto === r.c.id ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}{r.c.nome.toUpperCase()}
                  </span>
                </td>
                <td className="p-2 text-right font-mono text-green-500">{r.rec ? reais(r.rec) : "—"}</td>
                <td className="p-2 text-right font-mono text-red-500">{r.gas ? reais(r.gas) : "—"}</td>
                <td className={`p-2 text-right font-mono font-semibold ${r.lucro >= 0 ? "text-primary" : "text-red-500"}`}>{r.rec || r.gas ? reais(r.lucro) : "—"}</td>
                <td className="p-2 text-right">
                  <Button size="sm" variant="ghost" className="h-7 px-2" title="Novo lançamento para este cliente"
                    onClick={e => { e.stopPropagation(); abrirNovo(r.c.id); }}><Plus className="h-4 w-4" /></Button>
                </td>
              </tr>
              {aberto === r.c.id && (
                <tr key={r.c.id + "-det"} className="border-b bg-muted/20">
                  <td colSpan={5} className="p-2">
                    {!(porCliente.get(r.c.id) || []).length
                      ? <p className="text-muted-foreground text-sm px-2">Nenhum lançamento ainda.</p>
                      : <div className="space-y-1">
                          {[...(porCliente.get(r.c.id) || [])].sort((a, b) => (a.tipo === "recebido" ? 0 : 1) - (b.tipo === "recebido" ? 0 : 1) || b.data.localeCompare(a.data)).map(l => /* Recebido sempre no topo (o usuário pediu, 2026-12-12) */ (
                            <div key={l.id} className="flex items-center gap-3 px-2 text-sm">
                              <span className="w-20 text-muted-foreground font-mono">{fmtData(l.data)}</span>
                              <span className={`w-20 font-semibold ${COR_TIPO[l.tipo]}`}>{NOME_TIPO[l.tipo]}</span>
                              <span className="flex-1">{[l.categoria, l.descricao].filter(Boolean).join(" — ")}</span>
                              <span className={`font-mono ${COR_TIPO[l.tipo]}`}>{reais(l.valor)}</span>
                              <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" title="Apagar" onClick={() => excluir(l)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ))}
                        </div>}
                    <div className="flex gap-2 px-2 pt-2">
                      <Button size="sm" variant="outline" onClick={() => abrirNovo(r.c.id, "recebido")}>+ Recebido</Button>
                      <Button size="sm" variant="outline" onClick={() => abrirNovo(r.c.id, "custo")}>+ Gasto</Button>
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>))}
          </tbody>
        </table>
      </CardContent></Card>

      <Dialog open={dlg} onOpenChange={fecharJanela}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Novo lançamento</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <p className="text-xs text-muted-foreground mb-1">Cliente</p>
              {fCliente
                ? <div className="flex items-center gap-2">
                    <span className="flex-1 font-medium text-sm">{nomeCliente(fCliente).toUpperCase()}</span>
                    <Button size="sm" variant="ghost" onClick={() => setFCliente("")}>Trocar</Button>
                  </div>
                : <>
                    <Input placeholder="Digite o nome…" value={fBuscaCli} onChange={e => setFBuscaCli(e.target.value)} autoFocus />
                    <div className="max-h-40 overflow-y-auto border rounded-md mt-1">
                      {clientesDoDialogo.map(c => (
                        <div key={c.id} className="px-2 py-1 text-sm hover:bg-muted cursor-pointer" onClick={() => setFCliente(c.id)}>{c.nome.toUpperCase()}</div>
                      ))}
                      {!clientesDoDialogo.length && <p className="p-2 text-sm text-muted-foreground">Nenhum cliente com esse nome.</p>}
                    </div>
                  </>}
            </div>
            {fCliente && (() => {
              const ls = [...(porCliente.get(fCliente) || []), ...pendentes.map(p => ({ ...p, id: "", cliente_id: fCliente }))];
              const gas = somar(ls, "custo"), rec = somar(ls, "recebido");
              return (
                <div className="rounded-md border px-3 py-2 text-sm space-y-0.5">
                  <div className="flex justify-between"><span>Recebido</span><span className="font-mono text-green-500">{reais(rec)}</span></div>
                  <div className="flex justify-between"><span>− Gastos</span><span className="font-mono text-red-500">{reais(gas)}</span></div>
                  <div className="flex justify-between font-semibold border-t pt-0.5"><span>= Lucro</span>
                    <span className={`font-mono ${rec - gas >= 0 ? "text-primary" : "text-red-500"}`}>{reais(rec - gas)}</span></div>
                </div>
              );
            })()}
            <div className="grid grid-cols-2 gap-2">
              {(["recebido", "custo"] as Tipo[]).map(t => (
                <Button key={t} type="button" variant={fTipo === t ? "default" : "outline"} onClick={() => { setFTipo(t); setFCat(""); }}>
                  {NOME_TIPO[t]}
                </Button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground -mt-1">
              {fTipo === "recebido" ? "Escolha o serviço e a forma de pagamento, digite o valor e clique em Cadastrar." : "Escolha o gasto (o último valor dele já vem preenchido) e clique em Cadastrar."}
              {" "}No fim, clique em Salvar para gravar tudo.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIAS[fTipo].map(c => (
                <button key={c} type="button" onClick={() => escolherCategoria(c)}
                  className={`rounded-full border px-2.5 py-1 text-xs ${fCat === c ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted"}`}>
                  {c}{fTipo === "custo" && ultimoValor.has("custo|" + c) && <b className="ml-1 font-mono">{reais(ultimoValor.get("custo|" + c)!)}</b>}
                </button>
              ))}
            </div>
            {fTipo === "recebido" && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">Forma de pagamento</p>
                <div className="flex flex-wrap gap-1.5">
                  {FORMAS_PAGAMENTO.map(fp => (
                    <button key={fp} type="button" onClick={() => setFForma(fp)}
                      className={`rounded-full border px-2.5 py-1 text-xs ${fForma === fp ? "bg-green-600 text-white border-green-600" : "hover:bg-muted"}`}>{fp}</button>
                  ))}
                </div>
              </div>
            )}
            <Input placeholder="Observação (opcional)" value={fDesc} onChange={e => setFDesc(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Valor (ex.: 150,00)" inputMode="decimal" value={fValor} onChange={e => setFValor(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") cadastrar(); }} />
              <Input type="date" value={fData} onChange={e => setFData(e.target.value)} />
            </div>
            {pendentes.length > 0 && (
              <div className="rounded-md border divide-y text-sm">
                {pendentes.map(p => (
                  <div key={p.chave} className="flex items-center gap-2 px-2 py-1">
                    <span className={`w-16 font-semibold ${COR_TIPO[p.tipo]}`}>{NOME_TIPO[p.tipo]}</span>
                    <span className="flex-1 truncate">{[p.categoria, p.descricao].filter(Boolean).join(" — ")}</span>
                    <span className={`font-mono ${COR_TIPO[p.tipo]}`}>{reais(p.valor)}</span>
                    <button type="button" className="text-destructive px-1" title="Tirar da lista"
                      onClick={() => setPendentes(ps => ps.filter(x => x.chave !== p.chave))}>✕</button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={salvando} onClick={cadastrar}>Cadastrar</Button>
              <Button disabled={salvando} onClick={salvar}>{salvando ? "Salvando…" : pendentes.length ? `Salvar (${pendentes.length})` : "Salvar"}</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
