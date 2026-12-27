import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { whatsappUrl } from "@/lib/constants";

// Ícone do WhatsApp no card do cliente (Clientes Armas, pedido do usuário em 2026-12-26): abre direto a conversa com a
// pessoa, sem mensagem escrita. No computador abre o WhatsApp Web; no celular, o aplicativo. Sem telefone completo
// (com DDD) o clique avisa e abre o cadastro para pôr o número. Sempre no verde do WhatsApp (balão verde, telefone branco): o cinza parecia apagado.
// Com a Passarinho (10.17+) a conversa abre no WhatsApp Web que já está aberto: uma aba nova parava no aviso "o WhatsApp
// está aberto em outra janela".
function abrirPelaPassarinho(tel: string) {
  const [a, b] = (document.documentElement.dataset.passarinho || "0").split(".").map(Number);
  if (!(a > 10 || (a === 10 && b >= 17))) return false;
  const ouvir = (e: MessageEvent) => {
    if (e.source !== window || e.data?.passarinho !== "abrirWhatsResp") return;
    window.removeEventListener("message", ouvir);
    if (!e.data.ok) toast.error(`Não consegui abrir a conversa: ${e.data.erro || "tente de novo"}`);
  };
  window.addEventListener("message", ouvir);
  setTimeout(() => window.removeEventListener("message", ouvir), 20000);
  window.postMessage({ passarinho: "abrirWhats", tel }, window.location.origin);
  return true;
}

export function BotaoWhatsApp({ nome, telefone, pequeno, onSemTelefone }: { nome: string; telefone?: string; pequeno?: boolean; onSemTelefone?: () => void }) {
  const n = (telefone || "").replace(/\D/g, "");
  const ok = n.length === 10 || n.length === 11;
  const abrir = () => {
    if (!ok) {
      toast.error(`${nome} está sem telefone no cadastro. Coloque o número com DDD e salve.`);
      return onSemTelefone?.();
    }
    if (!abrirPelaPassarinho("55" + n)) window.open(whatsappUrl("55" + n), "_blank", "noopener");
  };
  return (
    <Button variant="ghost" size="icon" title={ok ? "Abrir conversa no WhatsApp" : "Sem telefone cadastrado"}
      aria-label="Abrir conversa no WhatsApp" onClick={abrir}
      className={pequeno ? "h-6 w-6" : "h-7 w-6"}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className={pequeno ? "h-3.5 w-3.5" : "h-4 w-4"}>
        <path fill="#25d366" d="M20.463 3.488A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
        <path fill="#fff" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
      </svg>
    </Button>
  );
}
