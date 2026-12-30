import { describe, expect, it } from "vitest";
import { listaDoTexto } from "./imagemLista";

const T = "3x1.027,50💰\n1°. 31/12/2026   ✅\n2°. 01/01/2027   ❌\n3°. 02/01/2027   ⏳";
describe("listaDoTexto", () => {
  it("lê a mensagem feita no banco", () => expect(listaDoTexto(T, "Natanal")).toEqual({ nome: "Natanal", valor: 1027.5, primeiro: "2026-12-31", total: 3, dias: ["2026-12-31", "2027-01-01", "2027-01-02"], pagos: ["2026-12-31"], faltou: ["2027-01-01"] }));
  it("dia em aberto antes de um ❌ continua em aberto", () =>
    expect(listaDoTexto("3x65,00💰\n1°. 28/12/2026   ⏳\n2°. 29/12/2026   ❌\n3°. 30/12/2026   ⏳", "Erlon")!.faltou).toEqual(["2026-12-29"]));
  it("lista que pula o domingo", () =>
    expect(listaDoTexto("2x200,00💰\n1°. 02/01/2027   ✅\n2°. 04/01/2027   ⏳", "Clientes")!.dias).toEqual(["2027-01-02", "2027-01-04"]));
  it("texto diferente: não desenha (vai em texto)", () => {
    expect(listaDoTexto("Olá, tudo bem?", "x")).toBeNull();
    expect(listaDoTexto(T.replace("3x", "4x"), "x")).toBeNull();
  });
});
