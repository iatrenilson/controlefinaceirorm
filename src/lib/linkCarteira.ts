import { GUIAS_WHATS } from "@/lib/guiasCarteira";
import { MARCA_PADRAO } from "@/lib/marca";

// Link público da carteira digital do cliente (o mesmo do botão "Link" na página Carteira Digital)
export const linkCarteira = (carteiraId: string) =>
  `${window.location.origin}${import.meta.env.BASE_URL}carteira/${carteiraId}`;

// Texto copiado junto com o link: lembra o cliente de instalar a carteira e ativar os avisos (sem isso não chega notificação)
// nomeMarca: o nome da conta (Configurações → Minha marca, 2026-12-04)
export const mensagemCarteira = (link: string, nomeMarca = MARCA_PADRAO.nome) => [
  `Olá! Este é o seu *CAC em Dia*, da ${nomeMarca}:`,
  link,
  "",
  "🔔 Com os avisos ativados, você recebe uma notificação no celular sempre que algum documento seu estiver *perto de vencer* ou *vencido* (CR, CRAF e principalmente a *guia de tráfego, que vale só 6 meses*), para renovar a tempo e não correr o risco de ficar irregular.",
  "",
  // o acompanhamento aberto pela carteira não tem sininho próprio: os avisos da carteira já incluem os do processo
  "📋 Acompanhamento do processo: dentro da carteira, toque em *Acompanhar processo* para ver o andamento do seu processo na Polícia Federal.",
  "",
  // valor passado pelo usuário (2026-11-22)
  "💳 Caso tenha interesse em usar o CAC em Dia, o valor é de *R$ 29,99 por mês*, por Pix na própria carteira (cada pagamento vale 30 dias), para cobrir o custo do servidor de hospedagem.",
  GUIAS_WHATS,
  "",
  // passo a passo separado no fim, para a mensagem não ficar tumultuada (pedido do usuário)
  "━━━━━━━━━━━━━━━",
  "📲 *COMO INSTALAR E ATIVAR OS AVISOS*",
  "",
  "*Android:*",
  "1. Abra o link e toque em *Instalar o aplicativo*.",
  "2. Toque em *Ativar avisos* e permita as notificações.",
  "",
  "*iPhone:*",
  "1. Abra o link no Safari e toque nos três tracinhos (⋯).",
  "2. Toque em *Compartilhar* → *Ver mais* → *Adicionar à Tela de Início*.",
  "3. Abra a carteira pelo ícone na tela de início e toque em *Ativar avisos*.",
  "",
  "⚠️ Sem instalar e ativar os avisos, as notificações não chegam no seu celular.",
].join("\n");
