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

// não deu para saber de quem é o cliente (sem internet na primeira vez): página sem logo, nunca a do dono do sistema
export const MARCA_NEUTRA: Marca = { nome: "Carteira CAC", logo: "", whatsapp: MARCA_PADRAO.whatsapp, propria: true };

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
// null: não deu para saber (sem internet, servidor fora) — quem chama fica com a última marca guardada, em vez de
// trocar pela padrão (a carteira de um cliente da JB abria com a logo da Passarinho, 2026-12-04)
export async function marcaDoCliente(ref: string, url: string, chave: string): Promise<Marca | null> {
  try {
    const r = await fetch(`${url}/rest/v1/rpc/marca_do_cliente`, {
      method: "POST", headers: { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_ref: ref }),
      signal: AbortSignal.timeout?.(8000), // a página espera a marca para abrir: não pode ficar presa aqui
    });
    if (!r.ok) return null;
    return daLinha(await r.json());
  } catch { return null; }
}

// Ícone do aplicativo instalado (tela de início do celular) com a logo da marca: quadrado 512x512, fundo escuro, a
// logo inteira no meio (o celular corta as bordas). null se a logo não carregar — aí fica o ícone padrão do site
export function iconeDaMarca(logo: string): Promise<string | null> {
  return new Promise(ok => {
    if (!logo) return ok(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const T = 512, c = document.createElement("canvas");
        c.width = c.height = T;
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, T, T);
        const util = T * 0.8, esc = Math.min(util / img.naturalWidth, util / img.naturalHeight);
        const w = img.naturalWidth * esc, h = img.naturalHeight * esc;
        ctx.drawImage(img, (T - w) / 2, (T - h) / 2, w, h);
        ok(c.toDataURL("image/png"));
      } catch { ok(null); }
    };
    img.onerror = () => ok(null);
    img.src = logo;
  });
}

// Ícone para instalar: o da Passarinho só na marca padrão; conta com marca própria usa a logo dela ou, sem logo, a
// primeira letra do nome (2026-12-21: cliente do Clarindo via a logo da Passarinho ao abrir)
export async function iconeInstalar(marca: Marca): Promise<string> {
  const padrao = `${window.location.origin}/carteira-icon5.png`;
  if (!marca.propria) return padrao;
  const daLogo = await iconeDaMarca(marca.logo);
  if (daLogo) return daLogo;
  const T = 512, c = document.createElement("canvas");
  c.width = c.height = T;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, T, T);
  ctx.fillStyle = "#d4a730"; ctx.font = "bold 280px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText((marca.nome.trim()[0] || "C").toUpperCase(), T / 2, T / 2 + 16);
  return c.toDataURL("image/png");
}

// Site instalado como aplicativo por uma conta parceira: nome e logo dela. O Android abre os links do site (a carteira
// do cliente, por exemplo) dentro do aplicativo instalado, com a logo dele na abertura.
// Ficha (manifesto) fixa do aplicativo do site com a marca do parceiro: public/app-marca/<conta>.json. Tem a mesma
// identidade ("/") do aplicativo "Passarinho", então o Android troca sozinho o nome e a logo de quem já tinha instalado,
// sem reinstalar (2026-12-21: "tem cliente muito leigo"). null: conta sem ficha, ou que trocou de logo depois dela
export async function fichaDoParceiro(marca: Marca): Promise<string | null> {
  const conta = marca.propria && /\/marcas\/([0-9a-f-]{36})\//.exec(marca.logo)?.[1];
  if (!conta) return null;
  try {
    const url = `${window.location.origin}/app-marca/${conta}.json`;
    const r = await fetch(url);
    return r.ok && (await r.json()).description === marca.logo ? url : null;
  } catch { return null; }
}

export async function usarAppDaMarca(marca: Marca): Promise<void> {
  if (!marca.propria) return;
  const icone = await iconeInstalar(marca);
  const o = window.location.origin;
  const url = await fichaDoParceiro(marca) ?? URL.createObjectURL(new Blob([JSON.stringify({
    name: marca.nome, short_name: marca.nome, id: `${o}/`, start_url: `${o}/`, scope: `${o}/`, display: "standalone",
    background_color: "#0b0908", theme_color: "#d4a730",
    icons: [{ src: icone, sizes: "192x192", type: "image/png", purpose: "any" }, { src: icone, sizes: "512x512", type: "image/png", purpose: "any" }],
  })], { type: "application/manifest+json" }));
  document.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  const l = document.createElement("link"); l.rel = "manifest"; l.href = url; document.head.appendChild(l);
  document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(i => { i.href = icone; });
  const t = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]'); if (t) t.content = marca.nome;
}

// Páginas do cliente (Carteira, Acompanhamento) de uma conta com logo própria: troca o ícone da aba, o do iPhone e o do
// aplicativo instalado (manifesto) pela logo dela, no lugar do da Passarinho
export async function usarIconeDaMarca(marca: Marca) {
  if (!marca.propria || !marca.logo) return;
  const icone = await iconeDaMarca(marca.logo);
  if (!icone) return;
  document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(l => { l.href = icone; });
  for (const l of Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="manifest"]'))) {
    if (!l.href.startsWith("blob:")) continue;
    try {
      const m = await (await fetch(l.href)).json();
      m.icons = [{ src: icone, sizes: "192x192", type: "image/png", purpose: "any" },
                 { src: icone, sizes: "512x512", type: "image/png", purpose: "any" }];
      l.href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: "application/manifest+json" }));
    } catch { /* fica o ícone padrão */ }
  }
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
