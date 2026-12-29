import { describe, expect, it } from "vitest";
import { Sincronia, type Banco } from "./sincronia";

type L = { lidas?: Record<string, number>; docs?: number };
const criar = () => {
  const b = { v: null as string | null, fora: false, gravou: 0 };
  const banco: Banco<L> = {
    ler: async () => { if (b.fora) throw new Error("sem internet"); return b.v ? JSON.parse(b.v) : null; },
    gravar: async v => { if (b.fora) throw new Error("sem internet"); b.v = JSON.stringify(v); b.gravou++; },
  };
  return { b, aparelho: (inicio: L = {}) => new Sincronia<L>(inicio, banco, () => {}) };
};
const ler = (id: string, t: number) => (l: L): L => ({ ...l, lidas: { ...l.lidas, [id]: t } });

describe("Central igual em todos os aparelhos", () => {
  it("o que um lê, o outro vê; nenhum desfaz o do outro", async () => {
    const { aparelho } = criar(), pc = aparelho(), note = aparelho();
    await pc.mudar(ler("a", 1)); await note.mudar(ler("b", 2)); await pc.sincronizar();
    expect(pc.valor).toEqual({ lidas: { a: 1, b: 2 } });
    expect(note.valor).toEqual({ lidas: { a: 1, b: 2 } });
  });
  it("mostrar de novo e limpar também passam para o outro", async () => {
    const { aparelho } = criar(), pc = aparelho({ lidas: { a: 1 } }), note = aparelho({ lidas: { velho: 9 } });
    await pc.sincronizar(); await note.sincronizar();
    expect(note.valor).toEqual({ lidas: { a: 1 } }); // vale o que já está no usuário
    await note.mudar(l => ({ ...l, lidas: {}, docs: 5 })); await pc.sincronizar();
    expect(pc.valor).toEqual({ lidas: {}, docs: 5 });
  });
  it("sem internet vale na tela e vai depois; sem novidade não grava", async () => {
    const { b, aparelho } = criar(), pc = aparelho(), note = aparelho();
    await pc.sincronizar(); b.fora = true;
    await pc.mudar(ler("a", 1)).catch(() => {});
    expect(pc.valor.lidas).toEqual({ a: 1 });
    b.fora = false; await note.mudar(ler("b", 2)); await pc.sincronizar();
    expect(JSON.parse(b.v!).lidas).toEqual({ a: 1, b: 2 });
    const antes = b.gravou; await pc.sincronizar(); await note.sincronizar();
    expect(b.gravou).toBe(antes);
  });
  it("dois cliques seguidos no mesmo aparelho ficam os dois", async () => {
    const { b, aparelho } = criar(), pc = aparelho();
    await Promise.all([pc.mudar(ler("a", 1)), pc.mudar(ler("b", 2)), pc.mudar(ler("c", 3))]);
    expect(JSON.parse(b.v!).lidas).toEqual({ a: 1, b: 2, c: 3 });
  });
});
