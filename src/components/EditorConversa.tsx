// Montar o fluxo do robô como uma conversa no celular (2026-12-19, o usuário pediu "configurar a mensagem em modo
// celular, partindo de mim e do cliente"). Mexe no MESMO fluxo dos blocos: cada mensagem do robô é um bloco e cada
// resposta do cliente é um botão que leva para a próxima mensagem.
import { useState } from "react";
import { X, RotateCcw, ChevronRight } from "lucide-react";
import type { Fluxo, BlocoFluxo } from "@/lib/whatsMotor";
import BotaoAjeitarTexto from "@/components/BotaoAjeitarTexto";

const nid = () => Math.random().toString(36).slice(2, 9);
const TIPOS = [
  { id: "mensagem" as const, nome: "💬 só mensagem" },
  { id: "andamento" as const, nome: "🔗 link do processo" },
  { id: "atendente" as const, nome: "🙋 passa para mim" },
];

// textarea que cresce com o texto
const Caixa = ({ valor, mudar, placeholder, className }: { valor: string; mudar: (v: string) => void; placeholder?: string; className?: string }) => (
  <textarea value={valor} placeholder={placeholder} rows={1}
    ref={el => { if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; } }}
    onChange={e => mudar(e.target.value)}
    className={`w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-white/40 ${className || ""}`} />
);

export default function EditorConversa({ fluxo, onChange }: { fluxo: Fluxo; onChange: (f: Fluxo) => void }) {
  const blocos = fluxo.blocos;
  const [caminho, setCaminho] = useState<string[]>([fluxo.inicio]);
  const [foco, setFoco] = useState<string | null>(null);
  const valido = caminho.filter(id => blocos[id]);

  const mudarBloco = (id: string, m: Partial<BlocoFluxo>) => onChange({ ...fluxo, blocos: { ...blocos, [id]: { ...blocos[id], ...m } } });
  const mudarTitulo = (id: string, oid: string, titulo: string) => {
    const b = blocos[id];
    const antes = b.opcoes.find(o => o.id === oid);
    let bs = { ...blocos, [id]: { ...b, opcoes: b.opcoes.map(o => (o.id === oid ? { ...o, titulo } : o)) } };
    const dest = antes?.destino && bs[antes.destino];
    if (dest && (dest.nome === "Novo bloco" || dest.nome === (antes!.titulo || "").trim())) bs = { ...bs, [dest.id]: { ...dest, nome: titulo.trim() || "Novo bloco" } };
    onChange({ ...fluxo, blocos: bs });
  };
  const novaResposta = (id: string) => {
    const oid = nid();
    mudarBloco(id, { opcoes: [...blocos[id].opcoes, { id: oid, titulo: "", palavras: "", destino: null }] });
    setFoco(oid);
  };
  // o cliente escolheu esta resposta: vai para a mensagem dela (cria uma se ainda não tiver)
  const seguir = (pos: number, oid: string) => {
    const b = blocos[valido[pos]];
    const o = b.opcoes.find(x => x.id === oid);
    if (!o) return;
    if (o.destino && blocos[o.destino]) { setCaminho([...valido.slice(0, pos + 1), o.destino]); return; }
    const id = "b" + nid();
    const novo: BlocoFluxo = { id, nome: o.titulo.trim() || "Novo bloco", tipo: "mensagem", texto: "", opcoes: [], x: b.x + 400, y: b.y + b.opcoes.indexOf(o) * 90 };
    onChange({ ...fluxo, blocos: { ...blocos, [id]: novo, [b.id]: { ...b, opcoes: b.opcoes.map(x => (x.id === oid ? { ...x, destino: id } : x)) } } });
    setCaminho([...valido.slice(0, pos + 1), id]);
  };

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex w-full max-w-[460px] items-center gap-2 text-[11px] text-muted-foreground">
        <span className="flex-1">Escreva direto nos balões. <b className="text-foreground">Verde</b> = o robô (você) · <b className="text-foreground">cinza</b> = o cliente. Toque numa resposta do cliente para continuar a conversa.</span>
        <button className="flex items-center gap-1 rounded-md border px-2 py-1 hover:bg-muted" onClick={() => setCaminho([fluxo.inicio])}><RotateCcw className="h-3 w-3" />Do começo</button>
      </div>

      <div className="w-full max-w-[460px] rounded-[2rem] border-[10px] border-zinc-800 bg-zinc-800 shadow-2xl overflow-hidden">
        <div className="bg-[#202c33] px-4 py-2 text-sm font-semibold text-white">📱 Conversa com o cliente</div>
        <div className="min-h-[520px] space-y-3 bg-[#0b141a] p-3">
          {valido.map((id, pos) => {
            const b = blocos[id];
            const ini = id === fluxo.inicio;
            const ultimo = pos === valido.length - 1;
            // ligação sem texto = "manda em seguida" (não é resposta do cliente)
            const emSeguida = b.opcoes.find(o => !o.titulo.trim() && o.destino && blocos[o.destino]);
            const ops = b.opcoes.filter(o => o !== emSeguida);
            const como = b.opcoesComo || (ini ? "texto" : "enquete");
            const escolhida = !ultimo ? b.opcoes.find(o => o.destino === valido[pos + 1]) : null;
            return (
              <div key={id + pos} className="space-y-2">
                {/* mensagem do robô */}
                <div className="flex justify-end">
                  <div className="w-[88%] space-y-1.5 rounded-lg rounded-tr-none bg-[#005c4b] px-2.5 py-2 text-[13px] text-white shadow">
                    <div className="flex flex-wrap items-center gap-1 text-[10px] text-white/60">
                      <span className="font-semibold">{ini ? "▶ primeira mensagem" : b.nome}</span>
                      {!ini && <select value={b.tipo} onChange={e => mudarBloco(id, { tipo: e.target.value as BlocoFluxo["tipo"] })}
                        className="ml-auto rounded bg-black/25 px-1 py-0.5 text-[10px] text-white outline-none">
                        {TIPOS.map(t => <option key={t.id} value={t.id} className="text-black">{t.nome}</option>)}
                      </select>}
                    </div>
                    {b.texto.trim() && <div className="flex justify-end"><BotaoAjeitarTexto claro texto={b.texto} mudar={t => mudarBloco(id, { texto: t })} /></div>}
                    <Caixa valor={b.texto} mudar={v => mudarBloco(id, { texto: v })}
                      placeholder={b.tipo === "andamento" ? "Ex.: {nome}, acompanhe o seu processo: {link}" : "✏️ Escreva aqui a mensagem do robô…"} />
                    {/* como as respostas aparecem para o cliente */}
                    {ops.some(o => o.titulo) && como === "texto" && (
                      <div className="border-t border-white/15 pt-1 text-[12.5px]">
                        {ops.filter(o => o.titulo).map((o, i) => <div key={o.id}><b>{i + 1}</b> – {o.titulo}</div>)}
                      </div>
                    )}
                    {ops.length > 0 && (
                      <div className="flex items-center gap-1 text-[10px] text-white/60">
                        respostas em:
                        {(["texto", "enquete"] as const).map(c => (
                          <button key={c} onClick={() => mudarBloco(id, { opcoesComo: c })}
                            className={`rounded-full px-2 py-0.5 ${como === c ? "bg-white/25 text-white" : "bg-black/20 hover:bg-black/30"}`}>{c === "texto" ? "🔢 números" : "📊 enquete"}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                {ops.some(o => o.titulo) && como === "enquete" && (
                  <div className="flex justify-end">
                    <div className="w-[70%] rounded-lg bg-[#005c4b] px-2.5 py-2 text-[12px] text-white shadow">
                      <div className="mb-1 font-semibold">📊 Toque na opção 👇</div>
                      {ops.filter(o => o.titulo).map(o => <div key={o.id} className="flex items-center gap-1.5 py-0.5"><span className="h-3 w-3 rounded-full border border-white/70" />{o.titulo}</div>)}
                      <div className="flex items-center gap-1.5 py-0.5 text-white/70"><span className="h-3 w-3 rounded-full border border-white/50" />↩️ Voltar ao menu</div>
                    </div>
                  </div>
                )}
                {b.tipo === "atendente" && (
                  <p className="text-center text-[10.5px] text-amber-300/90">🙋 Aqui o robô para e a conversa passa para você (aviso no sino).</p>
                )}

                {/* mensagem que vai logo em seguida */}
                {emSeguida && (ultimo || valido[pos + 1] !== emSeguida.destino) && (
                  <div className="flex justify-end">
                    <button onClick={() => setCaminho([...valido.slice(0, pos + 1), emSeguida.destino!])}
                      className="rounded-full bg-sky-500/20 px-3 py-1 text-[11px] text-sky-200 hover:bg-sky-500/30">⤵ logo em seguida: <b>{blocos[emSeguida.destino!].nome}</b> (ver)</button>
                  </div>
                )}
                {/* resposta do cliente */}
                {escolhida && escolhida !== emSeguida && (
                  <div className="flex justify-start">
                    <button title="Escolher outra resposta" onClick={() => setCaminho(valido.slice(0, pos + 1))}
                      className="max-w-[80%] rounded-lg rounded-tl-none bg-[#202c33] px-2.5 py-1.5 text-left text-[13px] text-white shadow hover:ring-1 hover:ring-white/30">
                      {escolhida.titulo || "…"}
                      <span className="ml-2 text-[10px] text-white/40">trocar</span>
                    </button>
                  </div>
                )}
                {ultimo && b.tipo !== "atendente" && !emSeguida && (
                  <div className="space-y-1.5 rounded-lg border border-dashed border-white/15 p-2">
                    <p className="text-[10.5px] text-white/50">O que o cliente pode responder? (toque na ▶ para continuar a conversa por ela)</p>
                    {ops.map(o => (
                      <div key={o.id} className="flex items-center gap-1">
                        <div className="flex-1 rounded-lg rounded-tl-none bg-[#202c33] px-2.5 py-1.5 text-[13px] text-white">
                          <input value={o.titulo} autoFocus={o.id === foco} placeholder="✏️ resposta do cliente (ex.: Quero me inscrever)"
                            onChange={e => mudarTitulo(id, o.id, e.target.value)}
                            onKeyDown={e => { if (e.key === "Enter" && o.titulo.trim()) seguir(pos, o.id); }}
                            className="w-full bg-transparent outline-none placeholder:text-white/40" />
                        </div>
                        <button title="Continuar a conversa por esta resposta" disabled={!o.titulo.trim()} onClick={() => seguir(pos, o.id)}
                          className="rounded-full bg-primary p-1.5 text-primary-foreground disabled:opacity-30"><ChevronRight className="h-3.5 w-3.5" /></button>
                        <button title="Apagar esta resposta" className="p-1 text-white/40 hover:text-red-400"
                          onClick={() => mudarBloco(id, { opcoes: ops.filter(x => x.id !== o.id) })}><X className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                    {ops.length < 11 && <button onClick={() => novaResposta(id)} className="text-[12px] text-primary hover:underline">+ resposta do cliente</button>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
