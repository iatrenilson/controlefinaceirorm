// Junta vários PDFs (e fotos) em um arquivo só. O Portal da PF aceita um arquivo por item, e o cliente às vezes tem a
// declaração de mais de um clube, cada uma assinada no Gov.br (2026-12-23, pedido do usuário).
// Juntar as páginas sempre faz a assinatura digital perder a validade no arquivo novo. Por isso os originais assinados
// vão ANEXADOS dentro do PDF, byte por byte, e uma folha no começo explica como conferir cada um.

const PDF_LIB = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";

export type ArquivoParaJuntar = { nome: string; bytes: Uint8Array };
export type PdfJuntado = { bytes: Uint8Array; assinados: number };

const ehPdf = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, 1024)).includes("%PDF-");
const ehPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50;
const ehJpg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8;

// A assinatura digital sempre grava "/ByteRange" sem compressão (é o trecho do arquivo que ela protege)
export function pdfAssinado(b: Uint8Array): boolean {
  const alvo = "/ByteRange";
  for (let i = b.indexOf(47); i !== -1; i = b.indexOf(47, i + 1)) {
    let k = 1;
    while (k < alvo.length && b[i + k] === alvo.charCodeAt(k)) k++;
    if (k === alvo.length) return true;
  }
  return false;
}

// Carimbo da assinatura (e campos preenchidos) é um "campo" do PDF, não faz parte da página: passa para dentro dela,
// para continuar aparecendo depois de juntar
function fixarCampos(L: any, pagina: any) {
  const { PDFName, PDFDict, PDFStream, PDFArray, PDFNumber } = L;
  const N = (s: string) => PDFName.of(s);
  const anots = pagina.node.Annots?.();
  if (!anots) return;
  const ctx = pagina.doc.context;
  const numeros = (a: any): number[] | null =>
    a instanceof PDFArray ? a.asArray().map((v: any) => { const n = ctx.lookup(v); return n instanceof PDFNumber ? n.asNumber() : NaN; }) : null;
  const ficam: any[] = [];
  for (const ref of anots.asArray()) {
    const an = ctx.lookup(ref);
    if (!(an instanceof PDFDict) || an.lookup(N("Subtype")) !== N("Widget")) { ficam.push(ref); continue; }
    const oculto = ((an.lookup(N("F")) as any)?.asNumber?.() ?? 0) & (2 | 32);
    const ap = an.lookup(N("AP"));
    let refAp = ap instanceof PDFDict ? ap.get(N("N")) : undefined;
    let forma = ctx.lookup(refAp);
    if (forma instanceof PDFDict && !(forma instanceof PDFStream)) {
      const estado = an.lookup(N("AS"));
      refAp = estado ? forma.get(estado) : undefined;
      forma = ctx.lookup(refAp);
    }
    const rect = numeros(an.lookup(N("Rect")));
    if (oculto || !(forma instanceof PDFStream) || !refAp || !rect) continue;
    const bbox = numeros(forma.dict.lookup(N("BBox")));
    const m = numeros(forma.dict.lookup(N("Matrix"))) ?? [1, 0, 0, 1, 0, 0];
    if (!bbox || [...bbox, ...rect, ...m].some(Number.isNaN)) continue;
    // regra do PDF: a caixa do desenho (já com a matriz dele) é encaixada no retângulo do campo
    const cantos = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]]
      .map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
    const x0 = Math.min(...cantos.map(c => c[0])), x1 = Math.max(...cantos.map(c => c[0]));
    const y0 = Math.min(...cantos.map(c => c[1])), y1 = Math.max(...cantos.map(c => c[1]));
    if (!(x1 > x0) || !(y1 > y0)) continue;
    const rx = Math.min(rect[0], rect[2]), ry = Math.min(rect[1], rect[3]);
    const sx = Math.abs(rect[2] - rect[0]) / (x1 - x0), sy = Math.abs(rect[3] - rect[1]) / (y1 - y0);
    if (!sx || !sy) continue; // assinatura sem carimbo na página
    forma.dict.set(N("Type"), N("XObject"));
    forma.dict.set(N("Subtype"), N("Form"));
    const nome = pagina.node.newXObject("Campo", refAp);
    pagina.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(sx, 0, 0, sy, rx - x0 * sx, ry - y0 * sy),
      L.drawObject(nome), L.popGraphicsState());
  }
  pagina.node.set(N("Annots"), ctx.obj(ficam));
}

// A fonte padrão do PDF não tem todos os sinais: o que ela não desenha vira "?"
const textoSeguro = (s: string) => s.normalize("NFC").replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

export async function montarPdfUnico(L: any, arquivos: ArquivoParaJuntar[]): Promise<PdfJuntado> {
  const { PDFDocument, PDFName, StandardFonts, rgb } = L;
  const A4 = [595.28, 841.89] as [number, number];
  const unico = await PDFDocument.create();
  const partes: { nome: string; de: number; ate: number; anexo?: number; assinado: boolean }[] = [];
  const originais: ArquivoParaJuntar[] = [];
  let total = 0;

  for (const a of arquivos) {
    const de = total + 1;
    let assinado = false, guardar = false;
    if (ehPdf(a.bytes)) {
      let doc: any;
      try { doc = await PDFDocument.load(a.bytes, { updateMetadata: false }); }
      catch (e) {
        throw new Error(/encrypt/i.test(String(e)) ? `"${a.nome}" está protegido e não dá para juntar.` : `Não consegui abrir "${a.nome}".`);
      }
      assinado = pdfAssinado(a.bytes);
      // PDF que já traz originais dentro (feito por esta mesma ferramenta) também vai inteiro, senão eles se perderiam
      const nomes = doc.catalog.lookup(PDFName.of("Names"));
      guardar = assinado || !!nomes?.get?.(PDFName.of("EmbeddedFiles"));
      for (const p of await unico.copyPages(doc, doc.getPageIndices())) {
        unico.addPage(p);
        fixarCampos(L, p);
        total++;
      }
    } else if (ehJpg(a.bytes) || ehPng(a.bytes)) {
      const img = ehJpg(a.bytes) ? await unico.embedJpg(a.bytes) : await unico.embedPng(a.bytes);
      const d = img.scaleToFit(A4[0] - 40, A4[1] - 40);
      unico.addPage(A4).drawImage(img, { x: (A4[0] - d.width) / 2, y: (A4[1] - d.height) / 2, width: d.width, height: d.height });
      total++;
    } else throw new Error(`"${a.nome}" não é PDF nem foto JPG ou PNG.`);
    if (guardar) originais.push(a);
    partes.push({ nome: a.nome, de, ate: total, anexo: guardar ? originais.length : undefined, assinado });
  }

  if (originais.length) {
    const normal = await unico.embedFont(StandardFonts.Helvetica), forte = await unico.embedFont(StandardFonts.HelveticaBold);
    const larg = A4[0] - 120;
    let pg = unico.insertPage(0, A4), folhas = 1, y = 770;
    const escrever = (texto: string, fonte: any, size: number, depois: number) => {
      const linhas: string[] = [];
      let atual = "";
      for (const palavra of textoSeguro(texto).split(" ")) {
        let p = palavra;
        if (atual && fonte.widthOfTextAtSize(`${atual} ${p}`, size) > larg) { linhas.push(atual); atual = ""; }
        while (!atual && fonte.widthOfTextAtSize(p, size) > larg) { // nome de arquivo comprido, sem espaços
          let n = p.length;
          while (fonte.widthOfTextAtSize(p.slice(0, n), size) > larg) n--;
          linhas.push(p.slice(0, n)); p = p.slice(n);
        }
        atual = atual ? `${atual} ${p}` : p;
      }
      if (atual) linhas.push(atual);
      for (const l of linhas) {
        if (y < 60) { pg = unico.insertPage(folhas++, A4); y = 780; }
        pg.drawText(l, { x: 60, y, size, font: fonte, color: rgb(0, 0, 0) });
        y -= size * 1.45;
      }
      y -= depois;
    };
    escrever("DOCUMENTOS REUNIDOS EM UM ÚNICO PDF", forte, 15, 14);
    escrever("Este arquivo reúne os documentos listados abaixo. Os originais assinados digitalmente estão anexados dentro deste PDF, sem nenhuma alteração, para que cada assinatura possa ser conferida.", normal, 11, 16);
    partes.forEach((p, i) => {
      escrever(`${i + 1}. ${p.nome.replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ")}`, forte, 11, 0);
      // a conta supõe uma folha de lista; com muitos arquivos (lista de duas folhas) não escreve a página para não errar
      const pags = partes.length > 8 ? "" : p.de === p.ate ? `Página ${p.de + 1}` : `Páginas ${p.de + 1} a ${p.ate + 1}`;
      escrever([pags, p.assinado && "assinado digitalmente", p.anexo && `original no anexo ${p.anexo}`].filter(Boolean).join(" - "), normal, 10, 8);
    });
    y -= 8;
    escrever("Como conferir as assinaturas", forte, 12, 4);
    escrever("1. Abra este arquivo no Adobe Acrobat Reader e clique no clipe (Anexos).", normal, 11, 2);
    escrever("2. Salve o documento original no computador.", normal, 11, 2);
    escrever("3. Envie o original em https://validar.iti.gov.br", normal, 11, 0);

    for (const [i, o] of originais.entries()) {
      await unico.attach(o.bytes, `${String(i + 1).padStart(2, "0")} - ${o.nome}`, { mimeType: "application/pdf", description: "Original assinado digitalmente" });
    }
    unico.catalog.set(PDFName.of("PageMode"), PDFName.of("UseAttachments")); // já abre mostrando os anexos
  }
  return { bytes: await unico.save(), assinados: partes.filter(p => p.assinado).length };
}

let carregando: Promise<void> | null = null;
function carregarPdfLib(): Promise<void> {
  if ((window as any).PDFLib) return Promise.resolve();
  return carregando ??= new Promise<void>((ok, erro) => {
    const s = document.createElement("script");
    s.src = PDF_LIB; s.onload = () => ok();
    s.onerror = () => { carregando = null; s.remove(); erro(new Error("Sem internet para juntar os PDFs. Tente de novo.")); };
    document.head.appendChild(s);
  });
}

export async function juntarArquivos(arquivos: File[], nome: string): Promise<{ file: File; assinados: number }> {
  await carregarPdfLib();
  const lidos = await Promise.all(arquivos.map(async f => ({ nome: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
  const r = await montarPdfUnico((window as any).PDFLib, lidos);
  return { file: new File([r.bytes as BlobPart], nome, { type: "application/pdf" }), assinados: r.assinados };
}
