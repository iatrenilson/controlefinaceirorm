// "WhatsApp conectado?" (2026-12-18, o usuário: "não sei nem quando meu WhatsApp tá conectado"). A Passarinho, com o
// WhatsApp Web aberto, grava a cada minuto em app_config "whatsapp_status" (site-funcs whatsSinal).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface StatusWhats { conectado: boolean; numero: string; computador: string; atende: boolean; visto_em: string }

export function useWhatsStatus() {
  const [st, setSt] = useState<StatusWhats | null | undefined>(undefined);
  useEffect(() => {
    let vivo = true;
    const ler = () => supabase.from("app_config" as any).select("valor").eq("chave", "whatsapp_status").maybeSingle()
      .then(({ data }) => { if (vivo) setSt(((data as any)?.valor as StatusWhats) || null); });
    ler();
    const t = setInterval(() => { if (document.visibilityState === "visible") ler(); }, 20000);
    return () => { vivo = false; clearInterval(t); };
  }, []);
  return st;
}

// selo: verde (conectado e respondendo), amarelo (conectado, mas a chave Pedidos desligada), vermelho (desconectado)
export function SeloWhats({ st }: { st: StatusWhats | null | undefined }) {
  if (st === undefined) return <span className="text-xs text-muted-foreground">Verificando o WhatsApp…</span>;
  const recente = !!st && Date.now() - +new Date(st.visto_em) < 150000;
  const ok = recente && st!.conectado;
  const cor = !ok ? "border-red-500/50 bg-red-500/10 text-red-300" : st!.atende ? "border-green-500/50 bg-green-500/10 text-green-300" : "border-amber-500/50 bg-amber-500/10 text-amber-300";
  const bolinha = !ok ? "bg-red-500" : st!.atende ? "bg-green-500 animate-pulse" : "bg-amber-400";
  const texto = !ok
    ? "WhatsApp desconectado — abra o WhatsApp Web no computador com a Passarinho"
    : `WhatsApp conectado${st!.numero ? ` (final ${st!.numero})` : ""} no ${st!.computador || "computador"}` +
      (st!.atende ? " — respondendo" : " — chave Pedidos desligada nele: não responde nem envia");
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${cor}`}>
      <span className={`h-2.5 w-2.5 rounded-full ${bolinha}`} />{texto}
    </span>
  );
}
