// Imagem da lista dos dias pagos para mandar no WhatsApp (2026-12-29, o usuário: "gostei do design, poderia enviar assim")
export interface ListaImagem { nome: string; valor: number; primeiro: string; total: number; pagos: string[]; x_ate: string | null; }
const FONTE = '"Space Grotesk", "Segoe UI", sans-serif';

export async function desenharLista(l: ListaImagem): Promise<HTMLCanvasElement> {
  await Promise.all(["400 34px", "600 40px", "700 60px"].map(t => document.fonts?.load(`${t} ${FONTE}`).catch(() => []))).catch(() => {});
  const L = 1080, M = 56, linhas = Math.ceil(l.total / 2), LINHA = 84, TOPO = 330, A = TOPO + linhas * LINHA + 190;
  const c = document.createElement("canvas"); c.width = L; c.height = A;
  const x = c.getContext("2d")!;
  const caixa = (px: number, py: number, w: number, h: number, r: number, fundo?: string, borda?: string) => {
    x.beginPath(); x.roundRect(px, py, w, h, r);
    if (fundo) { x.fillStyle = fundo; x.fill(); }
    if (borda) { x.strokeStyle = borda; x.lineWidth = 2; x.stroke(); }
  };
  const texto = (t: string, px: number, py: number, fonte: string, cor: string, lado: CanvasTextAlign = "left") => { x.font = `${fonte} ${FONTE}`; x.fillStyle = cor; x.textAlign = lado; x.textBaseline = "middle"; x.fillText(t, px, py); };
  x.fillStyle = "#0b0a08"; x.fillRect(0, 0, L, A);
  x.fillStyle = "#eab020"; x.fillRect(0, 0, L, 10);
  texto("Dias pagos", M, 92, "700 60px", "#f5f1e6");
  texto(l.nome, M, 160, "400 36px", "#a39c8c");
  texto(`${l.total}x`, M, 250, "600 44px", "#a39c8c");
  const larg = x.measureText(`${l.total}x `).width;
  texto(`R$ ${l.valor.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`, M + larg, 250, "700 60px", "#eab020");
  const hoje = new Date(l.primeiro + "T12:00:00");
  let pagos = 0, faltou = 0;
  const col = (L - M * 2 - 24) / 2;
  for (let i = 0; i < l.total; i++) {
    const d = new Date(hoje); d.setDate(d.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const ok = l.pagos.includes(iso), nao = !ok && !!l.x_ate && iso <= l.x_ate;
    if (ok) pagos++; else if (nao) faltou++;
    // de cima para baixo: 1 a 8 na esquerda, 9 a 16 na direita
    const px = M + (i < linhas ? 0 : col + 24), py = TOPO + (i % linhas) * LINHA;
    caixa(px, py, col, LINHA - 12, 14, ok ? "#10210f" : nao ? "#2a0f12" : "#15130f", ok ? "#245c2a" : nao ? "#7a2430" : "#2b271e");
    const cy = py + (LINHA - 12) / 2;
    texto(`${i + 1}°`, px + 22, cy, "600 30px", "#a39c8c");
    texto(iso.split("-").reverse().join("/"), px + 92, cy, "600 34px", ok || nao ? "#f5f1e6" : "#c9c2b2");
    texto(ok ? "✅" : nao ? "❌" : "⏳", px + col - 22, cy, "400 38px", "#fff", "right");
  }
  const ry = TOPO + linhas * LINHA + 24;
  caixa(M, ry, L - M * 2, 110, 16, "#15130f", "#5c4710");
  const partes: [string, string][] = [[`${pagos} ${pagos === 1 ? "pago" : "pagos"}`, "#5fd068"], ...(faltou ? [[`${faltou} em atraso`, "#ff6b7a"] as [string, string]] : []), [`${l.total - pagos - faltou} a vencer`, "#f5f1e6"]];
  partes.forEach(([t, cor], i) => texto(t, M + (L - M * 2) * (i + 0.5) / partes.length, ry + 55, "700 38px", cor, "center"));
  return c;
}

// A imagem sai do próprio texto da mensagem (feito no banco por lista_diaria_texto): os dois dizem sempre a mesma coisa
export function listaDoTexto(texto: string, nome: string): ListaImagem | null {
  const topo = texto.match(/^(\d+)x([\d.]+,\d{2})/);
  const dias = [...texto.matchAll(/^\d+°\. (\d{2})\/(\d{2})\/(\d{4})\s+(✅|❌|⏳)/gm)].map(m => ({ iso: `${m[3]}-${m[2]}-${m[1]}`, s: m[4] }));
  if (!topo || !dias.length || dias.length !== Number(topo[1])) return null;
  const xs = dias.filter(d => d.s === "❌");
  return { nome, valor: Number(topo[2].replace(/\./g, "").replace(",", ".")), primeiro: dias[0].iso, total: dias.length,
    pagos: dias.filter(d => d.s === "✅").map(d => d.iso), x_ate: xs.length ? xs[xs.length - 1].iso : null };
}
export async function imagemDaLista(texto: string, nome: string): Promise<string | null> {
  const l = listaDoTexto(texto, nome);
  return l ? (await desenharLista(l)).toDataURL("image/jpeg", 0.92) : null;
}
