// Modo abordagem do CAC em Dia (2026-12-22): junta o CRAF e as guias de tráfego de cada arma. A ligação certa é o número
// de série, que vem escrito no PDF dos dois documentos; sem ele, vale o nome da arma. Na dúvida não junta: o documento
// aparece à parte, para nunca mostrar o CRAF de uma arma com a guia de outra.
import { ultimaData } from "@/lib/avisosCarteira";
import { carregarPDFJS } from "@/lib/crColorido";

export interface DocArma { id?: string; tipo: string; arquivo_path: string; arquivo_nome: string; data_validade?: string; nome_arma?: string; numero_serie?: string; }
export interface Arma { chave: string; nome: string; serie: string; crafs: DocArma[]; guias: DocArma[]; confira: boolean; }

// série = letras e números juntos (ex.: ABC123456); calibre fica de fora (9X19MM, 380ACP, 357MAG)
// devolve os candidatos separados por vírgula; quando há mais de um, montarArmas fica com o que aparece em outro documento
export function serieDoTexto(texto: string): string {
  const achadas = new Set((texto.toUpperCase().match(/\b(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{6,12}\b/g) ?? [])
    .filter(s => !/^\d+X\d+/.test(s) && !/^\d{2,3}[A-Z]+$/.test(s)));
  return [...achadas].slice(0, 12).join(",");
}

const chaveSeries = "cac_series_v2";
// série lida do PDF, guardada no aparelho (vale também sem internet); null = não consegui abrir agora
export async function lerSerie(path: string, url: string): Promise<string | null> {
  let guardadas: Record<string, string> = {};
  try { guardadas = JSON.parse(localStorage.getItem(chaveSeries) || "{}"); } catch { /* sem armazenamento */ }
  if (path in guardadas) return guardadas[path];
  try {
    const lib = await carregarPDFJS();
    const r = await fetch(url);
    if (!r.ok) return null;
    const pdf = await lib.getDocument({ data: new Uint8Array(await r.arrayBuffer()) }).promise;
    let texto = "";
    try {
      for (let i = 1; i <= pdf.numPages; i++) texto += (await (await pdf.getPage(i)).getTextContent()).items.map((x: { str: string }) => x.str).join(" ") + " ";
    } finally { await pdf.destroy(); }
    const serie = serieDoTexto(texto);
    try { localStorage.setItem(chaveSeries, JSON.stringify({ ...JSON.parse(localStorage.getItem(chaveSeries) || "{}"), [path]: serie })); } catch { /* sem espaço */ }
    return serie;
  } catch { return null; }
}

const ms = (d: DocArma) => { const u = ultimaData(d.data_validade || ""); if (!u) return 0; const [dia, mes, ano] = u.split("/").map(Number); return new Date(ano, mes - 1, dia).getTime(); };
export const maisNovoPrimeiro = (a: DocArma, b: DocArma) => ms(b) - ms(a);
const semSerie = (nome: string) => nome.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
const igual = (nome: string) => semSerie(nome).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function montarArmas(docs: DocArma[], series: Record<string, string | null>): { armas: Arma[]; soltos: DocArma[] } {
  const armas: Arma[] = [], soltos: DocArma[] = [];
  const por = (d: DocArma) => (d.tipo === "craf" ? "crafs" : "guias") as "crafs" | "guias";
  const nova = (chave: string, serie: string): Arma => { const a = { chave, nome: "", serie, crafs: [], guias: [], confira: false }; armas.push(a); return a; };
  const lista = docs.filter(d => d.tipo === "craf" || d.tipo === "gt");
  const candidatos = new Map(lista.map(d => [d, (series[d.arquivo_path] || (d.numero_serie || "").toUpperCase().replace(/[^A-Z0-9]/g, "")).split(",").filter(Boolean)]));
  const certas = new Set([...candidatos.values()].filter(c => c.length === 1).map(c => c[0]));
  const serieDe = (d: DocArma) => {
    const c = candidatos.get(d)!;
    if (c.length < 2) return c[0] ?? "";
    // mais de um código no PDF: é a série o único que também está em outro documento
    const conhecidas = c.filter(s => certas.has(s));
    const repetidas = conhecidas.length ? conhecidas : c.filter(s => lista.some(o => o !== d && o.tipo !== d.tipo && candidatos.get(o)!.includes(s)));
    return repetidas.length === 1 ? repetidas[0] : "";
  };
  const semNada: DocArma[] = [];
  for (const d of lista) {
    const s = serieDe(d);
    if (!s) continue;
    const a = armas.find(x => x.serie === s) ?? nova(s, s);
    a[por(d)].push(d);
    if (!a.nome && d.nome_arma) a.nome = semSerie(d.nome_arma);
  }
  for (const d of lista) {
    if (serieDe(d)) continue;
    const n = igual(d.nome_arma || "");
    if (!n) { semNada.push(d); continue; }
    const mesmas = armas.filter(x => igual(x.nome) === n);
    if (mesmas.length > 1) { soltos.push(d); continue; }
    const a = mesmas[0] ?? nova("nome:" + n, "");
    if (a.serie) a.confira = true;
    a.nome ||= semSerie(d.nome_arma!); a[por(d)].push(d);
  }
  // sem série e sem nome: só junta quando a pessoa tem uma arma só, e avisa para conferir
  const crafsSem = semNada.filter(d => d.tipo === "craf");
  const cabe = armas.length === 0 ? crafsSem.length <= 1 : armas.length === 1 && crafsSem.length <= (armas[0].crafs.length ? 0 : 1);
  if (semNada.length && cabe) {
    const a = armas[0] ?? nova("unica", "");
    semNada.forEach(d => a[por(d)].push(d));
    if (a.crafs.length && a.guias.length) a.confira = true;
  } else soltos.push(...semNada);
  for (const a of armas) { a.nome ||= "Arma"; a.crafs.sort(maisNovoPrimeiro); a.guias.sort(maisNovoPrimeiro); }
  return { armas, soltos };
}
