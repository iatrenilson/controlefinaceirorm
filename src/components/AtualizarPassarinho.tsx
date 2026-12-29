import { useEffect, useRef, useState } from "react";
import { FolderDown, Loader2 } from "lucide-react";
import { atualizarNaPasta, PASTA_PADRAO, type Resultado } from "@/lib/pastaPassarinho";

// Botão que grava a versão nova na pasta da Passarinho (pastaPassarinho.ts). automatico: tenta sozinho, sem clique,
// quando o Chrome já deixou o site gravar na pasta. Quem mostra o botão só o mostra enquanto há versão nova.
// onPrecisa (2026-12-29, o usuário: "se atualiza sozinho, não era nem para aparecer essa mensagem"): diz à faixa se a
// pessoa tem algo a fazer. Atualizando sozinho, ela só aparece se 10 minutos depois o Chrome seguir na versão antiga
const DEMORA_SOZINHO = 10 * 60 * 1000, DEMORA_CLIQUE = 3 * 60 * 1000;
// quando esta versão foi gravada: guardado para o F5 não recomeçar a contagem
function gravadaEm(versao: string): number {
  try {
    const g = JSON.parse(localStorage.getItem("rw_passarinho_gravada") || "null");
    if (g?.versao === versao && g.em <= Date.now()) return g.em;
    localStorage.setItem("rw_passarinho_gravada", JSON.stringify({ versao, em: Date.now() }));
  } catch { /* sem armazenamento: conta desde agora */ }
  return Date.now();
}
export default function AtualizarPassarinho({ versao, automatico, temInstalada, onPrecisa }: { versao: string; automatico?: boolean; temInstalada: boolean; onPrecisa?: (precisa: boolean) => void }) {
  const [estado, setEstado] = useState<"parado" | "gravando" | "feito">("parado");
  const [res, setRes] = useState<Resultado | null>(null);
  const [erro, setErro] = useState("");
  const [demorou, setDemorou] = useState(false);
  const [sozinho, setSozinho] = useState(!!automatico); // ainda sem nada para a pessoa fazer
  const tentada = useRef("");

  const rodar = async (o: { clique?: boolean; trocar?: boolean }) => {
    setErro(""); setEstado("gravando"); setSozinho(!o.clique);
    try {
      // uma aba por vez: duas gravando juntas deixariam arquivo pela metade (sozinha, espera a outra aba terminar)
      const r = await navigator.locks.request("passarinho-pasta", { ifAvailable: !!o.clique }, async l => (l ? atualizarNaPasta(versao, o) : null));
      setRes(r); setDemorou(false); setEstado(r ? "feito" : "parado");
      if (!r) setSozinho(false);
      // pede para a extensão conferir a pasta já (Passarinho 10.49 em diante; antes ela confere a cada 30 s)
      if (r) window.postMessage({ passarinho: "conferirVersao" }, location.origin);
    } catch (e) {
      setEstado("parado"); setSozinho(false);
      const x = e as Error;
      // fechou a janela de escolher a pasta: não é erro
      if (x.name !== "AbortError" && o.clique) setErro(x.name === "NotAllowedError" ? "O Chrome não deixou gravar na pasta. Tente de novo e clique em permitir." : `Não deu certo: ${x.message}`);
    }
  };

  useEffect(() => {
    if (!automatico || tentada.current === versao) return;
    tentada.current = versao;
    rodar({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [automatico, versao]);

  // gravou e, minutos depois, o Chrome continua na antiga: ele usa outra pasta (ou há uma consulta em andamento)
  useEffect(() => {
    if (estado !== "feito" || res?.primeira) return;
    const falta = sozinho ? gravadaEm(versao) + DEMORA_SOZINHO - Date.now() : DEMORA_CLIQUE;
    const t = setTimeout(() => setDemorou(true), Math.max(0, falta));
    return () => clearTimeout(t);
  }, [estado, res, sozinho, versao]);

  const precisa = !sozinho || demorou;
  useEffect(() => { onPrecisa?.(precisa); }, [precisa, onPrecisa]);

  if (estado === "feito" && res) return (
    <div className="w-full space-y-1.5 text-xs">
      <p className="font-semibold">✅ Versão {versao} gravada na pasta "{res.pasta}".</p>
      {res.primeira ? (
        <ol className="ml-4 list-decimal space-y-1">
          <li>Abra <b>chrome://extensions</b> e ligue o <b>Modo do desenvolvedor</b>.</li>
          {temInstalada && <li>Clique em <b>Remover</b> na Passarinho antiga.</li>}
          <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta "{res.pasta}".</li>
          <li>Pronto: é só desta vez. Nas próximas, a atualização vai sozinha para essa pasta.</li>
        </ol>
      ) : demorou ? (
        <p>O Chrome ainda está na versão antiga. <button type="button" className="font-semibold underline" onClick={() => location.reload()}>Aperte F5</button>. Se continuar, ele pode estar usando outra pasta: <button type="button" className="font-semibold underline" onClick={() => rodar({ clique: true, trocar: true })}>escolher outra pasta</button>.</p>
      ) : (
        <p>
          <button type="button" onClick={() => location.reload()} className="mr-1.5 rounded-md bg-amber-500 px-2 py-0.5 font-semibold text-black hover:bg-amber-400">Aperte F5</button>
          para terminar. Se este aviso continuar, espere 1 minuto e aperte de novo.
        </p>
      )}
    </div>
  );
  return (
    <div className="space-y-1.5">
      <button type="button" disabled={estado === "gravando"} onClick={() => rodar({ clique: true })}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-amber-400 disabled:opacity-70">
        {estado === "gravando" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Atualizando</> : <><FolderDown className="h-3.5 w-3.5" /> {temInstalada ? "Atualizar agora" : "Instalar na pasta"}</>}
      </button>
      {erro && <p className="text-xs text-red-400">{erro}</p>}
    </div>
  );
}

export const ComoAtualizar = ({ temInstalada }: { temInstalada: boolean }) => (
  <ol className="ml-4 list-decimal space-y-1 text-xs">
    <li>Clique em <b>{temInstalada ? "Atualizar agora" : "Instalar na pasta"}</b>.</li>
    <li>Só na primeira vez, o Chrome pergunta a pasta: {temInstalada ? <>escolha a pasta onde a Passarinho já está, ou crie uma nova chamada <b>{PASTA_PADRAO}</b></> : <>crie uma nova chamada <b>{PASTA_PADRAO}</b></>} (o Chrome não aceita a pasta Downloads inteira, só uma pasta dentro dela).</li>
    <li>Se o Chrome perguntar, escolha <b>Permitir em todas as visitas</b>: aí as próximas versões entram sozinhas.</li>
  </ol>
);
