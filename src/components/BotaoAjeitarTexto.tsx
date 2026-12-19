// Botão "✨ Ajeitar texto": manda o texto para a IA (função improve-text, Gemini) e troca pelo texto melhorado,
// com "Desfazer" no aviso (2026-12-19, pedido do usuário para as mensagens do robô do WhatsApp).
import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

// chama a função direto (o supabase.functions.invoke ficava parado nesta tela e o pedido nem saía; 2026-12-19)
const URL_SB = import.meta.env.VITE_SUPABASE_URL as string;
const CHAVE_SB = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const tokenDaSessao = () => {
  try {
    const k = Object.keys(localStorage).find(x => /^sb-.*-auth-token$/.test(x));
    return k ? JSON.parse(localStorage.getItem(k) || "null")?.access_token || "" : "";
  } catch { return ""; }
};

export default function BotaoAjeitarTexto({ texto, mudar, className, claro }: { texto: string; mudar: (t: string) => void; className?: string; claro?: boolean }) {
  const [rodando, setRodando] = useState(false);
  const ajeitar = async () => {
    if (!texto.trim() || rodando) return;
    setRodando(true);
    const antes = texto;
    try {
      const tok = tokenDaSessao();
      const ctrl = new AbortController();
      const limite = setTimeout(() => ctrl.abort(), 45000);
      const resp = await fetch(`${URL_SB}/functions/v1/improve-text`, {
        method: "POST", signal: ctrl.signal,
        // com a chave pública no apikey a função travava (teste 2026-12-19); com o token da sessão responde em ~3 s
        headers: { "Content-Type": "application/json", apikey: tok || CHAVE_SB, Authorization: `Bearer ${tok || CHAVE_SB}` },
        body: JSON.stringify({ text: texto, modo: "whatsapp" }),
      }).finally(() => clearTimeout(limite));
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || (data as any)?.error) { toast.error((data as any)?.error || "Não consegui ajeitar o texto agora."); return; }
      const novo = String((data as any)?.improved || "").trim();
      if (!novo) { toast.error("A IA não devolveu texto."); return; }
      mudar(novo);
      toast.success("Texto ajeitado. Confira e salve.", { action: { label: "Desfazer", onClick: () => mudar(antes) }, duration: 10000 });
    } catch {
      toast.error("Não consegui ajeitar o texto agora.");
    } finally {
      setRodando(false);
    }
  };
  return (
    <button type="button" onClick={ajeitar} disabled={rodando || !texto.trim()} title="A IA deixa o texto mais claro e profissional, com emojis, sem mudar valores e informações"
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40 ${claro ? "border-white/30 text-white hover:bg-white/10" : "border-primary/60 text-primary hover:bg-primary/10"} ${className || ""}`}>
      {rodando ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
      {rodando ? "Ajeitando…" : "Ajeitar texto"}
    </button>
  );
}
