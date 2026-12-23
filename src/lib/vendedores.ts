import { GUIAS_WHATS } from "@/lib/guiasCarteira";

// Nome curto de cada parceiro no link de venda do CAC em Dia: /carteira-cac/clarindo em vez do código da conta
// (2026-12-23, o usuário pediu). Parceiro novo: acrescentar aqui; sem nome curto, o link sai com o código e funciona igual.
// A logo no cartão do link vem de public/app-marca/<conta>.json (scripts/paginas-parceiros.mjs).
// Não trocar nem apagar um nome já usado: o parceiro pode ter mandado o link para clientes.
const VENDEDORES = new Map<string, string>([
  ["clarindo", "9d9289e8-4c85-4066-ab27-d76f5919efee"],
  ["gk", "1d94875f-7881-4ce9-ac3d-3f533a247721"],
  ["jb", "b95b19b2-6adb-42c3-8e66-de3d70d4dfb7"],
  ["assessoria-belica", "f1ff8a37-8762-472e-8505-363357061c5d"],
]);

/** Conta do parceiro a partir do fim do link (nome curto ou o código antigo). "" se não existir. */
export function contaDoLink(trecho?: string): string {
  const t = (trecho || "").trim().toLowerCase();
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(t)) return t;
  const nome = t.normalize("NFD").replace(/[^a-z0-9-]/g, "");
  return VENDEDORES.get(nome) ?? "";
}

/** Fim do link de venda da conta: o nome curto ou, se ainda não tiver, o código. */
export const nomeNoLink = (conta: string) => [...VENDEDORES].find(([, c]) => c === conta)?.[0] ?? conta;

/** Mensagem de oferta que vai junto quando o parceiro copia o link: com o nome dele, nunca o da Passarinho. */
export const ofertaComLink = (nomeMarca: string, link: string) => [
  "Olá! 👋", "",
  `Conheça o *CAC em Dia*, oferecido por *${nomeMarca.trim()}*.`, "",
  "Sua *guia de tráfego vence a cada 6 meses*. Com o aplicativo, você não precisa mais se preocupar com o prazo:", "",
  "🔔 Aviso no celular *antes* de cada documento vencer",
  "📄 CR, CRAF e guia de tráfego à mão, até sem internet",
  "🔎 Acompanhe o seu processo pelo celular",
  GUIAS_WHATS, "",
  "Tudo por *R$ 29,99 por mês* (vence todo dia 7; o primeiro pagamento é só dos dias até o dia 7).", "",
  "👉 Crie o seu aqui:", link,
].join("\n");
