// Lê expedição, validade e número de série do PDF de um documento da Carteira CAC (CR, CRAF, GT, certificado).
// Saiu de CarteiraDIgital.tsx (2026-12-20) para a carteira do cliente usar também, quando ele mesmo envia o documento.
function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
    const s = document.createElement("script");
    s.src = src; s.onload = () => resolve(); s.onerror = reject;
    document.head.appendChild(s);
  });
}

const MESES_BR: Record<string, string> = {
  janeiro: "01", fevereiro: "02", março: "03", abril: "04",
  maio: "05", junho: "06", julho: "07", agosto: "08",
  setembro: "09", outubro: "10", novembro: "11", dezembro: "12",
};

export async function extrairDatasDocPDF(file: File): Promise<{ exp: string; val: string; serie: string }> {
  try {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js");
    const lib = (window as any).pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await lib.getDocument({ data: bytes }).promise;
    let fullText = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      fullText += content.items.map((item: any) => item.str).join(" ") + " ";
    }

    const norm = (d: string) => d.replace(/[\-\.]/g, "/");
    const txtToDate = (day: string, mon: string, yr: string) => {
      const m = MESES_BR[mon.toLowerCase()];
      return m ? `${day.padStart(2, "0")}/${m}/${yr}` : "";
    };

    let exp = "";
    let val = "";
    let serie = "";

    // Expedição — numérico
    const eNum = fullText.match(/(?:EXPEDI[CÇ][AÃ]O|EXPEDIDA\s+EM|DATA\s+DE\s+EXPEDI[CÇ]|EMISS[AÃ]O|EMITID)[^\d]{0,40}(\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4})/i);
    if (eNum) exp = norm(eNum[1]);
    else {
      const eTxt = fullText.match(/(?:EXPEDI[CÇ][AÃ]O|EXPEDIDA\s+EM|DATA\s+DE\s+EXPEDI[CÇ]|EMISS[AÃ]O|EMITID)[^\d]{0,60}(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})/i);
      if (eTxt) exp = txtToDate(eTxt[1], eTxt[2], eTxt[3]);
    }

    // CR: a data em que saiu vem junto da cidade ("MANAUS/AM, 11/06/2026"); é dela que sai o prazo da habitualidade
    if (!exp && /CERTIFICADO DE REGISTRO/i.test(fullText) && !/ARMA DE FOGO/i.test(fullText)) exp = fullText.match(/[A-ZÀ-Ú]\s*\/\s*[A-Z]{2},\s*(\d{2}\/\d{2}\/\d{4})/)?.[1] ?? "";

    // Validade — detecta intervalo "DD/MM/YYYY [a|à] DD/MM/YYYY" primeiro (formato GT)
    const rangeMatch = fullText.match(/(\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4})\s+[aà]\s+(\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4})/i);
    if (rangeMatch) {
      val = norm(rangeMatch[2]); // só a data final
    } else {
      // Validade — data única com palavra-chave
      const VAL_REGEX = /(?:V[AÁ]LID[OA](?:\s+\w+){0,5}\s+AT[EÉ]|VALIDADE|VENCIMENTO|PRAZO\s+DE\s+VALID|TRANSPORTE\s+AT[EÉ])[^\d]{0,50}(\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4})/i;
      const vNum = fullText.match(VAL_REGEX);
      if (vNum) val = norm(vNum[1]);
      else {
        const VAL_TXT = /(?:V[AÁ]LID[OA](?:\s+\w+){0,5}\s+AT[EÉ]|VALIDADE|VENCIMENTO|PRAZO\s+DE\s+VALID|TRANSPORTE\s+AT[EÉ])[^\d]{0,70}(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})/i;
        const vTxt = fullText.match(VAL_TXT);
        if (vTxt) val = txtToDate(vTxt[1], vTxt[2], vTxt[3]);
      }
    }

    // Número de série da arma
    const seriePatterns = [
      /(?:N[UÚ]MERO\s+DE\s+S[EÉ]RIE|N[.ºo°]\s*DE\s+S[EÉ]RIE|S[EÉ]RIE)[:\s]+([A-Z]{0,3}\d{4,}[A-Z\d\-]*)/i,
      /(?:N[.ºo°]\s*DA\s+ARMA|ARMA\s+N[.ºo°])[:\s]+([A-Z]{0,3}\d{4,}[A-Z\d\-]*)/i,
      /(?:(?:CRAF|GT|GUIA|REGISTRO)\s*N[.ºo°]?)[:\s]+([A-Z]{0,3}\d{4,}[A-Z\d\-]*)/i,
    ];
    for (const pat of seriePatterns) {
      const m = fullText.match(pat);
      if (m) { serie = m[1].trim().replace(/\s+/g, ""); break; }
    }

    // Fallback: ordena datas cronologicamente — a mais antiga = expedição, a mais recente = validade
    if (!val) {
      const rawDates = [...new Set((fullText.match(/\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4}/g) ?? []).map(norm))];
      const parsed = rawDates
        .map(s => { const [d, m, y] = s.split("/").map(Number); return { str: s, ts: new Date(y, m - 1, d).getTime() }; })
        .filter(x => !isNaN(x.ts))
        .sort((a, b) => a.ts - b.ts);
      if (!exp && parsed.length > 0) exp = parsed[0].str;
      const candidates = parsed.filter(x => x.str !== exp);
      if (candidates.length > 0) val = candidates[candidates.length - 1].str;
    }

    return { exp, val, serie };
  } catch {
    return { exp: "", val: "", serie: "" };
  }
}
