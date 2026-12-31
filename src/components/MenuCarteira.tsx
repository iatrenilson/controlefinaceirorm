// Menu do CAC em Dia, igual nas duas telas: três pontinhos do cartão (CAC em Dia) e ícone da carteira (Clientes Armas)
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { linkCarteira, mensagemCarteira } from "@/lib/linkCarteira";
import { useMarca } from "@/lib/marca";
import { CarteiraDias, Validade, diaCarteira, estaPaga, excluirCarteira, liberar30, mudarDias, zerarDias } from "@/lib/acoesCarteira";

export function MenuCarteira({ c, guias, onEditar, onOrdem, onDias, onExcluida }: {
  c: CarteiraDias & { codigo?: string | null }; guias: number;
  onEditar: () => void; onOrdem: () => void; onDias: (pagaAte: string | null) => void; onExcluida: () => void;
}) {
  const marca = useMarca();
  const paga = estaPaga(c), link = linkCarteira(c.codigo || c.id);
  const dias = (f: (c: CarteiraDias) => Promise<Validade>) => async () => { const v = await f(c); if (v !== undefined) onDias(v); };
  const copiar = () => navigator.clipboard.writeText(mensagemCarteira(link, marca.nome))
    .then(() => toast.success("Link da carteira copiado, com o aviso para instalar e ativar as notificações!"))
    .catch(() => toast.error("Não consegui copiar o link."));
  return (
    <>
      <DropdownMenuLabel className={paga ? "text-green-400" : "text-red-400"}>{paga ? `Paga até ${diaCarteira(c.paga_ate!)}` : "Não paga"}</DropdownMenuLabel>
      <DropdownMenuItem onSelect={onEditar}>Editar carteira</DropdownMenuItem>
      <DropdownMenuItem onSelect={copiar}>Copiar link</DropdownMenuItem>
      <DropdownMenuItem asChild><a href={link} target="_blank" rel="noopener noreferrer">Ver como o cliente vê</a></DropdownMenuItem>
      {guias > 1 && <DropdownMenuItem onSelect={onOrdem}>Mudar a ordem das guias</DropdownMenuItem>}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={dias(liberar30)}>Liberar mais 30 dias</DropdownMenuItem>
      <DropdownMenuItem onSelect={dias(mudarDias)}>Dar ou tirar dias…</DropdownMenuItem>
      {paga && <DropdownMenuItem onSelect={dias(zerarDias)}>Zerar os dias</DropdownMenuItem>}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={async () => { if (await excluirCarteira(c)) onExcluida(); }} className="text-red-400 focus:text-red-400">Excluir carteira</DropdownMenuItem>
    </>
  );
}
