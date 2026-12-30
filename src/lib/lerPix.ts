// Lê o comprovante de Pix que chega no WhatsApp (2026-12-29). Só tira os dados; quem decide a baixa é o banco
// (função comprovante_registrar). O arquivo não é guardado.
import { carregarImagem, carregarScript, escalarParaOCR, PDFJS, PDFJS_WORKER, TESSERACT, textoEPaginasDoPDF } from "@/lib/lerDocumento";

export interface DadosPix { pix: boolean; valor?: number; txid?: string; agendado: boolean; texto: string; leuTudo?: boolean; }

const numero = (s: string) => Number(s.replace(/\s/g, "").replace(/\./g, "").replace(",", "."));

export function extrairPix(texto: string): DadosPix {
  // identificador da transação: E + banco (8) + AAAAMMDDHHMM + 11 letras; às vezes quebrado em duas linhas
  const txid = texto.replace(/\s+/g, "").match(/E\d{8}20\d{2}[01]\d[0-3]\d[0-2]\d[0-5]\d[A-Za-z0-9]{11}/)?.[0];
  const VALOR = String.raw`R\s?\$\s*(\d{1,3}(?:\.\d{3})*,\s?\d{2}|\d+,\s?\d{2})`;
  const todos = [...new Set([...texto.matchAll(new RegExp(VALOR, "g"))].map(m => numero(m[1])).filter(v => v > 0))];
  // mais de um valor (tarifa, saldo): vale o que está escrito como valor; sem isso, não arrisca
  const rotulado = texto.match(new RegExp(String.raw`valor(?:\s+(?:pago|do pix|da transfer[êe]ncia|total|transferido|enviado))?\s*:?\s*` + VALOR, "i"));
  const valor = todos.length === 1 ? todos[0] : rotulado ? numero(rotulado[1]) : undefined;
  const pix = /\bpix\b/i.test(texto) || (!!txid && /comprovante|transfer[êe]ncia/i.test(texto));
  const agendado = /agendad[oa]|agendamento|em processamento|n[ãa]o\s+(?:foi\s+)?(?:realizad|efetivad|conclu[íi]d)/i.test(texto);
  // quem recebeu é conferido no banco pelo texto (que não é guardado)
  return { pix: pix && (!!valor || !!txid), valor, txid, agendado, texto: texto.slice(0, 3000) };
}

// fica com a leitura melhor, mas guarda o texto de todas: o banco só ignora a foto se em nenhuma delas apareceu sinal de
// pagamento (2026-12-30). "leuTudo" diz ao banco que o texto está completo; aba antiga do site não manda isso
export function juntar(melhor: DadosPix, d: DadosPix): DadosPix {
  const base = nota(d) > nota(melhor) ? { ...d, agendado: d.agendado || melhor.agendado } : melhor;
  return { ...base, texto: (melhor.texto + "\n" + d.texto).slice(0, 15000), leuTudo: true };
}
const nota = (d: DadosPix) => Number(d.pix) + Number(!!d.valor) + Number(!!d.txid) * 2;

export async function lerComprovantePix(arquivo: Blob): Promise<DadosPix> {
  let imagens: (HTMLImageElement | HTMLCanvasElement)[] = [], url = "";
  let melhor = extrairPix("");
  try {
    if (arquivo.type === "application/pdf") {
      const bytes = new Uint8Array(await arquivo.arrayBuffer());
      const pdfjs = await carregarScript(PDFJS, "pdfjsLib").then(lib => { lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return lib; });
      melhor = juntar(melhor, extrairPix((await textoEPaginasDoPDF(pdfjs, bytes.slice(), false)).texto));
      if (nota(melhor) === 4) return melhor;
      imagens = (await textoEPaginasDoPDF(pdfjs, bytes.slice(), true)).paginas;
    } else {
      url = URL.createObjectURL(arquivo);
      imagens = [await carregarImagem(url)];
    }
    const Tesseract = await carregarScript(TESSERACT, "Tesseract");
    const worker = await Tesseract.createWorker("por");
    try {
      for (const img of imagens) for (const [psm, grande] of [["3", false], ["6", false], ["6", true], ["4", true]] as const) {
        await worker.setParameters({ tessedit_pageseg_mode: psm });
        const fonte = grande || img instanceof HTMLCanvasElement ? escalarParaOCR(img) : img;
        melhor = juntar(melhor, extrairPix((await worker.recognize(fonte)).data.text));
        if (nota(melhor) === 4) return melhor;
      }
    } finally { await worker.terminate(); }
    return melhor;
  } finally { if (url) URL.revokeObjectURL(url); }
}
