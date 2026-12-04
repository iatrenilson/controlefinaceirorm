import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// Marca da conta (2026-12-04, o usuário vai alugar o sistema): nome e logotipo de quem está logado, usados no menu, nos
// PDFs e nas mensagens e páginas que vão para o cliente final. Sem marca cadastrada (Configurações → Minha marca) vale a
// padrão, a do dono do sistema.
// whatsapp: só números, com DDI 55 (o botão "Dúvidas? WhatsApp" da Carteira do cliente)
export type Marca = { nome: string; logo: string; whatsapp: string; propria: boolean };
export const MARCA_PADRAO: Marca = { nome: "Passarinho Assessoria Bélica", logo: "/logo-passarinho.png", whatsapp: "5592993161828", propria: false };

// conta com marca própria e sem logo enviada: sem logo nenhuma (nunca a do dono do sistema)
const soNumeros = (s?: string | null) => { const d = String(s || "").replace(/\D/g, ""); return d && !d.startsWith("55") ? "55" + d : d; };
const daLinha = (d: { nome?: string | null; logo_url?: string | null; whatsapp?: string | null } | null | undefined): Marca =>
  d && (d.nome || d.logo_url) ? { nome: d.nome || MARCA_PADRAO.nome, logo: d.logo_url || "", whatsapp: soNumeros(d.whatsapp), propria: true } : MARCA_PADRAO;

let cache: Marca | null = null;
let carregando: Promise<Marca> | null = null;
const ouvintes = new Set<(m: Marca) => void>();

export async function carregarMarca(forcar = false): Promise<Marca> {
  if (cache && !forcar) return cache;
  if (carregando && !forcar) return carregando;
  carregando = (async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return MARCA_PADRAO;
      const { data } = await supabase.from("marca_conta" as any).select("nome,logo_url,whatsapp").eq("owner_id", user.id).maybeSingle();
      return daLinha(data as any);
    } catch { return MARCA_PADRAO; }
  })();
  const m = await carregando;
  cache = m; carregando = null;
  ouvintes.forEach(f => f(m));
  return m;
}

// outra conta entrou ou saiu: a marca é lida de novo
supabase.auth.onAuthStateChange(() => { cache = null; carregarMarca(true); });

export function useMarca(): Marca {
  const [m, setM] = useState<Marca>(cache ?? MARCA_PADRAO);
  useEffect(() => {
    ouvintes.add(setM);
    carregarMarca().then(setM);
    return () => { ouvintes.delete(setM); };
  }, []);
  return m;
}

// A conta logada é o admin de verdade (papel "admin" no banco)? O isAdmin das telas também vale para moderador (quem
// aluga o sistema), e o contratado do admin aparecia na conta deles (2026-12-04). Só para o contratado/outorgado
export async function ehAdminDeVerdade(): Promise<boolean> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
    return ((data ?? []) as { role: string }[]).some(r => r.role === "admin");
  } catch { return false; }
}

// Marca do escritório de um cliente, para as páginas que o cliente final abre sem login (Carteira, Acompanhamento)
export async function marcaDoCliente(ref: string, url: string, chave: string): Promise<Marca> {
  try {
    const r = await fetch(`${url}/rest/v1/rpc/marca_do_cliente`, {
      method: "POST", headers: { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_ref: ref }),
    });
    if (!r.ok) return MARCA_PADRAO;
    return daLinha(await r.json());
  } catch { return MARCA_PADRAO; }
}

// Logo em data URL para os PDFs (jsPDF); null sem logo
const logos = new Map<string, string | null>();
export async function logoDataUrl(logo: string): Promise<string | null> {
  if (!logo) return null;
  if (logos.has(logo)) return logos.get(logo)!;
  try {
    const resp = await fetch(logo);
    if (!resp.ok) { logos.set(logo, null); return null; }
    const blob = await resp.blob();
    const url = await new Promise<string | null>(ok => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result as string); fr.onerror = () => ok(null);
      fr.readAsDataURL(blob);
    });
    logos.set(logo, url);
    return url;
  } catch { return null; }
}
