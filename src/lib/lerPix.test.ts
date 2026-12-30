import { describe, expect, it } from "vitest";
import { extrairPix, juntar } from "./lerPix";

const NU = `Comprovante de\ntransferência\n28 DEZ 2026 - 00:14:03\n\nValor R$ 27,00\nTipo de transferência Pix\nDestino\nNome FULANA DE TAL\nID da transação:\nE18236120202612280313s04c6e72862\n`;
describe("extrairPix", () => {
  it("comprovante do Nubank", () => {
    expect(extrairPix(NU)).toMatchObject({ pix: true, valor: 27, txid: "E18236120202612280313s04c6e72862", agendado: false });
  });
  it("número da transação quebrado em duas linhas e valor com milhar", () => {
    expect(extrairPix("Pix enviado\nR$ 1.256,88\nE00000000202612290405\nabcdefghijk")).toMatchObject({ valor: 1256.88, txid: "E00000000202612290405abcdefghijk" });
  });
  it("dois valores: usa o que está escrito como valor", () => {
    expect(extrairPix("Pix\nSaldo R$ 900,00\nValor do Pix: R$ 27,00").valor).toBe(27);
    expect(extrairPix("Pix\nR$ 900,00\nR$ 27,00").valor).toBeUndefined();
  });
  it("agendado", () => expect(extrairPix("Agendamento de Pix\nR$ 27,00").agendado).toBe(true));
  it("foto qualquer não é Pix", () => expect(extrairPix("Oi tudo bem R$ 27,00").pix).toBe(false));
});

describe("juntar as leituras da mesma foto", () => {
  const vazio = extrairPix("");
  it("guarda o texto mesmo sem achar Pix", () => {
    const j = juntar(juntar(vazio, extrairPix("Comprov 2? 00")), extrairPix("Destino Nome"));
    expect(j).toMatchObject({ pix: false, leuTudo: true }); expect(j.texto).toContain("Comprov"); expect(j.texto).toContain("Destino");
  });
  it("leitura pior depois não estraga a boa", () => {
    const boa = extrairPix("Comprovante Pix Valor R$ 27,00");
    expect(juntar(juntar(vazio, boa), extrairPix("xx"))).toMatchObject({ pix: true, valor: 27 });
  });
});
