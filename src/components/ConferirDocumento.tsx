import { Fragment } from "react";
import { X } from "lucide-react";
import type { CampoConferir, DadosDocumento } from "@/lib/lerDocumento";

// Conferência da leitura da CNH/RG (2026-12-01, o usuário pediu: "às vezes preenche faltando uma letra; isso pode me
// afetar de forma grave quando eu passar esse cliente para algum canto"). Para cada campo lido mostra o pedaço do
// documento de onde ele saiu, ao lado do que foi preenchido, para comparar letra por letra; o que o leitor não teve
// certeza fica em amarelo e precisa de um "Conferi" (ou ser corrigido no campo) antes de salvar.

export type Conferir = NonNullable<DadosDocumento["conferir"]>;
export type EstadoConferencia = {
  conferir: Conferir;
  lidos: Partial<Record<CampoConferir, string>>; // valor de cada campo logo depois da leitura
  ok: CampoConferir[]; // campos que a pessoa marcou como conferidos
};

export const ROTULO_CAMPO: Record<CampoConferir, string> = {
  nome: "Nome", nomeMae: "Mãe", nomePai: "Pai", dataNascimento: "Nascimento", cpf: "CPF",
};
const ORDEM: CampoConferir[] = ["nome", "nomeMae", "nomePai", "dataNascimento", "cpf"];

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const soChave = (s: string) => semAcento(s).replace(/[^A-Z0-9]/g, "");
// "1996-02-16" -> "16/02/1996" (o formulário guarda a data assim; o documento mostra do outro jeito)
const dataBr = (s: string) => s.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

// Pai e mãe trocados de lugar, com o recorte e o "conferido" de cada um indo junto
export function trocarPaisNaConferencia(e: EstadoConferencia | null): EstadoConferencia | null {
  if (!e) return e;
  const t = (k: CampoConferir): CampoConferir => (k === "nomePai" ? "nomeMae" : k === "nomeMae" ? "nomePai" : k);
  return {
    conferir: { ...e.conferir, nomePai: e.conferir.nomeMae, nomeMae: e.conferir.nomePai },
    lidos: { ...e.lidos, nomePai: e.lidos.nomeMae, nomeMae: e.lidos.nomePai },
    ok: e.ok.map(t),
  };
}

// Campo ainda com letra duvidosa: tem dúvida, não foi marcado como conferido e continua igual ao que o leitor preencheu
export function pendente(e: EstadoConferencia | null, campo: CampoConferir, valorAtual: string | undefined): boolean {
  if (!e || !e.conferir[campo]?.duvidas?.length || e.ok.includes(campo)) return false;
  return soChave(valorAtual ?? "") === soChave(e.lidos[campo] ?? "");
}

// Texto do aviso antes de salvar: "Mãe (MARIA MARTINS BATISTA), Pai (…)"; vazio se não falta conferir nada
export function faltaConferir(e: EstadoConferencia | null, valores: Partial<Record<CampoConferir, string>>): string {
  if (!e) return "";
  return ORDEM.filter(k => pendente(e, k, valores[k]))
    .map(k => `${ROTULO_CAMPO[k]} (${k === "dataNascimento" ? dataBr(valores[k] ?? "") : valores[k]})`).join(", ");
}

function destacar(valor: string, duvidas: string[] | undefined, campo: CampoConferir) {
  const texto = campo === "dataNascimento" ? dataBr(valor) : valor;
  if (!duvidas?.length) return texto;
  // data e CPF: o valor inteiro; nomes: só as palavras duvidosas
  if (campo === "dataNascimento" || campo === "cpf") return <mark className="bg-amber-400/35 text-inherit rounded px-0.5">{texto}</mark>;
  const alvo = new Set(duvidas.map(soChave));
  return texto.split(/(\s+)/).map((p, i) => alvo.has(soChave(p))
    ? <mark key={i} className="bg-amber-400/35 text-inherit rounded px-0.5">{p}</mark>
    : <Fragment key={i}>{p}</Fragment>);
}

export function ConferirDocumento({ estado, valores, onConferido, onFechar, titulo, onTrocarPais }: {
  estado: EstadoConferencia;
  valores: Partial<Record<CampoConferir, string>>;
  onConferido: (campo: CampoConferir) => void;
  onFechar: () => void;
  titulo?: string;
  // a CNH só lista os dois nomes da filiação; quem é pai e quem é mãe o leitor deduz pelo nome e pode errar (2026-12-02)
  onTrocarPais?: () => void;
}) {
  const campos = ORDEM.filter(k => estado.conferir[k]?.img || estado.conferir[k]?.duvidas?.length);
  if (!campos.length) return null;
  const abertos = campos.filter(k => pendente(estado, k, valores[k]));
  return (
    <div className={`rounded-xl border p-3 space-y-2 ${abertos.length ? "border-amber-400/50 bg-amber-500/5" : "border-emerald-500/30 bg-emerald-500/5"}`}>
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <p className="text-xs font-semibold">
            📷 {titulo ?? "Confira com o documento"}
            {abertos.length
              ? <span className="text-amber-400"> — {abertos.length} campo(s) com letra duvidosa</span>
              : <span className="text-emerald-400"> — tudo conferido</span>}
          </p>
          <p className="text-[10px] text-muted-foreground mt-0.5">
            Compare letra por letra o pedaço do documento com o que foi preenchido. Em amarelo, o que o leitor não teve
            certeza: corrija no campo ou clique em <b>Conferi</b>.
          </p>
        </div>
        <button type="button" onClick={onFechar} className="text-muted-foreground hover:text-foreground" title="Fechar">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {onTrocarPais && valores.nomePai && valores.nomeMae && (
        <button type="button" onClick={onTrocarPais}
          className="rounded-md border border-border px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/40"
          title="O documento só lista os dois nomes; quem é pai e quem é mãe o leitor deduz pelo nome">
          ⇄ Trocar pai e mãe
        </button>
      )}
      {campos.map(k => {
        const c = estado.conferir[k]!, aberto = pendente(estado, k, valores[k]);
        return (
          <div key={k} className={`rounded-lg border p-2 ${aberto ? "border-amber-400/60" : "border-border/60"}`}>
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground w-20 shrink-0">{ROTULO_CAMPO[k]}</span>
              <span className="text-sm font-medium flex-1 min-w-0 break-words">
                {destacar(valores[k] ?? "", aberto ? c.duvidas : undefined, k)}
              </span>
              {aberto && (
                <button type="button" onClick={() => onConferido(k)}
                  className="shrink-0 rounded-md border border-amber-400/60 px-2 py-0.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/15">
                  ✓ Conferi
                </button>
              )}
              {!aberto && c.duvidas?.length ? <span className="shrink-0 text-[11px] text-emerald-400">✓</span> : null}
            </div>
            {c.img && (
              <img src={c.img} alt={`${ROTULO_CAMPO[k]} no documento`}
                className="mt-1.5 max-h-16 max-w-full rounded border border-border bg-white object-contain" />
            )}
          </div>
        );
      })}
    </div>
  );
}
