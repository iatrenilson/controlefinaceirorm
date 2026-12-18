// Tela "WhatsApp" (2026-12-18, o usuário pediu): as mensagens do atendimento automático e um simulador para ver como
// o robô responde. Quem responde de verdade é a Passarinho no WhatsApp Web do notebook (whatsapp.js da extensão).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { MessageCircle, Plus, Trash2, ChevronUp, ChevronDown, Send, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { CHAVE_CONFIG, CONFIG_PADRAO, type Assunto, type ConfigWhats, type TipoAssunto, responder } from "@/lib/whatsBot";

const novoId = () => Math.random().toString(36).slice(2, 9);
const ROTULO_TIPO: Record<TipoAssunto, string> = {
  texto: "Resposta pronta",
  andamento: "Andamento (manda o link do cliente)",
  atendente: "Chamar atendente (avisa no sino)",
};

interface Bolha { de: "cliente" | "robo"; texto: string; aviso?: string; enquete?: { titulo: string; opcoes: string[] } }

// *negrito* do WhatsApp na pré-visualização
function TextoWhats({ t }: { t: string }) {
  const partes = t.split(/(\*[^*\n]+\*)/g);
  return <>{partes.map((p, i) => /^\*[^*]+\*$/.test(p) ? <b key={i}>{p.slice(1, -1)}</b> : <span key={i}>{p}</span>)}</>;
}

export default function WhatsAppBot() {
  const [cfg, setCfg] = useState<ConfigWhats | null>(null);
  const [salvo, setSalvo] = useState("");
  const [salvando, setSalvando] = useState(false);
  // simulador
  const [cadastrado, setCadastrado] = useState(true);
  const [msg, setMsg] = useState("");
  const [conversa, setConversa] = useState<Bolha[]>([]);
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase.from("app_config" as any).select("valor").eq("chave", CHAVE_CONFIG).maybeSingle().then(({ data }) => {
      const v = (data as any)?.valor;
      const c: ConfigWhats = v ? { ...CONFIG_PADRAO, ...v, assuntos: v.assuntos?.length ? v.assuntos : CONFIG_PADRAO.assuntos } : CONFIG_PADRAO;
      setCfg(c); setSalvo(JSON.stringify(c));
    });
  }, []);
  useEffect(() => { fimRef.current?.scrollIntoView({ block: "end" }); }, [conversa]);

  const mudou = useMemo(() => !!cfg && JSON.stringify(cfg) !== salvo, [cfg, salvo]);
  const mudar = (m: Partial<ConfigWhats>) => setCfg(c => (c ? { ...c, ...m } : c));
  const mudarAssunto = (i: number, m: Partial<Assunto>) =>
    setCfg(c => (c ? { ...c, assuntos: c.assuntos.map((a, k) => (k === i ? { ...a, ...m } : a)) } : c));
  const mover = (i: number, passo: -1 | 1) => setCfg(c => {
    if (!c) return c;
    const j = i + passo;
    if (j < 0 || j >= c.assuntos.length) return c;
    const a = [...c.assuntos]; [a[i], a[j]] = [a[j], a[i]];
    return { ...c, assuntos: a };
  });

  const salvar = async (proximo?: ConfigWhats) => {
    const c = proximo ?? cfg;
    if (!c) return;
    setSalvando(true);
    const { error } = await supabase.from("app_config" as any).upsert({ chave: CHAVE_CONFIG, valor: c, updated_at: new Date().toISOString() } as any);
    setSalvando(false);
    if (error) { toast.error("Não consegui salvar (só o administrador pode)."); return false; }
    setSalvo(JSON.stringify(c)); toast.success("Mensagens salvas.");
    return true;
  };
  const ligar = async (v: boolean) => {
    if (!cfg) return;
    const c = { ...cfg, ligado: v };
    setCfg(c);
    if (!(await salvar(c))) setCfg(cfg);
  };

  const enviarTeste = (escrito?: string, mostrar?: string) => {
    const m = escrito ?? msg;
    if (!cfg || !m.trim()) return;
    const primeira = !conversa.length;
    const r = responder(cfg, m, { primeira, cliente: cadastrado ? { nome: "JOÃO DA SILVA", link: `${window.location.origin}/acompanhamento/jds` } : null });
    setConversa(cv => [...cv, { de: "cliente", texto: mostrar ?? m },
      { de: "robo", texto: r.texto, aviso: r.avisar ? `🔔 Aviso no sino: ${r.motivo}` : "", enquete: r.enquete }]);
    if (escrito === undefined) setMsg("");
  };

  if (!cfg) return <div className="p-4 text-sm text-muted-foreground">Carregando…</div>;

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]">
          <h1 className="text-xl font-bold flex items-center gap-2"><MessageCircle className="h-5 w-5 text-green-500" />WhatsApp — atendimento automático</h1>
          <p className="text-sm text-muted-foreground">
            A Passarinho responde os clientes no WhatsApp Web do notebook com as mensagens abaixo. Não responde grupos nem conversas em que você escreveu há pouco.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold rounded-lg border px-3 py-2">
          <Switch checked={cfg.ligado} onCheckedChange={ligar} />
          {cfg.ligado ? <span className="text-green-500">Ligado</span> : <span className="text-muted-foreground">Desligado</span>}
        </label>
        <Button onClick={() => salvar()} disabled={!mudou || salvando} className="gap-1.5"><Save className="h-4 w-4" />{salvando ? "Salvando…" : mudou ? "Salvar" : "Salvo"}</Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_380px] items-start">
        {/* mensagens */}
        <div className="space-y-4">
          <section className="rounded-lg border p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <Switch checked={cfg.enquete !== false} onCheckedChange={v => mudar({ enquete: v })} />
              Mandar o menu como enquete (o cliente só toca na opção)
            </label>
            <p className="text-xs text-muted-foreground">Onde tiver <b>{"{menu}"}</b>, vai uma enquete do WhatsApp com os assuntos (até 12). O cliente também pode digitar o número ou a palavra.</p>
            {cfg.enquete !== false && <Input className="h-8 text-sm" value={cfg.enqueteTitulo ?? "Toque na opção 👇"} onChange={e => mudar({ enqueteTitulo: e.target.value })} placeholder="Título da enquete" />}
          </section>

          <section className="rounded-lg border p-3 space-y-2">
            <p className="font-semibold text-sm">Mensagem de boas-vindas</p>
            <p className="text-xs text-muted-foreground">Vai na primeira mensagem do cliente (e quando ele manda "oi" ou "menu"). <b>{"{menu}"}</b> vira a lista numerada dos assuntos; <b>{"{, nome}"}</b> põe o primeiro nome do cliente cadastrado.</p>
            <Textarea rows={4} value={cfg.saudacao} onChange={e => mudar({ saudacao: e.target.value })} />
          </section>

          <section className="rounded-lg border p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm">Assuntos (o menu)</p>
                <p className="text-xs text-muted-foreground">O cliente responde com o número ou escreve uma das palavras. Use *texto* para negrito.</p>
              </div>
              <Button size="sm" variant="outline" className="gap-1" onClick={() => mudar({ assuntos: [...cfg.assuntos, { id: novoId(), tipo: "texto", titulo: "Novo assunto", palavras: "", resposta: "" }] })}>
                <Plus className="h-4 w-4" />Assunto
              </Button>
            </div>
            {cfg.assuntos.map((a, i) => (
              <div key={a.id} className="rounded-md border border-border/60 p-3 space-y-2 bg-card">
                <div className="flex items-center gap-2">
                  <span className="text-lg font-black text-primary w-7 text-center">{i + 1}</span>
                  <Input className="h-8 font-semibold" value={a.titulo} onChange={e => mudarAssunto(i, { titulo: e.target.value })} />
                  <select className="h-8 rounded-md border bg-background px-2 text-xs" value={a.tipo} onChange={e => mudarAssunto(i, { tipo: e.target.value as TipoAssunto })}>
                    {(Object.keys(ROTULO_TIPO) as TipoAssunto[]).map(t => <option key={t} value={t}>{ROTULO_TIPO[t]}</option>)}
                  </select>
                  <button className="p-1 text-muted-foreground hover:text-foreground" title="Subir" onClick={() => mover(i, -1)}><ChevronUp className="h-4 w-4" /></button>
                  <button className="p-1 text-muted-foreground hover:text-foreground" title="Descer" onClick={() => mover(i, 1)}><ChevronDown className="h-4 w-4" /></button>
                  <button className="p-1 text-destructive" title="Apagar" onClick={() => { if (window.confirm(`Apagar o assunto "${a.titulo}"?`)) mudar({ assuntos: cfg.assuntos.filter((_, k) => k !== i) }); }}><Trash2 className="h-4 w-4" /></button>
                </div>
                <Input className="h-8 text-xs" placeholder="Palavras que o cliente pode escrever, separadas por vírgula (ex.: valor, preço, quanto custa)" value={a.palavras} onChange={e => mudarAssunto(i, { palavras: e.target.value })} />
                <Textarea rows={a.tipo === "texto" ? 5 : 3} value={a.resposta} onChange={e => mudarAssunto(i, { resposta: e.target.value })}
                  placeholder={a.tipo === "andamento" ? "Use {link} para o link do cliente e {nome} para o primeiro nome" : "Resposta"} />
                {a.tipo === "andamento" && <p className="text-[11px] text-muted-foreground">Cliente achado pelo telefone do cadastro recebe o link de acompanhamento dele (<b>{"{link}"}</b>).</p>}
              </div>
            ))}
          </section>

          <section className="rounded-lg border p-3 space-y-2">
            <p className="font-semibold text-sm">Quando não entender a mensagem</p>
            <p className="text-xs text-muted-foreground">Também te avisa no sino do site, para você responder.</p>
            <Textarea rows={3} value={cfg.naoEntendi} onChange={e => mudar({ naoEntendi: e.target.value })} />
            <p className="font-semibold text-sm pt-2">Pediu o andamento, mas o número não está no cadastro</p>
            <Textarea rows={2} value={cfg.semCadastro} onChange={e => mudar({ semCadastro: e.target.value })} />
            <div className="flex items-center gap-2 pt-2 text-sm">
              Mandar as boas-vindas de novo para o mesmo contato só depois de
              <Input type="number" min={10} className="h-8 w-20" value={cfg.pausaMinutos} onChange={e => mudar({ pausaMinutos: Math.max(10, Number(e.target.value) || 0) })} />
              minutos
            </div>
            <div className="flex items-center gap-2 text-sm">
              Ficar quieto numa conversa depois que eu escrever nela por
              <Input type="number" min={0} className="h-8 w-20" value={cfg.quietoMinutos ?? 30} onChange={e => mudar({ quietoMinutos: Math.max(0, Number(e.target.value) || 0) })} />
              minutos
            </div>
            <p className="text-[11px] text-muted-foreground">Assim o robô não atropela quando você está atendendo. Para testar, pode pôr 0 (e depois volte para uns 30).</p>
          </section>
        </div>

        {/* simulador */}
        <div className="rounded-lg border overflow-hidden lg:sticky lg:top-4">
          <div className="bg-[#075e54] text-white px-3 py-2 flex items-center justify-between">
            <span className="text-sm font-semibold">Teste aqui (simulação)</span>
            <button className="text-white/80 hover:text-white" title="Começar de novo" onClick={() => setConversa([])}><RotateCcw className="h-4 w-4" /></button>
          </div>
          <label className="flex items-center gap-2 px-3 py-2 text-xs border-b bg-card">
            <Switch checked={cadastrado} onCheckedChange={v => { setCadastrado(v); setConversa([]); }} />
            {cadastrado ? "Cliente cadastrado (JOÃO DA SILVA)" : "Número que não está no cadastro"}
          </label>
          <div className="h-[420px] overflow-y-auto p-3 space-y-2 bg-[#0b141a]">
            {!conversa.length && <p className="text-xs text-white/50 text-center pt-8">Escreva como se fosse o cliente (ex.: "oi", "quanto custa o CR?", "2", "como está meu processo?")</p>}
            {conversa.map((b, i) => (
              <div key={i} className={`flex ${b.de === "cliente" ? "justify-start" : "justify-end"}`}>
                <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-[13px] whitespace-pre-wrap break-words ${b.de === "cliente" ? "bg-[#202c33] text-white" : "bg-[#005c4b] text-white"}`}>
                  {b.texto && <TextoWhats t={b.texto} />}
                  {b.enquete && (
                    <div className={`${b.texto ? "mt-2 pt-2 border-t border-white/15" : ""} space-y-1`}>
                      <p className="font-semibold">📊 {b.enquete.titulo}</p>
                      {b.enquete.opcoes.map((o, k) => (
                        <button key={k} onClick={() => enviarTeste(String(k + 1), `[escolheu: ${o}]`)}
                          className="w-full text-left flex items-center gap-2 rounded px-2 py-1 bg-black/20 hover:bg-black/35">
                          <span className="h-3.5 w-3.5 rounded-full border border-white/60 flex-shrink-0" />{o}
                        </button>
                      ))}
                      <p className="text-[10px] text-white/50">No celular o cliente toca numa opção (aqui você pode clicar para testar)</p>
                    </div>
                  )}
                  {b.aviso && <p className="text-[10px] text-amber-300 mt-1">{b.aviso}</p>}
                </div>
              </div>
            ))}
            <div ref={fimRef} />
          </div>
          <div className="flex gap-2 p-2 bg-[#202c33]">
            <Input className="h-9 bg-[#2a3942] border-0 text-white placeholder:text-white/40" placeholder="Mensagem do cliente…" value={msg}
              onChange={e => setMsg(e.target.value)} onKeyDown={e => { if (e.key === "Enter") enviarTeste(); }} />
            <Button size="sm" className="h-9 bg-[#00a884] hover:bg-[#06cf9c]" onClick={() => enviarTeste()}><Send className="h-4 w-4" /></Button>
          </div>
        </div>
      </div>
    </div>
  );
}
