// Dias do CAC em Dia: renovar, dar ou tirar e zerar. Um lugar só para as duas telas (2026-12-30, o usuário: "tem que deixar
// tudo um padrão"): o cartão do CAC em Dia, o ícone da carteira em Clientes Armas e a tela de editar.
// Devolvem a nova validade (null = zerada) ou undefined quando nada mudou.
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { lerDias, novaValidade } from "@/lib/diasCarteira";

export interface CarteiraDias { id: string; nome: string; paga_ate?: string | null }
export type Validade = string | null | undefined;

export const diaCarteira = (v: string | Date) => new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });
export const estaPaga = (c: { paga_ate?: string | null }) => !!c.paga_ate && new Date(c.paga_ate) > new Date();

async function gravar(c: CarteiraDias, novo: Date | null): Promise<Validade> {
  const { data, error } = await supabase.from("carteira_clientes").update({ paga_ate: novo?.toISOString() ?? null } as never).eq("id", c.id).select("id");
  if (error || !data?.length) { toast.error("Não consegui salvar" + (error ? ": " + error.message : ". Entre de novo na sua conta e tente outra vez.")); return undefined; }
  toast.success(novo ? `Carteira paga até ${diaCarteira(novo)}` : "Dias zerados. A carteira ficou só com a consulta do processo.");
  return novo?.toISOString() ?? null;
}

export async function liberar30(c: CarteiraDias): Promise<Validade> {
  const base = estaPaga(c) ? new Date(c.paga_ate!) : new Date();
  // 30 dias, até o fim do dia em Manaus (UTC-4), igual ao Pix (2026-12-23; antes era todo dia 7)
  const loc = new Date(base.getTime() - 4 * 3600000);
  const novo = new Date(Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate() + 30, 27, 59, 59));
  if (!confirm(`Liberar a carteira de ${c.nome} até ${diaCarteira(novo)}?`)) return undefined;
  return gravar(c, novo);
}

export async function zerarDias(c: CarteiraDias): Promise<Validade> {
  // cartão todo mês: zerar os dias não desliga a cobrança
  const { data: cartao } = await supabase.from("carteira_assinaturas" as never).select("id").eq("carteira_id", c.id).eq("status", "authorized").limit(1);
  const aviso = (cartao as unknown[] | null)?.length ? "\n\nATENÇÃO: este cliente tem cartão cadastrado, e o cartão continua sendo cobrado. Para parar, a renovação precisa ser cancelada em \"Meus dados\", na carteira dele." : "";
  if (!confirm(`Zerar os dias de ${c.nome}? A carteira fica só com a consulta do processo até pagar de novo.${aviso}`)) return undefined;
  return gravar(c, null);
}

export async function mudarDias(c: CarteiraDias): Promise<Validade> {
  const resta = c.paga_ate ? Math.max(0, Math.ceil((Date.parse(c.paga_ate) - Date.now()) / 86400000)) : 0;
  const txt = prompt(`${c.nome} tem ${resta} ${resta === 1 ? "dia" : "dias"}.\n\nQuantos dias dar?\n7 = dá 7 dias\n-7 = tira 7 dias\n0 = zera`, "7");
  if (txt === null) return undefined;
  const dias = lerDias(txt);
  if (dias === null) { toast.error("Digite só o número de dias, até 400. Exemplo: 7, -7 ou 0."); return undefined; }
  const novo = novaValidade(c.paga_ate, dias);
  return novo ? gravar(c, novo) : zerarDias(c);
}

export async function excluirCarteira(c: CarteiraDias): Promise<boolean> {
  if (!confirm(`Excluir a carteira de ${c.nome} e todos os documentos dela no CAC em Dia?`)) return false;
  const { data, error } = await supabase.from("carteira_clientes").delete().eq("id", c.id).select("id");
  if (error || !data?.length) { toast.error("Não consegui excluir" + (error ? ": " + error.message : ". Entre de novo na sua conta e tente outra vez.")); return false; }
  toast.success("Carteira excluída.");
  return true;
}
