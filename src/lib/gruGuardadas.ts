// Pix de GRU gerados pelo site, para reconhecer quando o mesmo PDF volta e dizer se já foi pago (2026-12-23).
// A mesma GRU = mesmo CPF + mesmo número de referência. A situação vem do Tesouro, pela função gru-pix.
import { supabase } from "@/integrations/supabase/client";

export type SituacaoGru = "aguardando" | "paga" | "cancelada";
export type GruGuardada = {
  id: string; cpf: string; nome: string; referencia: string; vencimento: string | null; valor: number;
  cobranca: string | null; conteudo: string | null; imagem: string | null; validade: string | null;
  situacao: SituacaoGru; paga_em: string | null; marcada_a_mao: boolean; oculta: boolean; created_at: string;
  semResposta?: boolean; // o Tesouro não respondeu agora: a situação mostrada é a última conhecida
};
const tabela = () => (supabase as any).from("gru_pix");
const LISTA = "id,cpf,nome,referencia,vencimento,valor,cobranca,conteudo,validade,situacao,paga_em,marcada_a_mao,oculta,created_at";

// O Pix copia e cola é uma fila de campos (2 números do campo, 2 do tamanho, valor); o endereço da cobrança é o 26 › 25
export function cobrancaDoPix(conteudo: string): string | null {
  const campo = (txt: string, id: string) => {
    for (let i = 0; i + 4 <= txt.length;) {
      const tam = Number(txt.slice(i + 2, i + 4));
      if (Number.isNaN(tam)) return "";
      if (txt.slice(i, i + 2) === id) return txt.slice(i + 4, i + 4 + tam);
      i += 4 + tam;
    }
    return "";
  };
  return campo(campo(conteudo, "26"), "25").match(/^apipix\.tesouro\.gov\.br\/v2\/cobv\/([A-Za-z0-9_-]{20,80})$/)?.[1] ?? null;
}

export const pixVencido = (validade: string | null) => {
  const m = (validade ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?/);
  return !!m && new Date(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 23), +(m[5] ?? 59)) < new Date();
};

// Pergunta ao Tesouro a situação das que ainda não estão pagas e guarda o que mudou
export async function atualizarSituacao(lista: GruGuardada[]): Promise<GruGuardada[]> {
  const abertas = lista.filter(g => g.situacao === "aguardando" && g.cobranca);
  if (!abertas.length) return lista;
  const situacoes: Record<string, string> = {};
  for (let i = 0; i < abertas.length; i += 20) {
    const { data } = await supabase.functions.invoke("gru-pix", { body: { consultar: abertas.slice(i, i + 20).map(g => g.cobranca) } });
    Object.assign(situacoes, data?.situacoes ?? {});
  }
  return Promise.all(lista.map(async g => {
    if (g.situacao !== "aguardando" || !g.cobranca) return g;
    const nova = situacoes[g.cobranca];
    if (nova === "aguardando") return { ...g, semResposta: false };
    if (nova !== "paga" && nova !== "cancelada") return { ...g, semResposta: true };
    // paga sempre aparece na lista, mesmo se foi tirada dela enquanto aguardava (2026-12-27)
    const muda = nova === "paga" ? { situacao: "paga" as SituacaoGru, paga_em: new Date().toISOString(), oculta: false }
      : { situacao: nova as SituacaoGru, paga_em: null };
    await tabela().update(muda).eq("id", g.id);
    return { ...g, ...muda, semResposta: false };
  }));
}

// O que o site já sabe desta GRU: a paga vale mais; senão, o último Pix ainda em aberto e no prazo
export async function procurarGru(cpf: string, referencia: string): Promise<GruGuardada | null> {
  const { data, error } = await tabela().select("*").eq("cpf", cpf).eq("referencia", referencia).order("created_at", { ascending: false }).limit(20);
  if (error) throw error;
  const lista = await atualizarSituacao(data as GruGuardada[]);
  return lista.find(g => g.situacao === "paga")
    ?? lista.find(g => g.situacao === "aguardando" && g.conteudo && !pixVencido(g.validade)) ?? null;
}

export async function guardarGru(g: Pick<GruGuardada, "cpf" | "nome" | "referencia" | "vencimento" | "valor"> & Partial<GruGuardada>): Promise<GruGuardada> {
  const { data, error } = await tabela().insert({ ...g, nome: g.nome.trim().toUpperCase() }).select("*").single();
  if (error) throw error;
  return data as GruGuardada;
}
// O Pix de uma GRU tirada da lista foi pedido de novo: ela volta para a lista
export async function mostrarNaLista(g: GruGuardada) {
  if (g.oculta) await tabela().update({ oculta: false }).eq("id", g.id);
}
export async function marcarPaga(id: string) {
  const { error } = await tabela().update({ situacao: "paga", paga_em: new Date().toISOString(), marcada_a_mao: true }).eq("id", id);
  if (error) throw error;
}
// Tira da lista, mas o registro fica: é ele que liga o PDF ao Pix pago. Marcada à mão por engano: a marca é desfeita (e,
// se nem Pix tinha, some de vez).
export async function tirarDaLista(g: GruGuardada) {
  const { error } = await (g.marcada_a_mao && !g.cobranca ? tabela().delete().eq("id", g.id)
    : tabela().update({ oculta: true, ...(g.marcada_a_mao ? { situacao: "aguardando", paga_em: null, marcada_a_mao: false } : {}) }).eq("id", g.id));
  if (error) throw error;
}
export async function listarGrus(): Promise<GruGuardada[]> {
  const { data, error } = await tabela().select(LISTA).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return data as GruGuardada[];
}
