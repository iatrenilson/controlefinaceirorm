import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import AtualizarPassarinho, { ComoAtualizar } from "@/components/AtualizarPassarinho";
import { daParaGravar, versaoMaior as maior } from "@/lib/pastaPassarinho";
import { versaoFirefox } from "@/lib/versaoFirefox";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// Botão de baixar a Passarinho ao lado do sino (2026-11-27, o usuário pediu): sempre à mão, em qualquer computador.
// A versão nova vem de chrome.json (publicar-chrome.mjs) ou, no Firefox, de updates.json (publicar-firefox.mjs).
// A instalada vem de <html data-passarinho> (site-ponte.js, só a partir da 3.54; antes disso o site não tem como saber).

export default function PassarinhoDownload() {
  const [nova, setNova] = useState<{ versao: string; xpi: string } | null>(null);
  const [instalada, setInstalada] = useState<string>("");
  const firefox = /Firefox\//.test(navigator.userAgent);

  useEffect(() => {
    let parar = false;
    const conferir = async () => {
      setInstalada(document.documentElement.dataset.passarinho || "");
      try {
        if (!firefox) { // o Chrome sai antes: a Mozilla demora para assinar a do Firefox
          const v = (await (await fetch("/passarinho/chrome.json", { cache: "no-store" })).json())?.version;
          if (!parar && v) setNova({ versao: v, xpi: "" });
          return;
        }
        const v = await versaoFirefox();
        if (!parar && v) setNova(v);
      } catch { /* tenta de novo depois */ }
    };
    const t = setTimeout(conferir, 2500);
    const i = setInterval(conferir, 60000);
    return () => { parar = true; clearTimeout(t); clearInterval(i); };
  }, [firefox]);

  const desatualizada = !!(nova && instalada && maior(nova.versao, instalada));

  return (
    <Popover onOpenChange={o => o && setInstalada(document.documentElement.dataset.passarinho || "")}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative h-9 w-9" title="Baixar a Passarinho">
          <Download className="h-5 w-5" />
          {desatualizada && !firefox && <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-background" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 text-sm space-y-3">
        <div>
          <p className="font-semibold">🐦 Passarinho {nova ? `versão ${nova.versao}` : ""}</p>
          <p className="text-xs text-muted-foreground">
            {instalada
              ? desatualizada
                ? <>Neste computador está a <b className="text-amber-400">{instalada}</b>: {firefox ? "a nova chega sozinha." : "tem uma nova."}</>
                : <>Neste computador já está a {instalada} (em dia).</>
              : "Neste navegador o site não encontrou a Passarinho (ou ela é anterior à 3.54)."}
          </p>
        </div>
        {firefox ? (
          <>
            {!instalada && <Button asChild className="w-full gap-2"><a href="/mozilla"><Download className="h-4 w-4" /> Instalar no Mozilla</a></Button>}
            <p className="text-xs text-muted-foreground">O Mozilla atualiza sozinho, sem apertar nada.{desatualizada && nova && <> Com pressa? <a className="underline" href={nova.xpi}>Ponha agora</a>.</>}</p>
          </>
        ) : daParaGravar() ? (
          <>
            {nova && (desatualizada || !instalada) && <AtualizarPassarinho versao={nova.versao} temInstalada={!!instalada} />}
            {(desatualizada || !instalada) && <div className="text-muted-foreground"><ComoAtualizar temInstalada={!!instalada} /></div>}
            <a className="block text-xs text-muted-foreground underline" href="/passarinho/passarinho-chrome.zip" download={`passarinho-${nova?.versao || "chrome"}.zip`}>Prefiro baixar o arquivo e extrair</a>
          </>
        ) : (
          <>
            <Button asChild className="w-full gap-2">
              <a href="/passarinho/passarinho-chrome.zip" download={`passarinho-${nova?.versao || "chrome"}.zip`}><Download className="h-4 w-4" /> Baixar para o Chrome</a>
            </Button>
            <ol className="ml-4 list-decimal space-y-1 text-xs text-muted-foreground">
              <li>Abra a pasta onde a Passarinho está instalada no computador (a mesma escolhida em "Carregar sem compactação").</li>
              <li>Extraia o arquivo baixado <b>dentro dessa pasta</b> e escolha <b>Substituir os arquivos</b>.</li>
              <li>Aperte <b>F5</b> no site para terminar. Se não atualizar em 1 minuto, abra <b>chrome://extensions</b> e clique na setinha ↻ da Passarinho.</li>
              <li>Primeira instalação: extraia numa pasta nova, abra chrome://extensions, ligue o <b>Modo do desenvolvedor</b> e clique em <b>Carregar sem compactação</b> escolhendo essa pasta.</li>
            </ol>
          </>
        )}
        {!firefox && <p className="border-t pt-2 text-xs text-muted-foreground">Para instalar no Mozilla, abra lá: <b>rwinvestimentos.com.br/mozilla</b></p>}
      </PopoverContent>
    </Popover>
  );
}
