import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cancelar, conferirAssinatura, criarAssinatura, emailValido, mercadoPago } from "../_shared/assinaturaCarteira.ts";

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
    if (corpo?.conferir_assinaturas) return await conferirTodas(req);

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

// ---------- CAC em Dia (R$ 29,99 a cada 30 dias) ----------
// 2026-12-23, o usuário: paga o mês cheio e vence 30 dias depois do pagamento (antes todos venciam no dia 7). Quem conta
// é o banco (liberar_carteira_dias), da hora em que o Pix foi pago; aqui é só a previsão que aparece na tela.
const MENSAL = 29.99;
const DIAS = 30;
const FUSO_H = 4; // Manaus (UTC-4)
const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function calcularCarteira(pagaAte: Date | null, agora = new Date()) {
  const renovacao = !!pagaAte && pagaAte > agora;
  const local = new Date((renovacao ? pagaAte! : agora).getTime() - FUSO_H * 3600000);
  const ate = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + DIAS, 23 + FUSO_H, 59, 59));
  return { valor: MENSAL, ate, dias: null as number | null, renovacao };
}

// Confere todas as assinaturas (o GitHub chama junto com a cobrança do WhatsApp). Só com a chave de serviço.
async function conferirTodas(req: Request): Promise<Response> {
  const chave = chaveNova("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY")!;
  const mpToken = Deno.env.get("MP_ACCESS_TOKEN");
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, chave);
  // a chave recebida vale se conseguir ler a tabela que só a chave de serviço lê inteira
  const quem = createClient(Deno.env.get("SUPABASE_URL")!, req.headers.get("apikey") || "x");
  const { error: semPoder } = await quem.from("carteira_assinaturas").update({ atualizado_em: new Date().toISOString() }).eq("provedor_id", "nenhuma");
  if (semPoder || !mpToken) return resp({ error: "Unauthorized" }, 401);
  const { data } = await admin.from("carteira_assinaturas").select("*").in("status", ["authorized", "paused", "pending"]).order("atualizado_em").limit(60);
  const mp = mercadoPago(mpToken);
  let ativas = 0, liberou = 0;
  for (const a of data ?? []) {
    if (a.status === "pending" && Date.now() - Date.parse(a.criado_em) > 3 * 86400000) { await cancelar(admin, mp, a); continue; } // abriu e não terminou
    const r = await conferirAssinatura(admin, mp, a);
    if (r.status === "authorized") ativas++;
    liberou += r.liberou;
  }
  return resp({ ok: true, ativas, liberou });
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

  // renovação automática no cartão (2026-12-30)
  if (corpo.assinar || corpo.assinatura || corpo.cancelar_assinatura) {
    const mp = mercadoPago(mpToken);
    if (corpo.assinar) {
      if (corpo.assinar !== "cartao") return resp({ ok: false, erro: "tipo" });
      const email = String(corpo.email ?? "").trim().toLowerCase();
      if (!emailValido(email)) return resp({ ok: false, erro: "email" });
      return resp(await criarAssinatura(admin, mp, { id: cid, paga_ate: cart.paga_ate }, ref, email, MENSAL));
    }
    const { data: a } = await admin.from("carteira_assinaturas").select("*").eq("carteira_id", cid).in("status", ["authorized", "pending", "paused"])
      .order("criado_em", { ascending: false }).limit(5);
    const lista = a ?? [];
    if (corpo.cancelar_assinatura) {
      for (const x of lista) if (!(await cancelar(admin, mp, x))) return resp({ ok: false, erro: "mp" });
      return resp({ ok: true });
    }
    let ativa = false;
    for (const x of lista) if ((await conferirAssinatura(admin, mp, x)).status === "authorized") ativa = true;
    const { data: hoje } = await admin.from("carteira_clientes").select("paga_ate").eq("id", cid).maybeSingle();
    return resp({ ok: true, ativa, pago: Date.parse(hoje?.paga_ate ?? "") > Date.now() });
  }

  // conferir um Pix já gerado: se o Mercado Pago aprovou, libera na hora
  if (corpo.verificar) {
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(corpo.verificar))}`, { headers: { Authorization: `Bearer ${mpToken}` } });
    if (!r.ok) return resp({ ok: true, pago: false });
    const p = await r.json();
    const base = { ok: true, pago: true, valor: p.transaction_amount, aprovado_em: p.date_approved, recebido: p.transaction_details?.net_received_amount };
    if (p.status === "approved" && p.external_reference === `carteira:${cid}` && Number(p.metadata?.dias_carteira) > 0) {
      const { data: ate, error } = await admin.rpc("liberar_carteira_dias", { p_id: cid, p_pagamento: String(p.id), p_pago_em: p.date_approved, p_dias: Number(p.metadata.dias_carteira) });
      if (error) { console.error("liberar_carteira_dias:", error.message); return resp({ ok: true, pago: false }); }
      return resp({ ...base, paga_ate: ate });
    }
    // Pix gerado antes de 2026-12-23: a data até quando vale veio pronta na metadata
    const ateMeta = p.metadata?.ate_carteira ? new Date(p.metadata.ate_carteira) : null;
    if (p.status === "approved" && p.external_reference === `carteira:${cid}` && ateMeta && !isNaN(ateMeta.getTime())) {
      const { data: ate } = await admin.rpc("liberar_carteira_ate", { p_id: cid, p_pagamento: String(p.id), p_ate: ateMeta.toISOString() });
      return resp({ ...base, paga_ate: ate });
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
      description: `CAC em Dia — ${DIAS} dias`,
      payment_method_id: "pix",
      payer: { email: "cliente.carteira@rwinvestimentos.com.br" },
      external_reference: `carteira:${cid}`,
      metadata: { dias_carteira: DIAS },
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
