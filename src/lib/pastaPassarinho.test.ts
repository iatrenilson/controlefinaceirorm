import { describe, expect, it } from "vitest";
import { Blob as BlobDoNode } from "node:buffer";
import { readFileSync } from "node:fs";
import { abrirZip, gravarArquivos, pastaCerta, versaoMaior } from "./pastaPassarinho";

/* eslint-disable @typescript-eslint/no-explicit-any */
(globalThis as any).Blob = BlobDoNode; // o Blob do ambiente de teste não tem .stream()
// pasta de mentira com os mesmos comandos da do navegador
const ordem: string[] = [];
function pasta(name: string, dentro: Record<string, any> = {}): any {
  return { name, dentro,
    async getFileHandle(n: string, o?: any) {
      if (!(n in dentro)) { if (!o?.create) throw new Error("não existe"); dentro[n] = new Uint8Array(); }
      return { getFile: async () => ({ text: async () => new TextDecoder().decode(dentro[n]) }),
        createWritable: async () => ({ write: async (d: Uint8Array) => { dentro[n] = d; }, close: async () => { ordem.push(n); } }) };
    },
    async getDirectoryHandle(n: string, o?: any) { if (!(n in dentro)) { if (!o?.create) throw new Error("não existe"); dentro[n] = pasta(n); } return dentro[n]; },
    async *values() { yield* Object.keys(dentro); } };
}
const zip = () => { const b = readFileSync("public/passarinho/passarinho-chrome.zip"); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
const versao = JSON.parse(readFileSync("public/passarinho/chrome.json", "utf8")).version;
const bytes = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));

describe("atualizar a Passarinho na pasta", () => {
  it("grava a versão publicada por cima da antiga, manifest por último, sem mexer no resto", async () => {
    const p = pasta("Extensão Principal", { "manifest.json": bytes({ name: "Passarinho Assessoria", version: "1.0" }), "meu.txt": bytes("fica") });
    const arqs = await abrirZip(zip());
    ordem.length = 0;
    await gravarArquivos(p, arqs, versao);
    expect(JSON.parse(new TextDecoder().decode(p.dentro["manifest.json"])).version).toBe(versao);
    expect(ordem[ordem.length - 1]).toBe("manifest.json");
    expect(Object.keys(p.dentro.icons.dentro)).toContain("logo.png");
    expect(p.dentro["meu.txt"]).toEqual(bytes("fica"));
  });
  it("versão diferente da esperada ou zip cortado não grava nada", async () => {
    const p = pasta("x");
    await expect(gravarArquivos(p, await abrirZip(zip()), "0.1")).rejects.toThrow();
    await expect(abrirZip(zip().slice(0, 5000))).rejects.toThrow();
    expect(Object.keys(p.dentro)).toEqual([]);
  });
  it("escolhe a pasta certa", async () => {
    const m = { "manifest.json": bytes({ name: "Passarinho Assessoria" }) };
    const ja = pasta("qualquer", m);
    expect(await pastaCerta(ja)).toEqual({ pasta: ja, primeira: false });
    expect((await pastaCerta(pasta("Nova"))).pasta.name).toBe("Nova");
    const docs = pasta("Trabalho", { "foto.jpg": bytes(1) });
    expect((await pastaCerta(docs)).pasta.name).toBe("Extensão Principal");
    await expect(pastaCerta(pasta("T", { a: 1, "Extensão Principal": pasta("Extensão Principal", { "b.txt": 1 }) }))).rejects.toThrow();
  });
  it("compara versões", () => { expect([versaoMaior("10.48", "10.5"), versaoMaior("10.48", "10.48")]).toEqual([true, false]); });
});
