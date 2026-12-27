import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, RefreshCw, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { norm } from "@/lib/utils";
import { atualizarSituacao, listarGrus, tirarDaLista, marcarPaga, pixVencido, type GruGuardada } from "@/lib/gruGuardadas";

const reais = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dataHora = (iso: string | null) => iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";

export function SeloGru({ g }: { g: GruGuardada }) {
  const vencido = g.situacao === "aguardando" && pixVencido(g.validade);
  const [cor, Icone, texto] = g.situacao === "paga" ? ["border-green-500/50 bg-green-500/10 text-green-400", CheckCircle2, "Paga"] as const
    : g.situacao === "cancelada" ? ["border-red-500/50 bg-red-500/10 text-red-400", XCircle, "Cancelada"] as const
    : vencido ? ["border-muted text-muted-foreground", XCircle, "Pix vencido"] as const
    : ["border-amber-500/50 bg-amber-500/10 text-amber-300", Clock, "Aguardando"] as const;
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cor}`}><Icone className="h-3 w-3" />{texto}</span>;
}

// GRUs que tiveram Pix gerado pelo site, com a situação consultada no Tesouro. "versao" muda quando entra uma nova.
export function ListaGrus({ versao }: { versao: number }) {
  const [lista, setLista] = useState<GruGuardada[] | null>(null);
  const [erro, setErro] = useState(false);
  const [consultando, setConsultando] = useState(false);
  const [busca, setBusca] = useState("");

  const carregar = useCallback(async () => {
    setConsultando(true); setErro(false);
    try {
      const l = await listarGrus();
      setLista(l);
      setLista(await atualizarSituacao(l));
    } catch { setErro(true); }
    finally { setConsultando(false); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar, versao]);
  // Sozinha, com a tela aberta (2026-12-27, o usuário pagou pelo Portal PF e aqui não mudou): entra a GRU nova e o
  // pagamento aparece. Ao Tesouro só pergunta das geradas nas últimas 3 horas; as antigas, ao abrir ou em Atualizar.
  useEffect(() => {
    let vivo = true, ocupado = false;
    const ver = async () => {
      if (ocupado || document.hidden) return;
      ocupado = true;
      try {
        const l = await listarGrus();
        const novas = await atualizarSituacao(l.filter(g => Date.now() - Date.parse(g.created_at) < 3 * 3600000));
        if (vivo) setLista(l.map(g => novas.find(n => n.id === g.id) ?? g));
      } catch { /* sem internet: tenta na próxima */ }
      ocupado = false;
    };
    const t = setInterval(ver, 15000);
    document.addEventListener("visibilitychange", ver); window.addEventListener("focus", ver);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", ver); window.removeEventListener("focus", ver); };
  }, []);

  const pagar = async (g: GruGuardada) => {
    if (!window.confirm(`Marcar a GRU de ${g.nome} como paga?\n\nUse só se ela foi paga de outro jeito (boleto ou outro Pix).`)) return;
    try { await marcarPaga(g.id); await carregar(); } catch { toast.error("Não consegui marcar. Tente de novo."); }
  };
  const apagar = async (g: GruGuardada) => {
    if (!window.confirm(`Tirar a GRU de ${g.nome} da lista?\n\n${g.marcada_a_mao ? "A marca de paga que você colocou também será desfeita." : "Ela só some da lista. Se o mesmo PDF voltar, o site continua avisando se já foi paga."}`)) return;
    try { await tirarDaLista(g); setLista(l => (l ?? []).filter(x => x.id !== g.id)); } catch { toast.error("Não consegui tirar. Tente de novo."); }
  };
  // Pix em aberto de uma GRU que já foi paga por outro Pix não aparece: ninguém deve pagar de novo
  const gru = (g: GruGuardada) => `${g.cpf}|${g.referencia}`;
  const pagas = new Set((lista ?? []).filter(g => g.situacao === "paga").map(gru));
  const visiveis = (lista ?? []).filter(g => !g.oculta && (g.situacao === "paga" || !pagas.has(gru(g))));
  const filtrada = visiveis.filter(g => norm(g.nome).includes(norm(busca)) || (!!busca.replace(/\D/g, "") && (g.cpf + " " + g.referencia).includes(busca.replace(/\D/g, ""))));

  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">GRUs geradas aqui</h2>
        <button onClick={carregar} disabled={consultando} className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-50">
          {consultando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{consultando ? "Consultando o Tesouro…" : "Atualizar"}
        </button>
      </div>
      {erro && <p className="text-sm text-red-400">Não consegui atualizar agora. Clique em Atualizar para tentar de novo.</p>}
      {!!visiveis.length && <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nome, CPF ou referência"
        className="h-9 w-full rounded-lg border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary" />}
      {lista && !visiveis.length && <p className="text-sm text-muted-foreground">Nenhuma ainda. Cada Pix gerado aqui aparece nesta lista.</p>}
      <div className="divide-y">
        {filtrada.map(g => (
          <div key={g.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{g.nome}</p>
              <p className="text-[11px] text-muted-foreground">
                {reais(g.valor)} · ref. {g.referencia} · {g.situacao === "paga" ? (g.marcada_a_mao ? `marcada por você em ${dataHora(g.paga_em)}` : `pagamento visto em ${dataHora(g.paga_em)}`) : `gerado em ${dataHora(g.created_at)}`}
                {g.semResposta && " · o Tesouro não respondeu agora"}
              </p>
            </div>
            <SeloGru g={g} />
            {g.situacao !== "paga" && <button onClick={() => pagar(g)} title="Foi paga de outro jeito" className="rounded-lg border px-2 py-1 text-[11px] hover:bg-muted">Marcar paga</button>}
            <button onClick={() => apagar(g)} title="Tirar da lista" className="p-1 text-muted-foreground hover:text-red-400"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
