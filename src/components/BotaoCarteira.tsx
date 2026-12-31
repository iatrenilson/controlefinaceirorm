import { useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Wallet, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { MenuCarteira } from "@/components/MenuCarteira";
import { ClientePainel, PainelCarteira } from "@/components/PainelCarteira";

// Botão da carteira digital no card do cliente (Clientes Armas): o mesmo menu dos três pontinhos do CAC em Dia, e "Editar"
// abre a mesma tela ali mesmo, sem sair de Clientes Armas (2026-12-30).
// Sem carteira ainda (nenhuma com o mesmo CPF), oferece criar uma já com o cliente escolhido.
export function BotaoCarteira({ carteiraId: idDaCarteira, clienteId, pequeno }: { carteiraId?: string; clienteId: string; pequeno?: boolean }) {
  const navigate = useNavigate();
  const [c, setC] = useState<ClientePainel | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [editando, setEditando] = useState(false);
  const [excluida, setExcluida] = useState<string | null>(null);
  const carteiraId = idDaCarteira === excluida ? undefined : idDaCarteira;
  const tam = pequeno ? "h-6 w-6" : "h-7 w-7";
  const icone = pequeno ? "h-3 w-3" : "h-3.5 w-3.5";

  const ler = async () => {
    if (!carteiraId) return;
    setFalhou(false);
    const [cli, docs] = await Promise.all([
      supabase.from("carteira_clientes").select("id, codigo, nome, telefone, cpf, senha_gov, paga_ate" as never).eq("id", carteiraId).maybeSingle(),
      supabase.from("carteira_docs" as never).select("*").eq("carteira_cliente_id", carteiraId),
    ]);
    if (cli.error || docs.error || !cli.data) { setFalhou(true); return; }
    setC({ ...(cli.data as unknown as ClientePainel), docs: (docs.data ?? []) as unknown as ClientePainel["docs"] });
  };
  const mudar = (m: Partial<ClientePainel>) => setC(a => (a ? { ...a, ...m } : a));

  return (
    <span className="contents" onClick={e => e.stopPropagation()}>
      <DropdownMenu onOpenChange={aberto => { if (aberto) ler(); }}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost" size="icon"
            className={`${tam} ${carteiraId ? "text-primary hover:text-primary" : "text-muted-foreground hover:text-primary"}`}
            title={carteiraId ? "CAC em Dia" : "CAC em Dia (ainda não criado)"}
          >
            <Wallet className={icone} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {!carteiraId ? (
            <DropdownMenuItem onSelect={() => navigate(`/carteira-digital?novo=${clienteId}`)} className="gap-2">
              <Plus className="h-3.5 w-3.5" />Criar o CAC em Dia
            </DropdownMenuItem>
          ) : c?.id === carteiraId ? (
            <MenuCarteira c={c} guias={c.docs?.filter(d => d.tipo === "gt").length ?? 0}
              onEditar={() => setEditando(true)} onOrdem={() => navigate(`/carteira-digital?ordem=${carteiraId}`)}
              onDias={paga_ate => mudar({ paga_ate })} onExcluida={() => { setExcluida(carteiraId); setC(null); toast.info("O cliente continua em Clientes Armas."); }} />
          ) : (
            <DropdownMenuItem disabled>{falhou ? "Não consegui abrir. Tente de novo." : "Abrindo…"}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {editando && c && createPortal(<PainelCarteira cliente={c} onMudou={mudar} onClose={() => setEditando(false)} />, document.body)}
    </span>
  );
}
