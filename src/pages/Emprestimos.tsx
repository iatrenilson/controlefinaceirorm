import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import html2canvas from "html2canvas";
import { format, isPast, parseISO, addDays, isBefore, addMonths, differenceInDays, differenceInCalendarDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { Landmark, Calendar as CalendarIcon, CalendarDays, Banknote, Plus, UserPlus, AlertTriangle, Pencil, Trash2, Search, Percent, Wallet, ArrowUpCircle, ArrowDownCircle, CheckCircle, BarChart3, Copy, MessageCircle, Clock, TrendingUp, Phone, Printer, ListChecks } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { getSafeErrorMessage } from "@/lib/safe-error";
import { casaComBusca } from "@/lib/buscaCliente";
import { CampoTelefone } from "@/components/CampoTelefone";
import { ConfirmarPagamentos, MUDOU } from "@/components/ConfirmarPagamentos";
import { AvisosCarlos, CONTA_COBRANCA, telefoneOk, vaiParaCarlos } from "@/components/AvisosCarlos";
import { ListaDiaria } from "@/components/ListaDiaria";

type Periodicidade = "mensal" | "quinzenal" | "vinte_dias" | "diario";

const reais = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Diário: o cliente paga um valor por dia, já com os juros, durante os dias escolhidos (cada dia é uma parcela)
const valorPorDia = (c: { valor: number; juros: number; parcelas: number }) => (c.valor + c.valor * (c.juros / 100)) / c.parcelas;

// Diário: o banco guarda o próximo dia a pagar; a "Data de Pagamento" que aparece é a do último dia
const ultimoDia = (c: { dataPagamento: string; parcelaAtual: number }) => addDays(parseISO(c.dataPagamento), c.parcelaAtual - 1);
const dataFinal = (c: Cliente) => c.periodicidade === "diario" ? ultimoDia(c) : parseISO(c.dataPagamento);

const ContaDiaria = ({ valor, juros, dias }: { valor: string; juros: string; dias: string }) => {
  const v = parseFloat(valor), j = parseFloat(juros) || 0, d = parseInt(dias);
  if (!(v > 0) || !(d > 0)) return <p className="text-xs text-muted-foreground">Preencha o valor, os juros e os dias para ver quanto o cliente paga por dia.</p>;
  return (
    <div className="rounded-lg border border-teal-500/50 bg-teal-500/10 p-3 text-sm">
      <p>O cliente paga <strong className="text-teal-400">{reais(valorPorDia({ valor: v, juros: j, parcelas: d }))} por dia</strong></p>
      <p className="text-xs text-muted-foreground">{d} {d === 1 ? "dia" : "dias"} · total com juros {reais(v + v * (j / 100))}</p>
    </div>
  );
};

interface Cliente {
  id: string;
  nome: string;
  valor: number;
  juros: number;
  telefone: string;
  dataEmprestimo: string;
  dataPagamento: string;
  parcelas: number;
  parcelaAtual: number;
  periodicidade: Periodicidade;
  cobrarPor?: "principal" | "cobranca"; // de qual WhatsApp sai a cobrança deste cliente (2026-12-31)
  cobrarWhats?: boolean; // cobrança automática no WhatsApp no dia do vencimento
}

const Emprestimos = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [clientes, setClientes] = useState<Cliente[]>(() => {
    try { return JSON.parse(sessionStorage.getItem("emprestimos_cache") ?? "[]"); } catch { return []; }
  });
  const [loading, setLoading] = useState(
    () => sessionStorage.getItem("emprestimos_cache") === null
  );
  const [paidJurosIds, setPaidJurosIds] = useState<Set<string>>(new Set());
  const [originalDates, setOriginalDates] = useState<Map<string, string>>(new Map());

  // Add dialog state
  const [open, setOpen] = useState(false);
  const submittingRef = useRef(false);
  const [nome, setNome] = useState("");
  const [valor, setValor] = useState("");
  const [juros, setJuros] = useState("30");
  const [dataEmprestimo, setDataEmprestimo] = useState<Date>(new Date());
  const [dataPagamento, setDataPagamento] = useState<Date>(addDays(new Date(), 30));
  const [numeroParcelas, setNumeroParcelas] = useState("1");
  const [diasDiario, setDiasDiario] = useState("");
  const [telefone, setTelefone] = useState("");
  const [periodicidade, setPeriodicidade] = useState<Periodicidade>("mensal");

  const getDiasPeriodo = (p: string) => p === "quinzenal" ? 15 : p === "vinte_dias" ? 20 : p === "diario" ? 1 : 30;

  // Pagando só os juros (que são do contrato inteiro), o Diário renova pelos dias do contrato
  const diasSoJuros = (c: Cliente) => c.periodicidade === "diario" ? c.parcelas : getDiasPeriodo(c.periodicidade);

  const textoAvanco = (p: string) => p === "mensal" ? "1 mês" : p === "diario" ? "1 dia" : `${getDiasPeriodo(p)} dias`;

  const handleSetPeriodicidade = (p: Periodicidade) => {
    setPeriodicidade(p);
    setDataPagamento(addDays(dataEmprestimo ?? new Date(), p === "diario" ? parseInt(diasDiario) || 1 : getDiasPeriodo(p)));
  };

  const handleSetDataEmprestimo = (d: Date | undefined) => {
    setDataEmprestimo(d ?? new Date());
    setDataPagamento(addDays(d ?? new Date(), periodicidade === "diario" ? parseInt(diasDiario) || 1 : getDiasPeriodo(periodicidade)));
  };

  // Diário: a data de pagamento acompanha os dias, e escolher a data no calendário acerta os dias
  const handleSetDiasDiario = (v: string) => {
    setDiasDiario(v);
    const dias = parseInt(v);
    if (dias >= 1 && dias <= 365) setDataPagamento(addDays(dataEmprestimo, dias));
  };

  const handleSetDataPagamento = (d: Date | undefined) => {
    if (periodicidade !== "diario") { setDataPagamento(d as Date); return; }
    const dias = d ? differenceInCalendarDays(d, dataEmprestimo) : 0;
    if (dias >= 1 && dias <= 365) handleSetDiasDiario(String(dias));
  };

  // Summary popup state
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryData, setSummaryData] = useState<{ nome: string; valor: number; juros: number; dataEmprestimo: string; dataPagamento: string; total: number; porDia?: { valor: number; dias: number; pagos: number; ultimo: string } } | null>(null);

  // Edit dialog state
  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editNome, setEditNome] = useState("");
  const [editValor, setEditValor] = useState("");
  const [editJuros, setEditJuros] = useState("");
  const [editTelefone, setEditTelefone] = useState("");
  const [editDataEmprestimo, setEditDataEmprestimo] = useState<Date>();
  const [editDataPagamento, setEditDataPagamento] = useState<Date>();
  const [editPeriodicidade, setEditPeriodicidade] = useState<Periodicidade>("mensal");
  const [editParcelas, setEditParcelas] = useState("");
  const editOriginal = clientes.find((c) => c.id === editId);
  const editPagas = editOriginal ? editOriginal.parcelas - editOriginal.parcelaAtual : 0;
  const editRestam = (v: string) => Math.max(1, (parseInt(v) || 1) - editPagas);
  const editUltimoDia = (v: string) => {
    const proximo = editOriginal?.periodicidade === "diario"
      ? parseISO(editOriginal.dataPagamento)
      : addDays(editDataEmprestimo ?? new Date(), editPagas + 1);
    return addDays(proximo, editRestam(v) - 1);
  };
  const handleSetEditParcelas = (v: string) => {
    setEditParcelas(v);
    if (editPeriodicidade === "diario" && parseInt(v) > editPagas && parseInt(v) <= 365) setEditDataPagamento(editUltimoDia(v));
  };
  const handleSetEditPeriodicidade = (p: Periodicidade) => {
    if (p === editPeriodicidade) return;
    if (p === "diario") setEditDataPagamento(editUltimoDia(editParcelas));
    else if (editPeriodicidade === "diario" && editOriginal) setEditDataPagamento(parseISO(editOriginal.dataPagamento));
    setEditPeriodicidade(p);
  };
  const editMostraParcelas = editPeriodicidade === "diario" || editOriginal?.periodicidade === "diario";

  // Search & filter state
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "em_dia" | "atrasado">("todos");

  // Wallet state
  const [saldo, setSaldo] = useState<number>(0);
  const [walletLoading, setWalletLoading] = useState(true);
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositValor, setDepositValor] = useState("");
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawValor, setWithdrawValor] = useState("");
  const [transactions, setTransactions] = useState<any[]>([]);
  const [showTransactions, setShowTransactions] = useState(false);
  
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [zerarConfirmOpen, setZerarConfirmOpen] = useState(false);
  const [filtroMes, setFiltroMes] = useState<string>("todos");
  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = useCallback(async () => {
    if (!printRef.current) return;
    const canvas = await html2canvas(printRef.current, { backgroundColor: "#0f172a", scale: 2 });
    const link = document.createElement("a");
    link.download = `clientes-${format(new Date(), "dd-MM-yyyy")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }, []);

  const transacoesFiltradas = useMemo(() => {
    if (filtroMes === "todos") return transactions;
    return transactions.filter(t => {
      const date = parseISO(t.created_at);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      return key === filtroMes;
    });
  }, [transactions, filtroMes]);

  const mesesDisponiveis = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach(t => {
      const date = parseISO(t.created_at);
      set.add(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
    });
    return Array.from(set).sort().reverse();
  }, [transactions]);

  const fetchClientes = async (attempt = 1) => {
    if (!user) return;
    const { data, error } = await supabase
      .from("clientes")
      .select("*")
      .eq("user_id", user.id)
      .order("data_pagamento", { ascending: true });

    if (error) {
      if (attempt < 3) {
        setTimeout(() => fetchClientes(attempt + 1), 2000 * attempt);
        return;
      }
      toast({ title: "Erro ao carregar clientes", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }

    const mapped = (data || []).map((d: any) => ({
        id: d.id,
        nome: d.nome,
        valor: Number(d.valor),
        juros: Number(d.juros),
        telefone: d.telefone || "",
        dataEmprestimo: d.data_emprestimo,
        dataPagamento: d.data_pagamento,
        parcelas: Number(d.parcelas) || 1,
        parcelaAtual: Number(d.parcela_atual) || 1,
        periodicidade: (d.periodicidade as Periodicidade) || "mensal",
        cobrarWhats: !!d.cobrar_whats,
        cobrarPor: d.cobrar_por === "principal" ? "principal" as const : "cobranca" as const,
      }));
    setClientes(mapped);
    try { sessionStorage.setItem("emprestimos_cache", JSON.stringify(mapped)); } catch {}
    setLoading(false);
  };

  // baixa confirmada pelo comprovante (aqui ou no sino): relê tudo
  useEffect(() => {
    const reler = () => { fetchClientes(); fetchWallet(); fetchTransactions(); };
    window.addEventListener(MUDOU, reler);
    return () => window.removeEventListener(MUDOU, reler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Guarda também o que acabou de mudar na tela (pagamento/juros), para não voltar a data antiga ao reabrir
  useEffect(() => {
    if (loading) return;
    try { sessionStorage.setItem("emprestimos_cache", JSON.stringify(clientes)); } catch {}
  }, [clientes, loading]);

  const fetchWallet = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("wallets")
      .select("saldo")
      .eq("user_id", user.id)
      .maybeSingle();

    if (!data && !error) {
      // Create wallet if not exists
      await supabase.from("wallets").insert({ user_id: user.id, saldo: 0 });
      setSaldo(0);
    } else if (data) {
      setSaldo(Number(data.saldo));
    }
    setWalletLoading(false);
  };

  const logTransaction = async (tipo: string, valor: number, saldoAnterior: number, saldoPosterior: number, descricao: string) => {
    if (!user) return;
    await supabase.from("wallet_transactions").insert({
      user_id: user.id,
      tipo,
      valor,
      saldo_anterior: saldoAnterior,
      saldo_posterior: saldoPosterior,
      descricao,
    });
  };

  const fetchTransactions = async () => {
    if (!user) return;
    const { data } = await supabase
      .from("wallet_transactions")
      .select("*")
      .eq("user_id", user.id)
      .eq("origem", "emprestimos")
      .order("created_at", { ascending: false })
      .limit(20);
    setTransactions(data || []);
  };

  const handleDeposit = async () => {
    if (!user || !depositValor) return;
    const val = parseFloat(depositValor);
    if (isNaN(val) || val <= 0 || val > 1000000) {
      toast({ title: "Valor inválido", description: "Insira um valor entre R$ 0,01 e R$ 1.000.000,00.", variant: "destructive" });
      return;
    }

    const newSaldo = saldo + val;
    const { error } = await supabase
      .from("wallets")
      .update({ saldo: newSaldo })
      .eq("user_id", user.id);

    if (error) {
      toast({ title: "Erro ao depositar", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }

    await logTransaction("deposito", val, saldo, newSaldo, `Depósito manual de R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    setSaldo(newSaldo);
    setDepositValor("");
    setDepositOpen(false);
    fetchTransactions();
    toast({ title: `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} adicionado à carteira` });
  };

  const handleWithdraw = async () => {
    if (!user || !withdrawValor) return;
    const val = parseFloat(withdrawValor);
    if (isNaN(val) || val <= 0) {
      toast({ title: "Valor inválido", variant: "destructive" });
      return;
    }
    if (val > saldo) {
      toast({ title: "Saldo insuficiente", description: "O valor da retirada excede o saldo disponível.", variant: "destructive" });
      return;
    }

    const newSaldo = saldo - val;
    const { error } = await supabase
      .from("wallets")
      .update({ saldo: newSaldo })
      .eq("user_id", user.id);

    if (error) {
      toast({ title: "Erro ao retirar", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }

    await logTransaction("retirada", val, saldo, newSaldo, `Retirada manual de R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    setSaldo(newSaldo);
    setWithdrawValor("");
    setWithdrawOpen(false);
    fetchTransactions();
    toast({ title: `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} retirado da carteira` });
  };

  const handleClearHistory = async () => {
    if (!user) return;

    const { error } = await supabase
      .from("wallet_transactions")
      .delete()
      .eq("user_id", user.id)
      .eq("origem", "emprestimos");

    if (error) {
      toast({ title: "Erro ao limpar histórico", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }

    setClearConfirmOpen(false);
    fetchTransactions();
    toast({ title: "Histórico limpo com sucesso" });
  };

  const handleDeleteTransaction = async (transaction: any) => {
    if (!user) return;
    const isPositive = ["deposito", "pagamento", "estorno", "pagamento_juros"].includes(transaction.tipo);
    const revertValue = isPositive ? -Number(transaction.valor) : Number(transaction.valor);
    const newSaldo = saldo + revertValue;

    const { error: walletError } = await supabase
      .from("wallets")
      .update({ saldo: newSaldo })
      .eq("user_id", user.id);

    if (walletError) {
      toast({ title: "Erro ao reverter saldo", description: getSafeErrorMessage(walletError), variant: "destructive" });
      return;
    }

    // If it's a juros payment, revert the client's payment date to -1 month
    if (transaction.tipo === "pagamento_juros" && transaction.descricao) {
      // Extract client name from description "Juros recebidos de <nome>"
      const match = transaction.descricao.match(/Juros recebidos de (.+)/);
      if (match) {
        const clienteNome = match[1];
        const cliente = clientes.find(c => c.nome === clienteNome);
        if (cliente) {
          const pagDate = parseISO(cliente.dataPagamento);
          const year = pagDate.getFullYear();
          const month = pagDate.getMonth();
          const day = pagDate.getDate();
          const prevMonth = month === 0 ? 11 : month - 1;
          const prevYear = month === 0 ? year - 1 : year;
          const dataAnterior = cliente.periodicidade !== "mensal"
            ? format(addDays(pagDate, -diasSoJuros(cliente)), "yyyy-MM-dd")
            : `${prevYear}-${String(prevMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

          await supabase
            .from("clientes")
            .update({ data_pagamento: dataAnterior })
            .eq("id", cliente.id);
        }
      }
    }

    // If it's a full payment, restore the client from archive
    if (transaction.tipo === "pagamento" && transaction.descricao) {
      const match = transaction.descricao.match(/Pagamento recebido de (.+?) \(/);
      if (match) {
        const clienteNome = match[1];
        // Find the most recent archived record for this client
        const { data: archived } = await supabase
          .from("clientes_historico")
          .select("*")
          .eq("user_id", user.id)
          .eq("nome", clienteNome)
          .eq("tipo", "pago")
          .order("archived_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (archived) {
          // Restore client to active list
          await supabase.from("clientes").insert({
            id: archived.cliente_id || undefined,
            user_id: user.id,
            nome: archived.nome,
            valor: archived.valor,
            juros: archived.juros,
            telefone: archived.telefone || "",
            data_emprestimo: archived.data_emprestimo,
            data_pagamento: archived.data_pagamento,
          });

          // Remove from archive
          await supabase.from("clientes_historico").delete().eq("id", archived.id);
        }
      }
    }
    const { error } = await supabase
      .from("wallet_transactions")
      .delete()
      .eq("id", transaction.id);

    if (error) {
      toast({ title: "Erro ao excluir movimentação", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }

    setSaldo(newSaldo);
    fetchClientes();
    fetchTransactions();
    toast({ title: "Movimentação excluída", description: `Saldo revertido para R$ ${newSaldo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` });
  };

  const handleZerar = async () => {
    if (!user || saldo === 0) return;
    const { error } = await supabase
      .from("wallets")
      .update({ saldo: 0 })
      .eq("user_id", user.id);
    if (error) {
      toast({ title: "Erro ao zerar saldo", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }
    await logTransaction("retirada", saldo, saldo, 0, "Saldo zerado manualmente");
    setSaldo(0);
    setZerarConfirmOpen(false);
    fetchTransactions();
    toast({ title: "Saldo zerado com sucesso" });
  };

  useEffect(() => {
    if (user) {
      fetchClientes();
      fetchWallet();
      fetchTransactions();
    }
  }, [user]);

  const resetAddForm = () => {
    setNome("");
    setValor("");
    setJuros("");
    setTelefone("");
    setDataEmprestimo(new Date());
    setDataPagamento(addDays(new Date(), 30));
    setPeriodicidade("mensal");
    setNumeroParcelas("1");
    setDiasDiario("");
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!nome || !valor || !juros || !dataEmprestimo || !dataPagamento || !user) return;

    submittingRef.current = true;
    try {
      const empValor = parseFloat(valor);


      const totalParcelas = Math.max(1, parseInt(periodicidade === "diario" ? diasDiario : numeroParcelas) || 1);
      const proximoPagamento = periodicidade === "diario" ? addDays(dataPagamento, 1 - totalParcelas) : dataPagamento;
      const { error } = await supabase.from("clientes").insert({
        user_id: user.id,
        nome,
        telefone: telefone.trim(),
        valor: empValor,
        juros: parseFloat(juros),
        data_emprestimo: format(dataEmprestimo, "yyyy-MM-dd"),
        data_pagamento: format(proximoPagamento, "yyyy-MM-dd"),
        parcelas: totalParcelas,
        parcela_atual: totalParcelas,
        periodicidade,
      });

      if (error) {
        toast({ title: "Erro ao cadastrar", description: getSafeErrorMessage(error), variant: "destructive" });
        return;
      }

      // Deduct from wallet
      const newSaldo = saldo - empValor;
      await supabase.from("wallets").update({ saldo: newSaldo }).eq("user_id", user.id);
      await logTransaction("emprestimo", empValor, saldo, newSaldo, `Empréstimo para ${nome}`);
      setSaldo(newSaldo);

      const total = empValor + (empValor * parseFloat(juros) / 100);
      setSummaryData({
        nome,
        valor: empValor,
        juros: parseFloat(juros),
        dataEmprestimo: format(dataEmprestimo, "dd/MM/yyyy"),
        dataPagamento: format(proximoPagamento, "dd/MM/yyyy"),
        total,
        porDia: periodicidade === "diario" ? { valor: total / totalParcelas, dias: totalParcelas, pagos: 0, ultimo: format(dataPagamento, "dd/MM/yyyy") } : undefined,
      });
      resetAddForm();
      setOpen(false);
      setSummaryOpen(true);
      fetchClientes();
      fetchTransactions();
    } finally {
      submittingRef.current = false;
    }
  };

  const openSummaryForCliente = (c: Cliente) => {
    const total = c.valor + (c.valor * c.juros / 100);
    setSummaryData({
      nome: c.nome,
      valor: c.valor,
      juros: c.juros,
      dataEmprestimo: format(parseISO(c.dataEmprestimo), "dd/MM/yyyy"),
      dataPagamento: format(parseISO(c.dataPagamento), "dd/MM/yyyy"),
      total: c.periodicidade === "diario" ? valorPorDia(c) * c.parcelaAtual : total,
      porDia: c.periodicidade === "diario" ? { valor: valorPorDia(c), dias: c.parcelas, pagos: c.parcelas - c.parcelaAtual, ultimo: format(ultimoDia(c), "dd/MM/yyyy") } : undefined,
    });
    setSummaryOpen(true);
  };

  const openEdit = (c: Cliente) => {
    setEditId(c.id);
    setEditNome(c.nome);
    setEditValor(String(c.valor));
    setEditJuros(String(c.juros));
    setEditTelefone(c.telefone || "");
    setEditDataEmprestimo(parseISO(c.dataEmprestimo));
    setEditDataPagamento(dataFinal(c));
    setEditPeriodicidade(c.periodicidade || "mensal");
    setEditParcelas(String(c.parcelas));
    setEditOpen(true);
  };

  // Marcar o cliente liga a cobrança automática (o banco manda às 9h, 3 dias antes do vencimento; no Diário, no dia)
  const [avisosAberto, setAvisosAberto] = useState(false);
  const podeCobrar = user?.id === CONTA_COBRANCA;
  // números de onde a cobrança pode sair: o de sempre e o do Mozilla (ficam só no banco, não no código)
  const [numeros, setNumeros] = useState<{ principal: string; cobranca: string }>({ principal: "", cobranca: "" });
  useEffect(() => {
    if (!podeCobrar) return;
    supabase.from("emprestimo_cobranca_config" as any).select("numero_principal,numero_cobranca").eq("user_id", user!.id).maybeSingle()
      .then(({ data }) => { const d = data as any; setNumeros({ principal: d?.numero_principal?.slice(-4) ?? "", cobranca: d?.numero_cobranca?.slice(-4) ?? "" }); });
  }, [podeCobrar, user?.id]);
  const finalDe = (c: Cliente) => c.cobrarPor === "principal" || !numeros.cobranca ? numeros.principal : numeros.cobranca;
  const marcarCobranca = async (c: Cliente, liga: boolean, por: "principal" | "cobranca" = c.cobrarPor ?? "cobranca") => {
    const muda = (v: boolean, p: Cliente["cobrarPor"]) => setClientes((l) => l.map((x) => x.id === c.id ? { ...x, cobrarWhats: v, cobrarPor: p } : x));
    muda(liga, por);
    const { error } = await supabase.from("clientes").update({ cobrar_whats: liga, cobrar_por: por } as any).eq("id", c.id);
    if (error) { muda(!!c.cobrarWhats, c.cobrarPor); toast({ title: "Não consegui marcar", description: getSafeErrorMessage(error), variant: "destructive" }); return; }
    if (!liga) { toast({ title: "Cobrança automática desligada", description: c.nome }); return; }
    if (vaiParaCarlos(c.nome)) { toast({ title: "Marcado! ✅", description: "A diária deste cliente vai para o Carlos, todo dia às 15h e às 21h." }); return; }
    if (!telefoneOk(c.telefone)) {
      toast({ title: "Marcado, mas falta o telefone", description: "Coloque o telefone com o DDD e salve, para a cobrança poder sair." });
      openEdit(c);
      return;
    }
    const antes = c.periodicidade === "diario" ? 0 : 3;
    const falta = differenceInCalendarDays(parseISO(c.dataPagamento), new Date());
    const final = finalDe({ ...c, cobrarPor: por });
    toast({ title: final ? `Marcado! ✅ Sai do número final ${final}` : "Marcado! ✅", description: falta < 0
      ? "Este já venceu: a cobrança sai todo dia, às 9h, até você lançar o pagamento ou os juros."
      : falta <= antes
      ? "O vencimento está perto: a cobrança sai no próximo envio, entre 9h e 19h de Manaus. Se já saiu uma para este vencimento, não repete."
      : `A cobrança sai sozinha em ${format(addDays(parseISO(c.dataPagamento), -antes), "dd/MM/yyyy")}, às 9h.` });
  };
  // lista dos dias pagos (✅ ❌ ⏳) que vai no WhatsApp: só no Diário
  const [listaDe, setListaDe] = useState<Cliente | null>(null);
  const botaoLista = (c: Cliente, tamanho: string, icone: string) => podeCobrar && c.periodicidade === "diario" && c.parcelas > 1 && (
    <Button variant="ghost" size="icon" onClick={() => setListaDe(c)} className={cn(tamanho, "text-muted-foreground hover:text-primary")} title="Lista dos dias pagos">
      <ListChecks className={icone} />
    </Button>
  );
  const botaoCobranca = (c: Cliente, tamanho: string, icone: string) => {
    if (!podeCobrar) return null;
    const carlos = vaiParaCarlos(c.nome); // a diária vai para o Carlos, sempre pelo número principal: não tem escolha
    const final = c.cobrarWhats && !carlos ? finalDe(c) : "";
    const botao = (
      <Button variant="ghost" size="icon" aria-pressed={!!c.cobrarWhats} onClick={carlos ? () => marcarCobranca(c, !c.cobrarWhats) : undefined}
        className={cn(tamanho, final && "w-auto gap-1 px-1.5", c.cobrarWhats ? "bg-[#25D366] text-white hover:bg-[#1fb457] hover:text-white" : "text-muted-foreground hover:text-[#25D366]")}
        title={c.cobrarWhats ? `Cobrança automática ligada${final ? `, pelo número final ${final}` : ""} (clique para mudar)` : "Cobrar sozinho no WhatsApp antes do vencimento"}>
        <MessageCircle className={icone} />{final && <span className="text-[10px] font-bold leading-none">{final}</span>}
      </Button>
    );
    if (carlos) return botao;
    const opcao = (por: "principal" | "cobranca", nome: string) => {
      const n = numeros[por], atual = !!c.cobrarWhats && c.cobrarPor === por;
      return (
        <DropdownMenuItem disabled={!n} className="gap-2" onSelect={() => { if (!atual) marcarCobranca(c, true, por); }}>
          <CheckCircle className={cn("h-4 w-4 text-[#25D366]", !atual && "invisible")} />
          <span><b>{n ? `Final ${n}` : "Não conectado"}</b> <span className="text-xs text-muted-foreground">{nome}</span></span>
        </DropdownMenuItem>
      );
    };
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{botao}</DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Cobrar por qual número?</DropdownMenuLabel>
          {opcao("cobranca", "WhatsApp do Mozilla")}
          {opcao("principal", "WhatsApp de sempre")}
          {c.cobrarWhats && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive" onSelect={() => marcarCobranca(c, false)}>Desligar a cobrança</DropdownMenuItem></>}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editNome || !editValor || !editJuros || !editDataEmprestimo || !editDataPagamento || !editId) return;

    const { error } = await supabase
      .from("clientes")
      .update({
        nome: editNome,
        telefone: editTelefone.trim(),
        valor: parseFloat(editValor),
        juros: parseFloat(editJuros),
        data_emprestimo: format(editDataEmprestimo, "yyyy-MM-dd"),
        data_pagamento: format(editPeriodicidade === "diario" ? addDays(editDataPagamento, 1 - editRestam(editParcelas)) : editDataPagamento, "yyyy-MM-dd"),
        periodicidade: editPeriodicidade,
        ...(editMostraParcelas && parseInt(editParcelas) > editPagas
          ? { parcelas: parseInt(editParcelas), parcela_atual: parseInt(editParcelas) - editPagas }
          : {}),
      })
      .eq("id", editId);

    if (error) {
      toast({ title: "Erro ao editar", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }

    setEditOpen(false);
    fetchClientes();
  };

  const archiveCliente = async (cliente: Cliente, tipo: "removido" | "pago") => {
    if (!user) return;
    await supabase.from("clientes_historico" as any).insert({
      cliente_id: cliente.id,
      user_id: user.id,
      nome: cliente.nome,
      valor: cliente.valor,
      juros: cliente.juros,
      telefone: cliente.telefone,
      data_emprestimo: cliente.dataEmprestimo,
      data_pagamento: cliente.dataPagamento,
      tipo,
    });
  };

  const handleDelete = async (id: string) => {
    const cliente = clientes.find((c) => c.id === id);
    if (!cliente || !user) return;

    // Archive before deleting
    await archiveCliente(cliente, "removido");

    const { error } = await supabase.from("clientes").delete().eq("id", id);
    if (error) {
      toast({ title: "Erro ao excluir", description: getSafeErrorMessage(error), variant: "destructive" });
      return;
    }
    const newSaldo = saldo + cliente.valor;
    await supabase.from("wallets").update({ saldo: newSaldo }).eq("user_id", user.id);
    await logTransaction("estorno", cliente.valor, saldo, newSaldo, `Estorno - exclusão de ${cliente.nome}`);
    setSaldo(newSaldo);
    fetchClientes();
    fetchTransactions();
  };

  const gerarMensagemConfirmacaoPagamento = (nome: string, valorPago: number, proxVencimento?: string) => {
    const valorFmt = valorPago.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (proxVencimento) {
      return `Olá, ${nome}! Tudo bem?\n\nAgradecemos pelo pagamento da parcela no valor de R$ ${valorFmt}. ✅\nPróximo vencimento: ${proxVencimento}.\nEstamos sempre à disposição caso precise de algo!\nAgradeço sua atenção! 😊`;
    }
    return `Olá, ${nome}! Tudo bem?\n\nAgradecemos pelo pagamento total no valor de R$ ${valorFmt}. ✅\nFoi um prazer fazer negócios com você!\nEstamos sempre à disposição caso precise de algo no futuro.\nAgradeço sua atenção! 😊`;
  };

  const gerarMensagemConfirmacaoJuros = (cliente: { nome: string; valor: number; juros: number; dataPagamento: string }, novaDataPagamento: string) => {
    const valorJuros = cliente.valor * (cliente.juros / 100);
    const novaDataFmt = novaDataPagamento.split("-").reverse().join("/");
    return `Olá, ${cliente.nome}! Tudo bem?\n\nPassando para confirmar que o pagamento dos encargos no valor de R$ ${valorJuros.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} foi recebido com sucesso. ✅\nPróximo vencimento: ${novaDataFmt}.\nCaso tenha alguma dúvida, estou à disposição.\nAgradeço sua atenção! 😊`;
  };

  const gerarMensagemCobranca = (cliente: Cliente) => {
    if (cliente.periodicidade === "diario") {
      const dia = cliente.parcelas - cliente.parcelaAtual + 1;
      return `Olá, ${cliente.nome}! Tudo bem?\n\nPassando para lembrar do pagamento diário de ${reais(valorPorDia(cliente))} (dia ${dia} de ${cliente.parcelas}), com vencimento em ${format(parseISO(cliente.dataPagamento), "dd/MM/yyyy")}, que ainda está em aberto.\n\nSe já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊`;
    }
    const valorAcrescimo = cliente.valor * (cliente.juros / 100);
    const valorTotal = cliente.valor + valorAcrescimo;
    // o cliente pode pagar só o acréscimo (a porcentagem do contrato): a cobrança já diz quanto é (2026-12-02, o usuário pediu)
    const soAcrescimo = valorAcrescimo > 0
      ? `Caso prefira pagar somente o acréscimo, o valor é de R$ ${valorAcrescimo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.\n\n`
      : "";
    return `Olá, ${cliente.nome}! Tudo bem?\n\nPassando para lembrar que o pagamento no valor de R$ ${valorTotal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, com vencimento em ${format(parseISO(cliente.dataPagamento), "dd/MM/yyyy")}, ainda está em aberto.\n\n${soAcrescimo}Se já realizou o pagamento, por favor desconsidere esta mensagem. Caso precise de algum ajuste ou tenha alguma dúvida, estou à disposição.\n\nAgradeço sua atenção! 😊`;
  };

  const copiarMensagemCobranca = (cliente: Cliente) => {
    const msg = gerarMensagemCobranca(cliente);
    navigator.clipboard.writeText(msg);
    toast({ title: "Mensagem copiada!", description: "A mensagem de cobrança foi copiada para a área de transferência." });
  };

  const enviarWhatsApp = (cliente: Cliente) => {
    try {
      const msg = gerarMensagemCobranca(cliente);
      const telefoneFormatado = cliente.telefone.replace(/\D/g, "");
      if (!telefoneFormatado) {
        toast({ title: "Telefone não cadastrado", description: "Este cliente não possui telefone cadastrado.", variant: "destructive" });
        return;
      }
      const url = `https://api.whatsapp.com/send?phone=55${telefoneFormatado}&text=${encodeURIComponent(msg)}`;
      // Use location.href as fallback for iframe environments
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      navigator.clipboard.writeText(msg);
      toast({ title: "WhatsApp", description: "A mensagem foi copiada. Se o WhatsApp não abriu, cole a mensagem manualmente." });
    } catch (error) {
      console.error("Erro ao enviar WhatsApp:", error);
      toast({ title: "Erro", description: "Não foi possível abrir o WhatsApp. Tente copiar a mensagem manualmente.", variant: "destructive" });
    }
  };


  // Pagamento e juros: a tela atualiza na hora do clique e o banco grava em seguida,
  // um clique de cada vez e na ordem. (Antes a tela só mudava depois de 5-6 idas ao
  // servidor, e um novo clique usava a data antiga — saía a mensagem do clique anterior.)
  const filaRef = useRef<Promise<void>>(Promise.resolve());
  const naFila = (trabalho: () => Promise<void>) => {
    filaRef.current = filaRef.current.then(trabalho).catch((e) => console.error("[emprestimos] gravação:", e));
  };

  // Lê o saldo do banco na hora (nunca o da tela, que pode estar atrasado), credita e registra
  const creditarCarteira = async (valor: number, tipo: string, descricao: string) => {
    if (!user) return;
    const { data } = await supabase.from("wallets").select("saldo").eq("user_id", user.id).maybeSingle();
    const saldoAtual = data ? Math.max(0, Number(data.saldo) || 0) : 0;
    const novoSaldo = saldoAtual + valor;
    const { error } = await supabase.from("wallets").update({ saldo: novoSaldo }).eq("user_id", user.id);
    if (error) throw error;
    await logTransaction(tipo, valor, saldoAtual, novoSaldo, descricao);
    setSaldo(novoSaldo);
  };

  // O banco recusou: avisa e volta a tela para o que está gravado
  const falhouGravar = (titulo: string, error: unknown) => {
    toast({ title: titulo, description: getSafeErrorMessage(error), variant: "destructive" });
    fetchClientes();
    fetchWallet();
  };

  const ordenarPorPagamento = (lista: Cliente[]) =>
    [...lista].sort((a, b) => a.dataPagamento.localeCompare(b.dataPagamento));

  const handlePagarJuros = (id: string) => {
    const cliente = clientes.find((c) => c.id === id);
    if (!cliente || !user) return;

    const valorJuros = cliente.valor * (cliente.juros / 100);
    const novaData = addDays(parseISO(cliente.dataPagamento), diasSoJuros(cliente));
    const novaDataPagamento = format(novaData, "yyyy-MM-dd");
    // Copia imediatamente enquanto ainda está no contexto de clique do usuário
    navigator.clipboard.writeText(gerarMensagemConfirmacaoJuros(cliente, novaDataPagamento)).catch(() => {});

    setClientes((prev) => ordenarPorPagamento(prev.map((c) => (c.id === id ? { ...c, dataPagamento: novaDataPagamento } : c))));
    setSaldo((s) => s + valorJuros);
    toast({ title: "Juros recebidos! 📋 Mensagem copiada", description: `R$ ${valorJuros.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} creditado. Mensagem de confirmação copiada para o cliente.` });

    naFila(async () => {
      const { error } = await supabase.from("clientes").update({ data_pagamento: novaDataPagamento }).eq("id", id);
      if (error) { falhouGravar("Erro ao atualizar data", error); return; }
      try { await creditarCarteira(valorJuros, "pagamento_juros", `Juros recebidos de ${cliente.nome}`); }
      catch (e) { falhouGravar("Erro ao registrar pagamento de juros", e); return; }
      fetchTransactions();
    });
  };

  const handlePagar = (id: string) => {
    const cliente = clientes.find((c) => c.id === id);
    if (!cliente || !user) return;

    const valorJuros = cliente.valor * (cliente.juros / 100);
    const valorParcela = (cliente.valor + valorJuros) / cliente.parcelas;

    // Se ainda tem parcelas restantes (parcelaAtual > 1), apenas avança
    if (cliente.parcelas > 1 && cliente.parcelaAtual > 1) {
      const novaParcelaAtual = cliente.parcelaAtual - 1;
      const novaData = cliente.periodicidade === "mensal"
        ? addMonths(parseISO(cliente.dataPagamento), 1)
        : addDays(parseISO(cliente.dataPagamento), getDiasPeriodo(cliente.periodicidade));
      const novaDataStr = format(novaData, "yyyy-MM-dd");
      const proxFmt = format(novaData, "dd/MM/yyyy");
      const descricao = `Parcela ${cliente.parcelas - novaParcelaAtual}/${cliente.parcelas} recebida de ${cliente.nome}`;

      // Copia imediatamente enquanto ainda está no contexto de clique do usuário
      navigator.clipboard.writeText(gerarMensagemConfirmacaoPagamento(cliente.nome, valorParcela, proxFmt)).catch(() => {});

      setClientes((prev) => ordenarPorPagamento(prev.map((c) =>
        (c.id === id ? { ...c, parcelaAtual: novaParcelaAtual, dataPagamento: novaDataStr } : c))));
      setSaldo((s) => s + valorParcela);
      toast({
        title: `Parcela recebida! 📋 Mensagem copiada (${cliente.parcelas - novaParcelaAtual}/${cliente.parcelas})`,
        description: `R$ ${valorParcela.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · Próximo vencimento: ${proxFmt}`,
      });

      naFila(async () => {
        const { error } = await supabase
          .from("clientes")
          .update({ parcela_atual: novaParcelaAtual, data_pagamento: novaDataStr })
          .eq("id", id);
        if (error) { falhouGravar("Erro ao registrar parcela", error); return; }
        try { await creditarCarteira(valorParcela, "pagamento", descricao); }
        catch (e) { falhouGravar("Erro ao registrar parcela", e); return; }
        fetchTransactions();
      });
      return;
    }

    // Última parcela — encerra o empréstimo
    // Copia imediatamente enquanto ainda está no contexto de clique do usuário
    navigator.clipboard.writeText(gerarMensagemConfirmacaoPagamento(cliente.nome, valorParcela)).catch(() => {});

    setClientes((prev) => prev.filter((c) => c.id !== id));
    setSaldo((s) => s + valorParcela);
    toast({ title: "Empréstimo quitado! 📋 Mensagem copiada 🎉", description: `R$ ${valorParcela.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} recebidos. Mensagem de agradecimento copiada para o cliente.` });

    naFila(async () => {
      await archiveCliente(cliente, "pago");
      const { error } = await supabase.from("clientes").delete().eq("id", id);
      if (error) { falhouGravar("Erro ao registrar pagamento", error); return; }
      try {
        await creditarCarteira(valorParcela, "pagamento",
          `Pagamento final recebido de ${cliente.nome} (${cliente.parcelas}/${cliente.parcelas})`);
      } catch (e) { falhouGravar("Erro ao registrar pagamento", e); return; }
      fetchTransactions();
    });
  };

  const stats = useMemo(() => {
    const total = clientes.reduce((a, c) => a + c.valor, 0);
    const jurosDe = (c: { valor: number; juros: number }) => c.valor * (c.juros / 100);
    const totalJuros = clientes.reduce((a, c) => a + jurosDe(c), 0);
    const listaAtraso = clientes.filter((c) => isPast(parseISO(c.dataPagamento)));
    const atrasados = listaAtraso.length;
    const jurosAtraso = listaAtraso.reduce((a, c) => a + jurosDe(c), 0);
    const lucroTotal = total + totalJuros;
    return { total, totalJuros, lucroTotal, atrasados, jurosAtraso, aVencer: clientes.length - atrasados, jurosAVencer: totalJuros - jurosAtraso, ativos: clientes.length };
  }, [clientes]);

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card/80 backdrop-blur-sm sticky top-12 z-10">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4">
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight">Empréstimos</h1>
            <p className="text-xs text-muted-foreground truncate">Cadastro de clientes e controle</p>
          </div>
          <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) resetAddForm(); }}>
            <DialogTrigger asChild>
              <Button size="sm" className="gap-1.5">
                <Plus className="h-4 w-4" /> Novo Cliente
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <UserPlus className="h-5 w-5" /> Cadastrar Cliente
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleAdd} className="space-y-4 mt-2">
                <div className="space-y-2">
                  <Label>Nome do Cliente</Label>
                  <Input placeholder="Ex: João Silva" value={nome} onChange={(e) => setNome(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" /> Telefone <span className="text-muted-foreground text-xs font-normal">(opcional)</span></Label>
                  <CampoTelefone placeholder="Ex: (92) 99999-9999" value={telefone} onChange={setTelefone} />
                </div>
                <div className="space-y-2">
                  <Label>Valor do Empréstimo (R$)</Label>
                  <Input type="number" step="0.01" min="0.01" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} required />
                </div>
                {periodicidade !== "diario" && (
                <div className="space-y-2">
                  <Label>Nº de Parcelas</Label>
                  <div className="flex gap-2">
                    <Input type="number" min="1" max="60" placeholder="1" value={numeroParcelas} onChange={(e) => setNumeroParcelas(e.target.value)} className="flex-1" />
                    {["1", "3", "6", "12"].map((v) => (
                      <Button key={v} type="button" size="sm" variant={numeroParcelas === v ? "default" : "outline"} className="px-3" onClick={() => setNumeroParcelas(v)}>
                        {v}x
                      </Button>
                    ))}
                  </div>
                </div>
                )}
                <div className="space-y-2">
                  <Label>Juros (%)</Label>
                  <div className="flex gap-2">
                    <Input type="number" step="0.1" min="0" placeholder="Ex: 5" value={juros} onChange={(e) => setJuros(e.target.value)} required className="flex-1" />
                    {["10", "20", "30"].map((v) => (
                      <Button key={v} type="button" size="sm" variant={juros === v ? "default" : "outline"} className="px-3" onClick={() => setJuros(v)}>
                        {v}%
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Periodicidade</Label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <Button type="button" size="sm" onClick={() => handleSetPeriodicidade("mensal")}
                      className={`flex-1 h-9 border transition-all ${periodicidade === "mensal" ? "bg-blue-600 text-white border-blue-600" : "bg-transparent text-blue-400 border-blue-500/50 hover:bg-blue-500/10"}`}>
                      Mensal
                    </Button>
                    <Button type="button" size="sm" onClick={() => handleSetPeriodicidade("vinte_dias")}
                      className={`flex-1 h-9 border transition-all ${periodicidade === "vinte_dias" ? "bg-orange-600 text-white border-orange-600" : "bg-transparent text-orange-400 border-orange-500/50 hover:bg-orange-500/10"}`}>
                      20 Dias
                    </Button>
                    <Button type="button" size="sm" onClick={() => handleSetPeriodicidade("quinzenal")}
                      className={`flex-1 h-9 border transition-all ${periodicidade === "quinzenal" ? "bg-purple-600 text-white border-purple-600" : "bg-transparent text-purple-400 border-purple-500/50 hover:bg-purple-500/10"}`}>
                      Quinzenal
                    </Button>
                    <Button type="button" size="sm" onClick={() => handleSetPeriodicidade("diario")}
                      className={`flex-1 h-9 border transition-all ${periodicidade === "diario" ? "bg-teal-600 text-white border-teal-600" : "bg-transparent text-teal-400 border-teal-500/50 hover:bg-teal-500/10"}`}>
                      Diário
                    </Button>
                  </div>
                  {periodicidade === "diario" && (
                    <div className="space-y-2 pt-1">
                      <Label htmlFor="dias-diario">Quantidade de dias</Label>
                      <Input id="dias-diario" type="number" min="1" max="365" step="1" placeholder="Ex: 12" value={diasDiario} onChange={(e) => handleSetDiasDiario(e.target.value)} required />
                      <ContaDiaria valor={valor} juros={juros} dias={diasDiario} />
                    </div>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>Prazo rápido</Label>
                  <div className="flex gap-2">
                    {[7, 15, 20, 30].map((dias) => (
                      <Button key={dias} type="button" size="sm" variant="outline" className="flex-1 text-xs px-1"
                        onClick={() => periodicidade === "diario" ? handleSetDiasDiario(String(dias)) : setDataPagamento(addDays(dataEmprestimo ?? new Date(), dias))}>
                        {dias}d
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Data do Empréstimo</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !dataEmprestimo && "text-muted-foreground")}>
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {dataEmprestimo ? format(dataEmprestimo, "dd/MM/yyyy") : "Selecionar"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={dataEmprestimo} onSelect={handleSetDataEmprestimo} initialFocus className="p-3 pointer-events-auto" />
                      </PopoverContent>
                    </Popover>
                  </div>
                  <div className="space-y-2">
                    <Label>Data de Pagamento</Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !dataPagamento && "text-muted-foreground")}>
                          <CalendarIcon className="mr-2 h-4 w-4" />
                          {dataPagamento ? format(dataPagamento, "dd/MM/yyyy") : "Selecionar"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={dataPagamento} onSelect={handleSetDataPagamento} initialFocus className="p-3 pointer-events-auto" />
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
                <Button type="submit" className="w-full">Cadastrar</Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </header>

      {podeCobrar && listaDe && <ListaDiaria cliente={{ id: listaDe.id, nome: listaDe.nome, telefone: listaDe.telefone, dias: listaDe.parcelas, valor: valorPorDia(listaDe), inicio: listaDe.dataEmprestimo }} userId={user!.id} onFechar={() => setListaDe(null)} />}
      {podeCobrar && <AvisosCarlos aberto={avisosAberto} onAberto={setAvisosAberto} userId={user!.id} />}
      {podeCobrar && <div className="px-4 pt-4 empty:hidden sm:px-6"><ConfirmarPagamentos /></div>}

      {/* Summary Popup */}
      <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
        <DialogContent className="w-[92vw] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-green-500" /> Resumo do Empréstimo
            </DialogTitle>
          </DialogHeader>
          {summaryData && (
            <div className="space-y-3 mt-1">
              <div className="rounded-lg border p-4 text-sm leading-relaxed space-y-2">
                <p className="font-bold text-base">Situação do seu Contrato</p>
                <p className="text-muted-foreground text-xs">Olá {summaryData.nome}!</p>
                <p className="text-muted-foreground text-xs">Segue o resumo do seu contrato:</p>
                <div className="space-y-1 pt-1">
                  <p>💵 Valor: <span className="font-semibold">R$ {summaryData.valor.toFixed(2)}</span></p>
                  <p>📊 Acréscimo <span className="font-semibold">{summaryData.juros}%</span></p>
                  {summaryData.porDia && (
                    <p>📆 Valor por dia: <span className="font-semibold text-teal-400">{reais(summaryData.porDia.valor)}</span> — {summaryData.porDia.pagos} de {summaryData.porDia.dias} dias pagos</p>
                  )}
                  <p>⏳ Saldo devedor: <span className="font-semibold text-green-500">R$ {summaryData.total.toFixed(2)}</span></p>
                  <p>📅 Próximo vencimento: <span className="font-semibold">{summaryData.dataPagamento}</span> — R$ {(summaryData.porDia?.valor ?? summaryData.total).toFixed(2)}</p>
                  {summaryData.porDia && <p>🏁 Último pagamento: <span className="font-semibold">{summaryData.porDia.ultimo}</span></p>}
                </div>
                <p className="pt-1 text-muted-foreground text-xs">Qualquer dúvida estou à disposição! 🙏</p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    const fmt = (v: number) => v.toFixed(2);
                    const text = `*_Situação do seu Contrato_*\n\nOlá ${summaryData.nome}!\nSegue o resumo do seu contrato:\n\n💵 Valor: R$ ${fmt(summaryData.valor)}\n📊 Acréscimo ${summaryData.juros}%\n${summaryData.porDia ? `📆 Valor por dia: ${reais(summaryData.porDia.valor)} — ${summaryData.porDia.pagos} de ${summaryData.porDia.dias} dias pagos\n` : ""}⏳ Saldo devedor: R$ ${fmt(summaryData.total)}\n📅 Próximo vencimento: ${summaryData.dataPagamento} — R$ ${fmt(summaryData.porDia?.valor ?? summaryData.total)}${summaryData.porDia ? `\n🏁 Último pagamento: ${summaryData.porDia.ultimo}` : ""}\n\nQualquer dúvida estou à disposição! 🙏`;
                    navigator.clipboard.writeText(text);
                    toast({ title: "Resumo copiado!" });
                  }}
                >
                  <Copy className="h-4 w-4 mr-2" /> Copiar
                </Button>
                <Button className="flex-1" onClick={() => setSummaryOpen(false)}>
                  Fechar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-5 w-5" /> Editar Cliente
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Nome do Cliente</Label>
              <Input placeholder="Ex: João Silva" value={editNome} onChange={(e) => setEditNome(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" /> Telefone <span className="text-muted-foreground text-xs font-normal">(opcional)</span></Label>
              <CampoTelefone placeholder="Ex: (92) 99999-9999" value={editTelefone} onChange={setEditTelefone} />
            </div>
            <div className="space-y-2">
              <Label>Valor do Empréstimo (R$)</Label>
              <Input type="number" step="0.01" min="0.01" placeholder="0,00" value={editValor} onChange={(e) => setEditValor(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Juros (%)</Label>
              <Input type="number" step="0.1" min="0" placeholder="Ex: 5" value={editJuros} onChange={(e) => setEditJuros(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label>Periodicidade</Label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Button type="button" size="sm" onClick={() => handleSetEditPeriodicidade("mensal")}
                  className={`flex-1 h-9 border transition-all ${editPeriodicidade === "mensal" ? "bg-blue-600 text-white border-blue-600" : "bg-transparent text-blue-400 border-blue-500/50 hover:bg-blue-500/10"}`}>
                  Mensal
                </Button>
                <Button type="button" size="sm" onClick={() => handleSetEditPeriodicidade("vinte_dias")}
                  className={`flex-1 h-9 border transition-all ${editPeriodicidade === "vinte_dias" ? "bg-orange-600 text-white border-orange-600" : "bg-transparent text-orange-400 border-orange-500/50 hover:bg-orange-500/10"}`}>
                  20 Dias
                </Button>
                <Button type="button" size="sm" onClick={() => handleSetEditPeriodicidade("quinzenal")}
                  className={`flex-1 h-9 border transition-all ${editPeriodicidade === "quinzenal" ? "bg-purple-600 text-white border-purple-600" : "bg-transparent text-purple-400 border-purple-500/50 hover:bg-purple-500/10"}`}>
                  Quinzenal
                </Button>
                <Button type="button" size="sm" onClick={() => handleSetEditPeriodicidade("diario")}
                  className={`flex-1 h-9 border transition-all ${editPeriodicidade === "diario" ? "bg-teal-600 text-white border-teal-600" : "bg-transparent text-teal-400 border-teal-500/50 hover:bg-teal-500/10"}`}>
                  Diário
                </Button>
              </div>
              {editMostraParcelas && (
                <div className="space-y-2 pt-1">
                  <Label htmlFor="edit-parcelas">{editPeriodicidade === "diario" ? "Quantidade de dias" : "Nº de Parcelas"}{editPagas > 0 ? ` (${editPagas} já ${editPagas === 1 ? "pago" : "pagos"})` : ""}</Label>
                  <Input id="edit-parcelas" type="number" min={editPagas + 1} max="365" step="1" value={editParcelas} onChange={(e) => handleSetEditParcelas(e.target.value)} required />
                  {editPeriodicidade === "diario" && <ContaDiaria valor={editValor} juros={editJuros} dias={editParcelas} />}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Data do Empréstimo</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !editDataEmprestimo && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {editDataEmprestimo ? format(editDataEmprestimo, "dd/MM/yyyy") : "Selecionar"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={editDataEmprestimo} onSelect={setEditDataEmprestimo} initialFocus className="p-3 pointer-events-auto" />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label>Data de Pagamento</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !editDataPagamento && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {editDataPagamento ? format(editDataPagamento, "dd/MM/yyyy") : "Selecionar"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={editDataPagamento} onSelect={setEditDataPagamento} initialFocus className="p-3 pointer-events-auto" />
                  </PopoverContent>
                </Popover>
              </div>
            </div>
            <Button type="submit" className="w-full">Salvar Alterações</Button>
          </form>
        </DialogContent>
      </Dialog>

      <main className="p-4 sm:p-6 space-y-4 sm:space-y-6">



        {/* Wallet Card - Acima do Lucro Total */}
        <Card className="border-border/50">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Wallet className="h-5 w-5 text-primary" /> Saldo da Carteira
              </CardTitle>
              <div className="flex items-center gap-1">
                <Dialog open={depositOpen} onOpenChange={setDepositOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm" variant="outline" className="gap-1 text-green-600 border-green-600/30 hover:bg-green-600/10">
                      <ArrowDownCircle className="h-3.5 w-3.5" /> Depositar
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                      <DialogTitle>Depositar na Carteira</DialogTitle>
                      <DialogDescription>Adicione fundos à sua carteira.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3 mt-2">
                      <div className="space-y-2">
                        <Label>Valor (R$)</Label>
                        <Input type="number" step="0.01" min="0.01" placeholder="0,00" value={depositValor} onChange={(e) => setDepositValor(e.target.value)} />
                      </div>
                      <Button className="w-full" onClick={handleDeposit}>Confirmar Depósito</Button>
                    </div>
                  </DialogContent>
                </Dialog>
                <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm" variant="outline" className="gap-1 text-destructive border-destructive/30 hover:bg-destructive/10">
                      <ArrowUpCircle className="h-3.5 w-3.5" /> Retirar
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-sm">
                    <DialogHeader>
                      <DialogTitle>Retirar da Carteira</DialogTitle>
                      <DialogDescription>Retire fundos da sua carteira.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3 mt-2">
                      <div className="space-y-2">
                        <Label>Valor (R$)</Label>
                        <Input type="number" step="0.01" min="0.01" placeholder="0,00" value={withdrawValor} onChange={(e) => setWithdrawValor(e.target.value)} />
                      </div>
                      <p className="text-xs text-muted-foreground">Saldo disponível: R$ {saldo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                      <Button className="w-full" onClick={handleWithdraw}>Confirmar Retirada</Button>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="flex flex-col items-center gap-2 mb-4">
              <p className="text-3xl font-bold font-mono text-primary">
                {walletLoading ? "..." : `R$ ${saldo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </p>
            </div>
            <div className="flex items-center justify-between gap-2">
              <Button variant="ghost" size="sm" className="text-xs gap-1" onClick={() => { setShowTransactions(!showTransactions); if (!showTransactions) fetchTransactions(); }}>
                <Clock className="h-3.5 w-3.5" /> {showTransactions ? "Ocultar Histórico" : "Ver Histórico"}
              </Button>
              <div className="flex gap-1">
                <AlertDialog open={zerarConfirmOpen} onOpenChange={setZerarConfirmOpen}>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="sm" className="text-xs text-warning">Zerar</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Zerar saldo da carteira?</AlertDialogTitle>
                      <AlertDialogDescription>O saldo atual de R$ {saldo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} será zerado.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction onClick={handleZerar} className="bg-warning text-warning-foreground hover:bg-warning/90">Zerar</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>

            {showTransactions && (
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Movimentações</p>
                  <div className="flex items-center gap-2">
                    <Select value={filtroMes} onValueChange={setFiltroMes}>
                      <SelectTrigger className="h-8 w-[140px] text-xs">
                        <SelectValue placeholder="Mês" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="todos">Todos</SelectItem>
                        {mesesDisponiveis.map((m) => (
                          <SelectItem key={m} value={m}>
                            {format(parseISO(`${m}-01`), "MMM yyyy", { locale: ptBR })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <AlertDialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="sm" className="text-xs text-destructive">Limpar</Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Limpar histórico?</AlertDialogTitle>
                          <AlertDialogDescription>Todas as movimentações serão removidas permanentemente.</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={handleClearHistory} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Limpar</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
                <div className="space-y-2 max-h-[300px] overflow-y-auto">
                  {transacoesFiltradas.length === 0 ? (
                    <p className="text-center text-muted-foreground text-xs py-4">Nenhuma movimentação registrada.</p>
                  ) : (
                    transacoesFiltradas.map((t) => {
                      const isPositive = ["deposito", "pagamento", "estorno", "pagamento_juros"].includes(t.tipo);
                      return (
                        <div key={t.id} className="flex items-center justify-between border rounded-md p-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            {isPositive ? <ArrowDownCircle className="h-3.5 w-3.5 text-green-500 shrink-0" /> : <ArrowUpCircle className="h-3.5 w-3.5 text-destructive shrink-0" />}
                            <div className="min-w-0">
                              <p className="truncate font-medium">{t.descricao}</p>
                              <p className="text-muted-foreground">{format(parseISO(t.created_at), "dd/MM/yy HH:mm")}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`font-mono font-medium ${isPositive ? "text-green-500" : "text-destructive"}`}>
                              {isPositive ? "+" : "-"}R$ {Number(t.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive">
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Excluir movimentação?</AlertDialogTitle>
                                  <AlertDialogDescription>O saldo será revertido automaticamente.</AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => handleDeleteTransaction(t)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Excluir</AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Financial Summary */}
        {/* Financial Summary - always visible */}
        <>
            {/* Lucro Total */}
            <div className="mb-4">
              <Card className="bg-card border-border/50 w-full">
                <CardContent className="p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-2">
                  <div className="rounded-xl bg-green-500/15 p-3">
                    <TrendingUp className="h-6 w-6 text-green-500" />
                  </div>
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Lucro Total</p>
                  <p className="text-2xl sm:text-3xl font-bold font-mono text-green-500">R$ {stats.totalJuros.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                  <p className="text-[11px] text-muted-foreground">Total de Juros</p>
                </CardContent>
              </Card>
            </div>

            <Card className="bg-card border-border/50 w-full">
              <CardContent className="p-4 flex items-center justify-center gap-3">
                <div className="rounded-xl bg-emerald-500/15 p-2.5">
                  <Banknote className="h-5 w-5 text-emerald-500" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Total Emprestado</p>
                  <p className="text-lg font-bold font-mono">R$ {stats.total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
              </CardContent>
            </Card>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <Card className="bg-card border-border/50">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className="rounded-xl bg-purple-500/15 p-2.5">
                    <Landmark className="h-5 w-5 text-purple-500" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Clientes Ativos</p>
                    <p className="text-lg font-bold font-mono">{clientes.length}</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="bg-card border-border/50">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className="rounded-xl bg-destructive/15 p-2.5">
                    <AlertTriangle className="h-5 w-5 text-destructive" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Em Atraso</p>
                    <p className="text-lg font-bold font-mono text-destructive">{stats.atrasados}</p>
                    <p className="text-[11px] text-muted-foreground">Juros: <span className="font-mono font-semibold text-destructive">R$ {stats.jurosAtraso.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></p>
                  </div>
                </CardContent>
              </Card>
              <Card className="bg-card border-border/50 col-span-2 sm:col-span-1">
                <CardContent className="p-4 flex items-center gap-3">
                  <div className="rounded-xl bg-amber-500/15 p-2.5">
                    <Clock className="h-5 w-5 text-amber-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Juros a Vencer</p>
                    <p className="text-lg font-bold font-mono text-amber-500">R$ {stats.jurosAVencer.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                    <p className="text-[11px] text-muted-foreground">{stats.aVencer} cliente(s) em dia</p>
                  </div>
                </CardContent>
              </Card>
            </div>
          </>



        {/* Clients Table */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <CardTitle className="text-base font-semibold">Clientes</CardTitle>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <Button variant="outline" size="sm" className="h-9 px-3 gap-1.5" onClick={handlePrint}>
                  <Printer className="h-4 w-4" />
                  <span className="text-xs">Print</span>
                </Button>
                {podeCobrar && (
                  <Button variant="outline" size="sm" className="h-9 px-3 gap-1.5" onClick={() => setAvisosAberto(true)}>
                    <MessageCircle className="h-4 w-4 text-[#25D366]" />
                    <span className="text-xs">Cobrança</span>
                  </Button>
                )}
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                    placeholder="Buscar..."
                    value={busca}
                    onChange={(e) => setBusca(e.target.value)}
                    className="pl-8 h-9 w-full sm:w-[200px]"
                  />
                </div>
                <Select value={filtroStatus} onValueChange={(v) => setFiltroStatus(v as "todos" | "em_dia" | "atrasado")}>
                  <SelectTrigger className="h-9 w-full sm:w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    <SelectItem value="em_dia">Em dia</SelectItem>
                    <SelectItem value="atrasado">Em atraso</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {loading && clientes.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">Carregando...</p>
            ) : (
              <>
                {/* Mobile cards */}
                <div className="space-y-3 md:hidden">
                  {clientes
                    .filter((c) => {
                      const matchNome = casaComBusca(c.nome, null, busca);
                      const atrasado = isPast(parseISO(c.dataPagamento));
                      const matchStatus = filtroStatus === "todos" || (filtroStatus === "atrasado" && atrasado) || (filtroStatus === "em_dia" && !atrasado);
                      return matchNome && matchStatus;
                    })
                    .sort((a, b) => {
                      const dateA = parseISO(a.dataPagamento);
                      const dateB = parseISO(b.dataPagamento);
                      const overA = isPast(dateA) ? 0 : 1;
                      const overB = isPast(dateB) ? 0 : 1;
                      if (overA !== overB) return overA - overB;
                      return dateA.getTime() - dateB.getTime();
                    })
                    .map((c) => {
                      const atrasado = isPast(parseISO(c.dataPagamento));
                      const mostrarCobranca = isBefore(parseISO(c.dataPagamento), addDays(new Date(), 2));
                      const valorJuros = c.valor * (c.juros / 100);
                      const valorReceber = c.valor + valorJuros;
                      return (
                        <div key={c.id} className="border rounded-lg p-3 space-y-2 cursor-pointer active:bg-muted/60" onClick={() => openSummaryForCliente(c)}>
                          <div className="flex items-center justify-between">
                            <div className="flex flex-col min-w-0">
                              <span className="font-medium text-sm">{c.nome}</span>
                              {c.parcelas > 1 && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  Parcela {c.parcelas - c.parcelaAtual + 1}/{c.parcelas}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                              <Badge variant={atrasado ? "destructive" : "default"} className={`text-xs ${paidJurosIds.has(c.id) ? "bg-blue-600 hover:bg-blue-700 text-white" : !atrasado ? "bg-green-600 hover:bg-green-700 text-white" : ""}`}>
                                {paidJurosIds.has(c.id) ? "Pago" : atrasado ? "Atraso" : "Em dia"}
                              </Badge>
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-7 w-7 text-green-600 hover:text-green-700">
                                    <CheckCircle className="h-3 w-3" />
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>Confirmar pagamento{c.parcelas > 1 ? ` (parcela ${c.parcelas - c.parcelaAtual + 1}/${c.parcelas})` : ""}?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      {c.parcelas > 1
                                        ? <>Parcela de <strong>R$ {((c.valor + c.valor * c.juros / 100) / c.parcelas).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>. Restam {c.parcelaAtual - 1} parcela(s) após este pagamento. Vencimento avança {textoAvanco(c.periodicidade)}.</>
                                        : <>O valor de <strong>R$ {valorReceber.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> será devolvido à carteira.</>}
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                    <AlertDialogAction onClick={() => handlePagar(c.id)} className="bg-green-600 text-white hover:bg-green-700">
                                      Pagar
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-7 w-7 text-blue-500 hover:text-blue-600" title="Pagar somente juros">
                                    <Percent className="h-3 w-3" />
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>Pagar somente os juros?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      O valor de <strong>R$ {valorJuros.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> (juros) será creditado na carteira. O cliente continuará ativo.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                    <AlertDialogAction onClick={() => handlePagarJuros(c.id)} className="bg-blue-500 text-white hover:bg-blue-600">
                                      Pagar Juros
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                              {botaoCobranca(c, "h-7 w-7", "h-3 w-3")}
                              {botaoLista(c, "h-7 w-7", "h-3 w-3")}
                              {mostrarCobranca && (
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-warning hover:text-warning" onClick={() => copiarMensagemCobranca(c)} title="Copiar mensagem de cobrança">
                                  <Copy className="h-3 w-3" />
                                </Button>
                              )}
                              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(c)}>
                                <Pencil className="h-3 w-3" />
                              </Button>
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive">
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>Excluir cliente?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      Ao excluir <strong>{c.nome}</strong>, todos os dados serão removidos permanentemente.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                    <AlertDialogAction onClick={() => handleDelete(c.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                      Excluir
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                            <span>Valor: <span className="font-mono text-foreground">R$ {c.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></span>
                            <span>Juros: <span className="font-mono text-foreground">{c.juros}%</span></span>
                            <span>Juros R$: <span className="font-mono text-warning">R$ {valorJuros.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></span>
                            <span>Receber: <span className="font-mono font-semibold text-success">R$ {valorReceber.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></span>
                            {c.periodicidade === "diario" && <span className="text-teal-400">{reais(valorPorDia(c))}/dia</span>}
                            <span>Emp: {format(parseISO(c.dataEmprestimo), "dd/MM/yy")}</span>
                            <span>Pag: {format(dataFinal(c), "dd/MM/yy")}</span>
                            {c.periodicidade === "diario" && <span className="text-teal-400">Próximo: {format(parseISO(c.dataPagamento), "dd/MM/yy")}</span>}
                          </div>
                        </div>
                      );
                    })}
                </div>
                {/* Desktop table */}
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nome</TableHead>
                        <TableHead>Valor</TableHead>
                        <TableHead>Juros</TableHead>
                        <TableHead>Valor dos Juros</TableHead>
                        <TableHead>Valor a Receber</TableHead>
                        <TableHead>Data Empréstimo</TableHead>
                        <TableHead>Data Pagamento</TableHead>
                        <TableHead>Telefone</TableHead>
                        <TableHead>Período</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {clientes
                        .filter((c) => {
                          const matchNome = casaComBusca(c.nome, null, busca);
                          const atrasado = isPast(parseISO(c.dataPagamento));
                          const matchStatus = filtroStatus === "todos" || (filtroStatus === "atrasado" && atrasado) || (filtroStatus === "em_dia" && !atrasado);
                          return matchNome && matchStatus;
                        })
                        .sort((a, b) => {
                          const dateA = parseISO(a.dataPagamento);
                          const dateB = parseISO(b.dataPagamento);
                          const overA = isPast(dateA) ? 0 : 1;
                          const overB = isPast(dateB) ? 0 : 1;
                          if (overA !== overB) return overA - overB;
                          return dateA.getTime() - dateB.getTime();
                        })
                        .map((c) => {
                          const atrasado = isPast(parseISO(c.dataPagamento));
                          const mostrarCobranca = isBefore(parseISO(c.dataPagamento), addDays(new Date(), 2));
                          const valorJuros = c.valor * (c.juros / 100);
                          const valorReceber = c.valor + valorJuros;
                          return (
                            <TableRow key={c.id} className="cursor-pointer hover:bg-muted/60" onClick={() => openSummaryForCliente(c)}>
                              <TableCell className="font-medium">
                                <div>{c.nome}</div>
                                {c.parcelas > 1 && (
                                  <div className="text-[10px] text-muted-foreground font-mono">
                                    {c.parcelas - c.parcelaAtual + 1}/{c.parcelas}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="font-mono">R$ {c.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                              <TableCell className="font-mono">{c.juros}%</TableCell>
                              <TableCell className="font-mono text-warning">R$ {valorJuros.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                              <TableCell className="font-mono font-semibold text-success">
                                R$ {valorReceber.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                {c.periodicidade === "diario" && <div className="text-[10px] font-normal text-teal-400 whitespace-nowrap">{reais(valorPorDia(c))}/dia</div>}
                              </TableCell>
                              <TableCell className="text-muted-foreground">{format(parseISO(c.dataEmprestimo), "dd/MM/yyyy")}</TableCell>
                              <TableCell className="text-muted-foreground">
                                {format(dataFinal(c), "dd/MM/yyyy")}
                                {c.periodicidade === "diario" && <div className="text-[10px] text-teal-400 whitespace-nowrap">Próximo: {format(parseISO(c.dataPagamento), "dd/MM")}</div>}
                              </TableCell>
                              <TableCell className="text-muted-foreground font-mono text-xs">{c.telefone || "—"}</TableCell>
                              <TableCell>
                                <Badge className={`inline-flex items-center justify-center whitespace-nowrap w-20 text-[10px] ${c.periodicidade === "quinzenal" ? "bg-purple-600 hover:bg-purple-700 text-white" : c.periodicidade === "vinte_dias" ? "bg-orange-600 hover:bg-orange-700 text-white" : c.periodicidade === "diario" ? "bg-teal-600 hover:bg-teal-700 text-white" : "bg-blue-600 hover:bg-blue-700 text-white"}`}>
                                  {c.periodicidade === "quinzenal" ? "Quinzenal" : c.periodicidade === "vinte_dias" ? "20 Dias" : c.periodicidade === "diario" ? "Diário" : "Mensal"}
                                </Badge>
                              </TableCell>
                              <TableCell>
                                <Badge variant={atrasado ? "destructive" : "default"} className={`whitespace-nowrap ${paidJurosIds.has(c.id) ? "bg-blue-600 hover:bg-blue-700 text-white" : !atrasado ? "bg-green-600 hover:bg-green-700 text-white" : ""}`}>
                                  {paidJurosIds.has(c.id) ? "Pago" : atrasado ? "Em atraso" : "Em dia"}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-end gap-1">
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                      <Button variant="ghost" size="icon" className="h-8 w-8 text-green-600 hover:text-green-700">
                                        <CheckCircle className="h-3.5 w-3.5" />
                                      </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                      <AlertDialogHeader>
                                        <AlertDialogTitle>Confirmar pagamento{c.parcelas > 1 ? ` (${c.parcelas - c.parcelaAtual + 1}/${c.parcelas})` : ""}?</AlertDialogTitle>
                                        <AlertDialogDescription>
                                          {c.parcelas > 1
                                            ? <>Parcela de <strong>R$ {((c.valor + c.valor * c.juros / 100) / c.parcelas).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>. Restam {c.parcelaAtual - 1} parcela(s). Vencimento avança {textoAvanco(c.periodicidade)}.</>
                                            : <>O valor total de <strong>R$ {valorReceber.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> (valor + juros) será devolvido à sua carteira.</>}
                                        </AlertDialogDescription>
                                      </AlertDialogHeader>
                                      <AlertDialogFooter>
                                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                        <AlertDialogAction onClick={() => handlePagar(c.id)} className="bg-green-600 text-white hover:bg-green-700">
                                          Confirmar Pagamento
                                        </AlertDialogAction>
                                      </AlertDialogFooter>
                                    </AlertDialogContent>
                                  </AlertDialog>
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                      <Button variant="ghost" size="icon" className="h-8 w-8 text-blue-500 hover:text-blue-600" title="Pagar somente juros">
                                        <Percent className="h-3.5 w-3.5" />
                                      </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                      <AlertDialogHeader>
                                        <AlertDialogTitle>Pagar somente os juros?</AlertDialogTitle>
                                        <AlertDialogDescription>
                                          O valor de <strong>R$ {valorJuros.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> (juros) será creditado na sua carteira. O cliente continuará ativo.
                                        </AlertDialogDescription>
                                      </AlertDialogHeader>
                                      <AlertDialogFooter>
                                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                        <AlertDialogAction onClick={() => handlePagarJuros(c.id)} className="bg-blue-500 text-white hover:bg-blue-600">
                                          Pagar Juros
                                        </AlertDialogAction>
                                      </AlertDialogFooter>
                                    </AlertDialogContent>
                                  </AlertDialog>
                                  {botaoCobranca(c, "h-8 w-8", "h-3.5 w-3.5")}
                              {botaoLista(c, "h-8 w-8", "h-3.5 w-3.5")}
                                  {mostrarCobranca && (
                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-warning hover:text-warning" onClick={() => copiarMensagemCobranca(c)} title="Copiar mensagem de cobrança">
                                      <Copy className="h-3.5 w-3.5" />
                                    </Button>
                                  )}
                                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(c)}>
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive">
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                      <AlertDialogHeader>
                                        <AlertDialogTitle>Excluir cliente?</AlertDialogTitle>
                                        <AlertDialogDescription>
                                          Ao excluir <strong>{c.nome}</strong>, todos os dados serão permanentemente removidos.
                                        </AlertDialogDescription>
                                      </AlertDialogHeader>
                                      <AlertDialogFooter>
                                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                        <AlertDialogAction onClick={() => handleDelete(c.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                          Excluir
                                        </AlertDialogAction>
                                      </AlertDialogFooter>
                                    </AlertDialogContent>
                                  </AlertDialog>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </main>

      {/* Div oculta para print */}
      <div ref={printRef} style={{ position: "fixed", left: "-9999px", top: 0, width: "900px", padding: "24px", background: "#0f172a", color: "#f1f5f9", fontFamily: "sans-serif" }}>
        <div style={{ marginBottom: "16px", borderBottom: "1px solid #334155", paddingBottom: "12px", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <h2 style={{ fontSize: "18px", fontWeight: "bold", color: "#34d399", margin: 0 }}>Lista de Clientes</h2>
            <p style={{ fontSize: "12px", color: "#94a3b8", margin: "4px 0 0" }}>{format(new Date(), "dd/MM/yyyy HH:mm", { locale: ptBR })}</p>
          </div>
          <p style={{ fontSize: "11px", color: "#64748b", margin: 0 }}>Total: {clientes.length} clientes</p>
        </div>
        {(() => {
          const totalEmprestado = clientes.reduce((s, c) => s + c.valor, 0);
          const totalJuros = clientes.reduce((s, c) => s + c.valor * (c.juros / 100), 0);
          const totalGeral = totalEmprestado + totalJuros;
          const fmt = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          return (
            <div style={{ display: "flex", gap: "16px", marginBottom: "16px" }}>
              <div style={{ background: "#1e293b", borderRadius: "8px", padding: "10px 16px", flex: 1 }}>
                <p style={{ margin: 0, fontSize: "11px", color: "#94a3b8" }}>Total Emprestado</p>
                <p style={{ margin: "4px 0 0", fontSize: "16px", fontWeight: "bold", color: "#60a5fa" }}>{fmt(totalEmprestado)}</p>
              </div>
              <div style={{ background: "#1e293b", borderRadius: "8px", padding: "10px 16px", flex: 1 }}>
                <p style={{ margin: 0, fontSize: "11px", color: "#94a3b8" }}>Total de Juros</p>
                <p style={{ margin: "4px 0 0", fontSize: "16px", fontWeight: "bold", color: "#fb923c" }}>{fmt(totalJuros)}</p>
              </div>
              <div style={{ background: "#1e293b", borderRadius: "8px", padding: "10px 16px", flex: 1 }}>
                <p style={{ margin: 0, fontSize: "11px", color: "#94a3b8" }}>Total a Receber</p>
                <p style={{ margin: "4px 0 0", fontSize: "16px", fontWeight: "bold", color: "#34d399" }}>{fmt(totalGeral)}</p>
              </div>
            </div>
          );
        })()}
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
          <thead>
            <tr style={{ background: "#1e293b" }}>
              {["Nome", "Valor", "Juros", "Valor a Receber", "Data Empréstimo", "Data Pagamento", "Período", "Status"].map(h => (
                <th key={h} style={{ padding: "8px 10px", textAlign: "left", color: "#94a3b8", fontWeight: 600, borderBottom: "1px solid #334155" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {clientes.map((c, i) => {
              const valorJuros = c.valor * (c.juros / 100);
              const valorReceber = c.valor + valorJuros;
              const periodo = c.periodicidade === "quinzenal" ? "Quinzenal" : c.periodicidade === "vinte_dias" ? "20 Dias" : c.periodicidade === "diario" ? "Diário" : "Mensal";
              return (
                <tr key={c.id} style={{ background: i % 2 === 0 ? "#0f172a" : "#1e293b" }}>
                  <td style={{ padding: "8px 10px", fontWeight: 600 }}>{c.nome}</td>
                  <td style={{ padding: "8px 10px" }}>R$ {c.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td style={{ padding: "8px 10px", color: "#fb923c" }}>{c.juros}%</td>
                  <td style={{ padding: "8px 10px", color: "#34d399" }}>R$ {valorReceber.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{c.periodicidade === "diario" ? ` (${reais(valorPorDia(c))}/dia)` : ""}</td>
                  <td style={{ padding: "8px 10px", color: "#94a3b8" }}>{format(parseISO(c.dataEmprestimo), "dd/MM/yyyy")}</td>
                  <td style={{ padding: "8px 10px", color: "#94a3b8" }}>{format(dataFinal(c), "dd/MM/yyyy")}</td>
                  <td style={{ padding: "8px 10px" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", background: c.periodicidade === "quinzenal" ? "#7c3aed" : c.periodicidade === "vinte_dias" ? "#ea580c" : c.periodicidade === "diario" ? "#0d9488" : "#2563eb", color: "#fff", borderRadius: "4px", padding: "0 10px", height: "22px", fontSize: "11px", fontWeight: 600, whiteSpace: "nowrap" }}>{periodo}</span>
                  </td>
                  <td style={{ padding: "8px 10px" }}>
                    {(() => {
                      const atrasado = isPast(parseISO(c.dataPagamento));
                      const pago = paidJurosIds.has(c.id);
                      const bg = pago ? "#1d4ed8" : atrasado ? "#b91c1c" : "#15803d";
                      const label = pago ? "Pago" : atrasado ? "Em atraso" : "Em dia";
                      return <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", background: bg, color: "#fff", borderRadius: "4px", padding: "0 10px", height: "22px", fontSize: "11px", fontWeight: 600, whiteSpace: "nowrap" }}>{label}</span>;
                    })()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default Emprestimos;
