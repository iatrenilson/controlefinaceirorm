import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { MARCA_PADRAO, useMarca } from "@/lib/marca";
import { ouvirPdf, type PdfParaAssinar } from "@/lib/pdfGerado";
import { limparResponsavel, RESPONSAVEL_PADRAO } from "@/lib/responsavel";

type ClienteMin = { nome: string; cpf: string; telefone?: string; responsavel?: string };
const so = (s?: string) => (s || "").replace(/\D/g, "");
const igual = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
const primeiro = (s: string) => { const p = s.replace(/\([^)]*\)/g, " ").trim().split(/\s+/)[0] || ""; return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase(); };
const achar = (cs: ClienteMin[], p?: { nome: string; cpf: string }) =>
  p && (cs.find(c => so(p.cpf).length === 11 && so(c.cpf) === so(p.cpf)) || cs.find(c => p.nome.trim() && igual(c.nome) === igual(p.nome)));

// mensagem que vai logo depois do PDF. SÓ isto, por pedido do usuário (2026-12-26): quem está mandando, qual documento, o
// link para assinar e o pedido para devolver
export function mensagemAssinar(d: PdfParaAssinar, para: string, outro: boolean, empresa: string) {
  return [
    `Olá, ${primeiro(para) || "tudo bem"}! Aqui é da *${empresa}*.`,
    `Segue para ${outro ? `*${d.de.nome.trim().toUpperCase()}* assinar` : "você assinar"}: *${d.titulo}*.`,
    "",
    // a maioria assina pelo aplicativo, e não existe link que abra o aplicativo: ele vem primeiro, o site é a alternativa
    'Assine pelo aplicativo *Gov.br*, em "Assinar documentos digitalmente".',
    "Se não tiver o aplicativo: https://assinador.iti.br",
    "",
    "Depois me envie de volta o PDF assinado.",
  ].join("\n");
}

const versaoOk = () => {
  const [a, b] = (document.documentElement.dataset.passarinho || "0").split(".").map(Number);
  return a > 10 || (a === 10 && b >= 19);
};
const emBase64 = (b: Blob) => new Promise<string>((ok, erro) => {
  const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => erro(r.error); r.readAsDataURL(b);
});
function pelaPassarinho(dados: { tel: string; arquivo: string; pdf: string; legenda: string }) {
  return new Promise<{ ok: boolean; erro?: string }>(res => {
    const fim = (r: { ok: boolean; erro?: string }) => { window.removeEventListener("message", ouvir); clearTimeout(t); res(r); };
    const ouvir = (e: MessageEvent) => { if (e.source === window && e.data?.passarinho === "enviarPdfWhatsResp") fim({ ok: !!e.data.ok, erro: e.data.erro }); };
    const t = setTimeout(() => fim({ ok: false, erro: "a Passarinho não respondeu. Olhe na conversa se o PDF saiu antes de mandar de novo." }), 170000);
    window.addEventListener("message", ouvir);
    window.postMessage({ passarinho: "enviarPdfWhats", ...dados }, window.location.origin);
  });
}

const SEGUNDOS_PARA_CANCELAR = 5;

// Gerou um PDF que o cliente assina: ele vai SOZINHO para o WhatsApp do cliente, com o pedido de assinatura no Gov.br (o
// usuário não quis botão nem janela para confirmar, 2026-12-26). Um aviso no canto mostra para quem vai e deixa cancelar
// por alguns segundos. Só na conta do administrador: nas outras contas ninguém pediu mensagem automática.
// Cliente de outro despachante (MARTINS...) não recebe, como nos outros avisos automáticos.
export function EnviarParaAssinar({ clientes, ativo }: { clientes: ClienteMin[]; ativo: boolean }) {
  const marca = useMarca();
  const atual = useRef({ clientes, marca, ativo });
  atual.current = { clientes, marca, ativo };

  useEffect(() => ouvirPdf(d => {
    const { clientes, marca, ativo } = atual.current;
    if (!ativo) return;
    const dono = achar(clientes, d.de), contato = achar(clientes, d.contato);
    const c = dono?.telefone ? dono : contato ?? dono;
    const naoFoi = (motivo: string) => toast.warning("O PDF não foi enviado no WhatsApp", { description: motivo, duration: 9000 });
    if (!c) return naoFoi(`${d.de.nome.toUpperCase()} não está em Clientes Armas.`);
    const resp = limparResponsavel(c.responsavel);
    if (resp && resp !== RESPONSAVEL_PADRAO) return naoFoi(`${c.nome} é cliente de ${resp}.`);
    const n = so(c.telefone);
    if (n.length !== 10 && n.length !== 11) return naoFoi(`${c.nome} está sem telefone no cadastro.`);
    if (!versaoOk()) return naoFoi("Este navegador está sem a Passarinho atualizada (10.19 ou mais nova).");

    const legenda = mensagemAssinar(d, c.nome, c !== dono, marca.nome || MARCA_PADRAO.nome);
    const id = `assinar-${Date.now()}`;
    const mostrar = (faltam: number) => toast.loading(`Enviando no WhatsApp de ${c.nome}`, {
      id, duration: Infinity, description: `${c.telefone} · sai em ${faltam} s`,
      action: { label: "Cancelar", onClick: () => { clearInterval(relogio); toast.info("Envio cancelado. O cliente não recebeu nada."); } },
    });
    let faltam = SEGUNDOS_PARA_CANCELAR;
    const relogio = setInterval(async () => {
      if (--faltam > 0) return void mostrar(faltam);
      clearInterval(relogio);
      toast.loading(`Enviando no WhatsApp de ${c.nome}…`, { id, duration: Infinity, description: undefined, action: undefined });
      let r: { ok: boolean; erro?: string };
      try { r = await pelaPassarinho({ tel: "55" + n, arquivo: d.arquivo, pdf: await emBase64(d.blob), legenda }); }
      catch (e: any) { r = { ok: false, erro: String(e?.message || e) }; }
      toast.dismiss(id);
      if (r.ok) toast.success(`PDF enviado para ${c.nome}, com o pedido de assinatura!`, { duration: 7000 });
      else toast.error(`Não confirmei o envio para ${c.nome}`, { description: r.erro || "tente de novo", duration: 15000 });
    }, 1000);
    mostrar(faltam);
  }), []);

  return null;
}
