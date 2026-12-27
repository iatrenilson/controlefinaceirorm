import { FolderOpen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

// Ícone de pasta no card do cliente (Clientes Armas, pedido do usuário em 2026-12-26): abre no Windows a pasta do cliente
// em "Meu Drive\Clientes". O site não pode abrir pastas sozinho: quem abre é o programinha de scripts/abrir-pasta,
// instalado no computador dele (endereço passarinho-pasta:). Só para o administrador e só no Windows.
export const podeAbrirPasta = (isAdmin: boolean) => isAdmin && /Windows NT/.test(navigator.userAgent);

const primeiroNome = (nome: string) =>
  nome.replace(/\([^)]*\)/g, " ").trim().split(/\s+/)[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

// nomes: todos os clientes. Muitas pastas têm só o primeiro nome; se ele é único na lista, a pasta abre sem perguntar.
export function BotaoPasta({ nome, nomes, pequeno }: { nome: string; nomes: string[]; pequeno?: boolean }) {
  const abrir = () => {
    const p = primeiroNome(nome);
    const unico = nomes.filter(n => primeiroNome(n) === p).length <= 1;
    // o Windows abre a pasta (ou o navegador pergunta) e esta página perde o foco; se nada acontecer, falta o programinha
    let abriu = false;
    const saiu = () => { abriu = true; };
    window.addEventListener("blur", saiu, { once: true });
    setTimeout(() => {
      window.removeEventListener("blur", saiu);
      if (!abriu && document.hasFocus()) toast.error("A pasta não abriu? Falta instalar o programinha de pastas neste computador.");
    }, 6000);
    window.location.href = `passarinho-pasta:?u=${unico ? 1 : 0}&n=${encodeURIComponent(nome)}`;
  };
  return (
    <Button variant="ghost" size="icon" title="Abrir a pasta do cliente no Windows" aria-label="Abrir a pasta do cliente"
      onClick={abrir} className={`${pequeno ? "h-6 w-6" : "h-7 w-6"} text-amber-400 hover:text-amber-300`}>
      <FolderOpen className={pequeno ? "h-3 w-3" : "h-3.5 w-3.5"} />
    </Button>
  );
}
