// Atualizar a Passarinho direto na pasta dela (2026-12-29, o usuário: "toda vez que eu baixo uma atualização tem que
// ficar extraindo manual e substituindo"). O Chrome não atualiza extensão fora da loja, mas deixa o site gravar numa
// pasta que a pessoa escolheu: escolhe uma vez, o site guarda a escolha e grava a versão nova lá dentro, sem baixar zip.
// O manifest.json vai por último: é por ele que a Passarinho percebe a versão nova e se recarrega (background.js).
/* eslint-disable @typescript-eslint/no-explicit-any */
export const PASTA_PADRAO = "Extensão Principal";
const NOME = "Passarinho Assessoria";

export const versaoMaior = (a: string, b: string) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
};
export const daParaGravar = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

export type Arquivo = { nome: string; dados: Uint8Array };
// lê o zip pela lista do final do arquivo (é a que tem os tamanhos certos)
export async function abrirZip(buf: ArrayBuffer): Promise<Arquivo[]> {
  const v = new DataView(buf), b = new Uint8Array(buf);
  let fim = b.length - 22;
  while (fim >= 0 && v.getUint32(fim, true) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error("arquivo da atualização incompleto");
  const total = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const saida: Arquivo[] = [];
  for (let i = 0; i < total; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("arquivo da atualização com defeito");
    const metodo = v.getUint16(p + 10, true), comp = v.getUint32(p + 20, true), real = v.getUint32(p + 24, true);
    const n = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + n));
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (nome.endsWith("/")) continue;
    if (nome.split(/[\\/]/).some(x => !x || x === "." || x === "..")) throw new Error("nome de arquivo inválido");
    const ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const cru = b.slice(ini, ini + comp);
    if (metodo !== 0 && metodo !== 8) throw new Error("arquivo da atualização em formato desconhecido");
    const dados = metodo === 0 ? cru
      : new Uint8Array(await new Response(new Blob([cru]).stream().pipeThrough(new DecompressionStream("deflate-raw" as any))).arrayBuffer());
    if (dados.length !== real) throw new Error("arquivo da atualização incompleto");
    saida.push({ nome, dados });
  }
  return saida;
}

// a escolha da pasta fica guardada neste navegador
const banco = () => new Promise<IDBDatabase>((ok, erro) => {
  const r = indexedDB.open("passarinho-pasta", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("p");
  r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
});
async function noBanco<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await banco();
  try {
    return await new Promise<T>((ok, erro) => { const r = f(db.transaction("p", modo).objectStore("p")); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
  } finally { db.close(); }
}
export const pastaGuardada = (): Promise<any | null> => noBanco("readonly", s => s.get("pasta")).then(x => x ?? null).catch(() => null);
const guardarPasta = (h: any) => noBanco("readwrite", s => s.put(h, "pasta")).catch(() => {});

export async function manifestoDa(pasta: any): Promise<{ name?: string; version?: string } | null> {
  try { return JSON.parse(await (await (await pasta.getFileHandle("manifest.json")).getFile()).text()); } catch { return null; }
}
// a pasta escolhida já é a da Passarinho, ou está vazia: usa ela. Senão, cria "Extensão Principal" dentro dela, para
// nunca misturar os arquivos com outros da pessoa
export async function pastaCerta(escolhida: any): Promise<{ pasta: any; primeira: boolean }> {
  if ((await manifestoDa(escolhida))?.name === NOME) return { pasta: escolhida, primeira: false };
  let vazia = true;
  for await (const _ of escolhida.values()) { vazia = false; break; }
  if (vazia) return { pasta: escolhida, primeira: true };
  const dentro = await escolhida.getDirectoryHandle(PASTA_PADRAO, { create: true });
  const m = await manifestoDa(dentro);
  if (m?.name === NOME) return { pasta: dentro, primeira: false };
  for await (const _ of dentro.values()) throw new Error(`a pasta "${PASTA_PADRAO}" tem arquivos de outra coisa`);
  return { pasta: dentro, primeira: true };
}

export async function gravarArquivos(pasta: any, arquivos: Arquivo[], versao: string) {
  const manifesto = arquivos.find(a => a.nome === "manifest.json");
  const m = manifesto && JSON.parse(new TextDecoder().decode(manifesto.dados));
  if (m?.name !== NOME || m.version !== versao) throw new Error("a versão baixada não é a esperada, tente daqui a pouco");
  for (const a of [...arquivos.filter(x => x !== manifesto), manifesto!]) {
    const partes = a.nome.split("/");
    let d = pasta;
    for (const p of partes.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(partes[partes.length - 1], { create: true })).createWritable();
    try { await w.write(a.dados); await w.close(); } catch (e) { await w.abort?.().catch(() => {}); throw e; }
  }
}

export type Resultado = { pasta: string; primeira: boolean };
// escolher: a pessoa clicou (pode abrir a janela de escolher pasta e pedir a permissão). Sem clique, só grava se o Chrome
// já deixou; devolve null quando precisa do clique
export async function atualizarNaPasta(versao: string, { clique = false, trocar = false } = {}): Promise<Resultado | null> {
  if (!daParaGravar()) return null;
  let pasta = trocar ? null : await pastaGuardada(), primeira = false;
  if (pasta) {
    const modo = { mode: "readwrite" };
    if (await pasta.queryPermission(modo) !== "granted" && (!clique || await pasta.requestPermission(modo) !== "granted")) return null;
    // a pasta foi apagada ou trocada de lugar: escolhe de novo
    if ((await manifestoDa(pasta))?.name !== NOME) pasta = null;
  }
  if (!pasta) {
    if (!clique) return null;
    ({ pasta, primeira } = await pastaCerta(await (window as any).showDirectoryPicker({ id: "passarinho", mode: "readwrite" })));
  }
  // já gravada (a pessoa apertou F5 antes de a extensão se recarregar): não grava outra vez
  if (!clique && (await manifestoDa(pasta))?.version === versao) return { pasta: pasta.name, primeira };
  const r = await fetch(`/passarinho/passarinho-chrome.zip?v=${versao}`, { cache: "no-store" });
  if (!r.ok) throw new Error("não consegui baixar a versão nova");
  await gravarArquivos(pasta, await abrirZip(await r.arrayBuffer()), versao);
  await guardarPasta(pasta);
  return { pasta: pasta.name, primeira };
}
