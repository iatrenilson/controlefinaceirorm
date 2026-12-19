// Editor de fluxo do robô do WhatsApp (2026-12-18, o usuário escolheu "Fluxo com blocos", como Botconversa/ManyChat).
// Cada bloco é uma mensagem; cada opção (vira a enquete) tem uma bolinha à direita: arraste a bolinha até outro bloco
// para ligar (ou escolha na lista do painel). Arraste o bloco pelo título para mudar de lugar.
import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, Play, UserRound, Link2, MessageSquareText, LayoutGrid, X, Copy, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Fluxo, BlocoFluxo, OpcaoFluxo } from "@/lib/whatsMotor";

// medidas fixas (as setas são calculadas por elas)
const LARG = 250, CAB = 34, PREV = 58, OP = 28;
const portaY = (b: BlocoFluxo, i: number) => b.y + CAB + PREV + 6 + i * OP + OP / 2;
const nid = () => Math.random().toString(36).slice(2, 9);
const TIPOS = [
  { id: "mensagem" as const, nome: "Mensagem", icone: MessageSquareText, cor: "border-sky-500/60", topo: "bg-sky-500/20" },
  { id: "andamento" as const, nome: "Link do processo", icone: Link2, cor: "border-violet-500/60", topo: "bg-violet-500/20" },
  { id: "atendente" as const, nome: "Passar para mim", icone: UserRound, cor: "border-amber-500/60", topo: "bg-amber-500/20" },
];

export default function EditorFluxo({ fluxo, onChange }: { fluxo: Fluxo; onChange: (f: Fluxo) => void }) {
  const [sel, setSel] = useState<string>(fluxo.inicio);
  const [arrasto, setArrasto] = useState<{ tipo: "bloco"; id: string; dx: number; dy: number } | { tipo: "seta"; bloco: string; op: string; x: number; y: number } | { tipo: "fundo"; cx: number; cy: number; sl: number; st: number } | null>(null);
  const fundoRef = useRef<HTMLDivElement>(null);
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
  const mudarOpcao = (id: string, oid: string, m: Partial<OpcaoFluxo>) =>
    mudarBloco(id, { opcoes: blocos[id].opcoes.map(o => (o.id === oid ? { ...o, ...m } : o)) });
  const ponto = (e: React.MouseEvent) => {
    const r = tela.current!.getBoundingClientRect();
    return { x: e.clientX - r.left + tela.current!.scrollLeft, y: e.clientY - r.top + tela.current!.scrollTop };
  };
  const novoBloco = (x: number, y: number, ligarDe?: { bloco: string; op: string }) => {
    const id = "b" + nid();
    const novo: BlocoFluxo = { id, nome: "Novo bloco", tipo: "mensagem", texto: "", opcoes: [], x, y };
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
      for (const id of ids) { bs[id] = { ...bs[id], x: 20 + Number(n) * (LARG + 110), y }; y += CAB + PREV + 6 + (bs[id].opcoes.length + 1) * OP + 40; }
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
      const alvo = Object.values(blocos).find(x => p.x >= x.x && p.x <= x.x + LARG && p.y >= x.y && p.y <= x.y + CAB + PREV + (x.opcoes.length + 1) * OP + 10);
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
    <div className="grid gap-3 xl:grid-cols-[1fr_330px]">
      {/* tela com os blocos */}
      <div className="rounded-lg border overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2 border-b bg-card/60 text-xs">
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => novoBloco(40 + (tela.current?.scrollLeft || 0), 40 + (tela.current?.scrollTop || 0))}><Plus className="h-3.5 w-3.5" />Bloco</Button>
          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={organizar}><LayoutGrid className="h-3.5 w-3.5" />Organizar</Button>
          <span className="text-muted-foreground ml-1">Arraste a <b>bolinha</b> de uma opção até um bloco para ligar (solte no vazio para criar um bloco novo). Arraste o <b>fundo</b> para mover a tela. <b>Botão direito</b> num bloco: duplicar ou excluir.</span>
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
                    {x.opcoes.map(o => (
                      <div key={o.id} className="relative flex items-center px-2 text-[11px]" style={{ height: OP }}>
                        <span className="truncate flex-1 rounded bg-muted/60 px-1.5 py-0.5">○ {o.titulo || "(opção sem nome)"}</span>
                        <span title="Arraste até o bloco de destino"
                          className={`absolute -right-[7px] h-3.5 w-3.5 rounded-full border-2 cursor-crosshair ${o.destino && blocos[o.destino] ? "bg-primary border-primary" : "bg-background border-amber-400 animate-pulse"}`}
                          onMouseDown={e => { e.stopPropagation(); const p = ponto(e); setSel(x.id); setArrasto({ tipo: "seta", bloco: x.id, op: o.id, x: p.x, y: p.y }); }} />
                      </div>
                    ))}
                    <button className="w-full text-left px-2 text-[11px] text-primary hover:underline" style={{ height: OP - 6 }}
                      onClick={() => mudarBloco(x.id, { opcoes: [...x.opcoes, { id: nid(), titulo: "", palavras: "", destino: null }] })}>+ opção</button>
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

      {/* painel do bloco escolhido */}
      {b && (
        <div className="rounded-lg border p-3 space-y-3 self-start">
          <div className="flex items-center gap-2">
            <Input className="h-8 font-semibold" value={b.nome} onChange={e => mudarBloco(b.id, { nome: e.target.value })} />
            {b.id !== fluxo.inicio && <button className="p-1.5 text-destructive hover:bg-destructive/10 rounded" title="Apagar bloco" onClick={() => apagarBloco(b.id)}><Trash2 className="h-4 w-4" /></button>}
          </div>
          {b.id === fluxo.inicio
            ? <p className="text-[11px] text-green-400">▶ Bloco de início: vai na primeira mensagem do cliente.</p>
            : <div className="grid grid-cols-3 gap-1">
                {TIPOS.map(t => (
                  <button key={t.id} onClick={() => mudarBloco(b.id, { tipo: t.id })}
                    className={`rounded-md border px-1.5 py-1 text-[10px] font-semibold flex flex-col items-center gap-0.5 ${b.tipo === t.id ? "border-primary bg-primary/10" : "border-border"}`}>
                    <t.icone className="h-3.5 w-3.5" />{t.nome}
                  </button>
                ))}
              </div>}
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground"><b>Mensagem que o robô manda ao chegar neste bloco</b>{b.tipo === "andamento" ? " — use {link} e {nome}" : " — {nome} = primeiro nome; *texto* = negrito"}</p>
            <Textarea rows={7} className="text-sm" value={b.texto} onChange={e => mudarBloco(b.id, { texto: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <p className="text-xs text-muted-foreground flex-1"><b>Opções para o cliente escolher</b> depois da mensagem (até 12)</p>
              {(["texto", "enquete"] as const).map(c => {
                const atual = b.opcoesComo || (b.id === fluxo.inicio ? "texto" : "enquete");
                return <button key={c} onClick={() => mudarBloco(b.id, { opcoesComo: c })}
                  className={`text-[10px] px-2 py-0.5 rounded-full border ${atual === c ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground"}`}>
                  {c === "texto" ? "1, 2, 3 no texto" : "📊 enquete"}</button>;
              })}
            </div>
            {b.opcoes.map((o, i) => (
              <div key={o.id} className="rounded-md border p-2 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-primary w-4">{i + 1}</span>
                  <Input className="h-7 text-xs" placeholder="O que o cliente vê e toca (ex.: Quero me inscrever)" value={o.titulo} onChange={e => mudarOpcao(b.id, o.id, { titulo: e.target.value })} />
                  <button className="p-1 text-destructive" title="Tirar opção" onClick={() => mudarBloco(b.id, { opcoes: b.opcoes.filter(x => x.id !== o.id) })}><X className="h-3.5 w-3.5" /></button>
                </div>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="text-muted-foreground">ao tocar, vai para</span>
                  <select className="h-7 flex-1 rounded border bg-background px-1 text-[11px]" value={o.destino || ""}
                    onChange={e => { if (e.target.value === "__novo") novoBloco(b.x + LARG + 110, b.y + i * 60, { bloco: b.id, op: o.id }); else mudarOpcao(b.id, o.id, { destino: e.target.value || null }); }}>
                    <option value="">— nada (sem ligação) —</option>
                    {Object.values(blocos).filter(x => x.id !== b.id).map(x => <option key={x.id} value={x.id}>{x.id === fluxo.inicio ? "▶ " : ""}{x.nome}</option>)}
                    <option value="__novo">＋ criar bloco novo</option>
                  </select>
                </div>
                <Input className="h-7 text-[11px]" placeholder="palavras que também levam para lá (opcional): valor, preço…" value={o.palavras || ""} onChange={e => mudarOpcao(b.id, o.id, { palavras: e.target.value })} />
              </div>
            ))}
            {b.opcoes.length < 12 && <Button size="sm" variant="outline" className="h-7 w-full text-xs gap-1" onClick={() => mudarBloco(b.id, { opcoes: [...b.opcoes, { id: nid(), titulo: "", palavras: "", destino: null }] })}><Plus className="h-3.5 w-3.5" />Opção</Button>}
            {!b.opcoes.length && <p className="text-[11px] text-muted-foreground">Sem opções: a conversa termina aqui (o cliente pode escrever "menu" para voltar ao início).</p>}
          </div>
        </div>
      )}
    </div>
  );
}
