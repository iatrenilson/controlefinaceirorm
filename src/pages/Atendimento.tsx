// Caixa de entrada "Atendimento" do WhatsApp (2026-12-18, o usuário pediu: continuar a conversa e fechar a venda pelo
// site, sem o cliente ficar preso no robô). As mensagens são gravadas pela Passarinho no WhatsApp Web (whatsapp.js) e
// o que se escreve aqui sai pelo WhatsApp Web do computador com a chave "Pedidos" ligada.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MessagesSquare, Send, Search, Bot, UserRound, ExternalLink, UserPlus, Copy, AlertTriangle, Check, Clock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface Conversa {
  id: string; chat_id: string; telefone: string | null; nome: string | null; cliente_id: string | null;
  etapa: string; robo_pausado: boolean; nao_lidas: number; ultima_msg: string | null; ultima_em: string | null;
}
interface Mensagem { id: string; de: "cliente" | "robo" | "eu"; texto: string; tipo: string; status: string; erro: string | null; criada_em: string }
interface Cliente { id: string; nome: string; cpf: string | null; status: string | null; codigo_acompanhamento: string | null }

const ETAPAS: { id: string; nome: string; cor: string }[] = [
  { id: "novo", nome: "Novo", cor: "bg-sky-500/15 text-sky-300 border-sky-500/40" },
  { id: "orcamento", nome: "Orçamento enviado", cor: "bg-amber-500/15 text-amber-300 border-amber-500/40" },
  { id: "documentos", nome: "Aguardando documentos", cor: "bg-violet-500/15 text-violet-300 border-violet-500/40" },
  { id: "fechado", nome: "Fechado", cor: "bg-green-500/15 text-green-300 border-green-500/40" },
  { id: "perdido", nome: "Perdido", cor: "bg-zinc-500/15 text-zinc-300 border-zinc-500/40" },
];
const etapaDe = (id: string) => ETAPAS.find(e => e.id === id) || ETAPAS[0];
const telBonito = (t: string | null) => {
  const d = String(t || "").replace(/\D/g, "");
  const n = d.startsWith("55") && d.length > 11 ? d.slice(2) : d;
  return n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}` : t || "";
};
const hora = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso), hoje = new Date();
  return d.toDateString() === hoje.toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};
function TextoWhats({ t }: { t: string }) {
  return <>{t.split(/(\*[^*\n]+\*)/g).map((p, i) => /^\*[^*]+\*$/.test(p) ? <b key={i}>{p.slice(1, -1)}</b> : <span key={i}>{p}</span>)}</>;
}

export default function Atendimento() {
  const navigate = useNavigate();
  const [conversas, setConversas] = useState<Conversa[] | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Mensagem[]>([]);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [processos, setProcessos] = useState<{ servico: string; status: string }[]>([]);
  const [texto, setTexto] = useState("");
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<string>("todas");
  const [computador, setComputador] = useState<string | null | undefined>(undefined);
  const fimRef = useRef<HTMLDivElement>(null);
  const sel = conversas?.find(c => c.id === selId) || null;

  // lista de conversas (a cada 5 s) e quem está enviando pelo WhatsApp
  useEffect(() => {
    let vivo = true;
    const carregar = async () => {
      const { data } = await supabase.from("whatsapp_conversas" as any).select("*").order("ultima_em", { ascending: false, nullsFirst: false }).limit(300);
      if (vivo && data) setConversas(data as any);
      const { data: pcs } = await supabase.from("passarinho_computadores" as any).select("nome,atende,visto_em");
      const on = ((pcs ?? []) as any[]).find(p => p.atende && Date.now() - +new Date(p.visto_em) < 120000);
      if (vivo) setComputador(on ? (on.nome || "um computador") : null);
    };
    carregar();
    const t = setInterval(() => { if (document.visibilityState === "visible") carregar(); }, 5000);
    return () => { vivo = false; clearInterval(t); };
  }, []);

  // mensagens da conversa aberta (a cada 3 s) e a ficha do cliente
  useEffect(() => {
    if (!selId) return;
    let vivo = true;
    const carregar = async () => {
      const { data } = await supabase.from("whatsapp_mensagens" as any).select("id,de,texto,tipo,status,erro,criada_em").eq("conversa_id", selId).order("criada_em").limit(500);
      if (vivo && data) setMsgs(data as any);
    };
    setMsgs([]); carregar();
    supabase.from("whatsapp_conversas" as any).update({ nao_lidas: 0 } as any).eq("id", selId).then(() => {});
    const t = setInterval(() => { if (document.visibilityState === "visible") carregar(); }, 3000);
    return () => { vivo = false; clearInterval(t); };
  }, [selId]);
  useEffect(() => {
    setCliente(null); setProcessos([]);
    if (!sel?.cliente_id) return;
    supabase.from("declaracao_clientes" as any).select("id,nome,cpf,status,codigo_acompanhamento").eq("id", sel.cliente_id).maybeSingle()
      .then(({ data }) => setCliente((data as any) || null));
    supabase.from("processos_pf" as any).select("servico,status,descricao").eq("cliente_id", sel.cliente_id)
      .then(({ data }) => setProcessos(((data ?? []) as any[]).filter(p => p.status && !/rascunho/i.test(p.descricao || ""))));
  }, [sel?.cliente_id]);
  useEffect(() => { fimRef.current?.scrollIntoView({ block: "end" }); }, [msgs.length, selId]);

  const mudarConversa = async (m: Partial<Conversa>) => {
    if (!sel) return;
    setConversas(cs => cs?.map(c => (c.id === sel.id ? { ...c, ...m } : c)) || cs);
    const { error } = await supabase.from("whatsapp_conversas" as any).update(m as any).eq("id", sel.id);
    if (error) toast.error("Não consegui salvar: " + error.message);
  };

  const enviar = async () => {
    const t = texto.trim();
    if (!t || !sel) return;
    setTexto("");
    const agora = new Date().toISOString();
    setMsgs(m => [...m, { id: "tmp" + Date.now(), de: "eu", texto: t, tipo: "chat", status: "pendente", erro: null, criada_em: agora }]);
    const { error } = await supabase.from("whatsapp_mensagens" as any).insert({ conversa_id: sel.id, de: "eu", texto: t, status: "pendente" } as any);
    if (error) { toast.error("Não consegui enviar: " + error.message); setTexto(t); return; }
    // você respondeu: a conversa é sua (o robô para nela até "Devolver ao robô")
    await mudarConversa({ ultima_msg: t.slice(0, 200), ultima_em: agora, robo_pausado: true });
  };

  const contagem = useMemo(() => {
    const c: Record<string, number> = { todas: conversas?.length || 0, naolidas: 0 };
    for (const x of conversas || []) { c[x.etapa] = (c[x.etapa] || 0) + 1; if (x.nao_lidas > 0) c.naolidas++; }
    return c;
  }, [conversas]);
  const lista = useMemo(() => {
    const q = busca.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    return (conversas || []).filter(c =>
      (filtro === "todas" || (filtro === "naolidas" ? c.nao_lidas > 0 : c.etapa === filtro))
      && (!q || `${c.nome || ""} ${c.telefone || ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(q) || String(c.telefone || "").includes(q.replace(/\D/g, "") || "§")));
  }, [conversas, busca, filtro]);

  const linkAcomp = cliente ? `${window.location.origin}/acompanhamento/${cliente.codigo_acompanhamento || cliente.id}` : "";

  return (
    <div className="p-3 h-[calc(100vh-4rem)] flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold flex items-center gap-2"><MessagesSquare className="h-5 w-5 text-green-500" />Atendimento</h1>
        {computador === null && (
          <span className="text-xs rounded-md border border-amber-500/50 bg-amber-500/10 text-amber-300 px-2 py-1 flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5" />Nenhum computador com a chave "Pedidos" ligada agora: o que você escrever fica esperando para ser enviado.
          </span>
        )}
        {computador && <span className="text-xs text-muted-foreground">Enviando pelo WhatsApp Web de: <b>{computador}</b></span>}
        <button className="ml-auto text-xs text-primary underline" onClick={() => navigate("/whatsapp")}>Mensagens do robô</button>
      </div>

      <div className="flex-1 min-h-0 grid gap-2 grid-cols-1 md:grid-cols-[300px_1fr] xl:grid-cols-[300px_1fr_280px]">
        {/* conversas */}
        <div className="rounded-lg border flex flex-col min-h-0">
          <div className="p-2 space-y-2 border-b">
            <div className="relative"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="h-9 pl-8" placeholder="Buscar nome ou telefone" value={busca} onChange={e => setBusca(e.target.value)} /></div>
            <div className="flex flex-wrap gap-1">
              {[{ id: "todas", nome: "Todas" }, { id: "naolidas", nome: "Não lidas" }, ...ETAPAS].map(e => (
                <button key={e.id} onClick={() => setFiltro(e.id)}
                  className={`text-[10px] px-2 py-0.5 rounded-full border ${filtro === e.id ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}>
                  {e.nome} {contagem[e.id] ? `(${contagem[e.id]})` : ""}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {conversas === null && <p className="p-3 text-sm text-muted-foreground">Carregando…</p>}
            {conversas?.length === 0 && <p className="p-3 text-sm text-muted-foreground">As conversas aparecem aqui quando chegarem mensagens no WhatsApp Web (com a Passarinho atualizada).</p>}
            {lista.map(c => (
              <button key={c.id} onClick={() => setSelId(c.id)}
                className={`w-full text-left px-3 py-2 border-b border-border/40 hover:bg-accent/40 ${c.id === selId ? "bg-accent/60" : ""}`}>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm truncate flex-1">{c.nome || telBonito(c.telefone) || "Contato"}</span>
                  <span className="text-[10px] text-muted-foreground">{hora(c.ultima_em)}</span>
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  {c.cliente_id && <span title="Cliente cadastrado" className="text-[9px] px-1 rounded bg-primary/15 text-primary">cliente</span>}
                  {c.robo_pausado ? <UserRound className="h-3 w-3 text-sky-400 flex-shrink-0" /> : <Bot className="h-3 w-3 text-green-400 flex-shrink-0" />}
                  <span className="text-xs text-muted-foreground truncate flex-1">{c.ultima_msg}</span>
                  {c.nao_lidas > 0 && <span className="text-[10px] font-bold min-w-5 h-5 px-1 rounded-full bg-green-500 text-black grid place-items-center">{c.nao_lidas}</span>}
                </div>
                <span className={`inline-block mt-1 text-[9px] px-1.5 rounded-full border ${etapaDe(c.etapa).cor}`}>{etapaDe(c.etapa).nome}</span>
              </button>
            ))}
          </div>
        </div>

        {/* chat */}
        <div className="rounded-lg border flex flex-col min-h-0 overflow-hidden">
          {!sel ? <div className="flex-1 grid place-items-center text-sm text-muted-foreground">Escolha uma conversa</div> : <>
            <div className="px-3 py-2 border-b flex flex-wrap items-center gap-2 bg-card">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm truncate">{sel.nome || "Contato"}</p>
                <p className="text-xs text-muted-foreground">{telBonito(sel.telefone)}</p>
              </div>
              <select className="h-8 rounded-md border bg-background px-2 text-xs" value={sel.etapa} onChange={e => mudarConversa({ etapa: e.target.value })}>
                {ETAPAS.map(e => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </select>
              {sel.robo_pausado
                ? <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" onClick={() => mudarConversa({ robo_pausado: false })}><Bot className="h-3.5 w-3.5" />Devolver ao robô</Button>
                : <Button size="sm" className="h-8 gap-1 text-xs" onClick={() => mudarConversa({ robo_pausado: true })}><UserRound className="h-3.5 w-3.5" />Assumir conversa</Button>}
            </div>
            <div className={`px-3 py-1 text-[11px] ${sel.robo_pausado ? "bg-sky-500/10 text-sky-300" : "bg-green-500/10 text-green-300"}`}>
              {sel.robo_pausado ? "Você está atendendo: o robô não responde nesta conversa." : "O robô está respondendo esta conversa. Escreva ou clique em \"Assumir conversa\" para atender você."}
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 bg-[#0b141a]">
              {msgs.map(m => (
                <div key={m.id} className={`flex ${m.de === "cliente" ? "justify-start" : "justify-end"}`}>
                  <div className={`max-w-[75%] rounded-lg px-2.5 py-1.5 text-[13px] whitespace-pre-wrap break-words text-white ${m.de === "cliente" ? "bg-[#202c33]" : m.de === "robo" ? "bg-[#1f3a33]" : "bg-[#005c4b]"}`}>
                    {m.de === "robo" && <p className="text-[10px] text-green-300 mb-0.5">🤖 Robô</p>}
                    <TextoWhats t={m.texto} />
                    <p className="text-[9px] text-white/50 text-right mt-0.5 flex items-center justify-end gap-1">
                      {hora(m.criada_em)}
                      {m.de === "eu" && (m.status === "pendente" || m.status === "enviando") && <Clock className="h-3 w-3" />}
                      {m.de === "eu" && (m.status === "enviada" || m.status === "ok") && <Check className="h-3 w-3" />}
                      {m.status === "erro" && <span className="text-red-300" title={m.erro || ""}>⚠ não enviou</span>}
                    </p>
                  </div>
                </div>
              ))}
              <div ref={fimRef} />
            </div>
            <div className="flex gap-2 p-2 bg-[#202c33]">
              <Textarea rows={1} className="min-h-9 max-h-32 bg-[#2a3942] border-0 text-white placeholder:text-white/40 resize-none" placeholder="Escreva a mensagem… (Enter envia, Shift+Enter quebra linha)"
                value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }} />
              <Button className="h-9 bg-[#00a884] hover:bg-[#06cf9c]" onClick={enviar}><Send className="h-4 w-4" /></Button>
            </div>
          </>}
        </div>

        {/* ficha do cliente */}
        <div className="rounded-lg border p-3 space-y-3 hidden xl:block overflow-y-auto">
          {!sel ? <p className="text-sm text-muted-foreground">Ficha do cliente</p> : cliente ? <>
            <div>
              <p className="text-[10px] uppercase text-muted-foreground">Cliente cadastrado</p>
              <p className="font-bold">{cliente.nome}</p>
              {cliente.cpf && <p className="text-xs text-muted-foreground">CPF {cliente.cpf}</p>}
            </div>
            {processos.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] uppercase text-muted-foreground">Processos</p>
                {processos.slice(0, 6).map((p, i) => <p key={i} className="text-xs"><span className="text-muted-foreground">{p.servico}:</span> <b>{p.status}</b></p>)}
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <Button size="sm" variant="outline" className="justify-start gap-1.5 text-xs" onClick={() => { navigator.clipboard.writeText(linkAcomp); toast.success("Link copiado"); }}>
                <Copy className="h-3.5 w-3.5" />Copiar link de acompanhamento
              </Button>
              <Button size="sm" variant="outline" className="justify-start gap-1.5 text-xs" onClick={() => setTexto(t => (t ? t + "\n" : "") + linkAcomp)}>
                <Send className="h-3.5 w-3.5" />Pôr o link na mensagem
              </Button>
              <Button size="sm" variant="outline" className="justify-start gap-1.5 text-xs" onClick={() => navigate("/declaracoes")}>
                <ExternalLink className="h-3.5 w-3.5" />Abrir Clientes Armas
              </Button>
            </div>
          </> : <>
            <p className="text-[10px] uppercase text-muted-foreground">Não cadastrado</p>
            <p className="text-sm">{sel.nome || "Contato"}<br /><span className="text-muted-foreground text-xs">{telBonito(sel.telefone)}</span></p>
            <Button size="sm" className="w-full gap-1.5 text-xs" onClick={() => { sessionStorage.setItem("novo_cliente_whats", JSON.stringify({ nome: sel.nome || "", tel: telBonito(sel.telefone) })); navigate("/declaracoes?open=cliente"); }}>
              <UserPlus className="h-3.5 w-3.5" />Cadastrar cliente
            </Button>
            <p className="text-[11px] text-muted-foreground">Depois de cadastrado com este telefone, a ficha aparece aqui na próxima mensagem.</p>
          </>}
        </div>
      </div>
    </div>
  );
}
