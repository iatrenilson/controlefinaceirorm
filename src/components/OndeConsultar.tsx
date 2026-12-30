// "Consultar todos os processos": escolher entre o Servidor e este computador (2026-12-30)
import { useEffect, useState } from "react";
import { Laptop, Server } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { acharServidor, esteComputador, type Computador, type Servidor } from "@/lib/ondeConsultar";
import { cn } from "@/lib/utils";

export type Destino = { maquina: string; nome: string; aqui: boolean };

export function OndeConsultar({ onEscolher, onFechar }: { onEscolher: (d: Destino) => void; onFechar: () => void }) {
  const [servidor, setServidor] = useState<Servidor | null | undefined>(undefined);
  const [falhou, setFalhou] = useState(false);
  const aqui = esteComputador();
  useEffect(() => {
    let fim = false;
    const ler = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const { data, error } = await (supabase.from("passarinho_computadores" as any) as any).select("maquina,nome,atende,visto_em").eq("owner_id", session?.user.id ?? "");
      if (fim) return;
      setFalhou(!!error);
      if (!error) setServidor(acharServidor((data ?? []) as Computador[]));
    };
    ler();
    const h = setInterval(ler, 15000);
    return () => { fim = true; clearInterval(h); };
  }, []);

  const souServidor = !!servidor && servidor.maquina === aqui;
  const situacao = falhou ? "Não consegui ver se está ligado. Confira a internet."
    : servidor === undefined ? "Vendo se está ligado…"
    : !servidor ? "Nenhum computador está com a chave Pedidos ligada."
    : souServidor ? "É este computador. Deixe o Chrome e este site abertos até terminar."
    : servidor.ligado ? "Ligado agora. Pode fechar esta tela que a consulta continua lá."
    : `Desligado. Último sinal em ${new Date(servidor.visto).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}. Ligue o notebook, com o Chrome e o site abertos.`;
  const caixa = "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:border-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border disabled:hover:bg-transparent";
  return (
    <Dialog open onOpenChange={o => { if (!o) onFechar(); }}>
      <DialogContent className="w-[94vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Consultar todos os processos</DialogTitle>
          <DialogDescription>Onde você quer fazer a consulta?</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <button type="button" className={caixa} disabled={falhou || !servidor?.ligado} onClick={() => servidor && onEscolher({ maquina: servidor.maquina, nome: servidor.nome, aqui: souServidor })}>
            <Server className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <span className="space-y-0.5">
              <span className="flex items-center gap-2 font-semibold">Pelo servidor
                {servidor && !falhou && <span className={cn("h-2 w-2 rounded-full", servidor.ligado ? "bg-emerald-500" : "bg-red-500")} />}</span>
              <span className="block text-xs text-muted-foreground">{situacao}</span>
            </span>
          </button>
          {aqui && !souServidor && (
            <button type="button" className={caixa} onClick={() => onEscolher({ maquina: aqui, nome: "", aqui: true })}>
              <Laptop className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <span className="space-y-0.5">
                <span className="block font-semibold">Por este computador</span>
                <span className="block text-xs text-muted-foreground">Deixe o Chrome e este site abertos até terminar.</span>
              </span>
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
