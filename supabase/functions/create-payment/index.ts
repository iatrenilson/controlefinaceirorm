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

// ---------- Carteira CAC (mensal) ----------
const VALOR_CARTEIRA = 29.99;
const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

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
    if (p.status === "approved" && p.external_reference === `carteira:${cid}` && Number(p.transaction_amount) >= VALOR_CARTEIRA) {
      const { data: ate } = await admin.rpc("liberar_carteira", { p_id: cid, p_pagamento: String(p.id), p_dias: 30 });
      return resp({ ok: true, pago: true, paga_ate: ate });
    }
    return resp({ ok: true, pago: false, status: p.status });
  }

  const mpRes = await fetch("https://api.mercadopago.com/v1/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${mpToken}`, "Content-Type": "application/json", "X-Idempotency-Key": `cart-${cid}-${Date.now()}` },
    body: JSON.stringify({
      transaction_amount: VALOR_CARTEIRA,
      description: "Carteira Digital CAC — mensal",
      payment_method_id: "pix",
      payer: { email: "cliente.carteira@rwinvestimentos.com.br" },
      external_reference: `carteira:${cid}`,
      notification_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/mp-webhook`,
    }),
  });
  if (!mpRes.ok) { console.error("MP carteira:", mpRes.status, await mpRes.text()); return resp({ error: "Não consegui gerar o Pix agora." }, 500); }
  const data = await mpRes.json();
  const tx = data.point_of_interaction?.transaction_data;
  return resp({ ok: true, payment_id: data.id, qr_code: tx?.qr_code, qr_code_base64: tx?.qr_code_base64, valor: VALOR_CARTEIRA });
}
