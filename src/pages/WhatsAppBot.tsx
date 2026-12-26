// Tela "WhatsApp" (2026-12-18, o usuário pediu): as mensagens do atendimento automático e um simulador para ver como
// o robô responde. Quem responde de verdade é a Passarinho no WhatsApp Web (whatsapp.js da extensão), no computador
// com a chave "Pedidos" ligada.
// Refeita no mesmo dia (o usuário: "tá muito estranho isso aqui"): selo de conectado, abas, menu em lista limpa (cada
// opção abre uma janelinha para editar; palavras-chave em "avançado") e simulador em forma de celular.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { MessageCircle, Plus, Trash2, ChevronUp, ChevronDown, Send, RotateCcw, Save, Pencil, Bot, Link2, UserRound, MessageSquareText } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CHAVE_CONFIG, CONFIG_PADRAO, NOMES_DIAS, textoHorario, type Assunto, type ConfigWhats, type Dia, type TipoAssunto, responder } from "@/lib/whatsBot";
import { SeloWhats, useWhatsStatus } from "@/components/WhatsStatus";
import EditorFluxo from "@/components/EditorFluxo";
import EditorConversa from "@/components/EditorConversa";
import BotaoAjeitarTexto from "@/components/BotaoAjeitarTexto";
import { fluxoDoMenu } from "@/lib/whatsBot";

const novoId = () => Math.random().toString(36).slice(2, 9);
const TIPOS: { id: TipoAssunto; nome: string; dica: string; icone: typeof Bot }[] = [
  { id: "texto", nome: "Resposta pronta", dica: "Manda o texto que você escrever.", icone: MessageSquareText },
  { id: "andamento", nome: "Andamento do processo", dica: "Manda o link de acompanhamento do cliente (achado pelo telefone).", icone: Link2 },
  { id: "atendente", nome: "Chamar atendente", dica: "Responde, passa a conversa para você e avisa no sino.", icone: UserRound },
];
// Modelos prontos (2026-12-26, o usuário: deixar o atendimento mais profissional): textos de empresa que entram no fluxo
// com um toque, como uma nova opção do menu. Não apagam nada do que já existe.
const MODELOS: { nome: string; tipo?: TipoAssunto; palavras: string; texto: string }[] = [
  { nome: "Como funciona", palavras: "como funciona, funciona, servico, serviço", texto: "A gente cuida de todo o seu processo de CAC na Polícia Federal, do começo ao fim: registro (CR), guia de tráfego, CRAF e renovações. Você manda os documentos, a gente faz o resto e te avisa a cada etapa. 💪" },
  { nome: "Documentos do CR", palavras: "documentos, documento, docs, cr", texto: "Para dar entrada no seu CR você vai precisar de:\n• RG e CPF\n• Comprovante de residência\n• Comprovante de ocupação/renda\n• Antecedentes (federal, estadual, eleitoral e militar)\n• Laudo psicológico\n• Capacitação técnica\n\nPode mandar tudo por aqui que a gente confere para você. 📋" },
  { nome: "Valores", palavras: "valor, valores, preco, preço, quanto", texto: "Os valores dependem do serviço (CR, guia de tráfego, CRAF, renovação). Me diz o que você precisa que eu te passo o valor certinho. 😉" },
  { nome: "Acompanhar processo", tipo: "andamento", palavras: "acompanhar, andamento, processo, status", texto: "Posso te mandar o link do acompanhamento do seu processo. 📲" },
  { nome: "Falar com atendente", tipo: "atendente", palavras: "atendente, falar, humano, pessoa, ajuda", texto: "Só um instante, já vou te passar para um atendente. 🤝" },
];

interface Bolha { de: "cliente" | "robo"; texto: string; aviso?: string; enquete?: { titulo: string; opcoes: string[] }; bloco?: string | null }

// *negrito* do WhatsApp na pré-visualização
function TextoWhats({ t }: { t: string }) {
  const partes = t.split(/(\*[^*\n]+\*)/g);
  return <>{partes.map((p, i) => /^\*[^*]+\*$/.test(p) ? <b key={i}>{p.slice(1, -1)}</b> : <span key={i}>{p}</span>)}</>;
}
const primeiraLinha = (t: string) => (t || "").split("\n").map(l => l.replace(/\*/g, "").trim()).find(Boolean) || "(sem resposta)";

type Aba = "menu" | "outras" | "ajustes";
// o {menu} no fim da mensagem fica escondido na tela (o menu vai sozinho depois dela); em outro lugar, aparece como está
const MENU_FIM = /\n\n\{menu\}$/;
const semMenu = (t: string) => (MENU_FIM.test(t) && t.split("{menu}").length === 2 ? t.replace(MENU_FIM, "") : t);
const comMenu = (antes: string, novo: string) => (MENU_FIM.test(antes) && antes.split("{menu}").length === 2 ? novo + "\n\n{menu}" : novo);

// (fora do componente: definidos dentro, os campos perdiam o foco a cada letra)
const Cartao = ({ titulo, dica, children }: { titulo: string; dica?: string; children: React.ReactNode }) => (
  <section className="rounded-lg border p-4 space-y-3">
    <div><p className="font-semibold text-sm">{titulo}</p>{dica && <p className="text-xs text-muted-foreground">{dica}</p>}</div>
    {children}
  </section>
);
const Num = ({ v, set, min = 0, w = "w-20" }: { v: number; set: (n: number) => void; min?: number; w?: string }) => (
  <Input type="number" min={min} className={`h-8 ${w} inline-block`} value={v} onChange={e => set(Math.max(min, Number(e.target.value) || 0))} />
);

export default function WhatsAppBot() {
  const status = useWhatsStatus();
  const [cfg, setCfg] = useState<ConfigWhats | null>(null);
  const [salvo, setSalvo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [aba, setAba] = useState<Aba>("menu");
  const [modelosAberto, setModelosAberto] = useState(false);
  const [editando, setEditando] = useState<{ i: number; a: Assunto } | null>(null);
  const [avancado, setAvancado] = useState(false);
  // simulador
  const [cadastrado, setCadastrado] = useState(true);
  const [msg, setMsg] = useState("");
  const [conversa, setConversa] = useState<Bolha[]>([]);
  const [blocoSim, setBlocoSim] = useState<string | null>(null);
  const [celularAberto, setCelularAberto] = useState(false);
  // montar em blocos ou como conversa no celular (fica guardado neste computador)
  const [modoFluxo, setModoFluxo] = useState<"blocos" | "conversa">(() => (localStorage.getItem("whats_modo_fluxo") === "conversa" ? "conversa" : "blocos"));
  const trocarModo = (m: "blocos" | "conversa") => { setModoFluxo(m); localStorage.setItem("whats_modo_fluxo", m); };
  const fimRef = useRef<HTMLDivElement>(null);

  // versão salva no banco (updated_at): a tela se atualiza sozinha se mudar em outro lugar (2026-12-18, o usuário viu a
  // tela com a configuração antiga; salvar por cima apagaria a nova)
  const versaoRef = useRef<string | null>(null);
  const mudouRef = useRef(false);
  const carregar = async (primeira: boolean) => {
    const { data } = await supabase.from("app_config" as any).select("valor,updated_at").eq("chave", CHAVE_CONFIG).maybeSingle();
    const v = (data as any)?.valor, em = (data as any)?.updated_at ?? null;
    if (!primeira && (em === versaoRef.current || mudouRef.current)) return;
    versaoRef.current = em;
    const c: ConfigWhats = v ? { ...CONFIG_PADRAO, ...v, assuntos: v.assuntos?.length ? v.assuntos : CONFIG_PADRAO.assuntos } : CONFIG_PADRAO;
    setSalvo(JSON.stringify(c));
    // o menu simples de antes vira o primeiro fluxo (fica pendente de "Salvar alterações")
    setCfg(c.fluxo?.blocos ? c : { ...c, fluxo: fluxoDoMenu(c) });
    if (!primeira) toast.info("A configuração do robô foi atualizada (mudança feita em outro lugar).");
  };
  useEffect(() => {
    carregar(true);
    const t = setInterval(() => { if (document.visibilityState === "visible") carregar(false); }, 15000);
    const foco = () => carregar(false);
    window.addEventListener("focus", foco);
    return () => { clearInterval(t); window.removeEventListener("focus", foco); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { fimRef.current?.scrollIntoView({ block: "end" }); }, [conversa]);

  const mudou = useMemo(() => !!cfg && JSON.stringify(cfg) !== salvo, [cfg, salvo]);
  mudouRef.current = mudou;
  const mudar = (m: Partial<ConfigWhats>) => setCfg(c => (c ? { ...c, ...m } : c));
  const mover = (i: number, passo: -1 | 1) => setCfg(c => {
    if (!c) return c;
    const j = i + passo;
    if (j < 0 || j >= c.assuntos.length) return c;
    const a = [...c.assuntos]; [a[i], a[j]] = [a[j], a[i]];
    return { ...c, assuntos: a };
  });

  const salvar = async (proximo?: ConfigWhats) => {
    const c0 = proximo ?? cfg;
    if (!c0) return false;
    // botão sem texto e sem ligação sai; ligado e sem texto = "manda em seguida" (não vira botão)
    const c: ConfigWhats = c0.fluxo?.blocos ? { ...c0, fluxo: { ...c0.fluxo, blocos: Object.fromEntries(Object.entries(c0.fluxo.blocos).map(([k2, bl]) => [k2, { ...bl, opcoes: (bl.opcoes || []).filter(o => (o.titulo || "").trim() || o.destino) }])) } } : c0;
    if (c !== c0) setCfg(c);
    setSalvando(true);
    // mudou no banco depois que esta tela carregou? avisa antes de salvar por cima
    const { data: atual } = await supabase.from("app_config" as any).select("updated_at").eq("chave", CHAVE_CONFIG).maybeSingle();
    const emAtual = (atual as any)?.updated_at ?? null;
    if (versaoRef.current && emAtual && emAtual !== versaoRef.current
      && !window.confirm("A configuração do robô foi mudada em outro lugar depois que você abriu esta tela.\n\nSalvar mesmo assim (o que está nesta tela substitui a outra)?\nCancelar = recarregar a versão mais nova.")) {
      setSalvando(false); mudouRef.current = false; await carregar(true); return false;
    }
    const agora = new Date().toISOString();
    const { data: gravado, error } = await supabase.from("app_config" as any).upsert({ chave: CHAVE_CONFIG, valor: c, updated_at: agora } as any).select("updated_at").maybeSingle();
    setSalvando(false);
    if (error) { toast.error("Não consegui salvar (só o administrador pode)."); return false; }
    versaoRef.current = (gravado as any)?.updated_at ?? agora; // o mesmo formato que o banco devolve
    setSalvo(JSON.stringify(c)); toast.success("Salvo.");
    return true;
  };
  const ligar = async (v: boolean) => {
    if (!cfg) return;
    const c = { ...cfg, ligado: v };
    setCfg(c);
    if (!(await salvar(c))) setCfg(cfg);
  };

  const abrirOpcao = (i: number) => { if (!cfg) return; setAvancado(false); setEditando({ i, a: { ...cfg.assuntos[i] } }); };
  const novaOpcao = () => { if (!cfg) return; setAvancado(false); setEditando({ i: -1, a: { id: novoId(), tipo: "texto", titulo: "", palavras: "", resposta: "" } }); };
  const guardarOpcao = () => {
    if (!cfg || !editando) return;
    if (!editando.a.titulo.trim()) { toast.error("Dê um nome para a opção."); return; }
    const a = { ...editando.a, titulo: editando.a.titulo.trim() };
    const assuntos = editando.i < 0 ? [...cfg.assuntos, a] : cfg.assuntos.map((x, k) => (k === editando.i ? a : x));
    mudar({ assuntos }); setEditando(null);
  };
  const apagarOpcao = (i: number) => {
    if (!cfg || !window.confirm(`Apagar a opção "${cfg.assuntos[i].titulo}"?`)) return;
    mudar({ assuntos: cfg.assuntos.filter((_, k) => k !== i) });
  };

  // adiciona um modelo pronto ao fluxo: um bloco novo + um botão no Início apontando para ele (sem apagar nada)
  const adicionarModelo = (m: typeof MODELOS[number]) => {
    if (!cfg) return;
    const base = cfg.fluxo?.blocos?.[cfg.fluxo.inicio] ? cfg.fluxo : fluxoDoMenu(cfg);
    const blocos = { ...base.blocos };
    if (Object.values(blocos).some(b => (b.nome || "").trim().toLowerCase() === m.nome.toLowerCase())) { toast.info(`"${m.nome}" já está no seu fluxo.`); return; }
    const bid = "b" + novoId();
    const n = Object.keys(blocos).length;
    blocos[bid] = { id: bid, nome: m.nome, tipo: (m.tipo && m.tipo !== "texto" ? m.tipo : "mensagem") as any, texto: m.texto, opcoes: [], x: 460, y: 20 + n * 180 };
    const ini = base.inicio;
    blocos[ini] = { ...blocos[ini], opcoes: [...blocos[ini].opcoes, { id: novoId(), titulo: m.nome, palavras: m.palavras, destino: bid }] };
    mudar({ fluxo: { inicio: ini, blocos } });
    toast.success(`"${m.nome}" adicionado ao menu.`);
  };

  const enviarTeste = (escrito?: string, mostrar?: string, blocoDoVoto?: string | null) => {
    const m = escrito ?? msg;
    if (!cfg || !m.trim()) return;
    const primeira = !conversa.length;
    const r = responder(cfg, m, { primeira, blocoAtual: blocoDoVoto ?? (primeira ? null : blocoSim), cliente: cadastrado ? { nome: "JOÃO DA SILVA", link: `${window.location.origin}/acompanhamento/jds` } : null });
    if (r?.menuTexto) setBlocoSim(r.menuTexto); // número digitado vale para o último menu escrito em números
    const seguidas: any[] = [];
    for (let d = r?.depois; d; d = d.depois) seguidas.push({ de: "robo", texto: d.texto, aviso: "", enquete: d.enquete || undefined, bloco: d.bloco });
    setConversa(cv => [...cv, { de: "cliente", texto: mostrar ?? m },
      ...(r ? [{ de: "robo", texto: r.texto, aviso: seguidas.length ? "" : (r.avisar && cfg.avisarSino !== false ? `🔔 Aviso no sino: ${r.motivo}` : ""), enquete: r.enquete, bloco: r.bloco },
        ...seguidas.map((x, i) => (i === seguidas.length - 1 ? { ...x, aviso: r.avisar && cfg.avisarSino !== false ? `🔔 Aviso no sino: ${r.motivo}` : "" } : x))]
        : [{ de: "robo", texto: "", aviso: "(o robô fica quieto: não é uma opção do menu, ou pelo horário de atendimento)" }])]);
    if (escrito === undefined) setMsg("");
  };

  if (!cfg) return <div className="p-4 text-sm text-muted-foreground">Carregando…</div>;

  const AbaBotao = ({ id, nome }: { id: Aba; nome: string }) => (
    <button onClick={() => setAba(id)} className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${aba === id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{nome}</button>
  );

  return (
    <div className="p-4 space-y-4 w-full">
      {/* topo */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px] space-y-1.5">
          <h1 className="text-xl font-bold flex items-center gap-2"><MessageCircle className="h-5 w-5 text-green-500" />Robô do WhatsApp</h1>
          <SeloWhats st={status} />
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold rounded-lg border px-3 py-2 cursor-pointer">
          <Switch checked={cfg.ligado} onCheckedChange={ligar} />
          {cfg.ligado ? <span className="text-green-500">Robô ligado</span> : <span className="text-muted-foreground">Robô desligado</span>}
        </label>
        <Button onClick={() => salvar()} disabled={!mudou || salvando} className="gap-1.5"><Save className="h-4 w-4" />{salvando ? "Salvando…" : mudou ? "Salvar alterações" : "Tudo salvo"}</Button>
      </div>

      <div className={aba === "menu" ? "" : "grid gap-5 lg:grid-cols-[1fr_340px] items-start"}>
        <div className="rounded-xl border bg-card/40">
          <div className="flex border-b px-2">
            <AbaBotao id="menu" nome="Fluxo" />
            <AbaBotao id="outras" nome="Outras mensagens" />
            <AbaBotao id="ajustes" nome="Ajustes" />
          </div>

          {aba === "menu" && (
            <div className="p-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span>O bloco <b>Início</b> vai para cada cliente <b>uma vez a cada</b></span>
                <Num v={Math.round((cfg.pausaMinutos || 60) / 60 * 10) / 10} min={1} set={n => mudar({ pausaMinutos: Math.max(60, Math.round(n * 60)) })} />
                <span>hora(s).</span>
                <div className="ml-auto flex rounded-md border p-0.5 text-xs">
                  {([["blocos", "🧩 Blocos"], ["conversa", "💬 Conversa"]] as const).map(([m, t]) => (
                    <button key={m} onClick={() => trocarModo(m)} className={`rounded px-2.5 py-1 font-semibold ${modoFluxo === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{t}</button>
                  ))}
                </div>
                <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setModelosAberto(true)}><Plus className="h-3.5 w-3.5" />Modelos prontos</Button>
                <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => { setConversa([]); setBlocoSim(null); setCelularAberto(true); }}>📱 Testar no celular</Button>
              </div>
              <p className="text-[11px] text-muted-foreground -mt-2">Fora isso, o robô só responde quando o cliente escolhe uma opção (toque na enquete, número ou palavra) ou escreve "menu". "Ok", "obrigado" e conversa normal ficam para você.</p>
              {cfg.fluxo && (modoFluxo === "conversa"
                ? <EditorConversa fluxo={cfg.fluxo} onChange={fl => mudar({ fluxo: fl })} />
                : <EditorFluxo fluxo={cfg.fluxo} onChange={fl => mudar({ fluxo: fl })} />)}
              <Dialog open={modelosAberto} onOpenChange={setModelosAberto}>
                <DialogContent className="max-w-md">
                  <DialogHeader><DialogTitle>Modelos prontos</DialogTitle></DialogHeader>
                  <p className="text-xs text-muted-foreground">Toque para adicionar ao seu menu. Nada é apagado — entra como uma nova opção, que você pode editar depois.</p>
                  <div className="space-y-2 max-h-[55vh] overflow-y-auto">
                    {MODELOS.map(m => (
                      <button key={m.nome} type="button" onClick={() => adicionarModelo(m)} className="w-full text-left rounded-lg border p-3 hover:border-primary/40 transition-colors">
                        <p className="text-sm font-semibold">{m.nome}</p>
                        <p className="text-xs text-muted-foreground whitespace-pre-line line-clamp-2">{m.texto}</p>
                      </button>
                    ))}
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          )}

          {aba === "outras" && (
            <div className="p-4 space-y-5">
              <div className="space-y-1.5">
                <p className="text-sm font-semibold">Quando a mensagem não é uma opção do menu</p>
                <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="radio" checked={(cfg.naoEntendiModo || "quieto") === "quieto"} onChange={() => mudar({ naoEntendiModo: "quieto" })} />O robô fica quieto e deixa para mim (recomendado)</label>
                <label className="flex items-center gap-2 text-sm cursor-pointer"><input type="radio" checked={cfg.naoEntendiModo === "mensagem"} onChange={() => mudar({ naoEntendiModo: "mensagem" })} />Responder com a mensagem abaixo e o menu de novo</label>
                {cfg.naoEntendiModo === "mensagem" && <Textarea rows={3} className="text-sm" value={semMenu(cfg.naoEntendi)}
                  onChange={e => mudar({ naoEntendi: comMenu(cfg.naoEntendi, e.target.value) })} />}
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold">Pediu o andamento, mas o número não está no cadastro</p>
                <Textarea rows={2} className="text-sm" value={cfg.semCadastro} onChange={e => mudar({ semCadastro: e.target.value })} />
                <BotaoAjeitarTexto texto={cfg.semCadastro || ""} mudar={t => mudar({ semCadastro: t })} />
              </div>
            </div>
          )}

          {aba === "ajustes" && (() => {
            const hs = cfg.horario?.length === 7 ? cfg.horario : CONFIG_PADRAO.horario;
            const mudarDia = (i: number, m: Partial<Dia>) => mudar({ horario: hs.map((h, k) => (k === i ? { ...h, ...m } : h)) });
            const sel = "h-8 rounded-md border bg-background px-2 text-sm";
            return (
              <div className="p-4 space-y-4 text-sm">
                <Cartao titulo="🕘 Horário de atendimento" dica="Horário de Manaus. Fora dele, o robô pode mandar uma mensagem de ausência.">
                  <label className="flex items-center gap-2 cursor-pointer"><Switch checked={!!cfg.horarioAtivo} onCheckedChange={v => mudar({ horarioAtivo: v })} />Usar horário de atendimento</label>
                  {cfg.horarioAtivo && <>
                    <div className="rounded-md border divide-y">
                      {[1, 2, 3, 4, 5, 6, 0].map(i => (
                        <div key={i} className="flex items-center gap-3 px-3 py-1.5">
                          <Switch checked={hs[i].aberto} onCheckedChange={v => mudarDia(i, { aberto: v })} />
                          <span className={`w-20 ${hs[i].aberto ? "" : "text-muted-foreground"}`}>{NOMES_DIAS[i]}</span>
                          {hs[i].aberto ? <>
                            <Input type="time" className="h-8 w-28" value={hs[i].abre} onChange={e => mudarDia(i, { abre: e.target.value })} />
                            <span className="text-muted-foreground">até</span>
                            <Input type="time" className="h-8 w-28" value={hs[i].fecha} onChange={e => mudarDia(i, { fecha: e.target.value })} />
                          </> : <span className="text-xs text-muted-foreground">fechado</span>}
                        </div>
                      ))}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="space-y-1"><span className="text-xs text-muted-foreground">Dentro do horário</span>
                        <select className={sel + " w-full"} value={cfg.dentroModo || "robo"} onChange={e => mudar({ dentroModo: e.target.value as ConfigWhats["dentroModo"] })}>
                          <option value="robo">O robô responde</option>
                          <option value="silencio">O robô fica quieto (eu atendo)</option>
                        </select></label>
                      <label className="space-y-1"><span className="text-xs text-muted-foreground">Fora do horário</span>
                        <select className={sel + " w-full"} value={cfg.foraModo || "ausencia"} onChange={e => mudar({ foraModo: e.target.value as ConfigWhats["foraModo"] })}>
                          <option value="ausencia">Mensagem de ausência + menu</option>
                          <option value="robo">O robô responde normal</option>
                          <option value="silencio">Não responde nada</option>
                        </select></label>
                    </div>
                    {(cfg.foraModo || "ausencia") === "ausencia" && (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">Mensagem de ausência — <b>{"{horario}"}</b> põe os seus horários; o menu vai logo depois</p>
                        <Textarea rows={3} value={semMenu(cfg.ausencia ?? CONFIG_PADRAO.ausencia)} onChange={e => mudar({ ausencia: comMenu(cfg.ausencia ?? CONFIG_PADRAO.ausencia, e.target.value) })} />
                        <p className="text-[11px] text-muted-foreground">Vai assim: {textoHorario({ ...cfg, horario: hs }) || "(nenhum dia aberto)"}</p>
                      </div>
                    )}
                  </>}
                </Cartao>

                <Cartao titulo="⏱️ Jeito de responder">
                  <div className="flex flex-wrap items-center gap-2">Esperar entre <Num v={cfg.atrasoMin ?? 2} set={n => mudar({ atrasoMin: n })} /> e <Num v={cfg.atrasoMax ?? 5} set={n => mudar({ atrasoMax: n })} /> segundos antes de responder</div>
                  <p className="text-xs text-muted-foreground -mt-2">Um tempo sorteado, para parecer gente e não chamar atenção do WhatsApp.</p>
                  <label className="flex items-center gap-2 cursor-pointer"><Switch checked={cfg.digitando !== false} onCheckedChange={v => mudar({ digitando: v })} />Mostrar "digitando…" antes da resposta</label>
                  <label className="flex items-center gap-2 cursor-pointer"><Switch checked={cfg.enquete !== false} onCheckedChange={v => mudar({ enquete: v })} />Menu como enquete (o cliente só toca na opção)</label>
                  {cfg.enquete !== false && <div className="pl-12 flex items-center gap-2"><span className="text-xs text-muted-foreground">Título da enquete</span>
                    <Input className="h-8 max-w-xs" value={cfg.enqueteTitulo ?? "Toque na opção 👇"} onChange={e => mudar({ enqueteTitulo: e.target.value })} /></div>}
                </Cartao>

                <Cartao titulo="🔁 Repetição e limites">
                  <div className="flex flex-wrap items-center gap-2">Quando eu escrever numa conversa, o robô fica quieto nela por
                    <Num v={cfg.quietoMinutos ?? 30} set={n => mudar({ quietoMinutos: n })} /> minutos</div>
                  <p className="text-xs text-muted-foreground -mt-2">0 = responde sempre (só para testar).</p>
                  <div className="flex flex-wrap items-center gap-2">O robô responde no máximo
                    <Num v={cfg.limiteRespostas ?? 8} set={n => mudar({ limiteRespostas: n })} /> vezes por conversa; depois passa para mim</div>
                  <p className="text-xs text-muted-foreground -mt-2">Conta dentro do período da saudação (aba Fluxo). 0 = sem limite. Evita o robô ficar num vai-e-vem sem fim.</p>
                  <div className="flex flex-wrap items-center gap-2">Responder também as mensagens que ficaram sem resposta nas últimas
                    <Num v={cfg.retroHoras ?? 2} set={n => mudar({ retroHoras: n })} /> horas</div>
                  <p className="text-xs text-muted-foreground -mt-2">Ex.: o WhatsApp Web estava fechado, ou a conversa estava com você. 0 = só responde mensagens novas.</p>
                  <div className="flex flex-wrap items-center gap-2">Conversa que eu assumi volta sozinha para o robô depois de
                    <Num v={cfg.devolverHoras ?? 2} set={n => mudar({ devolverHoras: n })} /> horas sem eu escrever nela</div>
                  <p className="text-xs text-muted-foreground -mt-2">0 = só volta quando eu clicar em "Devolver ao robô" na tela Atendimento.</p>
                </Cartao>

                <Cartao titulo="👥 Quem o robô atende">
                  <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={(cfg.quem || "todos") === "todos"} onChange={() => mudar({ quem: "todos" })} />Todo mundo que me escrever (menos grupos)</label>
                  <label className="flex items-center gap-2 cursor-pointer"><input type="radio" checked={cfg.quem === "naoSalvos"} onChange={() => mudar({ quem: "naoSalvos" })} />Só números que não estão salvos na minha agenda do WhatsApp</label>
                  <div className="space-y-1 pt-1">
                    <p className="text-xs text-muted-foreground">Números que o robô nunca responde (família, fornecedores…), um por linha</p>
                    <Textarea rows={3} className="text-sm" placeholder="(92) 99999-9999" value={cfg.ignorar || ""} onChange={e => mudar({ ignorar: e.target.value })} />
                  </div>
                </Cartao>

                <Cartao titulo="🔔 Avisos">
                  <label className="flex items-center gap-2 cursor-pointer"><Switch checked={cfg.avisarSino !== false} onCheckedChange={v => mudar({ avisarSino: v })} />Avisar no sino quando o cliente pedir atendente ou o robô não entender</label>
                </Cartao>
              </div>
            );
          })()}
        </div>

        {/* simulador em forma de celular (na aba Fluxo ele abre numa janela) */}
        {(aba !== "menu" || celularAberto) && (() => { const celular = (
        <div className="lg:sticky lg:top-4">
          <div className="mx-auto w-[320px] rounded-[2.2rem] border-[10px] border-zinc-800 bg-zinc-800 shadow-2xl overflow-hidden">
            <div className="bg-[#075e54] text-white px-3 pt-3 pb-2 flex items-center gap-2">
              <span className="h-8 w-8 rounded-full bg-white/20 grid place-items-center"><Bot className="h-4 w-4" /></span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold leading-tight">Passarinho Assessoria</p>
                <p className="text-[10px] text-white/70">simulação — nada é enviado</p>
              </div>
              <button className="text-white/80 hover:text-white" title="Começar de novo" onClick={() => { setConversa([]); setBlocoSim(null); }}><RotateCcw className="h-4 w-4" /></button>
            </div>
            <div className="h-[430px] overflow-y-auto p-2.5 space-y-2 bg-[#0b141a]">
              {!conversa.length && <p className="text-xs text-white/50 text-center pt-10 px-4">Escreva como se fosse o cliente.<br />Ex.: "oi", "quanto custa o CR?", "como está meu processo?"</p>}
              {conversa.map((b, i) => (
                <div key={i} className={`flex ${b.de === "cliente" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[88%] rounded-lg px-2.5 py-1.5 text-[12.5px] whitespace-pre-wrap break-words text-white ${b.de === "cliente" ? "bg-[#005c4b]" : "bg-[#202c33]"}`}>
                    {b.texto && <TextoWhats t={b.texto} />}
                    {b.enquete && (
                      <div className={`${b.texto ? "mt-2 pt-2 border-t border-white/15" : ""} space-y-1`}>
                        <p className="font-semibold">📊 {b.enquete.titulo}</p>
                        {b.enquete.opcoes.map((o, k) => (
                          <button key={k} onClick={() => enviarTeste(String(k + 1), `✔ ${o}`, b.bloco)}
                            className="w-full text-left flex items-center gap-2 rounded px-2 py-1 bg-black/25 hover:bg-black/40">
                            <span className="h-3.5 w-3.5 rounded-full border border-white/60 flex-shrink-0" />{o}
                          </button>
                        ))}
                      </div>
                    )}
                    {b.aviso && <p className="text-[10px] text-amber-300 mt-1">{b.aviso}</p>}
                  </div>
                </div>
              ))}
              <div ref={fimRef} />
            </div>
            <div className="flex gap-1.5 p-2 bg-[#202c33]">
              <Input className="h-9 bg-[#2a3942] border-0 text-white placeholder:text-white/40 text-sm" placeholder="Mensagem do cliente…" value={msg}
                onChange={e => setMsg(e.target.value)} onKeyDown={e => { if (e.key === "Enter") enviarTeste(); }} />
              <Button size="sm" className="h-9 bg-[#00a884] hover:bg-[#06cf9c]" onClick={() => enviarTeste()}><Send className="h-4 w-4" /></Button>
            </div>
          </div>
          <label className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <Switch checked={cadastrado} onCheckedChange={v => { setCadastrado(v); setConversa([]); }} />
            {cadastrado ? "Testando como cliente cadastrado" : "Testando como número sem cadastro"}
          </label>
        </div>);
        return aba === "menu"
          ? <Dialog open onOpenChange={o => { if (!o) setCelularAberto(false); }}><DialogContent className="max-w-[380px] p-4" aria-describedby={undefined}><DialogTitle className="sr-only">Testar no celular</DialogTitle>{celular}</DialogContent></Dialog>
          : celular; })()}
      </div>

      {/* editar uma opção */}
      <Dialog open={!!editando} onOpenChange={o => { if (!o) setEditando(null); }}>
        <DialogContent className="max-w-lg" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>{editando?.i === -1 ? "Nova opção do menu" : `Opção ${(editando?.i ?? 0) + 1}`}</DialogTitle></DialogHeader>
          {editando && (
            <div className="space-y-4">
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Nome da opção (é o que aparece no menu)</p>
                <Input value={editando.a.titulo} autoFocus placeholder="Ex.: Valores" onChange={e => setEditando(x => x && { ...x, a: { ...x.a, titulo: e.target.value } })} />
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">O que acontece quando o cliente escolhe</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {TIPOS.map(t => (
                    <button key={t.id} onClick={() => setEditando(x => x && { ...x, a: { ...x.a, tipo: t.id } })}
                      className={`rounded-lg border p-2 text-left ${editando.a.tipo === t.id ? "border-primary bg-primary/10" : "border-border hover:bg-accent/40"}`}>
                      <p className="text-xs font-semibold flex items-center gap-1"><t.icone className="h-3.5 w-3.5" />{t.nome}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{t.dica}</p>
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  Resposta do robô{editando.a.tipo === "andamento" ? " — use {link} para o link e {nome} para o primeiro nome" : ""}
                </p>
                <Textarea rows={8} className="text-sm" value={editando.a.resposta} onChange={e => setEditando(x => x && { ...x, a: { ...x.a, resposta: e.target.value } })} />
              </div>
              <div>
                <button className="text-xs text-primary underline" onClick={() => setAvancado(v => !v)}>{avancado ? "Esconder avançado" : "Avançado: palavras que o cliente pode escrever"}</button>
                {avancado && (
                  <div className="mt-1.5 space-y-1">
                    <Input className="text-sm" value={editando.a.palavras} placeholder="Ex.: valor, preço, quanto custa"
                      onChange={e => setEditando(x => x && { ...x, a: { ...x.a, palavras: e.target.value } })} />
                    <p className="text-[11px] text-muted-foreground">Separadas por vírgula. Se o cliente escrever uma delas em vez de tocar na opção, o robô entende.</p>
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditando(null)}>Cancelar</Button>
            <Button onClick={guardarOpcao}>Pronto</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
