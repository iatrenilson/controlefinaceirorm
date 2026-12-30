import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { conferirAssinatura, mercadoPago } from "../_shared/assinaturaCarteira.ts";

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

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    chaveNova("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const mpToken = Deno.env.get("MP_ACCESS_TOKEN");
  if (!mpToken) {
    console.error("MP_ACCESS_TOKEN not set");
    return new Response(JSON.stringify({ error: "MP token missing" }), { status: 500, headers: corsHeaders });
  }

  let body: any;
  try {
    body = await req.json();
  } catch (e) {
    console.error("Failed to parse body:", e);
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400, headers: corsHeaders });
  }

  console.log("MP Webhook body:", JSON.stringify(body));

  // Support both MP webhook formats:
  // { type: "payment", data: { id: "123" } }
  // query param: ?topic=payment&id=123
  const url = new URL(req.url);
  const topicParam = url.searchParams.get("topic");
  const idParam = url.searchParams.get("id");

  // assinatura do CAC em Dia no cartão (2026-12-30): criada, cancelada ou cobrada
  const tipoAviso = String(body?.type ?? topicParam ?? "");
  if (tipoAviso.startsWith("subscription_")) {
    const idAviso = String(body?.data?.id ?? idParam ?? "");
    const mp = mercadoPago(mpToken);
    const provedor = tipoAviso === "subscription_authorized_payment" ? String((await mp(`/authorized_payments/${encodeURIComponent(idAviso)}`)).json?.preapproval_id ?? "") : idAviso;
    const { data: a } = await supabase.from("carteira_assinaturas").select("*").eq("provedor_id", provedor).maybeSingle();
    if (a) await conferirAssinatura(supabase, mp, a);
    return new Response(JSON.stringify({ ok: true, assinatura: !!a }), { headers: corsHeaders });
  }

  let paymentId: string | null = null;

  if (body?.type === "payment" && body?.data?.id) {
    paymentId = String(body.data.id);
  } else if (topicParam === "payment" && idParam) {
    paymentId = idParam;
  } else if (body?.data?.id) {
    paymentId = String(body.data.id);
  }

  if (!paymentId) {
    console.log("No payment ID found, ignoring notification:", JSON.stringify(body));
    return new Response(JSON.stringify({ ok: true, note: "no payment id" }), { headers: corsHeaders });
  }

  console.log("Fetching payment:", paymentId);

  // Fetch payment from MercadoPago
  const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
    headers: { Authorization: `Bearer ${mpToken}` },
  });

  if (!mpRes.ok) {
    const errText = await mpRes.text();
    console.error("MP API error:", mpRes.status, errText);
    return new Response(JSON.stringify({ error: `MP API error ${mpRes.status}`, detail: errText }), { status: 500, headers: corsHeaders });
  }

  const payment = await mpRes.json();
  console.log("Payment:", payment.id, "status:", payment.status, "external_reference:", payment.external_reference, "payer:", payment.payer?.email);

  if (payment.status !== "approved") {
    return new Response(JSON.stringify({ ok: true, status: payment.status }), { headers: corsHeaders });
  }

  // Carteira CAC mensal (2026-12-20): external_reference "carteira:<id>" libera 30 dias a partir do pagamento (o mesmo pagamento nunca conta 2 vezes)
  if (String(payment.external_reference || "").startsWith("carteira:")) {
    const cid = String(payment.external_reference).slice(9);
    if (Number(payment.metadata?.dias_carteira) > 0) {
      const { data: ate30, error: e30 } = await supabase.rpc("liberar_carteira_dias", { p_id: cid, p_pagamento: String(payment.id), p_pago_em: payment.date_approved, p_dias: Number(payment.metadata.dias_carteira) });
      if (e30) { console.error("liberar_carteira_dias:", e30.message); return new Response(JSON.stringify({ error: e30.message }), { status: 500, headers: corsHeaders }); }
      console.log("Carteira liberada:", cid, ate30);
      return new Response(JSON.stringify({ ok: true, carteira: cid, paga_ate: ate30 }), { headers: corsHeaders });
    }
    // cobrança da assinatura no cartão: quem conta os dias é a conferência da assinatura
    const { data: assin } = await supabase.from("carteira_assinaturas").select("*").eq("carteira_id", cid).neq("status", "cancelled");
    if (assin?.length && !payment.metadata?.ate_carteira) {
      for (const a of assin) await conferirAssinatura(supabase, mercadoPago(mpToken), a);
      return new Response(JSON.stringify({ ok: true, assinatura: true }), { headers: corsHeaders });
    }
    // Pix gerado antes de 2026-12-23: a data até quando vale veio pronta na metadata do pagamento
    const ateMeta = payment.metadata?.ate_carteira ? new Date(payment.metadata.ate_carteira) : null;
    if (!ateMeta || isNaN(ateMeta.getTime())) return new Response(JSON.stringify({ ok: true, note: "sem data da carteira" }), { headers: corsHeaders });
    const { data: ate, error: e } = await supabase.rpc("liberar_carteira_ate", { p_id: cid, p_pagamento: String(payment.id), p_ate: ateMeta.toISOString() });
    if (e) { console.error("liberar_carteira:", e.message); return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: corsHeaders }); }
    console.log("Carteira liberada:", cid, ate);
    return new Response(JSON.stringify({ ok: true, carteira: cid, paga_ate: ate }), { headers: corsHeaders });
  }

  // Get user ID — primary: external_reference, fallback: email lookup via DB
  let userId: string | null = payment.external_reference || null;

  if (!userId && payment.payer?.email) {
    const { data, error } = await supabase.rpc("get_user_id_by_email", { p_email: payment.payer.email });
    if (!error && data) userId = data;
    console.log("Email lookup result:", userId, error?.message);
  }

  if (!userId) {
    console.error("No user identified for payment", paymentId);
    return new Response(JSON.stringify({ ok: true, note: "user not found" }), { headers: corsHeaders });
  }

  // Extend from current expiry if still active, otherwise from now
  const { data: currentSub } = await supabase
    .from("subscriptions")
    .select("subscription_expires_at")
    .eq("user_id", userId)
    .maybeSingle();

  const currentExpiry = currentSub?.subscription_expires_at
    ? new Date(currentSub.subscription_expires_at)
    : null;

  const baseDate = currentExpiry && currentExpiry > new Date() ? currentExpiry : new Date();
  const expiresAt = new Date(baseDate.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  const { error: subErr } = await supabase
    .from("subscriptions")
    .upsert({
      user_id: userId,
      plan_name: "mensal",
      subscription_expires_at: expiresAt,
    }, { onConflict: "user_id" });

  if (subErr) {
    console.error("Subscription upsert error:", JSON.stringify(subErr));
    return new Response(JSON.stringify({ error: subErr.message }), { status: 500, headers: corsHeaders });
  }

  console.log(`✅ Subscription activated: user=${userId} expires=${expiresAt}`);
  return new Response(JSON.stringify({ ok: true, activated: true, user_id: userId, expires_at: expiresAt }), { headers: corsHeaders });
});
