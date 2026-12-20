import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { useAppContext } from "@/hooks/useAppContext";
import { format, parseISO } from "date-fns";
import { ROTULO_TIPO_CARTEIRA, situacaoDoc, ultimaData, textoPrazo, ordemAvisos } from "@/lib/avisosCarteira";
import { pushSuportado, inscricaoAtual, ativarPush, desativarPush, ehIOS, abertoComoApp } from "@/lib/avisosPush";

interface Notification {
  id: string;
  titulo: string;
  mensagem: string;
  created_at: string;
  lida: boolean;
}

// Documentos da Carteira CAC (o link externo do cliente) vencidos ou perto de vencer, calculados na hora a partir das
// datas (regra e prazos em lib/avisosCarteira, os mesmos do sininho do link externo). Somem sozinhos quando o documento
// é renovado. "Visto" fica guardado neste navegador (documento + validade + situação: o aviso "vence em breve" já visto
// avisa de novo quando o documento vence).
interface AvisoDoc { chave: string; cliente: string; tipo: string; validade: string; dias: number; vencido: boolean; }
const VISTOS_KEY = "carteira_vencidos_vistos";
// "Limpar" (2026-11-22): avisos de documento limpos ficam guardados neste navegador pela chave (documento + validade +
// situação). Documento renovado que vence de novo, ou que passa de "vence em breve" a vencido, é chave nova e volta a avisar
const LIMPOS_KEY = "carteira_vencidos_limpos";
const lerLimpos = (): string[] => {
  try { return JSON.parse(localStorage.getItem(LIMPOS_KEY) || "[]"); } catch { return []; }
};
const lerVistos = (): string[] => {
  try { return JSON.parse(localStorage.getItem(VISTOS_KEY) || "[]"); } catch { return []; }
};

// perguntarAvisos: o layout tem dois sinos (celular e computador); só um deles faz a pergunta ao abrir o aplicativo
// Resumo da consulta geral (feito pela Passarinho): "Consultados (n): NOME — Serviço: status; Serviço: status | NOME — …
// ‖ Não consultados (m): NOME (motivo) | …". Separa um cliente por item, para mostrar como notificações normais.
const ehConsultaGeral = (titulo: string) => /^✅ Consulta geral concluída/.test(titulo || "");
const partesConsultaGeral = (msg: string) => {
  const [ok, nao] = String(msg || "").split(" ‖ ");
  const itens = (s?: string) => (s ? s.replace(/^[^:]*\(\d+\):\s*/, "").split(" | ").map(t => t.trim()).filter(Boolean) : []);
  return {
    feitos: itens(ok).map(t => {
      const i = t.indexOf(" — ");
      const nome = i >= 0 ? t.slice(0, i) : t;
      const resto = i >= 0 ? t.slice(i + 3) : "";
      return { nome, linhas: /^nenhuma solicita/i.test(resto) ? [] : resto.split(/;\s*|\s·\s/).map(x => x.trim()).filter(Boolean) };
    }),
    erros: itens(nao).map(t => { const m = t.match(/^(.*?) \((.*)\)$/); return { nome: m?.[1] ?? t, motivo: m?.[2] ?? "" }; }),
  };
};

// "Consulta feita" arrumado (2026-12-12, o usuário: "fica tudo embaralhado, não consigo ver o que está em análise"):
// o texto vem do banco como "🔵 Portal PF: Serviço: status · … ‖ 🟢 Sinarm CAC: …". Aqui vira um processo por linha,
// separado por sistema; o que ainda não terminou (em análise, aguardando pagamento…) fica em amarelo, em cima.
const TERMINADO = /^(deferid|indeferid|cancelad|arquivad|conclu|finalizad|encerrad|desistid)/i;
function ResumoConsulta({ mensagem }: { mensagem: string }) {
  const sistemas = mensagem.split(" ‖ ").map(parte => {
    const m = parte.match(/^([\s\S]*?(?:Portal PF|Sinarm CAC)):\s*([\s\S]*)$/);
    if (!m) return null;
    const itens = m[2].split(" · ").map(t => {
      const i = t.lastIndexOf(": ");
      const servico = i > 0 ? t.slice(0, i) : t, status = i > 0 ? t.slice(i + 2) : "";
      return { servico, status, andamento: !!status && !TERMINADO.test(status.trim()) };
    }).sort((a, b) => Number(b.andamento) - Number(a.andamento));
    return { nome: m[1].trim(), itens };
  }).filter(Boolean) as { nome: string; itens: { servico: string; status: string; andamento: boolean }[] }[];
  if (!sistemas.length) return <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{mensagem}</p>;
  return (
    <div className="mt-1 space-y-1.5">
      {sistemas.map(sis => (
        <div key={sis.nome}>
          <p className="text-[11px] font-semibold text-foreground/80">{sis.nome}</p>
          <ul className="mt-0.5 space-y-0.5">
            {sis.itens.map((it, k) => (
              <li key={k} className={`text-xs leading-snug pl-2 border-l-2 ${it.andamento ? "border-amber-500" : "border-green-600/60"}`}>
                {(() => { // desde 14/12/2026 vem "Serviço (protocolo)": o protocolo fica menor
                  const p = it.servico.match(/^(.*) \(([\d.\-\/]+)\)$/);
                  return p
                    ? <><span className="text-muted-foreground">{p[1]}</span> <span className="text-[10px] text-muted-foreground/70">nº {p[2]}</span></>
                    : <span className="text-muted-foreground">{it.servico}</span>;
                })()}
                {it.status && <> — <b className={/^(indeferid|cancelad|arquivad|desistid|negad|exigencia|exigência)/i.test(it.status.trim()) ? "text-red-500" : it.andamento ? "text-amber-500" : "text-green-500"}>{it.status}</b></>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// "Consultar agora" no aviso do pedido de consulta (2026-12-18, o usuário: "o pedido está faz tempo na fila e não foi
// consultado; coloca um botão que eu clique para consultar"). Pedido com erro volta para a fila; a Passarinho deste
// computador consulta na hora (sem esperar a vez dela nem a aba do Portal PF) e o resultado chega no próprio aviso, como
// sempre (o cliente também vê no acompanhamento dele).
function ConsultarAgora({ notifId }: { notifId: string }) {
  const [msg, setMsg] = useState("");
  const [rodando, setRodando] = useState(false);
  const clicar = async (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (rodando) return;
    if (!document.documentElement.dataset.passarinho) { setMsg("A Passarinho não respondeu nesta página. Aperte F5 e tente de novo."); return; }
    setRodando(true); setMsg("Pedindo à Passarinho…");
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: p } = await supabase.from("pedidos_atualizacao" as any).select("id,status").eq("notificacao_id", notifId).maybeSingle();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ped = p as any;
      if (!ped) { setMsg("Não achei esse pedido (pode ter saído da fila)."); return; }
      if (ped.status === "feito") { setMsg("Esse pedido já foi consultado."); return; }
      if (ped.status === "erro") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await supabase.from("pedidos_atualizacao" as any).update({ status: "pendente", mensagem: "" } as any).eq("id", ped.id);
        if (error) { setMsg("Não deu para pôr de volta na fila: " + error.message); return; }
      }
      const r = await new Promise<{ ok: boolean; ocupada?: boolean; erro?: string } | null>(res => {
        const ao = (ev: MessageEvent) => {
          if (ev.source !== window || ev.data?.passarinho !== "consultarAgoraResp") return;
          window.removeEventListener("message", ao); res(ev.data);
        };
        window.addEventListener("message", ao);
        setTimeout(() => { window.removeEventListener("message", ao); res(null); }, 4000);
        window.postMessage({ passarinho: "consultarAgora" }, window.location.origin);
      });
      if (!r) setMsg("A Passarinho não respondeu. Aperte F5 (ela pode ter sido atualizada) e tente de novo.");
      else if (!r.ok) setMsg("Não deu: " + (r.erro || "erro na Passarinho"));
      else if (r.ocupada) setMsg("A Passarinho está consultando outro cliente agora; este vem logo em seguida.");
      else setMsg(ped.status === "rodando" ? "Já está sendo consultado agora." : "Consultando agora… o resultado aparece aqui neste aviso.");
    } finally { setRodando(false); }
  };
  return (
    <span className="block mt-1.5">
      <span role="button" tabIndex={0} onClick={clicar}
        onKeyDown={e => { if (e.key === "Enter") clicar(e as unknown as React.MouseEvent); }}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-primary/50 text-primary text-[11px] font-semibold hover:bg-primary/15 cursor-pointer">
        🔎 {rodando ? "Pedindo…" : "Consultar agora"}
      </span>
      {msg && <span className="block text-[11px] text-muted-foreground mt-1">{msg}</span>}
    </span>
  );
}

const NotificationBell = ({ perguntarAvisos = false }: { perguntarAvisos?: boolean }) => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [avisos, setAvisos] = useState<AvisoDoc[]>([]);
  const [vistos, setVistos] = useState<string[]>(lerVistos);
  const [limpos, setLimpos] = useState<string[]>(lerLimpos);
  const [open, setOpen] = useState(false);
  const [consultaGeral, setConsultaGeral] = useState<{ titulo: string; mensagem: string; created_at: string } | null>(null);
  const navigate = useNavigate();
  // Usuário já conhecido pelo app: sem getUser() (ida ao servidor que segurava as outras buscas da página)
  const { user, isAdmin } = useAppContext();

  // Admin: avisos de vencimento no celular (notificação push todo dia às 9h, 13h e 18h com a lista dos documentos vencidos;
  // lib/avisosPush). "sem": navegador sem suporte (no iPhone, só o site adicionado à Tela de Início recebe)
  const [pushAdmin, setPushAdmin] = useState<"carregando" | "ativo" | "inativo" | "bloqueado" | "sem" | "erro">("carregando");
  // Site aberto como aplicativo (instalado na tela de início) com os avisos desligados: pergunta logo ao entrar, de novo
  // a cada abertura do aplicativo enquanto estiverem desligados ("Agora não" vale até fechar o aplicativo)
  const [perguntaAvisos, setPerguntaAvisos] = useState(false);
  useEffect(() => {
    if (!isAdmin) return;
    if (!pushSuportado()) { setPushAdmin("sem"); return; }
    if (Notification.permission === "denied") { setPushAdmin("bloqueado"); return; }
    inscricaoAtual().then(sub => {
      setPushAdmin(sub ? "ativo" : "inativo");
      if (sub || !perguntarAvisos || !abertoComoApp()) return;
      try { if (sessionStorage.getItem("avisos_admin_perguntado")) return; } catch { /* armazenamento bloqueado: pergunta */ }
      setPerguntaAvisos(true);
    }).catch(() => setPushAdmin("inativo"));
  }, [isAdmin]);
  // os dois sinos do layout ficam iguais quando um deles liga ou desliga os avisos
  useEffect(() => {
    const conferir = () => { inscricaoAtual().then(sub => setPushAdmin(sub ? "ativo" : "inativo")).catch(() => {}); };
    window.addEventListener("avisos-push-mudou", conferir);
    return () => window.removeEventListener("avisos-push-mudou", conferir);
  }, []);
  const ativarAvisosCelular = async () => {
    setPushAdmin("carregando");
    try {
      const sub = await ativarPush();
      const { error } = await (supabase as any).rpc("salvar_push_admin", { p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth });
      if (error) throw error;
      setPushAdmin("ativo");
      window.dispatchEvent(new Event("avisos-push-mudou"));
    } catch (e) {
      const motivo = e instanceof Error ? e.message : "";
      setPushAdmin(motivo === "bloqueado" ? "bloqueado" : motivo === "sem permissao" ? "inativo" : "erro");
    }
  };
  const desativarAvisosCelular = async () => {
    const endpoint = await desativarPush();
    if (endpoint) await (supabase as any).rpc("remover_push", { p_endpoint: endpoint });
    setPushAdmin("inativo");
    window.dispatchEvent(new Event("avisos-push-mudou"));
  };
  const responderPerguntaAvisos = (ativar: boolean) => {
    setPerguntaAvisos(false);
    try { sessionStorage.setItem("avisos_admin_perguntado", "1"); } catch { /* armazenamento bloqueado */ }
    if (ativar) ativarAvisosCelular();
  };

  // Só lê as datas (o que o usuário pode ver na Carteira Digital); nada é gravado no banco
  const fetchAvisos = async () => {
    if (!user) return;
    const { data } = await supabase
      .from("carteira_docs" as any)
      .select("id, tipo, data_validade, carteira_clientes(nome)")
      .neq("data_validade", "");
    const lista: AvisoDoc[] = [];
    for (const d of (data ?? []) as any[]) {
      const sit = situacaoDoc(d.tipo, d.data_validade || "");
      if (!sit) continue;
      lista.push({
        // vencido mantém a chave de antes (documento + validade); o "vence em breve" ganha "|a"
        chave: `${d.id}|${d.data_validade}` + (sit.vencido ? "" : "|a"),
        cliente: d.carteira_clientes?.nome || "Cliente",
        tipo: ROTULO_TIPO_CARTEIRA[d.tipo] ?? String(d.tipo).toUpperCase(),
        validade: ultimaData(d.data_validade),
        ...sit,
      });
    }
    lista.sort(ordemAvisos);
    setAvisos(lista.filter(a => !lerLimpos().includes(a.chave)));
  };

  const guardarVistos = (chaves: string[]) => {
    // só guarda os que ainda estão na lista (renovado ou apagado sai)
    const novos = [...new Set(chaves)].filter(k => avisos.some(v => v.chave === k));
    setVistos(novos);
    try { localStorage.setItem(VISTOS_KEY, JSON.stringify(novos)); } catch { /* sem storage */ }
  };
  const abrirAviso = (v: AvisoDoc) => {
    guardarVistos([...vistos, v.chave]);
    setOpen(false);
    navigate("/carteira-digital");
  };

  const fetchNotifications = async () => {
    if (!user) return;

    const [{ data: allNotifs }, { data: readStatus }] = await Promise.all([
      supabase
        .from("notifications")
        .select("*")
        .or(`target_user_id.is.null,target_user_id.eq.${user.id}`)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("user_notifications")
        .select("notification_id, lida, apagada")
        .eq("user_id", user.id),
    ]);

    const readMap = new Map((readStatus || []).map((r: any) => [r.notification_id, r.lida]));
    // apagadas por esta pessoa no "Limpar" não aparecem mais (notificação nova é outra linha: aparece normalmente)
    const apagadas = new Set((readStatus || []).filter((r: any) => r.apagada).map((r: any) => r.notification_id));

    setNotifications(
      (allNotifs || []).filter((n: any) => !apagadas.has(n.id)).map((n: any) => ({
        ...n,
        lida: readMap.get(n.id) || false,
      }))
    );
  };

  useEffect(() => {
    fetchNotifications();
    fetchAvisos();

    const channel = supabase
      .channel("notifications-realtime")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => {
        fetchNotifications();
      })
      // consulta pedida pelo cliente: a mesma notificação muda de "na fila" para "consulta feita" (2026-11-26)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications" }, () => {
        fetchNotifications();
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const markAsRead = async (notifId: string) => {
    if (!user) return;

    await supabase
      .from("user_notifications")
      .upsert({ user_id: user.id, notification_id: notifId, lida: true }, { onConflict: "user_id,notification_id" });

    setNotifications((prev) =>
      prev.map((n) => (n.id === notifId ? { ...n, lida: true } : n))
    );
  };

  const markAllAsRead = async () => {
    if (!user) return;

    guardarVistos([...vistos, ...avisos.map(v => v.chave)]);
    const unread = notifications.filter((n) => !n.lida);
    if (unread.length === 0) return;

    const inserts = unread.map((n) => ({
      user_id: user.id,
      notification_id: n.id,
      lida: true,
    }));

    await supabase
      .from("user_notifications")
      .upsert(inserts, { onConflict: "user_id,notification_id" });

    setNotifications((prev) => prev.map((n) => ({ ...n, lida: true })));
  };

  // Limpar: tira do sino tudo o que está nele agora (só para esta pessoa). Aviso novo continua chegando
  const limparTudo = async () => {
    if (!user) return;
    if (!confirm("Limpar todas as notificações do sino?\n\nAvisos novos continuam chegando normalmente.")) return;
    const chaves = [...new Set([...limpos, ...avisos.map(v => v.chave)])];
    setLimpos(chaves);
    try { localStorage.setItem(LIMPOS_KEY, JSON.stringify(chaves)); } catch { /* sem storage */ }
    setAvisos([]);
    if (notifications.length) {
      await supabase.from("user_notifications" as any).upsert(
        notifications.map(n => ({ user_id: user.id, notification_id: n.id, lida: true, apagada: true })),
        { onConflict: "user_id,notification_id" });
    }
    setNotifications([]);
  };

  const unreadCount = notifications.filter((n) => !n.lida).length + avisos.filter(v => !vistos.includes(v.chave)).length;

  return (
    <>
    {/* Resumo da consulta geral: um cliente por vez, como notificações normais (2026-11-27, o usuário pediu) */}
    <Dialog open={!!consultaGeral} onOpenChange={o => { if (!o) setConsultaGeral(null); }}>
      <DialogContent className="max-w-md p-0 gap-0 max-h-[85vh] flex flex-col">
        <DialogHeader className="px-4 pt-4 pb-3 border-b">
          <DialogTitle className="text-base">{consultaGeral?.titulo}</DialogTitle>
          <DialogDescription className="text-xs">
            {consultaGeral && format(parseISO(consultaGeral.created_at), "dd/MM/yyyy 'às' HH:mm")}
          </DialogDescription>
        </DialogHeader>
        <div className="overflow-y-auto divide-y">
          {consultaGeral && (() => {
            const { feitos, erros } = partesConsultaGeral(consultaGeral.mensagem);
            return (
              <>
                {feitos.map((f, i) => (
                  <div key={"f" + i} className="px-4 py-3">
                    <p className="text-sm font-semibold">🔎 {f.nome}</p>
                    {f.linhas.length
                      ? f.linhas.map((l, j) => <p key={j} className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{l}</p>)
                      : <p className="text-xs text-muted-foreground mt-0.5">Nenhuma solicitação na Polícia Federal.</p>}
                  </div>
                ))}
                {erros.length > 0 && (
                  <p className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-amber-500">Não consultados</p>
                )}
                {erros.map((e, i) => (
                  <div key={"e" + i} className="px-4 py-3 bg-amber-500/5">
                    <p className="text-sm font-semibold">⚠️ {e.nome}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">Motivo: {e.motivo || "erro"}</p>
                  </div>
                ))}
              </>
            );
          })()}
        </div>
      </DialogContent>
    </Dialog>
    <Dialog open={perguntaAvisos} onOpenChange={o => { if (!o) responderPerguntaAvisos(false); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>🔔 Ativar avisos de vencimento?</DialogTitle>
          <DialogDescription>
            Receba neste celular, às 9h, 13h e 18h, a lista dos documentos vencidos da Carteira CAC.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => responderPerguntaAvisos(false)}>Agora não</Button>
          <Button onClick={() => responderPerguntaAvisos(true)}>Ativar avisos</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Popover open={open} onOpenChange={o => { setOpen(o); if (o) { fetchAvisos(); fetchNotifications(); } }}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0 flex flex-col max-h-[70vh]">
        <div className="px-4 py-3 border-b shrink-0">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold">Notificações</h4>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <Button variant="ghost" size="sm" className="text-xs h-7 gap-1.5" onClick={markAllAsRead}>
                  <CheckCheck className="h-3.5 w-3.5" />
                  Marcar como lido
                </Button>
              )}
              {(notifications.length > 0 || avisos.length > 0) && (
                <Button variant="ghost" size="sm" className="text-xs h-7 gap-1.5 text-destructive hover:text-destructive" onClick={limparTudo}>
                  <Trash2 className="h-3.5 w-3.5" />
                  Limpar
                </Button>
              )}
            </div>
          </div>
        </div>

        <ScrollArea className="flex-1 overflow-auto">
          {[
            { lista: avisos.filter(a => a.vencido), titulo: "Carteira CAC — documentos vencidos", cor: "text-destructive", fundo: "bg-destructive/10", ponto: "bg-destructive" },
            { lista: avisos.filter(a => !a.vencido), titulo: "Carteira CAC — vencem em breve", cor: "text-amber-500", fundo: "bg-amber-500/10", ponto: "bg-amber-500" },
          ].filter(sec => sec.lista.length > 0).map(sec => (
            <div key={sec.titulo} className="border-b">
              <p className={`px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider ${sec.cor}`}>{sec.titulo}</p>
              {sec.lista.map((v) => {
                const visto = vistos.includes(v.chave);
                return (
                  <button
                    key={v.chave}
                    className={`w-full text-left px-4 py-2.5 hover:bg-accent/50 transition-colors ${!visto ? sec.fundo : ""}`}
                    onClick={() => abrirAviso(v)}
                  >
                    <div className="flex items-start gap-2">
                      {!visto && <span className={`mt-1.5 h-2 w-2 rounded-full ${sec.ponto} shrink-0`} />}
                      <div className={!visto ? "" : "ml-[16px]"}>
                        <p className="text-sm font-semibold">{v.tipo} {v.vencido ? "vencido" : "vence em breve"} — {v.cliente}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {textoPrazo(v.validade, v.dias, v.vencido)}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
          {notifications.length === 0 ? (
            avisos.length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <Bell className="h-8 w-8 mb-2 opacity-30" />
                <p className="text-sm">Nenhuma notificação.</p>
              </div>
            )
          ) : (
            <div className="divide-y">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  className={`w-full text-left px-4 py-3 hover:bg-accent/50 transition-colors ${!n.lida ? "bg-accent/20" : ""}`}
                  onClick={() => { markAsRead(n.id); if (ehConsultaGeral(n.titulo)) { setConsultaGeral(n); setOpen(false); } }}
                >
                  <div className="flex items-start gap-2">
                    {!n.lida && <span className="mt-1.5 h-2 w-2 rounded-full bg-primary shrink-0" />}
                    <div className={!n.lida ? "" : "ml-[16px]"}>
                      <p className="text-sm font-semibold">{n.titulo}</p>
                      {ehConsultaGeral(n.titulo)
                        ? <p className="text-xs text-primary mt-0.5 font-medium">Toque para ver cliente por cliente ›</p>
                        : /Consulta feita/.test(n.titulo) && /(Portal PF|Sinarm CAC): /.test(n.mensagem)
                          ? <ResumoConsulta mensagem={n.mensagem} />
                          : <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{n.mensagem}</p>}
                      {/(pediu a consulta do processo|Não deu para consultar)/.test(n.titulo) && <ConsultarAgora notifId={n.id} />}
                      <p className="text-[10px] text-muted-foreground/70 mt-1">
                        {format(parseISO(n.created_at), "dd/MM/yyyy 'às' HH:mm")}
                      </p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </ScrollArea>
        {isAdmin && pushAdmin !== "carregando" && (
          <div className="border-t px-4 py-2.5 text-xs shrink-0">
            {pushAdmin === "ativo" ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-emerald-500 font-medium">🔔 Avisos no celular ativados (às 9h, 13h e 18h)</span>
                <button className="text-muted-foreground underline shrink-0" onClick={desativarAvisosCelular}>desativar</button>
              </div>
            ) : pushAdmin === "sem" ? (
              <span className="text-muted-foreground">
                {ehIOS() && !abertoComoApp()
                  ? "Avisos no iPhone: adicione o site à Tela de Início (Compartilhar → Adicionar à Tela de Início) e ative por lá."
                  : "Este navegador não recebe notificações."}
              </span>
            ) : pushAdmin === "bloqueado" ? (
              <span className="text-muted-foreground">🔕 Notificações bloqueadas para este site nas configurações do celular ou do navegador.</span>
            ) : (
              <Button variant="outline" size="sm" className="w-full h-8 text-xs" onClick={ativarAvisosCelular}>
                🔔 {pushAdmin === "erro" ? "Não deu certo — tentar de novo" : "Receber avisos de vencimento no celular"}
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
    </>
  );
};

export default NotificationBell;
