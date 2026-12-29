// Um valor pequeno igual em todos os aparelhos do mesmo usuário (2026-12-29, o usuário: "no notebook mostra uma coisa e no
// desktop outra, deve estar interligado"). Vale o que está no banco; cada mudança é aplicada em cima do que está lá, para
// um aparelho não desfazer o que o outro acabou de fazer. Sem internet, a mudança vale na tela e vai na próxima vez.
export type Mudanca<T> = (atual: T) => T;
export type Banco<T> = { ler: () => Promise<T | null>; gravar: (v: T) => Promise<void> };

export class Sincronia<T> {
  private esperando: Mudanca<T>[] = [];
  private rodando: Promise<void> | null = null;
  constructor(public valor: T, private banco: Banco<T>, private avisar: (v: T) => void) {}

  mudar(m: Mudanca<T>): Promise<void> {
    this.esperando.push(m);
    this.por(m(this.valor));
    return this.rodando ? this.rodando.then(() => this.sincronizar()) : this.sincronizar();
  }
  // uma de cada vez; quem chama no meio espera a que já está andando
  sincronizar(): Promise<void> {
    return this.rodando ??= this.ida().finally(() => { this.rodando = null; });
  }
  private async ida() {
    const lido = await this.banco.ler();
    const agora = [...this.esperando];
    // primeira vez deste usuário: começa com o que este aparelho já tinha
    const novo = lido === null ? this.valor : agora.reduce((v, m) => m(v), lido);
    if (lido === null || agora.length) await this.banco.gravar(novo);
    this.esperando = this.esperando.slice(agora.length);
    this.por(this.esperando.reduce((v, m) => m(v), novo));
  }
  private por(v: T) {
    if (JSON.stringify(v) === JSON.stringify(this.valor)) return;
    this.valor = v;
    this.avisar(v);
  }
}
