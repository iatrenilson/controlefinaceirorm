// Gera o Pix de uma GRU. Usado pela tela "GRU por Pix" e pela Passarinho, quando se baixa a GRU no Portal PF
// (2026-12-27, o usuário: "quando eu apertar em baixar GRU, já gera o código Pix").
import { cobrancaDoPix, guardarGru, procurarGru, type GruGuardada } from "@/lib/gruGuardadas";
import { lerGru, servicoDaGru, type DadosGru } from "@/lib/lerGru";
import { supabase } from "@/integrations/supabase/client";
import { chamarPasta } from "@/lib/pastaCliente";
import { ehAdminDeVerdade } from "@/lib/marca";

// Falha de conexão chega em inglês técnico: o usuário pediu em português claro (2026-12-23)
export const erroClaro = (m: string) =>
  /^Sem resposta do Tesouro/i.test(m) ? "O site do Tesouro não está respondendo no momento. Nada foi cobrado. Tente de novo daqui a pouco."
  : /failed to fetch|networkerror|load failed/i.test(m) ? "Sem conexão com a internet. Confira e tente de novo."
  : m;

export const totalDaGru = (g: DadosGru) => g.principal - g.desconto - g.deducoes + g.mora + g.juros + g.acrescimos;

export const bloqueioDaGru = (g: DadosGru) =>
  !servicoDaGru(g) ? "Esta GRU ainda não é atendida aqui. Por enquanto: Taxa de Fiscalização de Produtos Controlados do Exército (código 11300-0, UG 167086)."
    : g.deducoes || g.acrescimos ? "Esta GRU tem \"outras deduções ou acréscimos\", que o PagTesouro não aceita neste serviço."
    : !g.cpf || !g.nome.trim() || !g.referencia || !g.principal ? "Preencha CPF/CNPJ, nome, número de referência e valor." : "";

export const dadosParaTesouro = (g: DadosGru) => ({ servico: servicoDaGru(g)?.servico ?? "", cpf: g.cpf, nome: g.nome.trim(), referencia: g.referencia,
  competencia: g.competencia, vencimento: g.vencimento, principal: g.principal, desconto: g.desconto, mora: g.mora, juros: g.juros });

export type Pix = { conteudo: string; imagem: string; validade: string };
// A função gru-pix (servidor do sistema) pede o Pix ao PagTesouro. Sem login vai com a chave pública (página aberta /gru)
export async function pedirPix(g: DadosGru): Promise<Pix> {
  const k = Object.keys(localStorage).find(x => /^sb-.*-auth-token$/.test(x));
  const tok = k ? JSON.parse(localStorage.getItem(k) || "null")?.access_token || "" : "";
  const chave = tok || (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gru-pix`, { method: "POST", signal: ctl.signal,
      headers: { "Content-Type": "application/json", apikey: chave, ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify({ dados: dadosParaTesouro(g) }) });
    const j = await r.json().catch(() => null);
    if (!j?.ok || !j.conteudo) throw new Error(j?.erro || `Não consegui gerar o Pix agora (${r.status}).`);
    return { conteudo: j.conteudo, imagem: j.imagem || "", validade: j.validade || "" };
  } catch (e) {
    throw new Error((e as Error)?.name === "AbortError" ? "O Tesouro demorou para responder. Tente de novo ou abra no PagTesouro." : erroClaro(String((e as Error)?.message || e)));
  } finally { clearTimeout(t); }
}

export const guardarPix = (g: DadosGru, p: Pix): Promise<GruGuardada> => guardarGru({ cpf: g.cpf, nome: g.nome, referencia: g.referencia,
  vencimento: g.vencimento, valor: totalDaGru(g), cobranca: cobrancaDoPix(p.conteudo), conteudo: p.conteudo, imagem: p.imagem || null, validade: p.validade || null });

// A GRU baixada no Portal PF vai sozinha para a pasta do cliente (2026-12-27, o usuário pediu). Vale o nome do cadastro,
// achado pelo CPF: é por ele que as pastas são procuradas. Só na conta do administrador, no Windows.
async function gruParaPasta(g: DadosGru, arquivo: string): Promise<boolean> {
  if (!/Windows NT/.test(navigator.userAgent) || !/^GRU-[\w-]+\.pdf$/i.test(arquivo) || !(await ehAdminDeVerdade())) return false;
  const { data } = await (supabase as any).from("declaracao_clientes").select("nome, cpf");
  const lista = (data ?? []) as { nome: string; cpf: string | null }[];
  const nome = lista.find(c => (c.cpf ?? "").replace(/\D/g, "") === g.cpf)?.nome || g.nome;
  if (!nome.trim()) return false;
  chamarPasta(nome, `&a=guardar&s=0&f=${encodeURIComponent(arquivo)}`, lista.map(c => c.nome));
  return true;
}

// Tudo de uma vez, para a Passarinho: lê o PDF, confere se já foi paga ou se já tem Pix valendo, e só então gera.
// arquivo: nome com que a GRU foi baixada; com ele, o PDF sai de Downloads para a pasta do cliente.
export async function pixDoPdf(dataUrl: string, arquivo = "") {
  // getSession renova o login vencido antes de usar
  if (!(await supabase.auth.getSession()).data.session) return { ok: false, semLogin: true, erro: "Entre no sistema (rwinvestimentos.com.br) e baixe a GRU de novo." };
  const blob = await (await fetch(dataUrl)).blob();
  const g = await lerGru(new File([blob], "gru.pdf", { type: "application/pdf" })).catch(() => null);
  if (!g || (!g.cpf && !g.principal && !g.codigo)) return { ok: false, erro: "Não consegui ler esta GRU." };
  const pasta = arquivo ? await gruParaPasta(g, arquivo).catch(() => false) : false;
  const dados = { nome: g.nome, valor: totalDaGru(g), vencimento: g.vencimento, pasta };
  const bloqueio = bloqueioDaGru(g);
  if (bloqueio) return { ok: false, erro: bloqueio, ...dados };
  // sem conseguir conferir, não gera: outro Pix da mesma GRU poderia ser pago duas vezes
  let antes: GruGuardada | null;
  try { antes = await procurarGru(g.cpf, g.referencia); }
  catch { return { ok: false, erro: "Não consegui conferir se esta GRU já foi paga. Tente de novo.", ...dados }; }
  if (antes?.situacao === "paga") return { ok: true, paga: true, ...dados };
  if (antes) return { ok: true, ...dados, conteudo: antes.conteudo || "", imagem: antes.imagem || "", validade: antes.validade || "" };
  try {
    const p = await pedirPix(g);
    let guardado = true;
    await guardarPix(g, p).catch(() => { guardado = false; });
    return { ok: true, ...dados, ...p, guardado };
  } catch (e) { return { ok: false, erro: String((e as Error)?.message || e), ...dados }; }
}
