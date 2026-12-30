// CAC em Dia: renovação automática no cartão, pela assinatura do Mercado Pago (2026-12-30, o usuário pediu).
// Usado pela create-payment (criar, conferir, cancelar) e pelo mp-webhook (aviso de cobrança). O cartão é digitado na
// página do Mercado Pago; aqui só fica o número da assinatura. O fetch vem de fora para dar para testar sem cobrar ninguém.
// deno-lint-ignore-file no-explicit-any
export const DIAS = 30;
const DIA = 86400000;
// A cobrança cai uns 2 dias antes de vencer: se o cartão for recusado, dá tempo de o Mercado Pago tentar de novo antes de
// a carteira bloquear. Quem começa sem carteira paga ganha esses 2 dias na primeira cobrança.
export const FOLGA = 2;

type Mp = (caminho: string, init?: { method?: string; corpo?: unknown }) => Promise<{ ok: boolean; status: number; json: any }>;
export const mercadoPago = (token: string, f: typeof fetch = fetch): Mp => async (caminho, init = {}) => {
  const r = await f(`https://api.mercadopago.com${caminho}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(init.corpo ? { body: JSON.stringify(init.corpo) } : {}),
  });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => null) };
};

// quando a 1ª cobrança acontece: carteira já paga = perto do vencimento; senão, na hora
export function inicioDaCobranca(pagaAte: string | null | undefined, agora: number): string | null {
  const t = pagaAte ? Date.parse(pagaAte) - FOLGA * DIA : NaN;
  return t > agora + 3600000 ? new Date(t).toISOString() : null;
}
export const emailValido = (e: unknown) => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(String(e ?? "").trim()) && String(e).length <= 120;

export async function criarAssinatura(sb: any, mp: Mp, cart: { id: string; paga_ate?: string | null }, ref: string, email: string, valor: number, agora = Date.now()) {
  const { data: antigas } = await sb.from("carteira_assinaturas").select("*").eq("carteira_id", cart.id).in("status", ["pending", "authorized", "paused"]);
  for (const a of (antigas ?? []).filter((x: any) => x.status === "authorized")) {
    // já tem cartão: só troca se a carteira venceu (cobrança recusada), e nunca com uma cobrança recente ainda em análise
    const paga = Date.parse(cart.paga_ate ?? "") > agora;
    if (paga || agora - Date.parse(a.criado_em) < DIA || (await conferirAssinatura(sb, mp, a)).liberou > 0) return { ok: false, erro: "ja_tem" };
  }
  // link aberto antes e não usado: desliga, para o cliente nunca ficar com duas cobranças
  for (const a of antigas ?? []) {
    const c = await cancelar(sb, mp, a);
    if (!c) return { ok: false, erro: "mp" };
  }
  const comeca = inicioDaCobranca(cart.paga_ate, agora);
  const r = await mp("/preapproval", { method: "POST", corpo: {
    reason: "CAC em Dia - Passarinho Assessoria Bélica",
    external_reference: `carteira:${cart.id}`,
    payer_email: email,
    back_url: `https://rwinvestimentos.com.br/carteira/${ref}`,
    auto_recurring: { frequency: DIAS, frequency_type: "days", transaction_amount: valor, currency_id: "BRL", ...(comeca ? { start_date: comeca } : {}) },
    status: "pending",
  } });
  if (!r.ok || !r.json?.id || !r.json?.init_point) { console.error("MP assinatura:", r.status, JSON.stringify(r.json)?.slice(0, 400)); return { ok: false, erro: "mp" }; }
  const { error } = await sb.from("carteira_assinaturas").insert({ carteira_id: cart.id, tipo: "cartao", provedor_id: String(r.json.id), status: "pending", link: r.json.init_point, email, comeca_em: comeca });
  if (error) { // sem guardar, ninguém acompanharia a cobrança: desfaz
    console.error("guardar assinatura:", error.message);
    await mp(`/preapproval/${r.json.id}`, { method: "PUT", corpo: { status: "cancelled" } });
    return { ok: false, erro: "banco" };
  }
  return { ok: true, link: r.json.init_point, comeca };
}

export async function cancelar(sb: any, mp: Mp, a: { id: string; provedor_id: string }): Promise<boolean> {
  const r = await mp(`/preapproval/${a.provedor_id}`, { method: "PUT", corpo: { status: "cancelled" } });
  if (!r.ok) { // já estava cancelada no Mercado Pago?
    const g = await mp(`/preapproval/${a.provedor_id}`);
    if (g.json?.status !== "cancelled") { console.error("cancelar assinatura:", r.status); return false; }
  }
  const { error } = await sb.from("carteira_assinaturas").update({ status: "cancelled", atualizado_em: new Date().toISOString() }).eq("id", a.id);
  return !error;
}

// pergunta ao Mercado Pago como está a assinatura e libera os 30 dias de cada cobrança aprovada. O banco nunca conta o
// mesmo pagamento duas vezes, então pode conferir quantas vezes for.
export async function conferirAssinatura(sb: any, mp: Mp, a: any): Promise<{ status: string; liberou: number }> {
  const p = await mp(`/preapproval/${a.provedor_id}`);
  if (!p.ok || p.json?.external_reference !== `carteira:${a.carteira_id}`) return { status: a.status, liberou: 0 };
  const status = String(p.json.status);
  const l = await mp(`/authorized_payments/search?preapproval_id=${encodeURIComponent(a.provedor_id)}&limit=15`);
  const aprovados = (l.json?.results ?? []).filter((x: any) => String(x.preapproval_id) === a.provedor_id && x.payment?.id && x.payment.status === "approved")
    .sort((x: any, y: any) => Date.parse(x.debit_date) - Date.parse(y.debit_date));
  let liberou = 0;
  const { data: c } = await sb.from("carteira_clientes").select("pagamentos").eq("id", a.carteira_id).maybeSingle();
  const contados = new Set((c?.pagamentos ?? []).map(String));
  const nenhum = !(c?.pagamentos ?? []).some((x: string) => aprovados.some((y: any) => String(y.payment.id) === String(x)));
  for (const [i, x] of aprovados.entries()) {
    const id = String(x.payment.id);
    if (contados.has(id)) continue;
    const pg = await mp(`/v1/payments/${id}`); // confere no próprio pagamento antes de liberar
    if (pg.json?.status !== "approved") continue;
    const dias = DIAS + (i === 0 && nenhum && !a.comeca_em ? FOLGA : 0);
    const { error } = await sb.rpc("liberar_carteira_dias", { p_id: a.carteira_id, p_pagamento: id, p_pago_em: pg.json.date_approved, p_dias: dias });
    if (error) console.error("liberar assinatura:", error.message); else liberou++;
  }
  await sb.from("carteira_assinaturas").update({ status, proxima: p.json.next_payment_date ?? null, atualizado_em: new Date().toISOString() }).eq("id", a.id);
  return { status, liberou };
}
