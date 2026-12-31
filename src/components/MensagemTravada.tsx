// Mensagem do WhatsApp que a Passarinho pegou e não confirmou o envio (2026-12-31): o usuário decide no sino se manda de
// novo. O banco avisa depois de 15 minutos: supabase/migrations/20261231200000_mensagem_travada.sql
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

type Como = "travada" | "fila" | "enviada" | "resolvida";

export function MensagemTravada({ notifId }: { notifId: string }) {
  const { toast } = useToast();
  const [como, setComo] = useState<Como | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const pedir = useCallback(async (acao: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await supabase.rpc("whats_travada" as any, { p_aviso: notifId, p_acao: acao } as any);
    if (!error) setComo(data as unknown as Como);
    return !error;
  }, [notifId]);
  useEffect(() => { pedir(""); }, [pedir]);
  useEffect(() => { // na fila: mostra quando sair
    if (como !== "fila") return;
    const relogio = window.setInterval(() => pedir(""), 5000);
    return () => window.clearInterval(relogio);
  }, [como, pedir]);

  const clicar = async (acao: "mandar" | "nao") => {
    if (ocupado) return;
    setOcupado(true);
    if (!await pedir(acao)) toast({ title: "Não deu certo", description: "Sem conexão. Tente de novo.", variant: "destructive" });
    setOcupado(false);
  };

  if (!como) return null;
  if (como !== "travada") return (
    <p className={`mt-1 text-xs font-medium ${como === "fila" ? "text-amber-500" : "text-green-500"}`}>
      {como === "fila" ? "Na fila: sai quando o WhatsApp desse número estiver aberto." : como === "enviada" ? "Enviada ✅" : "Já resolvido."}
    </p>
  );
  return (
    <div className="mt-2 flex gap-1.5">
      <Button size="sm" className="h-9 flex-1" disabled={ocupado} onClick={() => clicar("mandar")}>Mandar de novo</Button>
      <Button size="sm" variant="outline" className="h-9 flex-1" disabled={ocupado} onClick={() => clicar("nao")}>Não mandar</Button>
    </div>
  );
}
