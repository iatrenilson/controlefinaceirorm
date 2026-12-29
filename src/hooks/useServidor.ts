// Dados da tela Servidor (src/pages/Servidor.tsx). Só leitura. Três ritmos, para não pesar no banco: fila a cada 5 s com
// consulta rodando (15 s parado), WhatsApp a cada 30 s (só o que chegou nos últimos minutos) e o resto a cada 5 min.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { ProcessoLido } from "@/components/ResultadoConsulta";
import { inicioDoDiaManaus, MENSAGEM_INTERNA } from "@/lib/telaServidor";
import { situacoesLidas, type SituacaoLida } from "@/lib/situacaoProcesso";

type ComCliente = { declaracao_clientes: { nome: string } | null };
export type Pedido = ComCliente & { id: string; cliente_id: string; status: string; mensagem: string | null; pedido_em: string; atualizado_em: string | null; automatico: boolean };
export type Pc = { maquina: string; nome: string; atende: boolean; versao: string; visto_em: string };
export type Mudanca = ComCliente & { id: string; servico: string; status: string; status_mudou_em: string };
export type Msg = { id: string; de: string; status: string; criada_em: string; whatsapp_conversas: { id: string; nome: string | null } | null };
export type Esperando = { id: string; telefone: string; nome: string | null; cliente: string | null; mensagem: string | null; tipo: string | null; desde: string; ultima: string };
export type Geral = {
  dias: { status: string; mensagem: string | null; atualizado_em: string | null }[];
  processos: (ComCliente & { id: string; cliente_id: string; servico: string; status: string; origem: string; consultado_em: string | null })[];
  docs: { id: string; tipo: string; nome_arma: string | null; arquivo_path: string; created_at: string; carteira_clientes: { nome: string } | null }[];
  carteiras: number; pagas: number;
  clientes: { id: string; nome: string; status: string | null }[]; lidas: Map<string, SituacaoLida>;
};

const DIA = 86400000;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tab = (t: string) => supabase.from(t as any) as any;

// repete a tarefa com o intervalo que ela mesma devolve; nunca duas ao mesmo tempo
function repetir(tarefa: () => Promise<number>, parou: () => boolean) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rodar = async () => { const ms = await tarefa().catch(() => 30000); if (!parou()) timer = setTimeout(rodar, ms); };
  rodar();
  return () => clearTimeout(timer);
}

export function useServidor(uid: string | undefined) {
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [pcs, setPcs] = useState<Pc[]>([]);
  const [situacoes, setSituacoes] = useState<Record<string, ProcessoLido[]>>({});
  const [mudancas, setMudancas] = useState<Mudanca[] | null>(null);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [naoAbertas, setNaoAbertas] = useState<Set<string> | null>(null);
  const [esperando, setEsperando] = useState<Esperando[] | null>(null);
  const [geral, setGeral] = useState<Geral | null>(null);
  const [lidoEm, setLidoEm] = useState(0);
  const [falhou, setFalhou] = useState(false);
  const [resposta, setResposta] = useState<number[]>([]); // tempo de resposta do banco, em ms
  // o relógio do notebook já esteve 11 min atrasado: a hora vem do servidor do site e a diferença é somada
  const dif = useRef(0);

  useEffect(() => {
    const acertar = async () => {
      try {
        const r = await fetch(`${location.origin}/robots.txt?${Date.now()}`, { method: "HEAD", cache: "no-store" });
        const d = Date.parse(r.headers.get("date") || "");
        if (d) dif.current = Math.abs(d - Date.now()) > 30000 ? d - Date.now() : 0;
      } catch { /* sem internet: fica com a última diferença */ }
    };
    acertar();
    const h = setInterval(acertar, 10 * 60000);
    return () => clearInterval(h);
  }, []);

  useEffect(() => {
    if (!uid) return;
    let fim = false;
    const parou = () => fim, base = () => Date.now() + dif.current, iso = (ms: number) => new Date(ms).toISOString();

    let volta = 0;
    const fila = async () => {
      try {
        const antes = performance.now();
        const c = await tab("passarinho_computadores").select("maquina,nome,atende,versao,visto_em")
          .eq("owner_id", uid).gt("visto_em", iso(base() - 7 * DIA)).order("visto_em", { ascending: false });
        const ms = Math.round(performance.now() - antes);
        const p = await tab("pedidos_atualizacao")
          .select("id,cliente_id,status,mensagem,pedido_em,atualizado_em,automatico,declaracao_clientes!inner(nome,owner_id)")
          .eq("declaracao_clientes.owner_id", uid).gt("pedido_em", iso(base() - 3 * DIA)).order("atualizado_em", { ascending: false }).limit(300);
        if (p.error || c.error) throw p.error || c.error;
        const lista = (p.data ?? []) as Pedido[];
        if (volta++ % 4 === 0) {
          const ids = [...new Set(lista.filter(x => x.status === "feito").slice(0, 80).map(x => x.cliente_id))];
          const [s, m] = await Promise.all([
            ids.length ? tab("processos_pf").select("cliente_id,servico,status,descricao,origem,protocolo").in("cliente_id", ids).is("arquivado_em", null) : { data: [], error: null },
            tab("processos_pf").select("id,servico,status,status_mudou_em,declaracao_clientes!inner(nome,owner_id)")
              .eq("declaracao_clientes.owner_id", uid).is("arquivado_em", null).gt("status_mudou_em", iso(base() - 7 * DIA))
              .order("status_mudou_em", { ascending: false }).limit(12),
          ]);
          if (fim) return 0;
          if (!s.error) {
            const por: Record<string, ProcessoLido[]> = Object.fromEntries(ids.map(id => [id, []]));
            for (const x of s.data ?? []) if (x.status && !/rascunho/i.test(x.descricao || ""))
              por[x.cliente_id]?.push({ sistema: x.origem || "", servico: x.servico || "", protocolo: x.protocolo || "", status: x.status });
            setSituacoes(por);
          }
          if (!m.error) setMudancas(m.data ?? []);
        }
        if (fim) return 0;
        setPedidos(lista); setPcs(c.data ?? []); setLidoEm(Date.now()); setFalhou(false); setResposta(l => [...l.slice(-29), ms]);
        return lista.some(x => x.status === "pendente" || x.status === "rodando") ? 5000 : 15000;
      } catch { if (!fim) setFalhou(true); return 15000; }
    };

    // WhatsApp: a primeira vez lê 24 h; depois só os últimos 10 min (pega também a que mudou de "pendente" para "enviada")
    const guardadas = new Map<string, Msg>();
    let voltaZap = 0;
    const zap = async () => {
      const desde = iso(base() - (guardadas.size ? 10 * 60000 : DIA));
      for (let i = 0; i < 5; i++) {
        const { data, error } = await tab("whatsapp_mensagens").select("id,de,status,criada_em,whatsapp_conversas(id,nome)")
          .eq("owner_id", uid).gt("criada_em", desde).not("tipo", "in", `(${MENSAGEM_INTERNA.join(",")})`)
          .order("criada_em", { ascending: false }).order("id").range(i * 1000, i * 1000 + 999);
        if (error) return 30000;
        for (const m of (data ?? []) as Msg[]) guardadas.set(m.id, m);
        if ((data ?? []).length < 1000) break;
      }
      for (const [id, m] of guardadas) if (Date.parse(m.criada_em) < base() - DIA) guardadas.delete(id);
      if (!fim) setMsgs([...guardadas.values()]);
      if (voltaZap++ % 4 === 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (supabase as any).rpc("whats_esperando");
        if (!fim && !error) setEsperando(((data ?? []) as Esperando[]).sort((a, b) => Date.parse(a.desde) - Date.parse(b.desde)));
      }
      return 30000;
    };

    // conversas que ele ainda não abriu (a Passarinho avisa quando ele abre no WhatsApp)
    const abertas = async () => {
      const { data, error } = await tab("whatsapp_conversas").select("id").eq("owner_id", uid).gt("nao_lidas", 0)
        .gte("ultima_em", iso(base() - 2 * DIA)).limit(1000);
      if (!fim && !error) setNaoAbertas(new Set((data ?? []).map((c: { id: string }) => c.id)));
      return error ? 30000 : 10000;
    };

    const resto = async () => {
      const agora = iso(base());
      const contar = (t: string) => tab(t).select("id", { count: "exact", head: true }).eq("owner_id", uid);
      const [d, p, dc, ct, pg, cl] = await Promise.all([
        tab("pedidos_atualizacao").select("status,mensagem,atualizado_em,declaracao_clientes!inner(owner_id)").eq("declaracao_clientes.owner_id", uid)
          .in("status", ["feito", "erro"]).gte("atualizado_em", iso(inicioDoDiaManaus(base()) - 13 * DIA)).order("atualizado_em", { ascending: false }).limit(1000),
        tab("processos_pf").select("id,cliente_id,servico,status,origem,descricao,consultado_em,arquivado_em,declaracao_clientes!inner(nome,owner_id)").eq("declaracao_clientes.owner_id", uid).limit(1000),
        tab("carteira_docs").select("id,tipo,nome_arma,arquivo_path,created_at,carteira_clientes!inner(nome,owner_id)").eq("carteira_clientes.owner_id", uid)
          .gte("created_at", iso(inicioDoDiaManaus(base()))).order("created_at", { ascending: false }).limit(200),
        contar("carteira_clientes"), contar("carteira_clientes").gt("paga_ate", agora),
        tab("declaracao_clientes").select("id,nome,status").eq("owner_id", uid).order("nome").limit(1000),
      ]);
      if (fim) return 0;
      if ([d, p, dc, ct, pg, cl].some(x => x.error)) return 60000;
      setGeral({ dias: d.data ?? [], docs: dc.data ?? [], carteiras: ct.count ?? 0, pagas: pg.count ?? 0, clientes: cl.data ?? [], lidas: situacoesLidas((p.data ?? []).filter((x: { status: string }) => !/^deferid/i.test(x.status || ""))),
        processos: (p.data ?? []).filter((x: { status: string; descricao: string | null; arquivado_em: string | null }) => x.status && !x.arquivado_em && !/rascunho/i.test(x.descricao || "")) });
      return 5 * 60000;
    };

    const paradas = [fila, zap, abertas, resto].map(f => repetir(f, parou));
    return () => { fim = true; paradas.forEach(p => p()); };
  }, [uid]);

  return { pedidos, pcs, situacoes, mudancas, msgs, naoAbertas, esperando, geral, lidoEm, falhou, resposta, dif };
}
