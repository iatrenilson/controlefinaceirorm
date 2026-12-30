import { describe, expect, it } from "vitest";
import { lerDias, novaValidade } from "./diasCarteira";
const D = 86400000, ag = Date.parse("2026-12-30T12:00:00Z"), em = (d: number) => new Date(ag + d * D).toISOString();
describe("dias da carteira", () => {
  it("lê o que foi digitado", () => { expect(["7", "+7", "-10", "– 10", "0", "-0", " 30 dias", "abc", "", "1.5", "999"].map(lerDias)).toEqual([7, 7, -10, -10, 0, 0, 30, null, null, null, null]); });
  it("soma, tira e zera", () => {
    expect(novaValidade(em(20), 7, ag)?.toISOString()).toBe(em(27));
    expect(novaValidade(em(20), -10, ag)?.toISOString()).toBe(em(10));
    expect(novaValidade(em(20), 0, ag)).toBeNull();
    expect(novaValidade(em(20), -20, ag)).toBeNull();
    expect(novaValidade(null, 5, ag)?.toISOString()).toBe(em(5));
    expect(novaValidade(em(-9), 5, ag)?.toISOString()).toBe(em(5));
  });
});
