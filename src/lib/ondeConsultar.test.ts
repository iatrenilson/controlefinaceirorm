import { describe, expect, it } from "vitest";
import { acharServidor } from "./ondeConsultar";
const ag = Date.parse("2026-12-30T23:20:00Z"), ha = (min: number) => new Date(ag - min * 60000).toISOString();
const pc = (maquina: string, nome: string, atende: boolean, min: number) => ({ maquina, nome, atende, visto_em: ha(min) });
describe("acharServidor", () => {
  it("é o que está com Pedidos ligado, não o desktop", () =>
    expect(acharServidor([pc("d", "Desktop Pessoal", false, 0), pc("s", "Servidor", true, 1)], ag)).toMatchObject({ maquina: "s", ligado: true }));
  it("computador velho esquecido não passa na frente", () =>
    expect(acharServidor([pc("velho", "", true, 30000), pc("s", "Servidor", true, 1)], ag)?.maquina).toBe("s"));
  it("sem sinal há 10 minutos está desligado", () => expect(acharServidor([pc("s", "Servidor", true, 10)], ag)?.ligado).toBe(false));
  it("nenhum com Pedidos ligado", () => expect(acharServidor([pc("d", "Desktop", false, 0)], ag)).toBeNull());
});
