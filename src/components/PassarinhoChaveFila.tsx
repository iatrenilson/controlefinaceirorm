import { useEffect, useState } from "react";

// Chave "Atender pedidos dos clientes neste computador" no topo do site (2026-11-29, o usuário pediu): verde = ligada,
// vermelha = desligada. É a mesma opção do popup da Passarinho (chrome.storage filaDesligada), lida e trocada pela
// ponte (site-ponte.js, Passarinho 3.80+) através de <html data-passarinho-fila> e da mensagem "filaSet".
export default function PassarinhoChaveFila() {
  const ler = () => document.documentElement.dataset.passarinhoFila as "on" | "off" | undefined;
  const [estado, setEstado] = useState(ler);

  useEffect(() => {
    const obs = new MutationObserver(() => setEstado(ler()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-passarinho-fila"] });
    setEstado(ler());
    return () => obs.disconnect();
  }, []);

  if (!estado) return null; // sem Passarinho (ou versão antiga) neste navegador
  const ligado = estado === "on";
  const trocar = () => window.postMessage({ passarinho: "filaSet", ligado: !ligado }, location.origin);

  return (
    <button type="button" role="switch" aria-checked={ligado} onClick={trocar}
      title={ligado
        ? "Este computador ATENDE os pedidos dos clientes (celular). Clique para desligar."
        : "Este computador NÃO atende os pedidos dos clientes (celular). Clique para ligar. O \"Consultar todos\" funciona no computador onde você apertar."}
      className="flex items-center gap-1.5 rounded-full px-1.5 py-1 hover:bg-muted/50">
      <span className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${ligado ? "bg-emerald-500" : "bg-red-500"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${ligado ? "left-[18px]" : "left-0.5"}`} />
      </span>
      <span className={`hidden sm:inline text-[11px] font-semibold leading-tight ${ligado ? "text-emerald-400" : "text-red-400"}`}>
        Pedidos<br />{ligado ? "ligado" : "desligado"}
      </span>
    </button>
  );
}
