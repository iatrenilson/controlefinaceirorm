import { versaoMaior } from "@/lib/pastaPassarinho";

// versão mais nova da Passarinho para o Firefox, a mesma lista que o próprio Firefox lê para se atualizar (publicar-firefox.mjs)
export async function versaoFirefox(): Promise<{ versao: string; xpi: string } | null> {
  const j = await (await fetch("/passarinho/updates.json", { cache: "no-store" })).json();
  const lista = (Object.values(j?.addons ?? {})[0] as { updates?: { version: string; update_link: string }[] })?.updates ?? [];
  const u = [...lista].sort((a, b) => (versaoMaior(a.version, b.version) ? -1 : 1))[0];
  return u ? { versao: u.version, xpi: u.update_link.replace(/^https?:\/\/[^/]+/, "") } : null;
}
