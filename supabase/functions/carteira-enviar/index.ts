// Cliente envia o próprio documento pela Carteira CAC (2026-12-20, o usuário pediu: "os clientes que pagarem,
// eles mesmos adicionar o documento deles"; autorizou criar esta função: "faça o que você acha melhor").
// O cliente não tem login: a carteira vem pelo código do link. Só carteira PAGA envia. Aceita PDF ou foto até 10 MB,
// no máximo 30 envios por dia por carteira. O documento entra direto na carteira e o dono recebe um aviso no sino.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function chaveNova(nova: string, antiga: string): string | undefined {
  try { const c = JSON.parse(Deno.env.get(nova) ?? "{}"); if (c.default) return c.default; } catch { /* antiga */ }
  return Deno.env.get(antiga);
}
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const BUCKET = "carteira-docs";
const TIPOS: Record<string, string> = { cr: "CR", craf: "CRAF", gt: "GT", cert: "Certificado" };
const FORMATOS: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 10 * 1024 * 1024;
const curto = (v: FormDataEntryValue | null, n = 80) => String(v ?? "").trim().slice(0, n);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const form = await req.formData();
    const ref = curto(form.get("carteira")).toLowerCase();

    // apagar um documento (2026-12-21, o usuário: lixeira na tela Expandir, com confirmação): só da própria carteira paga
    if (curto(form.get("acao"), 10) === "excluir") {
      const docId = curto(form.get("doc_id"), 40);
      if (!ref || !/^[0-9a-f-]{36}$/i.test(docId)) return json({ ok: false, erro: "Faltam dados." }, 400);
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, chaveNova("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: cart } = await sb.rpc("get_carteira_ref", { p_ref: ref });
      if (!cart?.id) return json({ ok: false, erro: "Carteira não encontrada." }, 404);
      if (!cart.pago) return json({ ok: false, erro: "A carteira precisa estar paga." }, 403);
      const { data: doc } = await sb.from("carteira_docs").select("id, tipo, arquivo_path, nome_arma").eq("id", docId).eq("carteira_cliente_id", cart.id).maybeSingle();
      if (!doc) return json({ ok: false, erro: "Documento não encontrado." }, 404);
      const { error: e } = await sb.from("carteira_docs").delete().eq("id", doc.id);
      if (e) return json({ ok: false, erro: "Não consegui apagar: " + e.message }, 500);
      await sb.storage.from(BUCKET).remove([doc.arquivo_path]);
      const { data: dono } = await sb.from("carteira_clientes").select("owner_id, nome").eq("id", cart.id).single();
      if (dono?.owner_id) await sb.from("notifications").insert({
        titulo: `🗑️ ${dono.nome} apagou ${TIPOS[doc.tipo] === "Certificado" ? "um certificado" : "o " + (TIPOS[doc.tipo] || doc.tipo)}`,
        mensagem: `Pela Carteira CAC${doc.nome_arma ? ` (arma: ${doc.nome_arma})` : ""}.`, created_by: dono.owner_id, target_user_id: dono.owner_id,
      });
      return json({ ok: true });
    }

    const tipo = curto(form.get("tipo"), 10);
    const arq = form.get("arquivo");
    if (!ref || !TIPOS[tipo] || !(arq instanceof File)) return json({ ok: false, erro: "Faltam dados do envio." }, 400);
    const ext = FORMATOS[arq.type];
    if (!ext) return json({ ok: false, erro: "Envie o documento em PDF ou foto (JPG/PNG)." }, 400);
    if (arq.size > MAX_BYTES) return json({ ok: false, erro: "Arquivo grande demais (máximo 10 MB)." }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, chaveNova("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: cart } = await sb.rpc("get_carteira_ref", { p_ref: ref });
    if (!cart?.id) return json({ ok: false, erro: "Carteira não encontrada." }, 404);
    if (!cart.pago) return json({ ok: false, erro: "A carteira precisa estar paga para enviar documentos." }, 403);
    const cid = String(cart.id);

    const desde = new Date(Date.now() - 86400000).toISOString();
    const { count } = await sb.from("carteira_docs").select("id", { count: "exact", head: true }).eq("carteira_cliente_id", cid).gte("created_at", desde);
    if ((count ?? 0) >= 30) return json({ ok: false, erro: "Muitos envios hoje. Tente amanhã ou fale com a assessoria." }, 429);

    const path = `${cid}/${tipo}/${Date.now()}.${ext}`;
    const { error: eUp } = await sb.storage.from(BUCKET).upload(path, arq, { contentType: arq.type });
    if (eUp) return json({ ok: false, erro: "Não consegui guardar o arquivo: " + eUp.message }, 500);

    const nomeArquivo = curto(arq.name, 120) || `${tipo}.${ext}`;
    const { data: doc, error: eDoc } = await sb.from("carteira_docs").insert({
      carteira_cliente_id: cid, tipo, arquivo_path: path, arquivo_nome: nomeArquivo,
      data_expedicao: curto(form.get("data_expedicao"), 40), data_validade: curto(form.get("data_validade"), 40),
      numero_serie: curto(form.get("numero_serie"), 60), nome_arma: curto(form.get("nome_arma"), 80),
    }).select("id").single();
    if (eDoc) { await sb.storage.from(BUCKET).remove([path]); return json({ ok: false, erro: "Não consegui salvar o documento: " + eDoc.message }, 500); }

    // aviso no sino do dono da carteira
    const { data: dono } = await sb.from("carteira_clientes").select("owner_id, nome").eq("id", cid).single();
    if (dono?.owner_id) {
      const arma = curto(form.get("nome_arma"), 80);
      await sb.from("notifications").insert({
        titulo: `📤 ${dono.nome} enviou ${TIPOS[tipo] === "Certificado" ? "um certificado" : "o " + TIPOS[tipo]}`,
        mensagem: `Pela Carteira CAC${arma ? ` (arma: ${arma})` : ""}. Confira em Carteira Digital.`,
        created_by: dono.owner_id, target_user_id: dono.owner_id,
      });
    }
    return json({ ok: true, id: doc?.id });
  } catch (e) {
    return json({ ok: false, erro: "Erro no envio: " + String((e as Error)?.message || e) }, 500);
  }
});
