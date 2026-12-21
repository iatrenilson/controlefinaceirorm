import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Chaves novas do Supabase (sb_secret / sb_publishable). As antigas anon/service_role
// vazaram e foram desligadas; a antiga fica so de reserva se a nova nao existir.
function chaveNova(nova: string, antiga: string): string | undefined {
  try {
    const chaves = JSON.parse(Deno.env.get(nova) ?? "{}");
    if (chaves.default) return chaves.default;
  } catch { /* usa a antiga */ }
  return Deno.env.get(antiga);
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Carteira CAC paga por mês (2026-12-20, o usuário: R$ 29,99/mês). O cliente não tem login: a carteira vem pelo
    // código do link (/carteira/<codigo>). Gera o Pix ou confere se um Pix já foi pago (sem esperar o aviso do Mercado Pago).
    const corpo = await req.clone().json().catch(() => ({}));
    if (corpo?.carteira) return await pixCarteira(corpo);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      chaveNova("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization")! } } }
    );

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
    }

    const mpToken = Deno.env.get("MP_ACCESS_TOKEN");
    if (!mpToken) {
      return new Response(JSON.stringify({ error: "MP token not configured" }), { status: 500, headers: corsHeaders });
    }

    // Create PIX payment directly (Checkout Transparente) — no MP login required
    const payment = {
      transaction_amount: 349.99, // plano mensal (o usuário pediu, 2026-12-12; antes 199,90)
      description: "Assessoria Bélica Tecnológica — Plano Mensal",
      payment_method_id: "pix",
      payer: {
        email: user.email,
      },
      external_reference: user.id,
      notification_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mp-webhook`,
    };

    const mpRes = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${mpToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": `rw-${user.id}-${Date.now()}`,
      },
      body: JSON.stringify(payment),
    });

    if (!mpRes.ok) {
      const errBody = await mpRes.text();
      console.error("MP API error:", mpRes.status, errBody);
      return new Response(JSON.stringify({ error: "MP API error", detail: errBody }), { status: 500, headers: corsHeaders });
    }

    const data = await mpRes.json();
    const txData = data.point_of_interaction?.transaction_data;

    return new Response(JSON.stringify({
      ok: true,
      payment_id: data.id,
      qr_code: txData?.qr_code,           // PIX copia e cola
      qr_code_base64: txData?.qr_code_base64, // QR code image (base64 PNG)
      status: data.status,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (err) {
    console.error("create-payment error:", err);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500, headers: corsHeaders });
  }
});

// ---------- Carteira CAC (mensal, vencimento todo dia 7) ----------
// 2026-12-20, o usuário: R$ 29,99/mês, todos vencem no dia 7. Primeiro pagamento proporcional aos dias até o próximo
// dia 7 (R$ 29,99 ÷ 30 × dias); com menos de 5 dias, já soma o mês seguinte inteiro. Renovação: R$ 29,99 e passa
// para o dia 7 do mês seguinte. A data até quando vale vai junto no pagamento (metadata) e é ela que o webhook usa.
const MENSAL = 29.99;
const DIA_VENC = 7;
const FUSO_H = 4; // Manaus (UTC-4)
const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// fim do dia 7 (23:59:59 em Manaus) do mês a+m, em UTC
const fimDia7 = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, DIA_VENC, 23 + FUSO_H, 59, 59));
// próximo vencimento (dia 7) depois de "de"
function proximoVenc(de: Date): Date {
  const local = new Date(de.getTime() - FUSO_H * 3600000);
  let alvo = fimDia7(local.getUTCFullYear(), local.getUTCMonth());
  if (alvo.getTime() <= de.getTime()) alvo = fimDia7(local.getUTCFullYear(), local.getUTCMonth() + 1);
  return alvo;
}
const somaMes = (d: Date) => { const l = new Date(d.getTime() - FUSO_H * 3600000); return fimDia7(l.getUTCFullYear(), l.getUTCMonth() + 1); };

// quanto cobrar e até quando a carteira vale depois deste pagamento
function calcularCarteira(pagaAte: Date | null, agora = new Date()) {
  if (pagaAte && pagaAte > agora) {
    // renovação: soma um mês a partir do vencimento atual (se o vencimento não for dia 7, vai para o próximo dia 7)
    const p = proximoVenc(pagaAte);
    const ate = (p.getTime() - pagaAte.getTime()) / 86400000 < 5 ? somaMes(p) : p;
    return { valor: MENSAL, ate, dias: null as number | null, renovacao: true };
  }
  let ate = proximoVenc(agora);
  // dias de calendário (em Manaus) de hoje até o dia 7; mês cheio nunca passa de R$ 29,99
  const diaLocal = (d: Date) => { const l = new Date(d.getTime() - FUSO_H * 3600000); return Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()); };
  const dias = Math.round((diaLocal(ate) - diaLocal(agora)) / 86400000);
  let valor = Math.min(MENSAL, Math.round((MENSAL / 30) * dias * 100) / 100);
  if (dias < 5) { ate = somaMes(ate); valor = Math.round((valor + MENSAL) * 100) / 100; }
  return { valor, ate, dias, renovacao: false };
}

// deno-lint-ignore no-explicit-any
async function pixCarteira(corpo: any): Promise<Response> {
  const mpToken = Deno.env.get("MP_ACCESS_TOKEN");
  if (!mpToken) return resp({ error: "MP token not configured" }, 500);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, chaveNova("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY")!);
  const ref = String(corpo.carteira).trim().toLowerCase().slice(0, 80);
  const { data: cart } = await admin.rpc("get_carteira_ref", { p_ref: ref });
  if (!cart?.id) return resp({ error: "Carteira não encontrada" }, 404);
  const cid = String(cart.id);

  // conferir um Pix já gerado: se o Mercado Pago aprovou, libera na hora
  if (corpo.verificar) {
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(corpo.verificar))}`, { headers: { Authorization: `Bearer ${mpToken}` } });
    if (!r.ok) return resp({ ok: true, pago: false });
    const p = await r.json();
    const ateMeta = p.metadata?.ate_carteira ? new Date(p.metadata.ate_carteira) : null;
    if (p.status === "approved" && p.external_reference === `carteira:${cid}` && ateMeta && !isNaN(ateMeta.getTime())) {
      const { data: ate } = await admin.rpc("liberar_carteira_ate", { p_id: cid, p_pagamento: String(p.id), p_ate: ateMeta.toISOString() });
      return resp({ ok: true, pago: true, paga_ate: ate, valor: p.transaction_amount, aprovado_em: p.date_approved, recebido: p.transaction_details?.net_received_amount });
    }
    return resp({ ok: true, pago: false, status: p.status });
  }

  const conta = calcularCarteira(cart.paga_ate ? new Date(cart.paga_ate) : null);
  // só mostra o valor (a tela usa antes de gerar o Pix)
  if (corpo.cotar) return resp({ ok: true, valor: conta.valor, ate: conta.ate.toISOString(), dias: conta.dias, renovacao: conta.renovacao });

  const mpRes = await fetch("https://api.mercadopago.com/v1/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${mpToken}`, "Content-Type": "application/json", "X-Idempotency-Key": `cart-${cid}-${Date.now()}` },
    body: JSON.stringify({
      transaction_amount: conta.valor,
      description: "Carteira Digital CAC — " + (conta.renovacao ? "mensal" : "até o dia 7"),
      payment_method_id: "pix",
      payer: { email: "cliente.carteira@rwinvestimentos.com.br" },
      external_reference: `carteira:${cid}`,
      metadata: { ate_carteira: conta.ate.toISOString() },
      // Pix mandado pelo WhatsApp (cobrança): vale mais dias, para o cliente não pegar código vencido
      ...(Number(corpo.validade_dias) > 0 ? { date_of_expiration: new Date(Date.now() + Math.min(30, Number(corpo.validade_dias)) * 86400000).toISOString().replace("Z", "+00:00") } : {}),
      notification_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mp-webhook`,
    }),
  });
  if (!mpRes.ok) { console.error("MP carteira:", mpRes.status, await mpRes.text()); return resp({ error: "Não consegui gerar o Pix agora." }, 500); }
  const data = await mpRes.json();
  const tx = data.point_of_interaction?.transaction_data;
  return resp({ ok: true, payment_id: data.id, qr_code: tx?.qr_code, qr_code_base64: tx?.qr_code_base64, valor: conta.valor, ate: conta.ate.toISOString() });
}
