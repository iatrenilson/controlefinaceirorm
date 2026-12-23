// GRU por Pix (2026-12-20, o usuário autorizou criar esta função: "Pode criar").
// Igual ao UseCAC: a tela "GRU por Pix" manda os dados lidos do PDF da GRU e esta função pede o Pix ao PagTesouro
// (Tesouro Nacional) pelos mesmos 3 passos do formulário oficial: iniciacao-pagamento → dados-pagamento →
// meios-pagamento/pix. Devolve o Pix copia e cola e o QR Code. Nada é pago aqui: só gera o código.
// Aberta também para quem não está logado (2026-12-20, o usuário: "Quero aberta", página /gru): sem login, só aceita
// pedidos vindos do nosso site e no máximo 8 Pix a cada 10 minutos por IP.
// Também diz se um Pix já foi pago (2026-12-23, pedido do usuário): { consultar: [código da cobrança] }, só para quem está
// logado. É o mesmo endereço que o app do banco abre ao ler o Pix; a resposta traz a situação (ATIVA, CONCLUIDA...).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const TESOURO = "https://pagtesouro.tesouro.gov.br";
const SERVICOS = new Set(["000835"]); // Exército TFPC (UG 167086, código 11300-0)

const so = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const iso = (br: unknown) => { const m = String(br ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const num = (v: unknown) => (Number(v) > 0 ? Number(v) : null);
const ler = async (r: Response) => { const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
// deno-lint-ignore no-explicit-any
const erroTesouro = (j: any) => (Array.isArray(j) ? j.map((x) => x?.descricao).filter(Boolean).join("; ") : (j?.descricao || j?.message || "")) || "";
const SITES = ["https://rwinvestimentos.com.br", "https://iatrenilson.github.io"];
const LIMITE = 8, JANELA = 10 * 60 * 1000;
const pedidosPorIp = new Map<string, number[]>();
const passouDoLimite = (ip: string) => {
  const agora = Date.now();
  const lista = (pedidosPorIp.get(ip) || []).filter((t) => agora - t < JANELA);
  if (lista.length >= LIMITE) { pedidosPorIp.set(ip, lista); return true; }
  lista.push(agora); pedidosPorIp.set(ip, lista);
  if (pedidosPorIp.size > 5000) pedidosPorIp.clear();
  return false;
};
// Situação de uma cobrança no Tesouro. "?" = não deu para saber agora (nunca vira "não paga")
const consultarCobranca = async (codigo: string) => {
  try {
    const r = await fetch(`https://apipix.tesouro.gov.br/v2/cobv/${codigo}`, { signal: AbortSignal.timeout(15000), redirect: "error" });
    const partes = (await r.text()).trim().split(".");
    if (!r.ok || partes.length !== 3) return "?";
    const b64 = partes[1].replace(/-/g, "+").replace(/_/g, "/");
    const status = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))))?.status;
    return status === "CONCLUIDA" ? "paga" : status === "ATIVA" ? "aguardando" : /^REMOVIDA/.test(status || "") ? "cancelada" : "?";
  } catch { return "?"; }
};
const cab = { "Content-Type": "application/json", Accept: "application/json" };

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const auth = req.headers.get("Authorization") || "";
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
    let logado = false;
    if (url && anon && auth.startsWith("Bearer ")) {
      const quem = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
      logado = quem.ok;
    }
    if (!logado) {
      const origem = req.headers.get("Origin") || "";
      if (!SITES.includes(origem)) return json({ ok: false, erro: "Use a página da GRU por Pix no nosso site." }, 403);
      const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "sem-ip";
      if (passouDoLimite(ip)) return json({ ok: false, erro: "Muitos pedidos seguidos. Espere alguns minutos e tente de novo." }, 429);
    }

    const corpo = await req.json();
    if (Array.isArray(corpo?.consultar)) {
      if (!logado) return json({ ok: false, erro: "Entre no sistema para consultar." }, 403);
      const codigos = [...new Set(corpo.consultar.map(String))].filter((c) => /^[A-Za-z0-9_-]{20,80}$/.test(c as string)).slice(0, 20) as string[];
      const situacoes = await Promise.all(codigos.map(async (c) => [c, await consultarCobranca(c)]));
      return json({ ok: true, situacoes: Object.fromEntries(situacoes) });
    }
    const d = corpo?.dados || {};
    const servico = so(d.servico).padStart(6, "0");
    if (!SERVICOS.has(servico)) return json({ ok: false, erro: "Esta GRU ainda não é aceita para Pix." });
    if (!so(d.cpf) || !String(d.nome || "").trim() || !(Number(d.principal) > 0)) return json({ ok: false, erro: "faltam dados da GRU" });
    const comp = String(d.competencia || "").match(/^(\d{2})\/(\d{4})$/);

    const r1 = await fetch(`${TESOURO}/api/gru/portal/iniciacao-pagamento`, { method: "POST", headers: cab,
      body: JSON.stringify({ codigoServico: servico, cpfCnpjContribuinte: so(d.cpf), nomeContribuinte: String(d.nome).trim().toUpperCase(),
        numeroReferencia: so(d.referencia) || null, competencia: comp ? `${comp[2]}-${comp[1]}-01` : null, vencimento: iso(d.vencimento),
        valorPrincipal: Number(d.principal), descontosAbatimentos: num(d.desconto), moraMulta: num(d.mora), jurosEncargos: num(d.juros) }) });
    const j1 = await ler(r1);
    if (!r1.ok || !j1?.proximaUrl) return json({ ok: false, erro: "O Tesouro recusou a GRU" + (erroTesouro(j1) ? ": " + erroTesouro(j1) : ` (${r1.status})`) });
    const idSessao = (String(j1.proximaUrl).match(/idSessao=([\w-]+)/) || [])[1];
    if (!idSessao) return json({ ok: false, erro: "O Tesouro não devolveu a sessão de pagamento" });

    const r2 = await fetch(`${TESOURO}/api/pagamentos/dados-pagamento?idSessao=${idSessao}`, { headers: { Accept: "application/json" } });
    const j2 = await ler(r2);
    const r3 = await fetch(`${TESOURO}/api/pagamentos/meios-pagamento/pix`, { method: "POST", headers: cab,
      body: JSON.stringify({ idSessao, informacoesAdicionais: [{ nome: "Origem", valor: "PagTesouro" }, { nome: "Serviço", valor: j2?.descricao || "" }] }) });
    const j3 = await ler(r3);
    if (!r3.ok || !j3?.conteudo) return json({ ok: false, erro: "O Tesouro não gerou o Pix" + (erroTesouro(j3) ? ": " + erroTesouro(j3) : ` (${r3.status})`), proximaUrl: j1.proximaUrl });
    return json({ ok: true, conteudo: j3.conteudo, imagem: j3.imagem || "", validade: j3.dataExpiracao || "", idPagamento: j1.idPagamento || "" });
  } catch (e) {
    return json({ ok: false, erro: "Sem resposta do Tesouro: " + String((e as Error)?.message || e) }, 502);
  }
});
