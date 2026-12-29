// Lista que abre ao clicar num número da tela Servidor (2026-12-29, o usuário: "eu não consigo clicar para ver o que foi").
// Fica dentro da própria tela, para funcionar também em tela cheia. O texto das mensagens só é buscado ao abrir.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Eraser, ExternalLink, FileText, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { BotaoWhatsApp } from "@/components/BotaoWhatsApp";
import { MENSAGEM_INTERNA, naoLida, porConversa, textoDaMensagem, type Conversa, type Lidas, type MsgLida } from "@/lib/telaServidor";
import type { Esperando, Geral } from "@/hooks/useServidor";

export const hora = (ms: number, segundos = false) => new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Manaus", hour: "2-digit", minute: "2-digit", ...(segundos && { second: "2-digit" }) });
export const dia = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit" });
const APAGADO = "text-[#94a1ab]";
const semPais = (t: string | null) => { const n = (t || "").replace(/\D/g, ""); return n.length > 11 && n.startsWith("55") ? n.slice(2) : n; };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tab = (t: string) => supabase.from(t as any) as any;

export function Gaveta({ titulo, resumo, onFechar, onLimpar, children }: { titulo: string; resumo?: string; onFechar: () => void; onLimpar?: () => void; children: React.ReactNode }) {
  const fechar = useRef(onFechar), caixa = useRef<HTMLDivElement>(null);
  fechar.current = onFechar;
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    caixa.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") fechar.current(); };
    window.addEventListener("keydown", tecla);
    return () => { window.removeEventListener("keydown", tecla); antes?.focus?.(); };
  }, []);
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/60" onClick={e => { if (e.target === e.currentTarget) onFechar(); }}>
      <div ref={caixa} tabIndex={-1} role="dialog" aria-modal="true" aria-label={titulo}
        className="flex h-full w-full max-w-lg flex-col border-l border-[#26303a] bg-[#0e1418] outline-none animate-in slide-in-from-right-8 duration-200">
        <div className="flex items-start gap-3 border-b border-[#1d262d] p-4">
          <div className="min-w-0 flex-1"><h2 className="text-lg font-bold">{titulo}</h2>{resumo && <p className={`text-sm ${APAGADO}`}>{resumo}</p>}</div>
          {onLimpar && <button type="button" onClick={onLimpar} title="Tira da tela o que você já viu. Nada é apagado" className="flex items-center gap-1.5 rounded-lg border border-[#26303a] px-3 py-1.5 text-sm font-medium hover:bg-white/5"><Eraser className="h-4 w-4" />Limpar</button>}
          <button type="button" onClick={onFechar} className="flex items-center gap-1.5 rounded-lg border border-[#26303a] px-3 py-1.5 text-sm font-medium hover:bg-white/5"><X className="h-4 w-4" />Fechar</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}
export const Nada = ({ children }: { children: React.ReactNode }) => <p className={`text-sm ${APAGADO}`}>{children}</p>;
export const Linhas = ({ children }: { children: React.ReactNode }) => <ul className="divide-y divide-[#1d262d]">{children}</ul>;

// mensagens de hoje (recebidas ou do robô), uma linha por pessoa; o clique abre o que foi escrito
// lidas/onLer (só nas recebidas, 2026-12-29, o usuário: "eu li, não precisa mais estar ali"): abrir o nome já conta como
// lida; a pessoa sai da lista quando ele fecha o nome ou abre outro, e volta se mandar mensagem nova
export function Mensagens({ uid, de, desde, lidas, naoAbertas, onLer }: { uid: string; de: "cliente" | "robo"; desde: number; lidas?: Lidas; naoAbertas?: Set<string> | null; onLer?: (conversa: string, ate: number) => void }) {
  const lidasAoAbrir = useRef(lidas);
  const [l, setL] = useState<Conversa[] | null>(null);
  const [erro, setErro] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  useEffect(() => {
    let fim = false;
    setL(null);
    (async () => {
      const todas: MsgLida[] = [];
      for (let i = 0; i < 5; i++) {
        const { data, error } = await tab("whatsapp_mensagens").select("id,tipo,texto,criada_em,whatsapp_conversas(id,nome,telefone)")
          .eq("owner_id", uid).eq("de", de).gte("criada_em", new Date(desde).toISOString()).not("status", "in", "(pendente,erro)")
          .not("tipo", "in", `(${MENSAGEM_INTERNA.join(",")})`).order("criada_em", { ascending: false }).order("id").range(i * 1000, i * 1000 + 999);
        if (fim) return;
        if (error) { setErro(true); return; }
        todas.push(...(data ?? []));
        if ((data ?? []).length < 1000) break;
      }
      setL(porConversa(todas.filter(m => naoLida(m, lidasAoAbrir.current))));
    })();
    return () => { fim = true; };
  }, [uid, de, desde]);
  if (erro) return <Nada>Não consegui buscar as mensagens. Feche e abra de novo.</Nada>;
  if (!l) return <Nada>Buscando as mensagens…</Nada>;
  if (!l.length) return <Nada>{de === "robo" ? "Nenhuma resposta do robô para mostrar." : "Nenhuma mensagem para mostrar."}</Nada>;
  const ultima = (c: Conversa) => c.msgs[c.msgs.length - 1];
  const ver = l.filter(c => c.id === aberta || (naoLida(ultima(c), lidas) && (!naoAbertas || naoAbertas.has(c.id))));
  const lida = (c: Conversa) => onLer?.(c.id, Date.parse(ultima(c).criada_em));
  if (!ver.length) return <Nada>Você já abriu todas as conversas.</Nada>;
  return (
    <>
      <p className={`mb-2 text-sm ${APAGADO}`}>{ver.length} {ver.length === 1 ? "pessoa" : "pessoas"}. Clique no nome para ler.{onLer && " Depois de lida, sai da lista."}</p>
      <Linhas>
        {ver.map(c => {
          const ult = ultima(c), sim = aberta === c.id;
          return (
            <li key={c.id} className="py-1">
              <div className="flex items-center gap-1">
                <button type="button" aria-expanded={sim} onClick={() => { setAberta(sim ? null : c.id); if (!sim) lida(c); }} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-white/5">
                  <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${sim ? "" : "-rotate-90"} ${APAGADO}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{c.nome}</span>
                    {!sim && <span className={`block truncate text-xs ${APAGADO}`}>{textoDaMensagem(ult.tipo, ult.texto)}</span>}
                  </span>
                  <span className={`shrink-0 text-right text-xs tabular-nums ${APAGADO}`}>{hora(Date.parse(ult.criada_em))}<br />{c.msgs.length} {c.msgs.length === 1 ? "mensagem" : "mensagens"}</span>
                </button>
                {semPais(c.telefone) && <span onClick={() => lida(c)}><BotaoWhatsApp nome={c.nome} telefone={semPais(c.telefone)} /></span>}
              </div>
              {sim && (
                <ul className="mb-2 ml-8 space-y-1.5">
                  {c.msgs.map(m => (
                    <li key={m.id} className="flex gap-3 rounded-lg bg-[#172027] px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{textoDaMensagem(m.tipo, m.texto)}</span>
                      <span className={`shrink-0 text-xs tabular-nums ${APAGADO}`}>{hora(Date.parse(m.criada_em))}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </Linhas>
    </>
  );
}

export function ListaEsperando({ lista, haQuanto }: { lista: Esperando[]; haQuanto: (iso: string) => string }) {
  if (!lista.length) return <Nada>Ninguém esperando. Aqui aparece quem escreveu e só recebeu resposta automática.</Nada>;
  return (
    <Linhas>
      {lista.map(e => {
        const nome = e.cliente || e.nome || e.telefone;
        return (
          <li key={e.id} className="flex items-start gap-3 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">{nome}</div>
              <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap break-words text-sm text-[#cfd7dc]">{textoDaMensagem(e.tipo, e.mensagem)}</p>
              <div className={`mt-0.5 text-xs ${APAGADO}`}>Esperando {haQuanto(e.desde)}</div>
            </div>
            <BotaoWhatsApp nome={nome} telefone={semPais(e.telefone)} />
          </li>
        );
      })}
    </Linhas>
  );
}

const TIPO_DOC: Record<string, string> = { cr: "CR", craf: "CRAF", gt: "Guia de tráfego" };
export function ListaDocumentos({ docs }: { docs: Geral["docs"] }) {
  if (!docs.length) return <Nada>Nenhum documento para mostrar.</Nada>;
  return (
    <Linhas>
      {docs.map(d => (
        <li key={d.id}>
          <a href={supabase.storage.from("carteira-docs").getPublicUrl(d.arquivo_path).data.publicUrl} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-white/5">
            <FileText className="h-5 w-5 shrink-0 text-[#6fdc80]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{d.carteira_clientes?.nome || "Cliente"}</span>
              <span className={`block truncate text-xs ${APAGADO}`}>{TIPO_DOC[d.tipo] ?? "Documento"}{d.nome_arma ? ` · ${d.nome_arma}` : ""}</span>
            </span>
            <span className={`shrink-0 text-xs tabular-nums ${APAGADO}`}>{hora(Date.parse(d.created_at))}</span>
            <ExternalLink className={`h-4 w-4 shrink-0 ${APAGADO}`} />
          </a>
        </li>
      ))}
    </Linhas>
  );
}

export function ListaCarteiras({ uid }: { uid: string }) {
  const [l, setL] = useState<{ id: string; nome: string; paga_ate: string }[] | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let fim = false;
    tab("carteira_clientes").select("id,nome,paga_ate").eq("owner_id", uid).gt("paga_ate", new Date().toISOString()).order("paga_ate")
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .then(({ data, error }: any) => { if (!fim) { if (error) setErro(true); else setL(data ?? []); } });
    return () => { fim = true; };
  }, [uid]);
  if (erro) return <Nada>Não consegui buscar as carteiras. Feche e abra de novo.</Nada>;
  if (!l) return <Nada>Buscando as carteiras…</Nada>;
  if (!l.length) return <Nada>Nenhuma carteira paga agora.</Nada>;
  return (
    <Linhas>
      {l.map(c => (
        <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
          <span className="min-w-0 flex-1 truncate font-semibold">{c.nome}</span>
          <span className={`shrink-0 text-xs tabular-nums ${APAGADO}`}>Paga até {new Date(c.paga_ate).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })}</span>
        </li>
      ))}
    </Linhas>
  );
}
