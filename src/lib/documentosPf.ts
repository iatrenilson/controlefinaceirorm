// Documento pronto do Portal PF direto na carteira do cliente (2026-12-23, o usuário pediu: "para guia, para CR, para
// CRAF"). A Passarinho pega o arquivo da impressora de "Minhas solicitações" e entrega aqui; esta parte confere de quem
// é, descobre o tipo, a validade e a arma, e guarda em carteira_docs. Vale para toda carteira: quem não paga só vê os
// documentos depois de pagar (regra do get_carteira_v2).
import { supabase } from "@/integrations/supabase/client";
import { carregarPDFJS } from "@/lib/crColorido";
import { extrairDatasDocPDF } from "@/lib/datasDocCarteira";

const BUCKET = "carteira-docs";
// os tipos gerados do Supabase estão atrasados (não têm estas tabelas): sem tipo aqui, com o formato declarado abaixo
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
interface DocGuardado { id: string; tipo: string; arquivo_path: string; arquivo_nome?: string | null; nome_arma: string | null; data_validade: string | null }
export type TipoDoc = "gt" | "craf" | "cr";
export interface InfoDoc { tipo: TipoDoc | null; numero: string; serie: string; arma: string; cpfs: string[]; escrita: string }

const so = (s: string) => (s || "").replace(/\D/g, "");
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toUpperCase();

const ESPECIES = "PISTOLA|REVOLVER|ESPINGARDA|CARABINA(?: ?/ ?FUZIL)?|FUZIL|RIFLE|GARRUCHA|MOSQUETAO|SUBMETRALHADORA";
const MARCAS = /^(?:FORJAS TAURUS(?: S[./]?A\.?)?|TAURUS ARMAS(?: S[./]?A\.?)?|TAURUS|AMADEO ROSSI|ROSSI|IMBEL|CBC|GLOCK|CZ|BERETTA|SMITH ?& ?WESSON|SIG SAUER|BOITO|CANIK|TISAS|GIRSAN|ARMSCOR)\s+/;
const CALIBRE = "(?:\\.\\d{2,3}|\\d{1,2}(?:[.,]\\d+)?\\s?X\\s?\\d+|\\d{1,3}\\s?(?:GA|MM|ACP|AUTO|MAG|TPC|WIN|LR)\\b)";

// O que está escrito no documento. O número da guia é o próprio protocolo do pedido (2026-0000492606 → 20260000492606)
export function lerInfoDoc(texto: string): InfoDoc {
  const t = plano(texto);
  const cpfs = [...new Set((t.match(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g) ?? []).map(so))];
  const tipo: TipoDoc | null = /GUIA DE TRAFEGO|AUTORIZACAO PARA TRAFEGO/.test(t) ? "gt"
    : /CERTIFICADO DE REGISTRO (?:FEDERAL )?DE ARMA DE FOGO/.test(t) ? "craf"
    : /CERTIFICADO DE REGISTRO/.test(t) ? "cr" : null;
  let numero = "", serie = "", arma = "", escrita = "";
  if (tipo === "gt") {
    numero = t.match(/GTE N\S*\s*(\d{8,})/)?.[1] ?? "";
    const fim = t.slice(Math.max(0, t.search(/PRODUTOS CONTROLADOS A SEREM/)));
    const armas: { serie: string; nome: string }[] = [];
    const novas = new RegExp(`\\b((?=[A-Z0-9]*\\d)[A-Z0-9]{4,14}) \\d{6,12} (?:${ESPECIES}) (.+?) ${CALIBRE}`, "g");
    for (const m of fim.matchAll(novas)) armas.push({ serie: m[1], nome: m[2].replace(MARCAS, "") });
    if (!armas.length) {
      const antigas = new RegExp(`\\b(?:${ESPECIES}) (.+?) ${CALIBRE}.{0,14}? ((?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\\d)[A-Z0-9]{6,14}) \\d+\\b`, "g");
      for (const m of fim.matchAll(antigas)) armas.push({ serie: m[2], nome: m[1].replace(MARCAS, "") });
    }
    if (armas.length === 1) serie = armas[0].serie;
    arma = [...new Set(armas.map(a => a.nome.trim()))].join(" + ").slice(0, 80);
  } else if (tipo === "craf") {
    // espécie, marca, calibre, série, nº SIGMA e expedição. O CRAF do Portal PF não tem SIGMA (o nº do registro vem antes da
    // espécie) e o calibre pode trazer "(RESTRITO)" ou "(PERMITIDO)" (2026-12-27, o CRAF entrava sem a arma)
    const m = t.match(new RegExp(`(?:\\b(\\d{6,12}) )?\\b(${ESPECIES}) (.{2,90}?) ((?=[A-Z]*\\d)[A-Z0-9]{5,14})(?: (\\d{6,12}))? \\d{2}/\\d{2}/\\d{4}`));
    if (m) {
      const descricao = m[3].replace(/\s*\((?:RESTRITO|PERMITIDO)\)/g, "").trim(); // "FORJAS TAURUS .38 TPC"
      const marca = descricao.replace(/ \.?\d.*$/, ""); // o calibre começa no primeiro número
      escrita = `${m[2]} ${descricao}`.slice(0, 80);
      serie = m[4]; numero = m[5] || m[1] || "";
      arma = `${m[2]} ${marca}`.replace(/FORJAS TAURUS|TAURUS ARMAS(?: S[./]?A\.?)?/, "TAURUS").trim().slice(0, 80);
    }
  }
  return { tipo, numero, serie, arma, cpfs, escrita };
}

// Data de conclusão do processo (2026-12-24, o usuário): a primeira data da validade ("Validade: 23/12/2026 à 21/06/2027");
// sem intervalo (CR, CRAF), a expedição. Só vale data recente: nascimento ou outra data solta do documento não passa.
export function dataDeConclusao(texto: string, expedicao = "", hoje = new Date()): string | null {
  const br = plano(texto).match(/VALIDADE[^\d]{0,20}(\d{2}\/\d{2}\/\d{4})\s*(?:A|ATE|-)\s*\d{2}\/\d{2}\/\d{4}/)?.[1]
    ?? (expedicao || plano(texto).match(/[A-Z]\/[A-Z]{2}, (\d{2}\/\d{2}\/\d{4})/)?.[1] || ""); // "Manaus/AM, 05/11/2026" (CR e CRAF do Sinarm)
  const m = br.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const dias = (hoje.getTime() - new Date(+m[3], +m[2] - 1, +m[1]).getTime()) / 86400000;
  return dias >= 0 && dias <= 120 ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

// Clube da guia (2026-12-23, o usuário pediu): a guia não traz o nome, só o endereço do destino. Valem primeiro os clubes
// cadastrados na Passarinho (rua e número iguais) e depois os endereços das guias que o escritório já nomeou pelo clube.
export interface ClubeGt { nome?: string; logradouro?: string; numero?: string; cidade?: string }
const CLUBES: [RegExp, string][] = [
  [/JULIET PAPA|MAXIMIANO,? ?8\b/, "Juliet Papa"],
  [/RAMAL DO CATE|RODOVIA AM[ -]?010\b/, "CATE"],
  [/CACAU PIRERA|MAN[UO]EL URBANO/, "CTA Iranduba"],
  [/AV\S* COMPENSA,? ?(?:N\S* ?)?180/, "Texas"],
  [/LIBERALIN[AO] LOUREIRO/, "Ponta Negra"],
  [/VILA EUCLIDES|KVRA 41|KAVEIRA 41/, "Kaveira 41"],
  [/FREDERICO FRANCISCO FONTELES/, "Clube Boa Vista"],
  [/\b2389\b.{0,12}CHAPADA/, "Jorge Mussa"],
];
export function clubeDaGuia(texto: string, cadastrados: ClubeGt[] = []): string {
  const destino = plano(texto).match(/LOCAL DE DESTINO(.*?)FINALIDADE/)?.[1] ?? "";
  if (!destino) return "";
  const palavras = (s: string) => plano(s).replace(/[^A-Z0-9]+/g, " ").trim();
  const alvo = ` ${palavras(destino)} `;
  const iguais = cadastrados.filter(c => {
    const rua = palavras(c.logradouro ?? "").replace(/^(?:RUA|R|AVENIDA|AV|RODOVIA|ROD|ESTRADA|EST) /, "");
    const numero = palavras(c.numero ?? ""), cidade = palavras(c.cidade ?? "");
    return !!c.nome?.trim() && rua.length >= 5 && alvo.includes(` ${rua} `) && (!/\d/.test(numero) || alvo.includes(` ${numero} `))
      && (!cidade || alvo.includes(` ${cidade} `));
  });
  const nomes = [...new Set(iguais.map(c => c.nome!.trim()))];
  if (nomes.length === 1) return nomes[0].slice(0, 60);
  const conhecido = CLUBES.find(([r]) => r.test(destino))?.[1];
  if (conhecido) return conhecido;
  // clube desconhecido: pelo menos a cidade do destino
  const cidade = destino.match(/CIDADE: ([A-Z' ]+?) ?\/ ?UF/)?.[1]?.trim();
  return cidade ? "destino " + cidade.toLowerCase().replace(/(^| )([a-z])(?=[a-z]{2})/g, (_, a, b) => a + b.toUpperCase()) : "";
}

// zip da PF (quando o pedido tem mais de um documento): só os PDFs de dentro
export async function pdfsDoArquivo(bytes: Uint8Array): Promise<Uint8Array[]> {
  const eh = (b: Uint8Array, s: string) => s.split("").every((c, i) => b[i] === c.charCodeAt(0));
  if (eh(bytes, "%PDF")) return [bytes];
  if (!eh(bytes, "PK")) return [];
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let f = bytes.length - 22;
  while (f >= 0 && v.getUint32(f, true) !== 0x06054b50) f--;
  if (f < 0) return [];
  const total = Math.min(v.getUint16(f + 10, true), 30);
  let p = v.getUint32(f + 16, true);
  const saida: Uint8Array[] = [];
  for (let i = 0; i < total && v.getUint32(p, true) === 0x02014b50; i++) {
    const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true), local = v.getUint32(p + 42, true);
    const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const parte = bytes.slice(inicio, inicio + tam);
    if (metodo === 0 || metodo === 8) {
      const aberto = metodo === 0 ? parte
        : new Uint8Array(await new Response(new Blob([parte]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
      if (eh(aberto, "%PDF")) saida.push(aberto);
    }
    p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return saida;
}

async function textoDoPdf(bytes: Uint8Array): Promise<string> {
  const lib = await carregarPDFJS();
  const pdf = await lib.getDocument({ data: bytes.slice() }).promise;
  let t = "";
  try {
    for (let i = 1; i <= pdf.numPages; i++) t += (await (await pdf.getPage(i)).getTextContent()).items.map((x: { str: string }) => x.str).join(" ") + " ";
  } finally { await pdf.destroy(); }
  return t;
}

const vencido = (dma: string) => { const [d, m, a] = dma.split("/").map(Number); return new Date(a, m - 1, d + 1).getTime() <= Date.now(); };

const emOrdem = (dma: string | null) => { const m = (dma ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? m[3] + m[2] + m[1] : ""; };

async function carteiraDoCliente(clienteId: string): Promise<{ cpf: string; carteiraId: string | null }> {
  const { data: cli, error: e1 } = await db.from("declaracao_clientes").select("cpf, owner_id").eq("id", clienteId).single();
  if (e1) throw e1;
  const cpf = so(cli.cpf ?? "");
  if (cpf.length !== 11) return { cpf, carteiraId: null };
  const { data: carts, error: e2 } = await db.from("carteira_clientes").select("id, cpf").eq("owner_id", cli.owner_id);
  if (e2) throw e2;
  return { cpf, carteiraId: ((carts ?? []) as { id: string; cpf: string | null }[]).find(c => so(c.cpf ?? "") === cpf)?.id ?? null };
}

// Protocolos prontos no Portal PF que não estão na carteira. Quem manda é a carteira (2026-12-23, o usuário pediu): documento
// excluído volta na próxima consulta. documento_situacao guarda entre colchetes quais documentos da carteira são deste
// protocolo. Autorização de compra não vai para a carteira
const CONFERIDO = "documento conferido";
// Sinarm CAC (2026-12-24, o usuário pediu): CR e CRAF deferidos lá também. A guia sai pelo Portal PF
export async function documentosFaltando(clienteId: string, origem: "portal" | "sinarm" = "portal"): Promise<string[]> {
  const { data, error } = await db.from("processos_pf")
    .select("protocolo, servico, status, documento_guardado_em, documento_situacao").eq("cliente_id", clienteId).eq("origem", origem);
  if (error) throw error;
  const prontos = ((data ?? []) as { protocolo: string; servico: string; status: string; documento_guardado_em: string | null; documento_situacao: string | null }[])
    .filter(p => /^(conclu|deferid)/i.test((p.status || "").trim()) && !/aquisi/i.test(p.servico || "")
      && (origem === "portal" || /concess|revalida|craf|registrar arma/i.test(p.servico || "")));
  if (!prontos.length) return [];
  const { carteiraId } = await carteiraDoCliente(clienteId);
  // sem carteira: o documento é só conferido uma vez (prova que foi deferido e dá a data); criou a carteira, ele é buscado
  // (no Sinarm "Deferido" já é a prova: sem carteira não há o que buscar)
  if (!carteiraId) return origem === "sinarm" ? [] : prontos.filter(p => !p.documento_guardado_em && !(p.documento_situacao ?? "").startsWith(CONFERIDO)).map(p => p.protocolo);
  if (!prontos.some(p => p.documento_guardado_em)) return prontos.map(p => p.protocolo);
  const { data: docs, error: e2 } = await db.from("carteira_docs").select("id, arquivo_nome").eq("carteira_cliente_id", carteiraId);
  if (e2) throw e2;
  const naCarteira = (docs ?? []) as { id: string; arquivo_nome: string | null }[];
  return prontos.filter(p => {
    if (!p.documento_guardado_em) return true;
    const situacao = p.documento_situacao ?? "";
    if (!situacao.includes("na carteira")) return false; // vencido ou de outro tipo: não adianta buscar de novo
    const ids = situacao.match(/\[(.+)\]/)?.[1].split(",");
    return ids ? !ids.every(id => naCarteira.some(d => d.id === id))
      : !naCarteira.some(d => d.arquivo_nome?.endsWith(` - ${p.protocolo}.pdf`));
  }).map(p => p.protocolo);
}

export async function guardarDocumento(clienteId: string, protocolo: string, dataUrl: string, clubes: ClubeGt[] = []): Promise<{ guardados: string[]; situacao: string }> {
  let conclusao: string | null = null;
  const marcar = async (situacao: string, pronto: boolean) => {
    const { error } = await db.from("processos_pf")
      .update({ documento_situacao: situacao, ...(conclusao ? { data_conclusao: conclusao } : {}), ...(pronto ? { documento_guardado_em: new Date().toISOString() } : {}) })
      .eq("cliente_id", clienteId).eq("protocolo", protocolo);
    if (error) throw error;
  };
  const { cpf: meuCpf, carteiraId } = await carteiraDoCliente(clienteId);
  if (meuCpf.length !== 11) return { guardados: [], situacao: "cliente sem CPF no cadastro" };
  if (!carteiraId) {
    let situacao = "cliente sem carteira";
    for (const pdf of await pdfsDoArquivo(new Uint8Array(await (await fetch(dataUrl)).arrayBuffer()))) {
      const texto = await textoDoPdf(pdf), info = lerInfoDoc(texto);
      if (!info.tipo || !info.cpfs.includes(meuCpf)) continue;
      conclusao = dataDeConclusao(texto, (await extrairDatasDocPDF(new File([pdf as BlobPart], "d.pdf", { type: "application/pdf" }))).exp) ?? conclusao;
      situacao = `${CONFERIDO}; cliente sem carteira`;
    }
    if (situacao.startsWith(CONFERIDO)) await marcar(situacao, false);
    return { guardados: [], situacao };
  }
  const { data: antes, error: e2 } = await db.from("processos_pf").select("documento_guardado_em")
    .eq("cliente_id", clienteId).eq("protocolo", protocolo).maybeSingle();
  if (e2) throw e2;

  const pdfs = await pdfsDoArquivo(new Uint8Array(await (await fetch(dataUrl)).arrayBuffer()));
  if (!pdfs.length) return { guardados: [], situacao: "arquivo da PF não é PDF" };

  const { data: ja, error: e3 } = await db.from("carteira_docs")
    .select("id, tipo, arquivo_path, arquivo_nome, nome_arma, data_validade").eq("carteira_cliente_id", carteiraId);
  if (e3) throw e3;
  // os que já estão na carteira, lidos do próprio PDF: não repete documento e aproveita o nome que a arma já tem
  const existentes = await Promise.all(((ja ?? []) as DocGuardado[]).map(async d => {
    try {
      const { data } = await supabase.storage.from(BUCKET).download(d.arquivo_path);
      const t = data ? await textoDoPdf(new Uint8Array(await data.arrayBuffer())) : "";
      return { ...d, info: lerInfoDoc(t), texto: plano(t) };
    } catch { return { ...d, info: lerInfoDoc(""), texto: "" }; }
  }));

  const guardados: string[] = [], motivos: string[] = [], ids: string[] = [];
  for (const [ordem, pdf] of pdfs.entries()) {
    const texto = await textoDoPdf(pdf);
    const info = lerInfoDoc(texto);
    if (!info.tipo) { motivos.push("documento de outro tipo"); continue; }
    if (!info.cpfs.includes(meuCpf)) { motivos.push("CPF do documento diferente do cadastro"); continue; }
    const arquivo = new File([pdf as BlobPart], `${protocolo}.pdf`, { type: "application/pdf" });
    const datas = await extrairDatasDocPDF(arquivo);
    conclusao = dataDeConclusao(texto, datas.exp) ?? conclusao;
    const repetido = existentes.find(d => d.tipo === info.tipo && (
      info.tipo === "gt" && info.numero && d.info.numero ? d.info.numero === info.numero
      : info.tipo === "craf" && info.serie && d.info.serie ? d.info.serie === info.serie && d.data_validade === datas.val
      // CR, ou documento antigo que não deu para ler (foto): vale a mesma validade
      : !!datas.val && d.data_validade === datas.val));
    if (repetido) { motivos.push("já estava na carteira"); ids.push(repetido.id); continue; }
    // CR ou CRAF antigo (o Sinarm CAC guarda todos): vencido não entra, nem quando a carteira já tem um mais novo
    if (info.tipo !== "gt" && datas.val) {
      if (vencido(datas.val)) { motivos.push("documento vencido"); continue; }
      const novo = existentes.find(d => d.tipo === info.tipo && (info.tipo === "cr" || (!!info.serie && d.info.serie === info.serie)) && emOrdem(d.data_validade) > emOrdem(datas.val));
      if (novo) { motivos.push("a carteira já tem um mais novo"); continue; }
    }
    // já tinha entrado, foi excluído e está vencido: não volta
    if (antes?.documento_guardado_em && datas.val && datas.val !== datas.exp && vencido(datas.val)) { motivos.push("documento vencido"); continue; }
    const conhecida = info.serie ? existentes.find(d => d.nome_arma?.trim() && d.texto.includes(info.serie)) : undefined;
    const nomeArma = info.tipo === "cr" ? "" : conhecida?.nome_arma?.trim() || info.arma;
    // nomes que o usuário pediu (2026-12-24): o CR é só "CR"; o CRAF leva a arma como está escrita nele (e a série, se a
    // carteira já tiver outro com o mesmo nome). A guia continua com o protocolo no fim. A tela do processo acha o documento
    // pelo id em documento_situacao ou, nos antigos, pelo fim do nome (get_acompanhamento_ref)
    const clube = info.tipo === "gt" ? clubeDaGuia(texto, clubes) : "";
    let titulo = info.tipo === "cr" ? "CR" : info.tipo === "craf" ? `CRAF ${info.escrita || nomeArma}`.trim()
      : [`Guia${nomeArma ? " " + nomeArma : ""}`, clube, protocolo].filter(Boolean).join(" - ");
    if (info.tipo === "craf" && info.serie && existentes.some(d => d.arquivo_nome === `${titulo}.pdf`)) titulo += ` ${info.serie}`;
    const nome = titulo.replace(/[\\/]/g, "-") + ".pdf";
    // a consulta automática e o menu da Passarinho podem trazer o mesmo documento no mesmo instante (2026-12-23, a guia do
    // cliente entrou duas vezes): nome fixo por protocolo, o armazenamento só aceita o primeiro
    let path = `${carteiraId}/${info.tipo}/pf-${protocolo.replace(/[^\w-]/g, "-")}-${ordem}.pdf`;
    const subir = () => supabase.storage.from(BUCKET).upload(path, arquivo, { contentType: "application/pdf", upsert: false });
    let { error: e4 } = await subir();
    if (e4 && /exist|duplicate/i.test(e4.message)) {
      let outro: { id: string } | null = null;
      for (let i = 0; i < 6 && !outro; i++) {
        if (i) await new Promise(r => setTimeout(r, 1000));
        outro = (await db.from("carteira_docs").select("id").eq("arquivo_path", path).maybeSingle()).data;
      }
      if (outro) { motivos.push("já estava na carteira"); ids.push(outro.id); continue; }
      // arquivo que sobrou sem documento: grava com outro nome
      path = path.replace(/\.pdf$/, `-${Date.now()}.pdf`);
      ({ error: e4 } = await subir());
    }
    if (e4) throw e4;
    const { data: novo, error: e5 } = await db.from("carteira_docs").insert({ carteira_cliente_id: carteiraId, tipo: info.tipo, arquivo_path: path,
      arquivo_nome: nome, data_expedicao: datas.exp, data_validade: datas.val, numero_serie: info.tipo === "cr" ? "" : info.serie, nome_arma: nomeArma }).select("id").single();
    if (e5) { await supabase.storage.from(BUCKET).remove([path]); throw e5; }
    guardados.push(nome);
    ids.push(novo.id);
  }
  const situacao = [guardados.length ? `${guardados.length} na carteira` : "", ...new Set(motivos)].filter(Boolean).join("; ") + (ids.length ? ` [${ids.join(",")}]` : "");
  // CPF diferente não é marcado como pronto: corrigido o cadastro, a próxima consulta tenta de novo
  await marcar(situacao, guardados.length > 0 || !motivos.some(m => m.startsWith("CPF")));
  return { guardados, situacao };
}
