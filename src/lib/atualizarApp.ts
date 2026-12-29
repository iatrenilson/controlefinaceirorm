// App instalado (Carteira/Acompanhamento) sempre na versão nova, sem desinstalar (o usuário pediu, 2026-12-21).
// "Fechar" no celular muitas vezes só deixa o app dormindo, e o GitHub Pages manda guardar a página por 10 min. Então,
// ao abrir e a cada volta para o app, compara o arquivo principal desta tela com o publicado: se mudou, recarrega.
// Quem está no meio de algo (Pix na tela, enviando ou lendo documento: data-ocupado) não é interrompido; fica para a próxima.
const ARQUIVO = /\/assets\/index-[\w-]+\.js/;
const CHAVE = "app_versao_tentada";

const versaoAberta = () =>
  [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map(s => s.src.match(ARQUIVO)?.[0]).find(Boolean);

export async function conferirVersao() {
  const aberta = versaoAberta();
  if (!aberta || !navigator.onLine) return;
  const r = await fetch(`${location.origin}/index.html`, { cache: "no-store" });
  const nova = r.ok ? (await r.text()).match(ARQUIVO)?.[0] : undefined;
  if (!nova || nova === aberta || document.querySelector("[data-ocupado]")) return;
  // uma tentativa por versão, para nunca ficar recarregando sem parar
  if (sessionStorage.getItem(CHAVE) === nova) return;
  sessionStorage.setItem(CHAVE, nova);
  // o link passa pelo 404.html, que abre "/?/caminho": renova também essa página guardada no celular
  const guardada = `/?/${location.pathname.slice(1)}${location.search ? "&" + location.search.slice(1).replace(/&/g, "~and~") : ""}`;
  await fetch(guardada, { cache: "reload" }).catch(() => {});
  location.reload();
}

// Voltar para o app que ficou aberto no fundo não abre a página de novo: quem usa busca os dados outra vez (2026-12-23, a
// guia nova não aparecia no app instalado). Só depois de 20 s fora, e nunca com Pix ou envio na tela (data-ocupado).
export function aoVoltarParaOApp(atualizar: () => void) {
  let saiu = 0;
  const ver = () => {
    if (document.visibilityState !== "visible") { saiu = Date.now(); return; }
    if (saiu && Date.now() - saiu > 20000 && navigator.onLine && !document.querySelector("[data-ocupado]")) atualizar();
    saiu = 0;
  };
  document.addEventListener("visibilitychange", ver);
  return () => document.removeEventListener("visibilitychange", ver);
}

export function manterAtualizado() {
  const ver = () => { if (document.visibilityState === "visible") conferirVersao().catch(() => {}); };
  ver();
  document.addEventListener("visibilitychange", ver);
  return () => document.removeEventListener("visibilitychange", ver);
}
