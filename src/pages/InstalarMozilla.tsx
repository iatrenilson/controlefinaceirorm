// Instalar a Passarinho no Mozilla Firefox (2026-12-31, o usuário pediu um jeito fácil para o notebook Servidor).
// Endereço curto e aberto, sem login: rwinvestimentos.com.br/mozilla. Depois de instalada, o Firefox atualiza sozinho.
import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { versaoFirefox } from "@/lib/versaoFirefox";
import { versaoMaior } from "@/lib/pastaPassarinho";

const ENDERECO = "rwinvestimentos.com.br/mozilla";

export default function InstalarMozilla() {
  const firefox = /Firefox\//.test(navigator.userAgent) && !/Android|Mobile/i.test(navigator.userAgent);
  const [nova, setNova] = useState<{ versao: string; xpi: string } | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [instalada, setInstalada] = useState("");
  const [clicou, setClicou] = useState(false);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    document.title = "Instalar a Passarinho no Mozilla";
    const ler = () => versaoFirefox().then(v => { setNova(v); setFalhou(!v); }).catch(() => setFalhou(true));
    ler();
    const i = setInterval(() => setInstalada(document.documentElement.dataset.passarinho || ""), 1000);
    return () => clearInterval(i);
  }, []);

  const velha = !!(instalada && nova && versaoMaior(nova.versao, instalada));
  const pronta = !!instalada; // versão atrasada também: o Mozilla traz a nova sozinho (2026-12-31, o usuário não quer botão pedindo)

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6">
        <div className="flex items-center gap-3">
          <img src="/logo-passarinho.png" alt="" className="h-14 w-14 rounded-lg object-contain" />
          <div>
            <h1 className="text-xl font-bold">Passarinho no Mozilla</h1>
            <p className="text-sm text-muted-foreground">{nova ? `Versão ${nova.versao}` : falhou ? "Sem conexão com o site" : "Carregando..."}</p>
          </div>
        </div>

        {!firefox ? (
          <div className="space-y-3">
            <p>Abra esta página <b>no Mozilla Firefox do computador</b>. Copie o endereço e cole lá:</p>
            <Button className="h-11 w-full gap-2" onClick={() => navigator.clipboard.writeText("https://" + ENDERECO).then(() => setCopiado(true)).catch(() => {})}>
              <Copy className="h-4 w-4" /> {copiado ? "Copiado!" : ENDERECO}
            </Button>
            <a className="block text-center text-sm text-muted-foreground underline" href="https://www.mozilla.org/pt-BR/firefox/new/" target="_blank" rel="noreferrer">Este computador não tem o Mozilla? Baixe aqui</a>
          </div>
        ) : pronta ? (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-lg font-semibold text-green-500"><CheckCircle2 className="h-6 w-6 shrink-0" /> Instalada! Versão {instalada}</p>
            <p className="text-sm text-muted-foreground">{velha && nova ? <>A {nova.versao} já saiu e <b>chega sozinha</b>. Não precisa apertar nada. Se tiver pressa, <a className="underline" href={nova.xpi}>ponha agora</a>.</> : "Não precisa instalar de novo: o Mozilla atualiza sozinho."}</p>
            <p className="text-sm">Agora deixe estes dois abertos:</p>
            <div className="grid grid-cols-2 gap-2">
              <Button asChild variant="outline" className="h-11"><a href="/" target="_blank" rel="noreferrer">Entrar no site</a></Button>
              <Button asChild variant="outline" className="h-11"><a href="https://web.whatsapp.com/" target="_blank" rel="noreferrer">WhatsApp Web</a></Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <Button asChild={!!nova} disabled={!nova} className="h-12 w-full gap-2 text-base">
              {nova ? <a href={nova.xpi} onClick={() => setClicou(true)}><Download className="h-5 w-5" /> Instalar a Passarinho</a> : <span>Carregando...</span>}
            </Button>
            <ol className="ml-5 list-decimal space-y-1.5 text-sm">
              <li>Aperte o botão acima.</li>
              <li>No aviso que abre no alto, aperte <b>Continuar</b> e depois <b>Adicionar</b>.</li>
              <li>Volte aqui e aperte <b>Já instalei</b>.</li>
            </ol>
            <Button variant={clicou ? "default" : "outline"} className="h-11 w-full" onClick={() => window.location.reload()}>Já instalei</Button>
            {nova && <p className="text-xs text-muted-foreground">O aviso não abriu? <a className="underline" href={nova.xpi} download={`passarinho-${nova.versao}.xpi`}>Baixe o arquivo</a> e arraste ele para dentro da janela do Mozilla.</p>}
          </div>
        )}
      </div>
    </main>
  );
}
