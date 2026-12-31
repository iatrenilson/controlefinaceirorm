// Comprovantes de Pix que chegaram no WhatsApp da cobrança (2026-12-30): o cliente já foi agradecido e o usuário confirma a
// baixa aqui ou no sino. Só juros = renova; valor todo = quita (ou passa para a próxima parcela). A conta e a baixa são do
// banco: supabase/migrations/20261231040000_cobranca_outro_whatsapp.sql
import { useCallback, useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface Opcao { cliente_id: string; nome: string; venc: string; parcela_atual: number; juros: number; juros_data: string; valor: number; valor_data: string | null }
interface Aberto { id: string; notificacao_id: string | null; cliente_id: string; nome: string; valor: number | null; tipo: "juros" | "valor" | null; motivo: string; agradecido: boolean; criada_em: string; mudou: boolean; opcoes: Opcao[] }

export const MUDOU = "emprestimos-baixa"; // a tela Empréstimos relê a lista quando a baixa é feita no sino
const reais = (v: number) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d: string) => format(parseISO(d), "dd/MM/yyyy");

export function ConfirmarPagamentos({ notifId }: { notifId?: string }) {
  const { toast } = useToast();
  const [lista, setLista] = useState<Aberto[] | null>(null);
  const [todas, setTodas] = useState<string | null>(null); // comprovante com todas as opções à mostra
  const [gravando, setGravando] = useState(false);

  const ler = useCallback(async () => {
    const { data, error } = await supabase.rpc("cobranca_abertos" as any);
    if (!error) setLista((data as unknown as Aberto[]) ?? []);
  }, []);
  useEffect(() => {
    ler();
    window.addEventListener(MUDOU, ler);
    const relogio = notifId ? 0 : window.setInterval(ler, 60000);
    return () => { window.removeEventListener(MUDOU, ler); window.clearInterval(relogio); };
  }, [ler, notifId]);

  const baixar = async (a: Aberto, acao: "juros" | "valor" | "nao", o?: Opcao) => {
    if (gravando) return;
    // valor diferente do comprovante: pergunta antes (quitar apaga o empréstimo da lista)
    if (o && acao !== "nao" && Number(o[acao]) !== Number(a.valor) && !confirm(`O comprovante é de ${a.valor ? reais(a.valor) : "valor não lido"} e a baixa é de ${reais(o[acao])}. Dar baixa mesmo assim?`)) return;
    setGravando(true);
    const { data, error } = await supabase.rpc("cobranca_baixa" as any, { p_id: a.id, p_cliente: o?.cliente_id ?? null, p_acao: acao, p_venc: o?.venc ?? null, p_parcela: o?.parcela_atual ?? null } as any);
    setGravando(false);
    const r = data as unknown as { ok: boolean; erro?: string; proximo?: string; recebido?: number } | null;
    if (error || !r?.ok) toast({ title: "Não dei baixa", description: r?.erro || "Sem conexão. Tente de novo.", variant: "destructive" });
    else if (acao !== "nao") toast({ title: r.proximo ? "Baixa feita, renovado!" : "Empréstimo quitado! 🎉", description: `${reais(r.recebido ?? 0)} recebidos de ${o?.nome}.${r.proximo ? ` Próximo vencimento: ${dia(r.proximo)}.` : ""}` });
    window.dispatchEvent(new Event(MUDOU));
  };

  const itens = (lista ?? []).filter(a => !notifId || a.notificacao_id === notifId);
  if (!itens.length) return notifId && lista ? <p className="mt-1 text-xs font-medium text-green-500">Já resolvido.</p> : null;

  const rotulo = (o: Opcao, acao: "juros" | "valor") => acao === "juros" ? `Só os juros (${reais(o.juros)}): renova até ${dia(o.juros_data)}`
    : o.valor_data ? `Parcela (${reais(o.valor)}): próxima em ${dia(o.valor_data)}` : `Valor todo (${reais(o.valor)}): quita`;

  return (
    <div className={notifId ? "mt-2" : "space-y-2"}>
      {itens.map(a => {
        const certo = a.agradecido && a.tipo && !a.mudou ? a.opcoes.find(o => o.cliente_id === a.cliente_id) : undefined;
        const abrir = !certo || todas === a.id;
        return (
          <div key={a.id} className={notifId ? "space-y-1.5" : "space-y-2 rounded-lg border border-primary/50 bg-primary/5 p-3"}>
            {!notifId && <p className="text-sm"><b>{a.agradecido ? "Confirmar pagamento" : "Conferir comprovante"}: {a.nome}{a.valor ? `, ${reais(a.valor)}` : ""}</b>
              <span className="block text-xs text-muted-foreground">Chegou em {format(parseISO(a.criada_em), "dd/MM 'às' HH:mm")}.{a.motivo ? ` Atenção: ${a.motivo}.` : ""} Veja se o dinheiro caiu antes de confirmar.</span></p>}
            {a.mudou && <p className="text-xs text-amber-500">Esse empréstimo já mudou depois do comprovante. Se você já deu baixa na mão, toque em "Já resolvi".</p>}
            <div className="flex flex-col gap-1.5">
              {certo && !abrir && <Button size="sm" className="h-auto min-h-9 whitespace-normal py-1.5 text-left" disabled={gravando} onClick={() => baixar(a, a.tipo!, certo)}>Confirmar. {rotulo(certo, a.tipo!)}</Button>}
              {abrir && a.opcoes.map(o => (
                <div key={o.cliente_id} className="space-y-1.5">
                  {a.opcoes.length > 1 && <p className="text-xs text-muted-foreground">{o.nome}, vence em {dia(o.venc)}</p>}
                  {(["juros", "valor"] as const).filter(x => x === "valor" || o.juros > 0).map(x => (
                    <Button key={x} size="sm" variant="outline" className="h-auto min-h-9 w-full whitespace-normal py-1.5 text-left" disabled={gravando} onClick={() => baixar(a, x, o)}>{rotulo(o, x)}</Button>
                  ))}
                </div>
              ))}
              <div className="flex gap-1.5">
                {certo && !abrir && <Button size="sm" variant="ghost" className="h-8 flex-1 text-xs" disabled={gravando} onClick={() => setTodas(a.id)}>Outra baixa</Button>}
                <Button size="sm" variant="ghost" className="h-8 flex-1 text-xs" disabled={gravando} onClick={() => baixar(a, "nao")}>{a.mudou ? "Já resolvi" : "Não é pagamento"}</Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
