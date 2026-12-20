// Lê o PDF da GRU (gerado no site do Tesouro) e tira os campos para pagar por Pix no PagTesouro (2026-12-20).
// O PDF tem uma tabela: o rótulo fica à esquerda e o valor à direita, na mesma altura. Lê pela posição de cada texto e,
// se algum campo não for achado assim, tenta pelo formato no texto todo. Tudo pode ser corrigido na tela antes de pagar.
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

let carregando: Promise<any> | null = null;
function pdfjs(): Promise<any> {
  const w = window as any;
  if (w.pdfjsLib) return Promise.resolve(w.pdfjsLib);
  carregando ??= new Promise((ok, falha) => {
    const s = document.createElement("script");
    s.src = PDFJS; s.crossOrigin = "anonymous";
    s.onload = () => { if (w.pdfjsLib) { w.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; ok(w.pdfjsLib); } else falha(new Error("pdf.js não carregou")); };
    s.onerror = () => { carregando = null; falha(new Error("pdf.js não carregou")); };
    document.head.appendChild(s);
  });
  return carregando;
}

export interface DadosGru {
  codigo: string;       // código de recolhimento, ex.: 11300-0
  ug: string;           // UG favorecida, ex.: 167086
  orgao: string;        // nome da unidade favorecida
  nome: string;
  cpf: string;          // só números
  referencia: string;
  competencia: string;  // MM/AAAA
  vencimento: string;   // DD/MM/AAAA
  principal: number;
  desconto: number;
  deducoes: number;
  mora: number;
  juros: number;
  acrescimos: number;
  total: number;
  instrucoes: string;
}

// serviço do PagTesouro para cada GRU conhecida (UG + código de recolhimento)
export const SERVICOS_PAGTESOURO: Record<string, { servico: string; nome: string }> = {
  "167086|11300": { servico: "000835", nome: "Taxa de Fiscalização de Produtos Controlados (Exército)" },
};
export const servicoDaGru = (d: Pick<DadosGru, "ug" | "codigo">) =>
  SERVICOS_PAGTESOURO[`${d.ug.replace(/\D/g, "").slice(0, 6)}|${d.codigo.replace(/\D/g, "").slice(0, 5)}`] || null;

const reais = (s: string) => Number(String(s).replace(/[^\d,]/g, "").replace(",", ".")) || 0;
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export async function lerGru(arquivo: File): Promise<DadosGru> {
  const lib = await pdfjs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
  const page = await pdf.getPage(1);
  const tc = await page.getTextContent();
  const itens = (tc.items as { str: string; transform: number[]; width: number }[])
    .filter(i => i.str?.trim())
    .map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width }));
  const texto = itens.map(i => i.s).join("\n");

  // valor à direita do rótulo, na mesma altura (a célula do CPF é mais alta: aceita até 12 pontos de diferença)
  const aDireita = (rotulo: RegExp) => {
    const r = itens.find(i => rotulo.test(norm(i.s)));
    if (!r) return "";
    const cands = itens.filter(i => i !== r && i.x > r.x + r.w && Math.abs(i.y - r.y) <= 12);
    cands.sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y) || a.x - b.x);
    return cands[0]?.s || "";
  };
  // valor logo abaixo do rótulo (nome do contribuinte, unidade favorecida, instruções)
  const abaixo = (rotulo: RegExp) => {
    const r = itens.find(i => rotulo.test(norm(i.s)));
    if (!r) return "";
    const cands = itens.filter(i => i !== r && i.y < r.y && r.y - i.y < 25 && Math.abs(i.x - r.x) < 60);
    cands.sort((a, b) => b.y - a.y);
    return cands[0]?.s || "";
  };

  let codigo = aDireita(/^codigo de recolhimento/);
  if (!/\d{5}-?\d/.test(codigo)) codigo = texto.match(/\b\d{5}-\d\b/)?.[0] || "";
  let referencia = aDireita(/^numero de referencia/).replace(/\D/g, "");
  let competencia = aDireita(/^competencia/).replace(/\D/g, "");
  let vencimento = aDireita(/^vencimento/);
  if (!/\d{2}\/\d{2}\/\d{4}/.test(vencimento)) vencimento = texto.match(/\b\d{2}\/\d{2}\/\d{4}\b/)?.[0] || "";
  let cpf = aDireita(/^cnpj\/cpf|^cpf/).replace(/\D/g, "");
  if (cpf.length !== 11 && cpf.length !== 14) cpf = (texto.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/)?.[0] || "").replace(/\D/g, "");
  let ug = aDireita(/^ug ?\/ ?gestao/).replace(/\D/g, "").slice(0, 6);
  if (!ug) ug = (texto.match(/\b(\d{6})\/\d{5}\b/)?.[1] || "");
  if (competencia.length === 6) competencia = competencia.slice(0, 2) + "/" + competencia.slice(2);
  else competencia = "";

  return {
    codigo, ug, referencia, competencia, vencimento, cpf,
    orgao: abaixo(/^nome da unidade favorecida/),
    nome: abaixo(/^nome do contribuinte/),
    instrucoes: abaixo(/^instrucoes/),
    principal: reais(aDireita(/^\(=\) ?valor principal/)),
    desconto: reais(aDireita(/^\(-\) ?desconto/)),
    deducoes: reais(aDireita(/^\(-\) ?outras deducoes/)),
    mora: reais(aDireita(/^\(\+\) ?mora/)),
    juros: reais(aDireita(/^\(\+\) ?juros/)),
    acrescimos: reais(aDireita(/^\(\+\) ?outros acrescimos/)),
    total: reais(aDireita(/^\(=\) ?valor total/)),
  };
}
