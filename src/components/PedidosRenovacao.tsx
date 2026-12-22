import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

// Pedidos feitos pelo cliente no "Renovar para mim" (2026-12-22). O que é marcado aqui aparece para ele na carteira.
interface Pedido { id: string; carteira_id: string; itens: string; status: string; criado_em: string; }
export function PedidosRenovacao({ clientes }: { clientes: { id: string; nome: string; telefone?: string | null; telArmas?: string }[] }) {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const carregar = () => supabase.from("carteira_renovacoes" as never).select("id, carteira_id, itens, status, criado_em").in("status", ["pedido", "fazendo"]).order("criado_em")
    .then(({ data }) => setPedidos((data ?? []) as unknown as Pedido[]));
  useEffect(() => { carregar(); }, []);
  const mudar = async (p: Pedido, status: string) => {
    if (status === "cancelado" && !confirm("Cancelar este pedido? Ele some da carteira do cliente.")) return;
    const { error } = await supabase.from("carteira_renovacoes" as never).update({ status, atualizado_em: new Date().toISOString() } as never).eq("id", p.id);
    if (error) toast.error("Não consegui salvar: " + error.message);
    else { toast.success(status === "fazendo" ? "O cliente já vê que você está fazendo." : status === "pronto" ? "Marcado como pronto para o cliente." : "Pedido cancelado."); carregar(); }
  };
  if (!pedidos.length) return null;
  const bt = "rounded border px-2 py-1 text-xs font-semibold transition-colors ";
  return (
    <section className="mb-4 rounded-xl border border-primary/50 bg-primary/5 p-3">
      <h2 className="text-sm font-bold text-primary">🔄 Pedidos de renovação ({pedidos.length})</h2>
      {pedidos.map(p => {
        const c = clientes.find(x => x.id === p.carteira_id);
        const tel = String(c?.telefone || c?.telArmas || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
        return (
          <div key={p.id} className="mt-2 border-t border-border pt-2">
            <p className="text-sm font-medium">{c?.nome ?? "Cliente"} <span className="text-xs font-normal text-muted-foreground">· {new Date(p.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" })} · {p.status === "fazendo" ? "Fazendo" : "Novo"}</span></p>
            <p className="whitespace-pre-line text-xs text-muted-foreground">{p.itens}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {p.status === "pedido" && <button onClick={() => mudar(p, "fazendo")} className={bt + "border-primary bg-primary text-primary-foreground"}>Começar</button>}
              <button onClick={() => mudar(p, "pronto")} className={bt + "border-green-500/50 text-green-500 hover:bg-green-500/10"}>Pronto</button>
              {tel.length >= 10 && <a href={`https://wa.me/55${tel}`} target="_blank" rel="noopener noreferrer" className={bt + "border-border text-muted-foreground hover:text-foreground"}>WhatsApp</a>}
              <button onClick={() => mudar(p, "cancelado")} className={bt + "border-border text-muted-foreground hover:text-red-400"}>Cancelar</button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
