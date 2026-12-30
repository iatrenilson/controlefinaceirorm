import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { LinhasProcessos, ResultadoConsultaDialog, type ProcessoLido } from "@/components/ResultadoConsulta";

// Consulta geral ao vivo (2026-11-27, o usuário pediu): enquanto a Passarinho consulta os clientes, um quadro na tela
// mostra quem está sendo consultado e o resultado de cada um. No sino fica só o resumo do fim ("Consulta geral concluída").
type Pedido = { id: string; cliente_id: string; status: string; mensagem: string | null; pedido_em: string; atualizado_em: string | null; maquina?: string | null };

const curto = (s: string) => String(s || "").replace(/\s*\([^)]*\)/g, "").replace(/^Emitir |^Solicitar /i, "").slice(0, 50);

export default function ConsultaGeralAoVivo() {
  const [lote, setLote] = useState<Pedido[]>([]);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Record<string, ProcessoLido[]>>({});
  const [completa, setCompleta] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [fechado, setFechado] = useState(false);
  const [minimizado, setMinimizado] = useState(false);
  const [semComputador, setSemComputador] = useState(false);
  const ativoRef = useRef(false);
  const inicioRef = useRef(0);
  const nomesRef = useRef<Record<string, string>>({});
  const feitosRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let parar = false, timer: ReturnType<typeof setTimeout> | undefined, fimTimer: ReturnType<typeof setTimeout> | undefined;
    const carregar = async () => {
      try {
        const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
        const { data } = await supabase.from("pedidos_atualizacao" as any)
          .select("id,cliente_id,status,mensagem,pedido_em,atualizado_em,maquina")
          .eq("automatico", true).gt("pedido_em", desde).order("pedido_em");
        // o quadro abre só no computador que está consultando (2026-12-28, o usuário: "abrindo as coisas em dois cantos");
        // no outro chega só o resumo no sino. Sem a Passarinho (celular), dá para acompanhar
        const aqui = document.documentElement.dataset.passarinho ? localStorage.getItem("passarinhoMaquina") : null;
        const todos = ((data ?? []) as unknown as Pedido[]).filter(p => !aqui || !p.maquina || p.maquina === aqui);
        // "rodando" parado há mais de 10 min é consulta que morreu no meio (Passarinho atualizada, computador desligado):
        // não segura o quadro na tela (2026-12-02: o do ELTON deixava o quadro aparecendo sem parar)
        const ativos = todos.filter(p => p.status === "pendente"
          || (p.status === "rodando" && Date.now() - +new Date(p.atualizado_em || p.pedido_em) < 10 * 60 * 1000));
        if (!ativos.length && !ativoRef.current) return;
        if (ativos.length) {
          if (!ativoRef.current) { ativoRef.current = true; setFechado(false); feitosRef.current = new Set(); }
          setAberto(true);
          // a rodada é a do último "Consultar todos" (todos os pedidos dela nascem juntos). Antes valia o pedido ativo
          // mais antigo, e um de rodada anterior que voltou pela nova tentativa puxava as rodadas velhas para a conta
          // ("24 de 42", 2026-12-02)
          inicioRef.current = Math.max(...todos.map(p => +new Date(p.pedido_em)));
        } else {
          // acabou: deixa o quadro mais um pouco com tudo concluído e some (o resumo fica no sino)
          ativoRef.current = false;
          fimTimer = setTimeout(() => { if (!ativoRef.current) setAberto(false); }, 20000);
        }
        // ninguém atendendo? (2026-11-29: o notebook desligou e a consulta ficou parada em "Começando…" sem aviso)
        try {
          const { data: pcs } = await supabase.from("passarinho_computadores" as any).select("maquina,atende,visto_em");
          // consulta o computador onde o botão foi apertado; sem ele marcado, quem está com a chave "Pedidos" ligada (2026-12-28)
          const donos = ativos.map(p => p.maquina ?? null);
          const online = ((pcs ?? []) as any[]).some(c => Date.now() - +new Date(c.visto_em) < 90000 && donos.some(m => m ? m === c.maquina : c.atende));
          setSemComputador(!online);
        } catch { /* ignora */ }
        const doLote = todos.filter(p => +new Date(p.pedido_em) >= inicioRef.current - 10 * 60 * 1000);
        setLote(doLote);
        const semNome = [...new Set(doLote.map(p => p.cliente_id))].filter(id => !nomesRef.current[id]);
        if (semNome.length) {
          const { data: cl } = await supabase.from("declaracao_clientes" as any).select("id,nome").in("id", semNome);
          for (const c of (cl ?? []) as any[]) nomesRef.current[c.id] = c.nome;
          setNomes({ ...nomesRef.current });
        }
        const novosFeitos = doLote.filter(p => p.status === "feito" && !feitosRef.current.has(p.id));
        if (novosFeitos.length) {
          const ids = novosFeitos.map(p => p.cliente_id);
          const { data: procs } = await supabase.from("processos_pf" as any).select("cliente_id,servico,status,descricao,origem,protocolo").in("cliente_id", ids);
          setStatus(ant => {
            const n = { ...ant };
            for (const id of ids) {
              // com o protocolo: dois pedidos iguais viravam uma linha só (2026-12-16, CARLOS WILLIAMS)
              const lidos = ((procs ?? []) as any[]).filter(p => p.cliente_id === id && p.status && !/rascunho/i.test(p.descricao || ""))
                .map((p): ProcessoLido => ({ sistema: p.origem === "sinarm" ? "Sinarm CAC" : "Portal PF", servico: curto(p.servico), protocolo: p.protocolo || "", status: p.status }));
              n[id] = [...new Map(lidos.map(p => [JSON.stringify(p), p])).values()];
            }
            return n;
          });
          for (const p of novosFeitos) feitosRef.current.add(p.id);
        }
      } catch { /* tenta de novo no próximo ciclo */ }
      finally {
        if (!parar) timer = setTimeout(carregar, ativoRef.current ? 4000 : 20000);
      }
    };
    carregar();
    return () => { parar = true; clearTimeout(timer); clearTimeout(fimTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Parar a consulta geral (2026-11-28, o usuário pediu): tira da fila os pedidos automáticos que ainda não começaram. O
  // cliente que está sendo consultado agora termina normalmente; os pedidos que os próprios clientes fizeram pelo celular
  // não são mexidos. No fim chega o resumo no sino só com os que foram consultados.
  // Parar de vez (2026-12-02, o usuário: "quando eu aperto parar é para parar de vez"): sai da fila tudo da consulta
  // geral que ainda não foi feito, e os que deram erro deixam de voltar sozinhos pela nova tentativa automática
  const pararConsultaGeral = async () => {
    const falta = lote.filter(p => p.status === "pendente").length;
    if (!window.confirm(`Parar a consulta geral de vez?${falta ? ` ${falta} cliente(s) que ainda não foram consultados saem da fila.` : ""} O cliente que está sendo consultado agora termina.`)) return;
    const { error } = await supabase.from("pedidos_atualizacao" as any).delete()
      .eq("automatico", true).eq("status", "pendente");
    if (error) { window.alert("Não deu para parar: " + error.message); return; }
    await supabase.from("pedidos_atualizacao" as any).update({ mensagem: "consulta geral parada" })
      .eq("automatico", true).eq("status", "erro");
    setLote(l => l.filter(p => p.status !== "pendente"));
  };

  if (!completa && (!aberto || fechado || !lote.length)) return null;
  const terminados = lote.filter(p => p.status === "feito" || p.status === "erro");
  const rodando = lote.find(p => p.status === "rodando");
  const acabou = terminados.length === lote.length;
  const recentes = [...terminados].sort((a, b) => +new Date(b.atualizado_em || 0) - +new Date(a.atualizado_em || 0));
  const pct = Math.round((terminados.length / lote.length) * 100);

  if (completa) return (
    <ResultadoConsultaDialog titulo={`Consulta geral: ${terminados.length} de ${lote.length} clientes`} onFechar={() => setCompleta(false)}
      clientes={recentes.map(p => ({ nome: nomes[p.cliente_id] || "Cliente", processos: status[p.cliente_id] ?? [], erro: p.status === "erro" ? p.mensagem || "erro" : undefined }))} />
  );
  return (
    <div className="fixed bottom-4 right-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-sky-400/40 bg-card/95 shadow-2xl backdrop-blur">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/60">
        <span className="text-sm font-semibold flex-1">
          {acabou ? "✅ Consulta geral concluída" : "🔎 Consulta geral"} · {terminados.length} de {lote.length}
        </span>
        {!acabou && (
          <button className="rounded-md border border-red-400/50 px-2 py-0.5 text-[11px] font-semibold text-red-300 hover:bg-red-500/15"
            onClick={pararConsultaGeral} title="Tira da fila os clientes que ainda não foram consultados">
            ⏹ Parar
          </button>
        )}
        <button className="text-muted-foreground hover:text-foreground" onClick={() => setMinimizado(m => !m)} title={minimizado ? "Abrir" : "Minimizar"}>
          {minimizado ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        <button className="text-muted-foreground hover:text-foreground" onClick={() => setFechado(true)} title="Fechar">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="h-1 bg-muted">
        <div className="h-1 bg-sky-400 transition-all duration-700" style={{ width: `${pct}%` }} />
      </div>
      {!minimizado && (
        <div className="px-3 py-2 space-y-2">
          {!acabou && semComputador && (
            <div className="text-xs rounded-md bg-red-500/10 border border-red-400/40 px-2 py-1.5 text-red-200">
              ⚠️ O computador que ia fazer esta consulta está desligado ou sem o Chrome aberto. Ligue ele, ou aperte
              Consultar todos de novo e escolha outro.
            </div>
          )}
          {rodando && (
            <div className="text-xs rounded-md bg-sky-500/10 border border-sky-400/30 px-2 py-1.5">
              <span className="animate-pulse">🔄</span> Consultando agora: <b>{nomes[rodando.cliente_id] || "…"}</b>
            </div>
          )}
          {recentes.length > 0 && (
            <button type="button" onClick={() => setCompleta(true)}
              className="w-full rounded-md border border-sky-400/40 px-2 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/10">Abrir a consulta completa</button>
          )}
          {acabou && <div className="text-xs text-muted-foreground">Ela também fica guardada no sino 🔔.</div>}
          <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
            {recentes.map(p => (
              <div key={p.id} className="text-xs border-b border-border/40 pb-2 last:border-0 animate-in fade-in slide-in-from-top-1 duration-500">
                <div className="font-semibold">{p.status === "feito" ? "" : "⚠️ "}{nomes[p.cliente_id] || "Cliente"}</div>
                {p.status === "feito"
                  ? (status[p.cliente_id]?.length
                      ? <LinhasProcessos processos={status[p.cliente_id]} />
                      : <div className="text-muted-foreground">{status[p.cliente_id] ? "Nenhuma solicitação" : "…"}</div>)
                  : <div className="text-muted-foreground">Motivo: {p.mensagem || "erro"}</div>}
              </div>
            ))}
            {!recentes.length && <div className="text-xs text-muted-foreground">Começando…</div>}
          </div>
        </div>
      )}
    </div>
  );
}
