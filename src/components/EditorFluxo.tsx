// Editor de fluxo do robô do WhatsApp (2026-12-18, o usuário escolheu "Fluxo com blocos", como Botconversa/ManyChat).
// Cada bloco é uma mensagem; cada opção (vira a enquete) tem uma bolinha à direita: arraste a bolinha até outro bloco
// para ligar (ou escolha na lista do painel). Arraste o bloco pelo título para mudar de lugar.
import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, Play, UserRound, Link2, MessageSquareText, LayoutGrid, X, Copy, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Fluxo, BlocoFluxo, OpcaoFluxo } from "@/lib/whatsMotor";
import BotaoAjeitarTexto from "@/components/BotaoAjeitarTexto";

// medidas fixas (as setas são calculadas por elas)
const LARG = 290, CAB = 34, PREV = 58, OP = 28;
const portaY = (b: BlocoFluxo, i: number) => b.y + CAB + PREV + 6 + i * OP + OP / 2;
const nid = () => Math.random().toString(36).slice(2, 9);
const TIPOS = [
  { id: "mensagem" as const, nome: "Mensagem", icone: MessageSquareText, cor: "border-sky-500/60", topo: "bg-sky-500/20",
    curto: "Só mensagem", dica: "O robô manda a mensagem e continua atendendo.", titulo: "Mandar uma mensagem", quando: "Para explicar algo: informações, preço, chave PIX, endereço. O robô manda o texto e continua atendendo." },
  { id: "andamento" as const, nome: "Link do processo", icone: Link2, cor: "border-violet-500/60", topo: "bg-violet-500/20",
    curto: "Link do processo", dica: "O robô manda a mensagem com o link do processo do cliente.", titulo: "Mandar o link do processo", quando: "Para quem pergunta do andamento. O robô acha o cliente pelo telefone e manda o link de acompanhamento dele. Se não achar, manda a mensagem de \"sem cadastro\"." },
  { id: "atendente" as const, nome: "Passar para mim", icone: UserRound, cor: "border-amber-500/60", topo: "bg-amber-500/20",
    curto: "Passar para mim", dica: "O robô manda a mensagem, para de responder e te avisa no sino.", titulo: "Passar a conversa para mim", quando: "Quando precisa de você (fechar inscrição, pagamento, dúvida). O robô manda o texto, para de responder esse cliente e te avisa no sino." },
];

export default function EditorFluxo({ fluxo, onChange }: { fluxo: Fluxo; onChange: (f: Fluxo) => void }) {
  const [sel, setSel] = useState<string>(fluxo.inicio);
  const [arrasto, setArrasto] = useState<{ tipo: "bloco"; id: string; dx: number; dy: number } | { tipo: "seta"; bloco: string; op: string; x: number; y: number } | { tipo: "fundo"; cx: number; cy: number; sl: number; st: number } | null>(null);
  const fundoRef = useRef<HTMLDivElement>(null);
  // largura do painel da direita: puxe a barrinha entre a tela e o painel (fica guardada neste computador)
  const [largPainel, setLargPainel] = useState<number>(() => Number(localStorage.getItem("fluxo_largura_painel")) || 360);
  const puxarPainel = (e: React.MouseEvent) => {
    e.preventDefault();
    const x0 = e.clientX, l0 = largPainel;
    let ultima = l0;
    const mover = (ev: MouseEvent) => { ultima = Math.min(Math.max(300, l0 + (x0 - ev.clientX)), Math.round(window.innerWidth * 0.7)); setLargPainel(ultima); };
    const soltar = () => { window.removeEventListener("mousemove", mover); window.removeEventListener("mouseup", soltar); document.body.style.cursor = ""; localStorage.setItem("fluxo_largura_painel", String(ultima)); };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", mover); window.addEventListener("mouseup", soltar);
  };
  const [focoOp, setFocoOp] = useState<string | null>(null); // botão recém-criado: o campo do texto já abre para escrever
  const novoBotao = (id: string) => { const oid = nid(); mudarBloco(id, { opcoes: [...blocos[id].opcoes, { id: oid, titulo: "", palavras: "", destino: null }] }); setSel(id); setFocoOp(oid); };
  // menu do botão direito em cima de um bloco (2026-12-19: duplicar e só trocar os textos)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menu]);
  const tela = useRef<HTMLDivElement>(null);
  const blocos = fluxo.blocos;
  const b = blocos[sel] || blocos[fluxo.inicio];

  const mudarBloco = (id: string, m: Partial<BlocoFluxo>) => onChange({ ...fluxo, blocos: { ...blocos, [id]: { ...blocos[id], ...m } } });
  const mudarOpcao = (id: string, oid: string, m: Partial<OpcaoFluxo>) => {
    const antes = blocos[id].opcoes.find(o => o.id === oid);
    let bs = { ...blocos, [id]: { ...blocos[id], opcoes: blocos[id].opcoes.map(o => (o.id === oid ? { ...o, ...m } : o)) } };
    const dest = antes?.destino && bs[antes.destino];
    if (m.titulo !== undefined && dest && (dest.nome === "Novo bloco" || dest.nome === (antes!.titulo || "").trim()))
      bs = { ...bs, [dest.id]: { ...dest, nome: m.titulo.trim() || "Novo bloco" } };
    // ligou o botão numa mensagem ainda sem nome: ela ganha o texto do botão
    const novoDest = m.destino && bs[m.destino];
    const tit = (m.titulo ?? antes?.titulo ?? "").trim();
    if (novoDest && novoDest.nome === "Novo bloco" && tit) bs = { ...bs, [novoDest.id]: { ...novoDest, nome: tit } };
    onChange({ ...fluxo, blocos: bs });
  };
  const ponto = (e: React.MouseEvent) => {
    const r = tela.current!.getBoundingClientRect();
    return { x: e.clientX - r.left + tela.current!.scrollLeft, y: e.clientY - r.top + tela.current!.scrollTop };
  };
  const novoBloco = (x: number, y: number, ligarDe?: { bloco: string; op: string }) => {
    const id = "b" + nid();
    const doBotao = ligarDe && (blocos[ligarDe.bloco]?.opcoes.find(o => o.id === ligarDe.op)?.titulo || "").trim();
    const novo: BlocoFluxo = { id, nome: doBotao || "Novo bloco", tipo: "mensagem", texto: "", opcoes: [], x, y };
    let bs = { ...blocos, [id]: novo };
    if (ligarDe) bs = { ...bs, [ligarDe.bloco]: { ...bs[ligarDe.bloco], opcoes: bs[ligarDe.bloco].opcoes.map(o => (o.id === ligarDe.op ? { ...o, destino: id } : o)) } };
    onChange({ ...fluxo, blocos: bs }); setSel(id);
  };
  // cópia do bloco ao lado: mesmo texto, mesmas opções e setas (opções com ids novos)
  const duplicarBloco = (id: string) => {
    const o = blocos[id]; if (!o) return;
    const nid2 = "b" + nid();
    const copia: BlocoFluxo = { ...o, id: nid2, nome: o.nome + " (cópia)", x: o.x + 40, y: o.y + 40, opcoes: o.opcoes.map(op => ({ ...op, id: nid() })) };
    onChange({ ...fluxo, blocos: { ...blocos, [nid2]: copia } }); setSel(nid2);
  };
  const apagarBloco = (id: string) => {
    if (id === fluxo.inicio || !window.confirm(`Apagar o bloco "${blocos[id].nome}"? As setas que chegam nele ficam soltas.`)) return;
    const bs: Record<string, BlocoFluxo> = {};
    for (const [k, v] of Object.entries(blocos)) if (k !== id) bs[k] = { ...v, opcoes: v.opcoes.map(o => (o.destino === id ? { ...o, destino: null } : o)) };
    onChange({ ...fluxo, blocos: bs }); setSel(fluxo.inicio);
  };
  // organiza em colunas: início, depois quem ele chama, e assim por diante
  const organizar = () => {
    const nivel: Record<string, number> = { [fluxo.inicio]: 0 }, fila = [fluxo.inicio];
    while (fila.length) { const id = fila.shift()!; for (const o of blocos[id]?.opcoes || []) if (o.destino && blocos[o.destino] && nivel[o.destino] === undefined) { nivel[o.destino] = nivel[id] + 1; fila.push(o.destino); } }
    const porNivel: Record<number, string[]> = {};
    for (const id of Object.keys(blocos)) { const n = nivel[id] ?? (Math.max(0, ...Object.values(nivel)) + 1); (porNivel[n] ||= []).push(id); }
    const bs = { ...blocos };
    for (const [n, ids] of Object.entries(porNivel)) {
      let y = 20;
      for (const id of ids) { bs[id] = { ...bs[id], x: 20 + Number(n) * (LARG + 110), y }; y += CAB + PREV + 6 + (bs[id].opcoes.length + 1) * OP + 90; }
    }
    onChange({ ...fluxo, blocos: bs });
  };

  const aoMover = (e: React.MouseEvent) => {
    if (!arrasto) return;
    if (arrasto.tipo === "fundo") { // arrastar o fundo: move a visão
      tela.current!.scrollLeft = arrasto.sl - (e.clientX - arrasto.cx);
      tela.current!.scrollTop = arrasto.st - (e.clientY - arrasto.cy);
      return;
    }
    const p = ponto(e);
    if (arrasto.tipo === "bloco") mudarBloco(arrasto.id, { x: Math.max(0, Math.round(p.x - arrasto.dx)), y: Math.max(0, Math.round(p.y - arrasto.dy)) });
    else setArrasto({ ...arrasto, x: p.x, y: p.y });
  };
  const aoSoltar = (e: React.MouseEvent) => {
    if (arrasto?.tipo === "seta") {
      const p = ponto(e);
      const alvo = Object.values(blocos).find(x => p.x >= x.x && p.x <= x.x + LARG && p.y >= x.y && p.y <= x.y + CAB + PREV + (x.opcoes.length + 1) * OP + 60);
      if (alvo && alvo.id !== arrasto.bloco) mudarOpcao(arrasto.bloco, arrasto.op, { destino: alvo.id });
      else if (!alvo) novoBloco(Math.max(0, p.x - 20), Math.max(0, p.y - 20), { bloco: arrasto.bloco, op: arrasto.op });
    }
    setArrasto(null);
  };

  const largura = Math.max(1400, ...Object.values(blocos).map(x => x.x + LARG + 200));
  const altura = Math.max(700, ...Object.values(blocos).map(x => x.y + 400));
  const curva = (x1: number, y1: number, x2: number, y2: number) => {
    const d = Math.max(60, Math.abs(x2 - x1) / 2);
    return `M ${x1} ${y1} C ${x1 + d} ${y1}, ${x2 - d} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div className="grid gap-3 xl:flex xl:gap-0 xl:items-start">
      {/* tela com os blocos */}
      <div className="rounded-lg border overflow-hidden xl:flex-1 xl:min-w-0">
        <div className="flex items-center gap-2 px-3 py-2 border-b bg-card/60 text-xs">
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => novoBloco(40 + (tela.current?.scrollLeft || 0), 40 + (tela.current?.scrollTop || 0))}><Plus className="h-3.5 w-3.5" />Bloco</Button>
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={organizar}><LayoutGrid className="h-3.5 w-3.5" />Organizar</Button>
          <span className="text-muted-foreground ml-1">Cada caixa é uma mensagem do robô. Ligação <b>sem texto</b> no botão = o robô manda a outra mensagem <b>logo em seguida</b>. Os <b>botões</b> dentro dela são o que o cliente pode escolher; a <b>bolinha</b> do botão liga ele à próxima mensagem (arraste até uma caixa, ou solte no vazio para criar uma). Arraste o <b>fundo</b> para mover a tela. <b>Botão direito</b> num bloco: duplicar ou excluir.</span>
        </div>
        <div ref={tela} className={`relative h-[calc(100vh-300px)] min-h-[520px] overflow-auto select-none ${arrasto?.tipo === "fundo" ? "cursor-grabbing" : "cursor-grab"}`}
          onMouseDown={e => { if (menu) setMenu(null); if (e.button === 0 && (e.target === tela.current || e.target === fundoRef.current || (e.target as Element).tagName === "svg")) { e.preventDefault(); setArrasto({ tipo: "fundo", cx: e.clientX, cy: e.clientY, sl: tela.current!.scrollLeft, st: tela.current!.scrollTop }); } }}
          style={{ backgroundImage: "radial-gradient(circle, hsl(var(--muted-foreground) / 0.18) 1px, transparent 1px)", backgroundSize: "18px 18px" }}
          onMouseMove={aoMover} onMouseUp={aoSoltar} onMouseLeave={() => setArrasto(null)}>
          <div ref={fundoRef} className="relative" style={{ width: largura, height: altura }}>
            <svg className="absolute inset-0 pointer-events-none" width={largura} height={altura}>
              <defs><marker id="ponta" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="hsl(var(--primary))" /></marker></defs>
              {Object.values(blocos).flatMap(x => x.opcoes.map((o, i) => {
                const alvo = o.destino && blocos[o.destino];
                if (!alvo) return null;
                return <path key={x.id + o.id} d={curva(x.x + LARG, portaY(x, i), alvo.x, alvo.y + CAB / 2)} fill="none"
                  stroke="hsl(var(--primary))" strokeOpacity={sel === x.id || sel === alvo.id ? 0.95 : 0.45} strokeWidth={2} markerEnd="url(#ponta)" />;
              }))}
              {arrasto?.tipo === "seta" && (() => { const x = blocos[arrasto.bloco]; const i = x.opcoes.findIndex(o => o.id === arrasto.op);
                return <path d={curva(x.x + LARG, portaY(x, i), arrasto.x, arrasto.y)} fill="none" stroke="hsl(var(--primary))" strokeWidth={2} strokeDasharray="5 4" />; })()}
            </svg>
            {Object.values(blocos).map(x => {
              const T = TIPOS.find(t => t.id === x.tipo) || TIPOS[0];
              const ini = x.id === fluxo.inicio;
              return (
                <div key={x.id} className={`absolute cursor-default rounded-lg border-2 bg-card shadow-lg ${sel === x.id ? "ring-2 ring-primary " + T.cor : T.cor}`}
                  style={{ left: x.x, top: x.y, width: LARG }} onMouseDown={() => setSel(x.id)}
                  onContextMenu={e => { e.preventDefault(); const p = ponto(e); setSel(x.id); setMenu({ id: x.id, x: p.x, y: p.y }); }}>
                  <div className={`flex items-center gap-1.5 px-2 rounded-t-md cursor-grab active:cursor-grabbing ${T.topo}`} style={{ height: CAB }}
                    onMouseDown={e => { if (e.button !== 0) return; const p = ponto(e); setArrasto({ tipo: "bloco", id: x.id, dx: p.x - x.x, dy: p.y - x.y }); }}>
                    {ini ? <Play className="h-3.5 w-3.5 text-green-400 flex-shrink-0" /> : <T.icone className="h-3.5 w-3.5 flex-shrink-0" />}
                    <span className="text-xs font-bold truncate flex-1">{ini ? "Início — " : ""}{x.nome}</span>
                  </div>
                  <div className="px-2 py-1 text-[11px] text-muted-foreground leading-snug overflow-hidden whitespace-pre-line" style={{ height: PREV }}>
                    {x.tipo === "atendente" ? "Passa a conversa para você e avisa no sino. " : x.tipo === "andamento" ? "Manda o link de acompanhamento do cliente. " : ""}{x.texto || (x.tipo === "mensagem" ? "(mensagem vazia)" : "")}
                  </div>
                  <div className="pb-1.5 pt-1.5 border-t border-border/50">
                    {x.opcoes.map((o, i) => (
                      <div key={o.id} className="relative flex items-center gap-1 px-2 text-[11px]" style={{ height: OP }}>
                        <input value={o.titulo} autoFocus={o.id === focoOp} placeholder={o.destino && blocos[o.destino] ? "⤵ manda em seguida (sem botão)" : "✏️ texto do botão"}
                          title="O que o cliente vê e escolhe"
                          onMouseDown={e => { e.stopPropagation(); setSel(x.id); }}
                          onChange={e => mudarOpcao(x.id, o.id, { titulo: e.target.value })}
                          className={`select-text h-[22px] min-w-0 flex-1 rounded px-1.5 text-[11px] outline-none focus:ring-1 focus:ring-primary ${o.titulo ? "bg-muted/60" : o.destino && blocos[o.destino] ? "border border-sky-500/60 bg-sky-500/10 placeholder:text-sky-300" : "border border-dashed border-amber-500/70 bg-transparent placeholder:text-amber-400/90"}`} />
                        <select value={o.destino || ""} title="Quando o cliente escolher, o robô manda esta mensagem"
                          onMouseDown={e => e.stopPropagation()}
                          onChange={e => { if (e.target.value === "__novo") novoBloco(x.x + LARG + 110, x.y + i * 70, { bloco: x.id, op: o.id }); else mudarOpcao(x.id, o.id, { destino: e.target.value || null }); }}
                          className={`h-[22px] w-[92px] flex-shrink-0 rounded border bg-background px-0.5 text-[10px] ${o.destino && blocos[o.destino] ? "text-muted-foreground" : "border-amber-500/70 text-amber-400"}`}>
                          <option value="">→ manda…</option>
                          {Object.values(blocos).filter(y => y.id !== x.id).map(y => <option key={y.id} value={y.id}>→ {y.nome}</option>)}
                          <option value="__novo">＋ mensagem nova</option>
                        </select>
                        <button title="Apagar este botão" className="flex-shrink-0 text-muted-foreground hover:text-destructive" onMouseDown={e => e.stopPropagation()}
                          onClick={() => mudarBloco(x.id, { opcoes: x.opcoes.filter(y => y.id !== o.id) })}><X className="h-3 w-3" /></button>
                        <span title="Arraste até o bloco de destino"
                          className={`absolute -right-[7px] h-3.5 w-3.5 rounded-full border-2 cursor-crosshair ${o.destino && blocos[o.destino] ? "bg-primary border-primary" : "bg-background border-amber-400 animate-pulse"}`}
                          onMouseDown={e => { e.stopPropagation(); const p = ponto(e); setSel(x.id); setArrasto({ tipo: "seta", bloco: x.id, op: o.id, x: p.x, y: p.y }); }} />
                      </div>
                    ))}
                    <button className="w-full text-left px-2 text-[11px] text-primary hover:underline" style={{ height: OP - 6 }}
                      onClick={() => novoBotao(x.id)}>+ botão de escolha</button>
                    {x.opcoes.length > 0 && (() => {
                      const como = x.opcoesComo || (ini ? "texto" : "enquete");
                      return (
                        <div className="mx-2 mt-1 flex items-center gap-1 text-[10px]" onMouseDown={e => e.stopPropagation()}>
                          <span className="text-muted-foreground">botões em:</span>
                          {([["texto", "🔢 texto"], ["enquete", "📊 enquete"]] as const).map(([c, t]) => (
                            <button key={c} onClick={() => { setSel(x.id); mudarBloco(x.id, { opcoesComo: c }); }}
                              className={`rounded-full border px-2 py-0.5 ${como === c ? "border-primary bg-primary/20 text-foreground" : "border-border text-muted-foreground hover:bg-muted/50"}`}>{t}</button>
                          ))}
                        </div>
                      );
                    })()}
                    {!ini && (
                      <div className="mx-2 mt-1 flex items-center gap-1 text-[10px]" onMouseDown={e => e.stopPropagation()}>
                        <span className="text-muted-foreground">faz:</span>
                        {TIPOS.map(t => (
                          <button key={t.id} title={t.dica} onClick={() => { setSel(x.id); mudarBloco(x.id, { tipo: t.id }); }}
                            className={`rounded-full border px-1.5 py-0.5 ${x.tipo === t.id ? "border-primary bg-primary/20 text-foreground" : "border-border text-muted-foreground hover:bg-muted/50"}`}>
                            {t.id === "mensagem" ? "💬 texto" : t.id === "andamento" ? "🔗 link" : "🙋 p/ mim"}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {menu && blocos[menu.id] && (
              <div className="absolute z-20 min-w-[190px] rounded-md border bg-popover p-1 text-sm shadow-xl cursor-default"
                style={{ left: menu.x, top: menu.y }} onMouseDown={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
                <div className="px-2 py-1 text-[11px] text-muted-foreground truncate">{blocos[menu.id].nome}</div>
                <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-muted" onClick={() => { setSel(menu.id); setMenu(null); }}><Pencil className="h-3.5 w-3.5" />Editar</button>
                <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 hover:bg-muted" onClick={() => { duplicarBloco(menu.id); setMenu(null); }}><Copy className="h-3.5 w-3.5" />Duplicar</button>
                {menu.id !== fluxo.inicio && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-destructive hover:bg-destructive/10" onClick={() => { const id = menu.id; setMenu(null); apagarBloco(id); }}><Trash2 className="h-3.5 w-3.5" />Excluir</button>}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* barrinha para puxar e mudar a largura do painel */}
      <div className="hidden xl:flex w-4 self-stretch cursor-col-resize items-center justify-center group" onMouseDown={puxarPainel} onDoubleClick={() => { setLargPainel(360); localStorage.removeItem("fluxo_largura_painel"); }}
        title="Arraste para os lados para mudar a largura do painel (duplo clique volta ao normal)">
        <div className="h-16 w-1 rounded-full bg-border group-hover:bg-primary transition-colors" />
      </div>
      {/* painel do bloco escolhido */}
      {b && (
        <div className="rounded-lg border p-3 space-y-3 self-start xl:flex-shrink-0 xl:w-[var(--lp)]" style={{ ["--lp" as any]: largPainel + "px" }}>
          <div className="flex items-center gap-2">
            <Input className="h-8 font-semibold" value={b.nome} onChange={e => mudarBloco(b.id, { nome: e.target.value })} />
            {b.id !== fluxo.inicio && <button className="p-1.5 text-destructive hover:bg-destructive/10 rounded" title="Apagar bloco" onClick={() => apagarBloco(b.id)}><Trash2 className="h-4 w-4" /></button>}
          </div>
          {/* o que acontece com esta mensagem */}
          {b.id === fluxo.inicio
            ? <p className="text-[11px] text-green-400">▶ Primeira mensagem que o cliente recebe.</p>
            : <div className="space-y-1">
                <div className="grid grid-cols-3 gap-1">
                  {TIPOS.map(t => (
                    <button key={t.id} onClick={() => mudarBloco(b.id, { tipo: t.id })}
                      className={`rounded-md border px-1 py-1.5 text-[11px] font-semibold flex flex-col items-center gap-0.5 ${b.tipo === t.id ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:bg-muted/40"}`}>
                      <t.icone className="h-4 w-4" />{t.curto}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground leading-snug">{(TIPOS.find(t => t.id === b.tipo) || TIPOS[0]).dica}</p>
              </div>}
          {/* a mensagem */}
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <p className="text-xs font-semibold flex-1">Mensagem</p>
              <BotaoAjeitarTexto texto={b.texto} mudar={t => mudarBloco(b.id, { texto: t })} />
            </div>
            <Textarea rows={9} className="text-sm" value={b.texto} onChange={e => mudarBloco(b.id, { texto: e.target.value })}
              placeholder={b.tipo === "andamento" ? "Ex.: {nome}, acompanhe o seu processo: {link}" : "Escreva aqui o que o robô manda"} />
            <p className="text-[10.5px] text-muted-foreground">{"{nome}"} = nome do cliente · *texto* = negrito{b.tipo === "andamento" ? " · {link} = link do processo" : ""}</p>
          </div>
          {/* como os botões aparecem (só se tiver botão) */}
          {b.opcoes.length > 0 && (() => {
            const atual = b.opcoes.length && (b.opcoesComo || (b.id === fluxo.inicio ? "texto" : "enquete"));
            return (
              <div className="space-y-1">
                <p className="text-xs font-semibold">Os botões aparecem como</p>
                <div className="grid grid-cols-2 gap-1">
                  {([["texto", "🔢 Números (1, 2, 3)"], ["enquete", "📊 Enquete"]] as const).map(([c, t]) => (
                    <button key={c} onClick={() => mudarBloco(b.id, { opcoesComo: c })}
                      className={`rounded-md border py-1.5 text-[11px] font-semibold ${atual === c ? "border-primary bg-primary/15" : "border-border text-muted-foreground hover:bg-muted/40"}`}>{t}</button>
                  ))}
                </div>
                <details className="pt-1 text-[11px]">
                  <summary className="cursor-pointer text-muted-foreground">Palavras que também valem (opcional)</summary>
                  <div className="mt-1.5 space-y-1.5">
                    {b.opcoes.map(o => (
                      <div key={o.id} className="space-y-0.5">
                        <p className="font-semibold truncate">🔘 {o.titulo || "(botão sem texto)"}</p>
                        <Input className="h-7 text-[11px]" placeholder="ex.: valor, preço, quanto custa" value={o.palavras || ""} onChange={e => mudarOpcao(b.id, o.id, { palavras: e.target.value })} />
                      </div>
                    ))}
                  </div>
                </details>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}
