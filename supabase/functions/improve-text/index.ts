// Melhora textos com IA. Usado no Painel Admin (notificações) e no robô do WhatsApp (botão "✨ Ajeitar texto").
// 2026-12-19: a chave da Lovable deixou de existir; agora usa o Gemini do Google (uso grátis com limite por dia),
// com a chave no segredo GEMINI_API_KEY do Supabase. Só usuário logado no site pode chamar.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const PROMPTS: Record<string, string> = {
  notificacao:
    "Você é um assistente de redação profissional em português brasileiro. Seu trabalho é melhorar textos de notificações empresariais, tornando-os mais claros, profissionais e objetivos. Mantenha o mesmo sentido e tom, mas melhore a gramática, clareza e impacto. Retorne APENAS o texto melhorado, sem explicações.",
  whatsapp:
    "Você melhora mensagens que um robô de atendimento manda no WhatsApp para clientes da Passarinho Assessoria Bélica (assessoria para CR/CAC, CRAF, autorização de compra de arma, guia de tráfego e cursos de tiro). " +
    "Deixe a mensagem clara, cordial, profissional e fácil de ler no celular: frases curtas, gramática correta, português do Brasil, poucos emojis (no máximo 3) e só ligados ao assunto, como 👋 ✅ 📋 📝 💳 💰 📅 🎯 🙏 😉 (nunca bandeiras, policiais, armas ou emojis sem relação com o texto), e a formatação do WhatsApp (*negrito*, listas com ✅ ou números). " +
    "Mantenha TODAS as informações, valores, datas, nomes, e-mails, links e chaves exatamente como estão; não invente nada. " +
    "Mantenha sem mudar os marcadores entre chaves, como {nome}, {, nome}, {link} e {horario}. " +
    "Retorne APENAS a mensagem pronta, sem explicações e sem aspas.",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    // só quem está logado no site
    const auth = req.headers.get("Authorization") || "";
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !anon || !auth.startsWith("Bearer ")) return json({ error: "Entre no site para usar a IA." }, 401);
    const quem = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
    if (!quem.ok) return json({ error: "Entre no site para usar a IA." }, 401);

    const { text, modo } = await req.json();
    if (!text?.trim()) return json({ error: "Texto vazio" }, 400);
    if (String(text).length > 6000) return json({ error: "Texto grande demais." }, 400);

    const chave = Deno.env.get("GEMINI_API_KEY");
    if (!chave) return json({ error: "Falta a chave do Gemini (GEMINI_API_KEY) no Supabase." }, 500);
    const sistema = PROMPTS[modo] || PROMPTS.notificacao;
    const modelos = [Deno.env.get("GEMINI_MODEL"), "gemini-flash-latest", "gemini-2.5-flash"].filter(Boolean) as string[];

    let ultimoErro = "";
    for (const modelo of modelos) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sistema }] },
          contents: [{ role: "user", parts: [{ text: `Melhore este texto:\n\n${text}` }] }],
          generationConfig: { temperature: 0.6 },
        }),
      });
      if (r.status === 429) return json({ error: "Limite grátis da IA atingido por agora. Tente de novo em alguns minutos." }, 429);
      if (r.status === 404) { ultimoErro = `modelo ${modelo} não encontrado`; continue; } // tenta o próximo modelo
      if (!r.ok) {
        ultimoErro = `${r.status} ${(await r.text()).slice(0, 300)}`;
        console.error("Gemini:", ultimoErro);
        if (r.status === 400 || r.status === 403) return json({ error: "A chave do Gemini foi recusada. Confira o GEMINI_API_KEY no Supabase." }, 500);
        continue;
      }
      const data = await r.json();
      const improved = (data.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text || "").join("").trim()
        .replace(/^["“]|["”]$/g, "").trim();
      if (improved) return json({ improved });
      ultimoErro = "resposta vazia";
    }
    throw new Error("Não consegui melhorar o texto agora (" + ultimoErro + ").");
  } catch (e) {
    console.error("improve-text error:", e);
    return json({ error: (e as Error).message }, 500);
  }
});
