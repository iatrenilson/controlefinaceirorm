// Tela "Servidor" (2026-12-29, o usuário: "uma tela de servidor que fica mostrando só as consultas, e eu deixo o notebook
// nessa tela"). Só mostra: quem está sendo consultado agora, a fila, as últimas consultas e se o computador está atendendo.
// Não consulta nem muda nada; quem consulta continua sendo a Passarinho. Fica aberta o dia todo: atualiza sozinha.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Laptop, Loader2, Maximize2, MessageCircle, Minimize2, Radio, WifiOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAppContext } from "@/hooks/useAppContext";
import PassarinhoChaveFila from "@/components/PassarinhoChaveFila";
import { corDaSituacao, ordenarProcessos, type ProcessoLido } from "@/components/ResultadoConsulta";
import { conferirVersao } from "@/lib/atualizarApp";
import { avisoDaConsulta, inicioDoDiaManaus } from "@/lib/telaServidor";

type Pedido = {
  id: string; cliente_id: string; status: string; mensagem: string | null; pedido_em: string; atualizado_em: string | null;
  automatico: boolean; declaracao_clientes: { nome: string } | null;
};
type Pc = { maquina: string; nome: string; atende: boolean; versao: string; visto_em: string };
type Mudanca = { id: string; servico: string; status: string; status_mudou_em: string; declaracao_clientes: { nome: string } | null };

const DIA = 86400000;
const TELA_CHEIA = "rw_servidor_tela_cheia";
const FUSO = "America/Manaus";
const hora = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
const nomeDe = (x: { declaracao_clientes: { nome: string } | null }) => x.declaracao_clientes?.nome || "Cliente";

export default function Servidor() {
  const { user } = useAppContext();
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [pcs, setPcs] = useState<Pc[]>([]);
  const [mudancas, setMudancas] = useState<Mudanca[]>([]);
  const [situacoes, setSituacoes] = useState<Record<string, ProcessoLido[]>>({});
  const [mensagens, setMensagens] = useState<number | null>(null);
  const [lidoEm, setLidoEm] = useState(0);
  const [falhou, setFalhou] = useState(false);
  const [relogio, setRelogio] = useState(Date.now());
  const [cheia, setCheia] = useState(() => localStorage.getItem(TELA_CHEIA) === "1");
  // o relógio do notebook já esteve 11 min atrasado: a hora vem do servidor do site e a diferença é somada
  const dif = useRef(0);
  const agora = relogio + dif.current;

  useEffect(() => {
    const t = setInterval(() => setRelogio(Date.now()), 1000);
    const acertar = async () => {
      try {
        const r = await fetch(`${location.origin}/robots.txt?${Date.now()}`, { method: "HEAD", cache: "no-store" });
        const d = Date.parse(r.headers.get("date") || "");
        if (d) dif.current = Math.abs(d - Date.now()) > 30000 ? d - Date.now() : 0;
      } catch { /* sem internet: fica com a última diferença */ }
    };
    acertar();
    const h = setInterval(acertar, 10 * 60000);
    // versão nova do site: recarrega sozinha, menos no meio de uma consulta (data-ocupado)
    const v = setInterval(() => conferirVersao().catch(() => {}), 10 * 60000);
    return () => { clearInterval(t); clearInterval(h); clearInterval(v); };
  }, []);

  const uid = user?.id;
  useEffect(() => {
    if (!uid) return;
    let parar = false, timer: ReturnType<typeof setTimeout> | undefined, volta = 0;
    const carregar = async () => {
      let ativo = false;
      try {
        const base = Date.now() + dif.current;
        const [p, c] = await Promise.all([
          supabase.from("pedidos_atualizacao" as any)
            .select("id,cliente_id,status,mensagem,pedido_em,atualizado_em,automatico,declaracao_clientes!inner(nome,owner_id)")
            .eq("declaracao_clientes.owner_id", uid).gt("pedido_em", new Date(base - 3 * DIA).toISOString())
            .order("atualizado_em", { ascending: false }).limit(300),
          supabase.from("passarinho_computadores" as any).select("maquina,nome,atende,versao,visto_em")
            .eq("owner_id", uid).gt("visto_em", new Date(base - 7 * DIA).toISOString()).order("visto_em", { ascending: false }),
        ]);
        if (p.error || c.error) throw p.error || c.error;
        const lista = (p.data ?? []) as unknown as Pedido[];
        ativo = lista.some(x => x.status === "pendente" || x.status === "rodando");
        // a situação de cada cliente da lista e as mudanças: a cada 4 voltas, para não pesar no banco
        const ids = [...new Set(lista.filter(x => x.status === "feito").slice(0, 14).map(x => x.cliente_id))];
        if (volta++ % 4 === 0) {
          const [s, m, w] = await Promise.all([
            ids.length ? supabase.from("processos_pf" as any).select("cliente_id,servico,status,descricao,origem,protocolo").in("cliente_id", ids).is("arquivado_em", null) : null,
            supabase.from("processos_pf" as any).select("id,servico,status,status_mudou_em,declaracao_clientes!inner(nome,owner_id)")
              .eq("declaracao_clientes.owner_id", uid).is("arquivado_em", null).gt("status_mudou_em", new Date(base - 7 * DIA).toISOString())
              .order("status_mudou_em", { ascending: false }).limit(8),
            supabase.from("whatsapp_mensagens" as any).select("id", { count: "exact", head: true })
              .eq("owner_id", uid).eq("de", "robo").in("status", ["ok", "enviada"]).gte("criada_em", new Date(inicioDoDiaManaus(base)).toISOString()),
          ]);
          if (parar) return;
          if (s && !s.error) {
            const por: Record<string, ProcessoLido[]> = Object.fromEntries(ids.map(id => [id, []]));
            for (const x of (s.data ?? []) as any[]) if (x.status && !/rascunho/i.test(x.descricao || ""))
              por[x.cliente_id]?.push({ sistema: x.origem || "", servico: x.servico || "", protocolo: x.protocolo || "", status: x.status });
            setSituacoes(por);
          }
          if (!m.error) setMudancas((m.data ?? []) as unknown as Mudanca[]);
          if (!w.error) setMensagens(w.count ?? 0);
        }
        if (parar) return;
        setPedidos(lista); setPcs((c.data ?? []) as unknown as Pc[]); setLidoEm(Date.now()); setFalhou(false);
      } catch { if (!parar) setFalhou(true); }
      finally { if (!parar) timer = setTimeout(carregar, ativo ? 5000 : 15000); }
    };
    carregar();
    return () => { parar = true; clearTimeout(timer); };
  }, [uid]);

  // a tela do notebook não apaga enquanto esta página está na frente (o Chrome solta a trava ao trocar de aba)
  useEffect(() => {
    let trava: { release: () => Promise<void> } | null = null, saiu = false;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      (navigator as any).wakeLock?.request("screen").then((t: any) => { if (saiu) t.release().catch(() => {}); else trava = t; }).catch(() => {});
    };
    pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => { saiu = true; document.removeEventListener("visibilitychange", pedir); trava?.release().catch(() => {}); };
  }, []);

  const trocarTela = () => {
    const v = !cheia;
    setCheia(v);
    localStorage.setItem(TELA_CHEIA, v ? "1" : "0");
    if (v) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };

  const quando = (iso: string | null) => +new Date(iso || 0);
  const todos = pedidos ?? [];
  // "rodando" parado há mais de 10 min morreu no meio (a Passarinho põe de volta na fila depois)
  const rodando = todos.filter(p => p.status === "rodando" && agora - quando(p.atualizado_em || p.pedido_em) < 10 * 60000);
  const fila = todos.filter(p => p.status === "pendente").sort((a, b) => Number(a.automatico) - Number(b.automatico) || quando(a.pedido_em) - quando(b.pedido_em));
  const terminados = todos.filter(p => p.status === "feito" || (p.status === "erro" && p.mensagem !== "consulta geral parada"));
  const hoje = terminados.filter(p => quando(p.atualizado_em) >= inicioDoDiaManaus(agora));
  const comProblema = hoje.filter(p => p.status === "erro").length;
  const ligado = (p: Pc) => agora - quando(p.visto_em) < 90000;
  const atendendo = pcs.filter(p => ligado(p) && p.atende);
  const semLer = falhou || (lidoEm > 0 && relogio - lidoEm > 90000);
  const carregando = pedidos === null && !falhou;

  const estado = semLer ? { cor: "red", icone: WifiOff, titulo: "Sem conexão", texto: "Confira a internet deste computador. A tela volta sozinha." }
    : carregando ? { cor: "cinza", icone: Loader2, titulo: "Carregando", texto: "Buscando as consultas." }
    : atendendo.length ? { cor: "verde", icone: Radio, titulo: "Servidor ligado", texto: `Atendendo os pedidos: ${atendendo.map(p => p.nome || "Computador sem nome").join(", ")}` }
    : { cor: "red", icone: AlertTriangle, titulo: "Servidor parado", texto: "Nenhum computador atendendo. Os pedidos ficam guardados até um voltar." };
  const corEstado = estado.cor === "verde" ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
    : estado.cor === "red" ? "border-red-500/60 bg-red-500/10 text-red-600 dark:text-red-400" : "border-border bg-card text-muted-foreground";

  return (
    <div data-ocupado={rodando.length ? "" : undefined}
      className={`${cheia ? "fixed inset-0 z-[60]" : "min-h-[calc(100vh-3rem)]"} flex flex-col gap-3 overflow-y-auto bg-background p-3 lg:p-4`}>
      <header className="flex flex-wrap items-center gap-3">
        <div className={`flex min-w-0 flex-1 basis-72 items-center gap-3 rounded-xl border px-4 py-3 ${corEstado}`}>
          <estado.icone className={`h-7 w-7 shrink-0 ${carregando ? "animate-spin" : ""}`} />
          <div className="min-w-0">
            <h1 className="text-xl font-bold leading-tight">{estado.titulo}</h1>
            <p className="truncate text-sm text-foreground/80">{estado.texto}</p>
          </div>
        </div>
        <div className="text-right">
          <div className="text-4xl font-bold leading-none tabular-nums">{hora(agora)}</div>
          <div className="mt-1 text-sm text-muted-foreground">{new Date(agora).toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "long", day: "numeric", month: "long" })}</div>
        </div>
        {cheia && <PassarinhoChaveFila />}
        <button type="button" onClick={trocarTela} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted">
          {cheia ? <><Minimize2 className="h-4 w-4" />Mostrar menu</> : <><Maximize2 className="h-4 w-4" />Tela cheia</>}
        </button>
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Numero icone={CheckCircle2} rotulo="Consultas hoje" valor={pedidos === null ? null : hoje.length - comProblema} />
        <Numero icone={Clock} rotulo="Na fila" valor={pedidos === null ? null : fila.length} />
        <Numero icone={AlertTriangle} rotulo="Não consultados hoje" valor={pedidos === null ? null : comProblema} alerta={comProblema > 0} />
        <Numero icone={MessageCircle} rotulo="Mensagens do robô hoje" valor={mensagens} />
      </section>

      <div className="grid flex-1 gap-3 lg:grid-cols-5">
        <div className="flex flex-col gap-3 lg:col-span-2">
          <Quadro titulo="Consultando agora">
            {rodando.length ? rodando.map(p => {
              const s = Math.max(0, Math.round((agora - quando(p.atualizado_em || p.pedido_em)) / 1000));
              return (
                <div key={p.id} className="flex items-center gap-3 rounded-lg border border-sky-500/40 bg-sky-500/10 p-3">
                  <Loader2 className="h-7 w-7 shrink-0 animate-spin text-sky-500" />
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-lg font-bold leading-tight">{nomeDe(p)}</div>
                    <div className="text-sm text-muted-foreground">{p.automatico ? "Consulta geral" : "Pedido do cliente"}</div>
                  </div>
                  <div className="text-xl font-semibold tabular-nums">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</div>
                </div>
              );
            }) : <Vazio>Nenhuma consulta agora. Quando um cliente pedir, aparece aqui.</Vazio>}
          </Quadro>
          <Quadro titulo="Próximos da fila">
            {fila.length ? (
              <ol className="divide-y">
                {fila.slice(0, 6).map((p, i) => (
                  <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
                    <span className="w-5 text-right font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium">{nomeDe(p)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{p.automatico ? "Consulta geral" : `Pediu às ${hora(quando(p.pedido_em))}`}</span>
                  </li>
                ))}
                {fila.length > 6 && <li className="py-2 text-sm text-muted-foreground">e mais {fila.length - 6}</li>}
              </ol>
            ) : <Vazio>Fila vazia.</Vazio>}
          </Quadro>
          <Quadro titulo="Computadores">
            {pcs.length ? <ul className="space-y-2">
              {pcs.map(p => (
                <li key={p.maquina} className="flex items-center gap-3 text-sm">
                  <Laptop className={`h-5 w-5 shrink-0 ${!ligado(p) ? "text-muted-foreground/50" : p.atende ? "text-emerald-500" : "text-amber-500"}`} />
                  <span className="min-w-0 flex-1 truncate font-medium">{p.nome || "Computador sem nome"}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{!ligado(p) ? "Desligado" : p.atende ? "Atendendo" : "Ligado, não atende"}{p.versao && ` · ${p.versao}`}</span>
                </li>
              ))}
            </ul> : <Vazio>Nenhum computador com a Passarinho.</Vazio>}
          </Quadro>
        </div>

        <div className="flex flex-col gap-3 lg:col-span-3">
          <Quadro titulo="Últimas consultas">
            {terminados.length ? (
              <ul className="divide-y">
                {terminados.slice(0, 12).map(p => {
                  const aviso = avisoDaConsulta(p.status, p.mensagem), procs = situacoes[p.cliente_id];
                  const contagem = new Map<string, number>();
                  for (const x of ordenarProcessos(procs ?? [])) contagem.set(x.status, (contagem.get(x.status) || 0) + 1);
                  const t = quando(p.atualizado_em);
                  return (
                    <li key={p.id} className="flex items-start gap-3 py-2">
                      {p.status === "erro" ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{nomeDe(p)}</div>
                        <div className="flex flex-wrap gap-x-3 text-xs">
                          {p.status === "feito" && [...contagem].slice(0, 5).map(([st, n]) => <span key={st} className={`font-medium ${corDaSituacao(st)}`}>{n > 1 ? `${n} × ` : ""}{st}</span>)}
                          {p.status === "feito" && procs && !procs.length && <span className="text-muted-foreground">Nenhum processo</span>}
                          {aviso && <span className={p.status === "erro" ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"}>{aviso}</span>}
                        </div>
                      </div>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {t < inicioDoDiaManaus(agora) && `${new Date(t).toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" })} `}{hora(t)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : <Vazio>{pedidos === null ? "Aguardando os dados." : "Nenhuma consulta nos últimos 3 dias."}</Vazio>}
          </Quadro>
          <Quadro titulo="Processos que mudaram de situação (7 dias)">
            {mudancas.length ? (
              <ul className="divide-y">
                {mudancas.map(m => (
                  <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{nomeDe(m)}</div>
                      <div className="truncate text-xs text-muted-foreground">{m.servico}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={`text-xs font-bold ${corDaSituacao(m.status)}`}>{m.status}</div>
                      <div className="text-xs tabular-nums text-muted-foreground">{new Date(m.status_mudou_em).toLocaleDateString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" })} {hora(quando(m.status_mudou_em))}</div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <Vazio>Nenhuma mudança nesta semana.</Vazio>}
          </Quadro>
        </div>
      </div>
    </div>
  );
}

function Numero({ icone: Icone, rotulo, valor, alerta }: { icone: typeof Clock; rotulo: string; valor: number | null; alerta?: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <Icone className={`h-6 w-6 shrink-0 ${alerta ? "text-red-500" : "text-primary"}`} />
      <div className="min-w-0">
        <div className="text-3xl font-bold leading-none tabular-nums">{valor ?? "–"}</div>
        <div className="mt-1 text-xs text-muted-foreground">{rotulo}</div>
      </div>
    </div>
  );
}

function Quadro({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="mb-2 text-sm font-semibold text-muted-foreground">{titulo}</h2>
      {children}
    </section>
  );
}

const Vazio = ({ children }: { children: React.ReactNode }) => <p className="py-2 text-sm text-muted-foreground">{children}</p>;
