// Página de venda do CAC em Dia de cada parceiro, já com o nome e a logo dele no HTML (2026-12-23, o usuário pediu: o
// link mandado no WhatsApp tem que ir com a logo dele). O WhatsApp não roda o site para montar o cartão do link: só lê
// o HTML pronto. Roda depois do "vite build" e cria dist/carteira-cac/<nome>/index.html, e também o do link antigo, com
// o código da conta. Os nomes vêm de src/lib/vendedores.ts e a marca, da ficha public/app-marca/<conta>.json.
import fs from "fs";

const SITE = "https://rwinvestimentos.com.br";
const TEXTO = "Aviso antes de cada documento vencer e 1 renovação de guia de tráfego a cada 6 meses de uso. R$ 29,99 por mês.";
const base = fs.readFileSync("dist/index.html", "utf8");
const esc = s => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function troca(html, de, para) {
  if (!de.test(html)) throw new Error("index.html mudou, não achei: " + de);
  return html.replace(de, () => para);
}
function pagina(caminho, nome, imagem) {
  const titulo = esc(`CAC em Dia | ${nome}`);
  let h = troca(base, /<title>[^<]*<\/title>/, `<title>${titulo}</title>
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="pt_BR" />
    <meta property="og:site_name" content="${esc(nome)}" />
    <meta property="og:title" content="${titulo}" />
    <meta property="og:description" content="${esc(TEXTO)}" />
    <meta property="og:url" content="${SITE}/${caminho}" />
    <meta property="og:image" content="${SITE}${imagem}" />
    <meta property="og:image:width" content="512" />
    <meta property="og:image:height" content="512" />`);
  h = troca(h, /<meta name="description" content="[^"]*"/, `<meta name="description" content="${esc(TEXTO)}"`);
  h = troca(h, /<link rel="icon"[^>]*>/, `<link rel="icon" type="image/png" href="${imagem}" />`);
  h = troca(h, /<link rel="apple-touch-icon"[^>]*>/, `<link rel="apple-touch-icon" href="${imagem}" />`);
  fs.mkdirSync(`dist/${caminho}`, { recursive: true });
  fs.writeFileSync(`dist/${caminho}/index.html`, h);
}

pagina("carteira-cac", "Passarinho Assessoria Bélica", "/carteira-icon5.png");
const parceiros = [...fs.readFileSync("src/lib/vendedores.ts", "utf8").matchAll(/^\s*\["([a-z0-9-]+)", "([0-9a-f-]{36})"\]/gm)];
if (!parceiros.length) throw new Error("nenhum parceiro em src/lib/vendedores.ts");
for (const [, nome, conta] of parceiros) {
  const ficha = `public/app-marca/${conta}.json`;
  if (!fs.existsSync(ficha)) { console.warn(`${nome}: sem ficha de marca, o link vai sem a logo`); continue; }
  const marca = JSON.parse(fs.readFileSync(ficha, "utf8"));
  pagina(`carteira-cac/${nome}`, marca.name, marca.icons[0].src);
  pagina(`carteira-cac/${conta}`, marca.name, marca.icons[0].src);
}
console.log(`páginas de venda: Passarinho e ${parceiros.map(p => p[1]).join(", ")}`);
