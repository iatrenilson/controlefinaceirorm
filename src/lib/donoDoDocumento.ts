// De quem é o documento baixado no WhatsApp Web (2026-12-30, o usuário: "quando eu apertar para fazer download, já vai para a
// pasta do próprio cliente"; quem mandou pode ser o psicólogo ou o instrutor). Vale o que está escrito no documento; sem
// nada nele, o contato da conversa; na dúvida, a Passarinho pergunta. O arquivo não é guardado no sistema.
import { supabase } from "@/integrations/supabase/client";
import { carregarImagem, carregarScript, escalarParaOCR, PDFJS, PDFJS_WORKER, TESSERACT, textoEPaginasDoPDF } from "@/lib/lerDocumento";
import { ehAdminDeVerdade } from "@/lib/marca";
import { primeiroNome } from "@/lib/pastaCliente";

export interface Cli { nome: string; cpf: string | null; telefone: string | null; }
export interface Conversa { telefone: string; nome: string; }
export type Dono = { nome: string; como: "documento" | "conversa" } | { opcoes: string[] } | null;

const LIGA = new Set(["DE", "DA", "DO", "DAS", "DOS", "E"]);
const palavras = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter(w => w && !LIGA.has(w));
const doNome = (nome: string) => palavras(nome.replace(/\([^)]*\)/g, " "));
const digitos = (s: string | null) => (s ?? "").replace(/\D/g, "");
const chaveTel = (t: string | null) => { let d = digitos(t); if (d.length > 11 && d.startsWith("55")) d = d.slice(2); return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : ""; };

// Nome quase completo, no nome do arquivo ou numa linha do documento (2026-12-30: "CAIO LUAN MOURA DE PAIVA - FULANO.pdf"
// não achava o CAIO LUAN TESTE MOURA DE PAIVA). Seguidas e na ordem, começando pelo primeiro nome: 3 palavras dele, ou 2
// no nome do arquivo. Se depois delas vem outro sobrenome (JOÃO PEDRO COSTA x JOÃO PEDRO LIMA), pode ser outra pessoa:
// "certo" vira falso. Devolve só quem tem mais palavras iguais.
export function quaseCitados(texto: string, clientes: Cli[], minimo = 3): { lista: Cli[]; certo: boolean } {
  const linhas = texto.split(/\n|\s-\s|[_;:,()\d]+/).map(palavras);
  const pontos = clientes.map(c => {
    const p = doNome(c.nome); let melhor = 0, inteiro = false;
    for (const l of linhas) for (let i = 0; i < l.length; i++) {
      if (l[i] !== p[0]) continue;
      let k = 0, n = 0, fim = true; // palavras seguidas da linha que estão no nome, na mesma ordem
      for (let j = i; j < l.length; j++) { const onde = p.indexOf(l[j], k); if (onde < 0) { if (/^(FILHO|JUNIOR|JR|NETO|SOBRINHO)$/.test(l[j])) n = 0; fim = false; break; } k = onde + 1; n++; }
      if (n > melhor) { melhor = n; inteiro = fim; } else if (n === melhor && fim) inteiro = true;
    }
    return { melhor, inteiro };
  });
  const maior = Math.max(0, ...pontos.map(x => x.melhor));
  if (maior < minimo) return { lista: [], certo: false };
  const i = clientes.map((_, k) => k).filter(k => pontos[k].melhor === maior), certos = i.filter(k => pontos[k].inteiro);
  return { lista: (certos.length ? certos : i).map(k => clientes[k]), certo: certos.length > 0 };
}

// clientes citados no texto: pelo CPF e pelo nome completo ("... Silva" não vale quando está escrito "... Silva Filho")
export function citados(texto: string, clientes: Cli[]): { cpf: Cli[]; nome: Cli[] } {
  const cpfs = new Set([...texto.matchAll(/(?<!\d)\d{3}\s?\.?\s?\d{3}\s?\.?\s?\d{3}\s?[-–.]?\s?\d{2}(?!\d)/g)].map(m => digitos(m[0])));
  const t = ` ${palavras(texto).join(" ")} `;
  const nome = clientes.filter(c => {
    const p = doNome(c.nome);
    if (p.length < 2) return false;
    const n = ` ${p.join(" ")} `;
    for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) if (!/^(FILHO|JUNIOR|JR|NETO|SOBRINHO)\b/.test(t.slice(i + n.length))) return true;
    return false;
  });
  // "JOSE SILVA" dentro de "MARIA JOSE SILVA COSTA", que também é cliente: fica o nome maior
  const maior = nome.filter(c => !nome.some(o => o !== c && ` ${doNome(o.nome).join(" ")} `.includes(` ${doNome(c.nome).join(" ")} `) && doNome(o.nome).length > doNome(c.nome).length));
  return { cpf: clientes.filter(c => digitos(c.cpf).length === 11 && cpfs.has(digitos(c.cpf))), nome: maior };
}

// clientes desta conversa: pelo telefone do cadastro; sem ele, pelo nome do contato (primeiro nome e mais um iguais)
export function daConversa(conversa: Conversa, clientes: Cli[]): Cli[] {
  const tel = chaveTel(conversa.telefone);
  const porTel = tel ? clientes.filter(c => chaveTel(c.telefone) === tel) : [];
  if (porTel.length) return porTel;
  const n = palavras(conversa.nome || "");
  return n.length < 2 ? [] : clientes.filter(c => { const p = doNome(c.nome); return p[0] === n[0] && n.slice(1).some(w => w.length > 2 && p.slice(1).includes(w)); });
}

export function escolherDono(texto: string, conversa: Conversa, clientes: Cli[], escritorio = "", arquivo = ""): Dono {
  const chat = daConversa(conversa, clientes), c = citados(arquivo + "\n" + texto, clientes);
  let duvida = false;
  // sem o nome completo, vale o nome quase completo: primeiro o do arquivo, depois o do documento
  if (!c.cpf.length && !c.nome.length) {
    const doArq = quaseCitados(arquivo, clientes, 2), usar = doArq.certo ? doArq : quaseCitados(texto, clientes);
    c.nome = usar.lista; duvida = !usar.certo;
  }
  // o próprio escritório aparece em contrato e procuração: só conta se não houver mais ninguém
  const semEscritorio = (l: Cli[]) => { const r = l.filter(x => !escritorio || digitos(x.cpf) !== digitos(escritorio)); return r.length ? r : l; };
  const porCpf = semEscritorio(c.cpf).filter(x => !escritorio || digitos(x.cpf) !== digitos(escritorio) || !c.nome.some(n => n !== x));
  const cand = porCpf.length ? porCpf : semEscritorio(c.nome);
  const nomes = (l: Cli[]) => [...new Set(l.map(x => x.nome))].slice(0, 6);
  if (!cand.length) return chat.length === 1 ? { nome: chat[0].nome, como: "conversa" } : chat.length ? { opcoes: nomes(chat) } : null;
  if (cand.length > 1) {
    const comum = cand.filter(x => chat.includes(x));
    return comum.length === 1 ? { nome: comum[0].nome, como: "documento" } : { opcoes: nomes(cand) };
  }
  const um = cand[0], noArquivo = citados(arquivo, [um]).nome.length > 0 || quaseCitados(arquivo, [um], 2).certo;
  // o nome no arquivo foi alguém que escreveu: vale mais que a conversa
  const certo = !duvida && (porCpf.length > 0 || noArquivo || chat.includes(um) || (!chat.length && doNome(um.nome).length >= 3));
  // só o nome, e a conversa é de outro cliente (pode ser o pai ou a mãe escritos no documento): pergunta
  return certo ? { nome: um.nome, como: "documento" } : { opcoes: nomes([um, ...chat]) };
}

// Cliente sem cadastro, mas com pasta (2026-12-30, o usuário: "está escrito o nome dele corretamente, no mesmo canto").
// Todas as palavras da pasta têm de aparecer, na ordem, começando pelo primeiro nome e perto umas das outras. Pasta com uma
// palavra só, ou nome que pode ser pedaço do nome de outra pessoa: pergunta.
export interface PastaCli { nome: string; pasta: string; }
export function donoPelaPasta(arquivo: string, texto: string, contato: string, pastas: PastaCli[]): { nome: string; pasta: string } | { opcoes: PastaCli[] } | null {
  const ROTULO = /^(NOME|CLIENTE|SR|SRA|SENHOR|SENHORA|REQUERENTE|INTERESSADO|AVALIADO|CANDIDATO|ALUNO|OUTORGANTE|CONTRATANTE|PACIENTE|TITULAR|COMPLETO|CIVIL)$/;
  const procurar = (linhas: string[][], escrito: boolean) => pastas.map(f => {
    const p = palavras(f.nome); let certo = false, talvez = false;
    for (const l of linhas) for (let i = 0; i < l.length; i++) {
      if (l[i] !== p[0]) continue;
      let k = 1;
      for (let j = i + 1; j < Math.min(l.length, i + 7) && k < p.length; j++) if (l[j] === p[k]) k++;
      if (k < p.length) continue;
      const comeco = i === 0 || ROTULO.test(l[i - 1]);
      if (p.length === 1) { if (escrito && i === 0 && p[0].length > 3) talvez = true; }
      else if (escrito || comeco || p.length >= 3) certo = true; else talvez = true;
    }
    return { f, n: p.length, certo, talvez };
  }).filter(x => x.certo || x.talvez);
  for (const achadas of [procurar([palavras(arquivo)], true), procurar(texto.split("\n").map(palavras), false), procurar([palavras(contato)], true)]) {
    if (!achadas.length) continue;
    const maior = Math.max(...achadas.map(x => x.n)), m = achadas.filter(x => x.n === maior);
    return m.length === 1 && m[0].certo ? m[0].f : { opcoes: m.slice(0, 6).map(x => x.f) };
  }
  return null;
}

async function lerTexto(blob: Blob, bastaTexto: (t: string) => boolean): Promise<string> {
  let texto = "", imagens: (HTMLImageElement | HTMLCanvasElement)[] = [], url = "";
  try {
    if (blob.type.startsWith("text/plain")) return await blob.text(); // certidão do TJAM: o texto da página
    if (blob.type === "application/pdf") {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const pdfjs = await carregarScript(PDFJS, "pdfjsLib").then(lib => { lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; return lib; });
      texto = (await textoEPaginasDoPDF(pdfjs, bytes.slice(), false)).texto;
      if (bastaTexto(texto) || texto.replace(/\s/g, "").length > 300) return texto; // PDF com texto de verdade: não precisa de OCR
      imagens = (await textoEPaginasDoPDF(pdfjs, bytes.slice(), true)).paginas; // escaneado
    } else if (blob.type.startsWith("image/")) {
      url = URL.createObjectURL(blob);
      imagens = [await carregarImagem(url)];
    }
    if (!imagens.length) return texto;
    const Tesseract = await carregarScript(TESSERACT, "Tesseract");
    const worker = await Tesseract.createWorker("por");
    try {
      for (const img of imagens) for (const psm of ["6", "11"]) {
        await worker.setParameters({ tessedit_pageseg_mode: psm });
        texto += "\n" + (await worker.recognize(escalarParaOCR(img))).data.text;
        if (bastaTexto(texto)) return texto;
      }
    } finally { await worker.terminate(); }
    return texto;
  } finally { if (url) URL.revokeObjectURL(url); }
}

export async function donoDoDocumento(dataUrl: string, arquivo: string, conversa: Conversa, pastas: PastaCli[] = []) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false };
  if (!/Windows NT/.test(navigator.userAgent) || !(await ehAdminDeVerdade())) return { ok: true };
  const [{ data, error }, { data: cfg }] = await Promise.all([
    (supabase as any).from("declaracao_clientes").select("nome,cpf,telefone").eq("owner_id", session.user.id),
    (supabase as any).from("app_config").select("valor").eq("chave", "contratado").maybeSingle(),
  ]);
  if (error) return { ok: false };
  const clientes = (data ?? []) as Cli[], escritorio = String(cfg?.valor?.cpf ?? "");
  const doArquivo = arquivo.replace(/\.[a-z0-9]+$/i, "");
  const achou = (t: string) => { const c = citados(t, clientes); return c.cpf.length + c.nome.length > 0 || !!donoPelaPasta("", t, "", pastas); };
  let texto = "";
  // no máximo 30 s; sem conseguir ler, fica com o nome do arquivo e a conversa
  try { texto = await Promise.race([dataUrl ? lerTexto(await (await fetch(dataUrl)).blob(), achou) : "", new Promise<string>(r => setTimeout(() => r(""), 30000))]); } catch { /* arquivo com senha ou estragado */ }
  const d = escolherDono(texto, conversa, clientes, escritorio, doArquivo);
  // ninguém do cadastro no documento: a pasta com o nome dele
  if (!d || ("como" in d && d.como === "conversa")) {
    const p = donoPelaPasta(doArquivo, texto, d ? "" : conversa.nome || "", pastas);
    if (p) return "opcoes" in p ? { ok: true, opcoes: p.opcoes.map(o => ({ nome: o.pasta.split("\\").pop(), unico: false, pasta: o.pasta })) } : { ok: true, nome: p.nome, como: "pasta", unico: false, pasta: p.pasta };
  }
  const unico = (nome: string) => clientes.filter(c => primeiroNome(c.nome) === primeiroNome(nome)).length <= 1;
  if (!d) return { ok: true };
  return "opcoes" in d ? { ok: true, opcoes: d.opcoes.map(nome => ({ nome, unico: unico(nome) })) } : { ok: true, ...d, unico: unico(d.nome) };
}
