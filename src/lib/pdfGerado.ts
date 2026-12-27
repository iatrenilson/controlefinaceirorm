// Aviso "um PDF para assinar acabou de ser gerado" (2026-12-26, o usuário pediu: gerou a declaração, já manda no WhatsApp
// do cliente para ele assinar no Gov.br). Quem gera o PDF avisa; EnviarParaAssinar ouve e envia.
// papel: a palavra que está na linha da assinatura do PDF ("requerente", "contratante", "outorgante").
// de: quem assina. contato: de quem é o WhatsApp quando quem assina não é cliente (dono do imóvel na de residência).
export type PdfParaAssinar = {
  blob: Blob; arquivo: string; titulo: string; papel: string;
  de: { nome: string; cpf: string }; contato?: { nome: string; cpf: string };
};
const EVENTO = "rw-pdf-para-assinar";
export const avisarPdf = (d: PdfParaAssinar) => { window.dispatchEvent(new CustomEvent(EVENTO, { detail: d })); };
export function ouvirPdf(f: (d: PdfParaAssinar) => void) {
  const h = (e: Event) => f((e as CustomEvent<PdfParaAssinar>).detail);
  window.addEventListener(EVENTO, h);
  return () => window.removeEventListener(EVENTO, h);
}
