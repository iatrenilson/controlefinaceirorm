import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Resultado das consultas na Polícia Federal com uma cor por situação (2026-12-23, o usuário: "a letra está uma só, não dá
// para identificar nada"): em análise amarelo, deferido verde, indeferido vermelho. Usado no quadro da consulta geral e no
// sino, para as cores serem as mesmas nos dois.
export type ProcessoLido = { sistema: string; servico: string; protocolo: string; status: string };
export type ClienteConsultado = { nome: string; processos: ProcessoLido[]; erro?: string };

type Grupo = "negado" | "analise" | "aguardando" | "aprovado";
const GRUPOS: Record<Grupo, { rotulo: string; texto: string; selo: string }> = {
  negado:     { rotulo: "Indeferido", texto: "text-red-600 dark:text-red-400", selo: "border-red-500/60 bg-red-500/15 text-red-600 dark:text-red-300" },
  analise:    { rotulo: "Em análise", texto: "text-yellow-600 dark:text-yellow-400", selo: "border-yellow-400/60 bg-yellow-400/15 text-yellow-700 dark:text-yellow-300" },
  aguardando: { rotulo: "Aguardando", texto: "text-sky-600 dark:text-sky-400", selo: "border-sky-400/60 bg-sky-400/15 text-sky-700 dark:text-sky-300" },
  aprovado:   { rotulo: "Deferido",   texto: "text-green-600 dark:text-green-400", selo: "border-green-500/60 bg-green-500/15 text-green-700 dark:text-green-300" },
};
const ORDEM: Grupo[] = ["negado", "analise", "aguardando", "aprovado"];

export function grupoDaSituacao(status: string): Grupo {
  const s = (status || "").trim();
  if (/^(indeferid|cancelad|arquivad|desistid|negad|exig[eê]ncia)/i.test(s)) return "negado";
  if (/^(deferid|conclu|finalizad|encerrad)/i.test(s)) return "aprovado";
  if (/^aguardando/i.test(s)) return "aguardando"; // documentação ou pagamento: falta alguma coisa do cliente
  return "analise";
}
export const corDaSituacao = (status: string) => GRUPOS[grupoDaSituacao(status)].texto;

export const ordenarProcessos = (l: ProcessoLido[]) =>
  [...l].sort((a, b) => ORDEM.indexOf(grupoDaSituacao(a.status)) - ORDEM.indexOf(grupoDaSituacao(b.status)));

// Resumo gravado no sino pela Passarinho: "Consultados (n): NOME — Portal PF: Serviço nº X: status; … / Sinarm CAC: … |
// NOME — … ‖ Não consultados (m): NOME (motivo) | …"
export function lerResumoConsulta(msg: string): ClienteConsultado[] {
  const [ok, nao] = String(msg || "").split(" ‖ ");
  const itens = (s?: string) => (s ? s.replace(/^[^:]*\(\d+\):\s*/, "").split(" | ").map(t => t.trim()).filter(Boolean) : []);
  const feitos = itens(ok).map(t => {
    const i = t.indexOf(" — ");
    const nome = i >= 0 ? t.slice(0, i) : t, resto = i >= 0 ? t.slice(i + 3) : "";
    const processos = !resto || /^nenhuma solicita/i.test(resto) ? [] : resto.split(/\s\/\s(?=(?:Portal PF|Sinarm CAC): )/).flatMap(parte => {
      const m = parte.match(/^(Portal PF|Sinarm CAC): ([\s\S]*)$/);
      return (m ? m[2] : parte).split(/;\s*|\s·\s/).map(x => x.trim()).filter(Boolean).map((x): ProcessoLido => {
        const k = x.lastIndexOf(": ");
        const antes = k > 0 ? x.slice(0, k) : x, p = antes.match(/^(.*) nº (\S+)$/);
        return { sistema: m?.[1] ?? "", servico: p ? p[1] : antes, protocolo: p ? p[2] : "", status: k > 0 ? x.slice(k + 2) : "" };
      });
    });
    return { nome, processos };
  });
  const erros = itens(nao).map(t => { const m = t.match(/^(.*?) \((.*)\)$/); return { nome: m?.[1] ?? t, processos: [], erro: m?.[2] || "erro" }; });
  return [...feitos, ...erros];
}

export function LinhasProcessos({ processos }: { processos: ProcessoLido[] }) {
  return (
    <ul className="mt-1 space-y-1.5">
      {ordenarProcessos(processos).map((p, i) => (
        <li key={i} className="text-xs leading-snug">
          {p.status && <span className={`mr-1.5 inline-block rounded border px-1.5 py-px text-[11px] font-bold ${GRUPOS[grupoDaSituacao(p.status)].selo}`}>{p.status}</span>}
          <span>{p.servico}</span>
          <span className="block text-[10px] text-muted-foreground">{[p.sistema, p.protocolo && `nº ${p.protocolo}`].filter(Boolean).join(" · ")}</span>
        </li>
      ))}
    </ul>
  );
}

// Consulta aberta por completo: quantos em cada situação (o clique mostra só aqueles) e cliente por cliente
export function ResultadoConsultaDialog({ titulo, quando, clientes, onFechar }: {
  titulo: string; quando?: string; clientes: ClienteConsultado[]; onFechar: () => void;
}) {
  const [filtro, setFiltro] = useState<Grupo | "erro" | null>(null);
  const quantos = (g: Grupo) => clientes.reduce((n, c) => n + c.processos.filter(p => p.status && grupoDaSituacao(p.status) === g).length, 0);
  const erros = clientes.filter(c => c.erro).length;
  const visiveis = clientes.map(c => filtro === null ? c
    : filtro === "erro" ? (c.erro ? c : null)
    : { ...c, erro: undefined, processos: c.processos.filter(p => p.status && grupoDaSituacao(p.status) === filtro) })
    .filter((c): c is ClienteConsultado => !!c && (filtro === null || filtro === "erro" || c.processos.length > 0));
  const botao = (chave: Grupo | "erro", rotulo: string, n: number, selo: string) => n > 0 && (
    <button key={chave} type="button" onClick={() => setFiltro(f => f === chave ? null : chave)} aria-pressed={filtro === chave}
      title={filtro === chave ? "Mostrar todos de novo" : `Ver só: ${rotulo}`}
      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${selo} ${filtro === chave ? "ring-2 ring-foreground/60" : "opacity-90 hover:opacity-100"}`}>
      {rotulo}: {n}
    </button>
  );
  return (
    <Dialog open onOpenChange={o => { if (!o) onFechar(); }}>
      <DialogContent className="max-w-2xl p-0 gap-0 max-h-[88vh] flex flex-col">
        <DialogHeader className="px-4 pt-4 pb-3 border-b space-y-2">
          <DialogTitle className="text-base pr-8">{titulo}</DialogTitle>
          <DialogDescription className="text-xs">{quando ? `${quando} · ` : ""}{filtro ? "clique de novo na cor para ver todos" : "clique numa cor para ver só aquela situação"}</DialogDescription>
          <div className="flex flex-wrap gap-1.5">
            {ORDEM.map(g => botao(g, GRUPOS[g].rotulo, quantos(g), GRUPOS[g].selo))}
            {botao("erro", "Não consultados", erros, "border-border bg-muted text-foreground")}
          </div>
        </DialogHeader>
        <div className="overflow-y-auto divide-y">
          {visiveis.map((c, i) => (
            <div key={i} className="px-4 py-3">
              <p className="text-sm font-semibold">{c.nome}</p>
              {c.erro ? <p className="mt-0.5 text-xs text-muted-foreground">⚠️ Não consultado: {c.erro}</p>
                : c.processos.length ? <LinhasProcessos processos={c.processos} />
                : <p className="mt-0.5 text-xs text-muted-foreground">Nenhuma solicitação na Polícia Federal.</p>}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
