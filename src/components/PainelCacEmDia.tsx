import { useEffect, useState, type CSSProperties } from "react";
import { RenovarParaMim } from "@/components/RenovarParaMim";
import { situacaoDoc, ultimaData } from "@/lib/avisosCarteira";

// Começo da tela do CAC em Dia (2026-12-22, o usuário quer a tela diferente e melhor que a de outros aplicativos):
// 1) situação geral dos documentos; 2) linha do tempo com os próximos prazos; 3) etapas do processo na PF.
// Vermelho e amarelo seguem a mesma regra do sininho (lib/avisosCarteira).
const OURO = "#d4a730", BORDA = "rgba(212,167,48,0.22)", CARTAO = "#131110", TEXTO = "#ede7d9", APAGADO = "#a89a84";
const VERDE = "#22c55e", AMARELO = "#f59e0b", VERMELHO = "#ef4444", FONTE = "'Space Grotesk', system-ui, sans-serif";
const cartao: CSSProperties = { background: CARTAO, borderRadius: 16, padding: "16px 18px", marginBottom: 12, border: `1px solid ${BORDA}`, fontFamily: FONTE };
const titulo: CSSProperties = { color: OURO, fontSize: 13, margin: "0 0 12px", fontWeight: 700 };

const NOME_TIPO: Record<string, string> = { cr: "Certificado de Registro (CR)", craf: "CRAF", gt: "Guia de tráfego", cert: "Certificado" };
export interface DocPrazo { id?: string; tipo: string; arquivo_path: string; data_validade?: string; nome_arma?: string; numero_serie?: string; }
interface Prazo { chave: string; tipo: string; nome: string; arma: string; dias: number; data: string; cor: string; vencido: boolean; perto: boolean; }

function prazosDosDocs(docs: DocPrazo[]): Prazo[] {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  return docs.flatMap(d => {
    const data = ultimaData(d.data_validade || "");
    if (!data) return [];
    const [dia, mes, ano] = data.split("/").map(Number);
    const dias = Math.round((new Date(ano, mes - 1, dia).getTime() - hoje.getTime()) / 86400000);
    const sit = situacaoDoc(d.tipo, data);
    const vencido = !!sit?.vencido, perto = !!sit && !sit.vencido;
    return [{ chave: d.id ?? d.arquivo_path, tipo: d.tipo, nome: NOME_TIPO[d.tipo] ?? d.tipo.toUpperCase(), data, dias, vencido, perto,
      arma: d.tipo === "craf" || d.tipo === "gt" ? (d.nome_arma || (d.numero_serie ? `nº ${d.numero_serie}` : "")) : "",
      cor: vencido ? VERMELHO : perto ? AMARELO : VERDE }];
  }).sort((a, b) => a.dias - b.dias);
}

// "hoje", "amanhã", "em 20 dias", "em 8 meses", "em 2 anos e 1 mês", "há 3 dias"
export function quando(dias: number): string {
  const n = Math.abs(dias), pl = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;
  if (dias === 0) return "hoje";
  if (dias === 1) return "amanhã";
  if (dias === -1) return "ontem";
  const meses = Math.floor(n / 30.44), anos = Math.floor(meses / 12), resto = meses % 12;
  const t = n < 60 ? pl(n, "dia", "dias") : anos === 0 ? pl(meses, "mês", "meses") : pl(anos, "ano", "anos") + (resto ? ` e ${pl(resto, "mês", "meses")}` : "");
  return dias < 0 ? `há ${t}` : `em ${t}`;
}

const irPara = (tipo: string) => document.getElementById(`tipo-${tipo}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
const PLURAL: Record<string, string> = { craf: "CRAFs", gt: "guias de tráfego", cert: "certificados" };

export function PainelPrazos({ docs, whatsapp, nome, idCarteira, url, chave }: { docs: DocPrazo[]; whatsapp: string; nome: string; idCarteira: string; url: string; chave: string }) {
  const [aberto, setAberto] = useState(false); // fechado ao entrar (2026-12-22, o usuário: "um monte de informação, as coisas ficam lá para baixo")
  const prazos = prazosDosDocs(docs);
  const vencidos = prazos.filter(p => p.vencido), perto = prazos.filter(p => p.perto);
  const emDia = prazos.length - vencidos.length, semData = docs.length - prazos.length;
  // CR, CRAF e guia sempre têm validade: sem a data não dá para afirmar "Tudo em dia" (certificado pode não ter)
  const faltaData = docs.filter(d => d.tipo !== "cert" && !ultimaData(d.data_validade || ""));
  const cor = !prazos.length ? OURO : vencidos.length ? VERMELHO : perto.length ? AMARELO : faltaData.length ? OURO : VERDE;
  const pl = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
  const frase = !docs.length ? "Adicione seus documentos"
    : !prazos.length ? "Falta a validade dos documentos"
    : vencidos.length ? pl(vencidos.length, "documento vencido", "documentos vencidos")
    : perto.length ? pl(perto.length, "documento vence em breve", "documentos vencem em breve")
    : faltaData.length ? pl(faltaData.length, "documento sem validade", "documentos sem validade")
    : "Tudo em dia";
  const apoio = !docs.length ? "Com eles aqui, a gente avisa antes de cada um vencer."
    : !prazos.length ? "Sem a data, não dá para avisar o vencimento. Fale com a assessoria."
    : vencidos.length || perto.length ? `${emDia} de ${prazos.length} no prazo`
    : faltaData.length ? "Os outros estão no prazo. Peça para a assessoria incluir a data."
    : `Próximo prazo ${quando(prazos[0].dias)}`;
  const pedir = [...vencidos, ...perto];
  const texto = `Olá! Aqui é ${nome}. Quero renovar:\n` + pedir.map(p => `• ${p.nome}${p.arma ? ` (${p.arma})` : ""}: ${p.vencido ? "venceu" : "vence"} em ${p.data}`).join("\n");
  // mesmo documento, mesma arma e mesma data (ex.: 4 guias da G2C) viram uma linha só
  const lista: (Prazo & { n: number; ids: string[] })[] = [];
  for (const p of prazos) {
    const igual = lista.find(l => l.tipo === p.tipo && l.arma === p.arma && l.data === p.data);
    if (igual) { igual.n++; igual.ids.push(p.chave); } else lista.push({ ...p, n: 1, ids: [p.chave] });
  }
  const nomeLinha = (p: Prazo & { n: number }) => p.n > 1 ? `${p.n} ${PLURAL[p.tipo] ?? p.nome}` : p.nome;
  const urgentes = lista.filter(p => p.vencido || p.perto);

  // baixinho no celular (2026-12-28, o usuário: a altura consumia a tela)
  return (
      <div style={{ ...cartao, borderRadius: 12, padding: "3px 12px 5px", marginBottom: 6, border: `1px solid ${cor}` }} data-painel="situacao">
        <p style={{ margin: 0, color: TEXTO, fontSize: 13.5, fontWeight: 800, lineHeight: 1.2 }}>
          <span aria-hidden style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: cor, marginRight: 7, verticalAlign: 1 }} />{frase}
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 0 }}>
          <p style={{ margin: 0, flex: 1, minWidth: 0, color: APAGADO, fontSize: 11.5, lineHeight: 1.2 }}>{apoio}</p>
          {prazos.length > 0 && (
            <button onClick={() => setAberto(v => !v)} aria-expanded={aberto} style={{ minHeight: 40, margin: "-13px -8px -13px 0", padding: "0 8px", border: "none", background: "none", color: OURO, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer", fontFamily: FONTE }}>
              {aberto ? "Fechar ▴" : prazos.length === 1 ? "Ver prazo ▾" : `Ver ${prazos.length} prazos ▾`}
            </button>
          )}
        </div>
        {prazos.length > 0 && (
          <div aria-hidden style={{ display: "flex", gap: 4, marginTop: 3 }}>
            {prazos.map(p => <span key={p.chave} style={{ flex: 1, height: 3, borderRadius: 2, background: p.cor }} />)}
          </div>
        )}
        {prazos.length > 0 && semData > 0 && (pedir.length > 0 || !faltaData.length) && (
          <p style={{ margin: "10px 0 0", color: APAGADO, fontSize: 12 }}>{pl(semData, "documento está", "documentos estão")} sem data de validade e não {semData === 1 ? "entra" : "entram"} nesta conta.</p>
        )}
        {!aberto && urgentes.slice(0, 2).map(p => (
          <p key={p.chave} style={{ margin: "10px 0 0", fontSize: 13, lineHeight: 1.4, color: TEXTO, overflowWrap: "anywhere" }}>
            {nomeLinha(p)}{p.arma ? ` · ${p.arma}` : ""}<span style={{ display: "block", color: p.cor, fontSize: 12, fontWeight: 600 }}>{p.data} · {p.vencido ? "venceu" : "vence"} {quando(p.dias)}</span>
          </p>
        ))}
        {!aberto && urgentes.length > 2 && <p style={{ margin: "8px 0 0", color: APAGADO, fontSize: 12 }}>e mais {urgentes.length - 2}</p>}
        <RenovarParaMim idCarteira={idCarteira} url={url} chave={chave} linkWhats={`https://wa.me/${whatsapp}?text=${encodeURIComponent(texto)}`}
          itens={urgentes.map(p => ({ ids: p.ids, nome: nomeLinha(p) + (p.arma ? ` · ${p.arma}` : ""), prazo: `${p.data} · ${p.vencido ? "venceu" : "vence"} ${quando(p.dias)}`, cor: p.cor }))} />
        {aberto && (
          <ol data-painel="prazos" style={{ listStyle: "none", margin: "16px 0 0", padding: 0 }}>
            {lista.map((p, i) => (
              <li key={p.chave} style={{ position: "relative", paddingLeft: 24 }}>
                {i < lista.length - 1 && <span aria-hidden style={{ position: "absolute", left: 5, top: 16, bottom: -6, width: 2, background: BORDA }} />}
                <span aria-hidden style={{ position: "absolute", left: 0, top: 6, width: 12, height: 12, borderRadius: "50%", background: p.cor }} />
                <button onClick={() => irPara(p.tipo)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", fontFamily: FONTE,
                  padding: i < lista.length - 1 ? "0 0 16px" : 0 }}>
                  <span style={{ display: "block", color: p.vencido || p.perto ? p.cor : APAGADO, fontSize: 12, fontWeight: 600 }}>{p.data} · {p.vencido ? "venceu" : "vence"} {quando(p.dias)}</span>
                  <span style={{ display: "block", color: TEXTO, fontSize: 14, fontWeight: 600, marginTop: 1, overflowWrap: "anywhere" }}>{nomeLinha(p)}</span>
                  {p.arma && <span style={{ display: "block", color: APAGADO, fontSize: 12, overflowWrap: "anywhere" }}>{p.arma}</span>}
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
  );
}

// ---------- Etapas do processo na PF (grátis: aparece também para quem não paga) ----------
interface Processo { protocolo: string; servico: string; descricao?: string; status: string; data_solicitacao?: string; }
const limpa = (t: string) => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const terminou = (s: string) => /deferid|conclu|finaliz|cancelad|arquivad|emitid/.test(limpa(s));
const emMs = (d?: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(d || ""); return m ? new Date(+m[3], +m[2] - 1, +m[1]).getTime() : 0; };
function servicoCurto(servico: string) {
  const s = limpa(servico);
  if (/guia de trafego/.test(s)) return "Guia de tráfego";
  if (/apostilamento/.test(s)) return "Apostilamento do CR";
  if (/renovacao.*craf/.test(s)) return "Renovação do CRAF";
  if (/registrar arma|craf/.test(s)) return "Registro da arma (CRAF)";
  if (/aquisicao/.test(s)) return "Autorização de compra de arma";
  if (/concessao|certificado de registro|registro para pessoa fisica/.test(s)) return "Concessão do CR";
  return servico || "Processo";
}
// passo atual (0 pedido, 1 análise, 2 resultado) e o que está acontecendo, em palavras simples
function etapa(status: string): { passo: number; texto: string } {
  const s = limpa(status);
  if (/pagamento/.test(s)) return { passo: 0, texto: "Aguardando o pagamento da taxa" };
  if (/documenta|exigencia|pendenc/.test(s)) return { passo: 0, texto: "Aguardando documentação" };
  if (/correcao|restitu|devolv/.test(s)) return { passo: 0, texto: "Voltou para correção" };
  if (/pronto|em analise|processament/.test(s)) return { passo: 1, texto: "Em análise na Polícia Federal" };
  if (/iniciad/.test(s)) return { passo: 0, texto: "Enviado, aguardando análise" };
  return { passo: 0, texto: status };
}
// em andamento, dos últimos 6 meses; fora os rascunhos e os que já têm um pedido mais novo do mesmo serviço terminado
export function processosEmAndamento(lista: Processo[]): Processo[] {
  const limite = Date.now() - 183 * 86400000;
  return lista.filter(p => p.status && !terminou(p.status) && !/rascunho/i.test(p.descricao || "") && emMs(p.data_solicitacao) >= limite
    && !lista.some(o => terminou(o.status) && servicoCurto(o.servico) === servicoCurto(p.servico) && emMs(o.data_solicitacao) >= emMs(p.data_solicitacao)));
}
const PASSOS = ["Pedido", "Análise", "Resultado"];

export function ProcessosAndamento({ acompanhamento, url, chave }: { acompanhamento: string; url: string; chave: string }) {
  const [lista, setLista] = useState<Processo[]>([]);
  useEffect(() => {
    let vivo = true;
    fetch(`${url}/rest/v1/rpc/get_acompanhamento_ref`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: chave, Authorization: `Bearer ${chave}` }, body: JSON.stringify({ p_ref: acompanhamento }),
    }).then(r => (r.ok ? r.json() : null)).then(j => { if (vivo && Array.isArray(j?.processos)) setLista(processosEmAndamento(j.processos)); }).catch(() => { /* sem internet: o botão Acompanhar continua no topo */ });
    return () => { vivo = false; };
  }, [acompanhamento, url, chave]);
  if (!lista.length) return null;
  return (
    <div style={cartao} data-painel="processos">
      <p style={titulo}>{lista.length === 1 ? "Processo em andamento" : `${lista.length} processos em andamento`}</p>
      {lista.slice(0, 2).map((p, n) => {
        const e = etapa(p.status);
        return (
          <div key={p.protocolo || n} style={{ marginTop: n ? 18 : 0 }}>
            <p style={{ margin: 0, color: TEXTO, fontSize: 14, fontWeight: 600 }}>{servicoCurto(p.servico)}</p>
            <p style={{ margin: "1px 0 10px", color: APAGADO, fontSize: 12 }}>{e.texto}</p>
            <div style={{ display: "flex", gap: 6 }}>
              {PASSOS.map((nome, i) => (
                <div key={nome} aria-current={i === e.passo ? "step" : undefined} style={{ flex: 1, minWidth: 0 }}>
                  <span aria-hidden style={{ display: "block", height: 6, borderRadius: 3, background: i <= e.passo ? OURO : "rgba(255,255,255,0.12)" }} />
                  <span style={{ display: "block", marginTop: 5, fontSize: 12, color: i === e.passo ? OURO : APAGADO, fontWeight: i === e.passo ? 700 : 400 }}>{nome}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <a href={`${import.meta.env.BASE_URL}acompanhamento/${acompanhamento}?carteira=1`} style={{ display: "block", marginTop: 14, color: OURO, fontSize: 13, fontWeight: 600, textDecoration: "none" }}>
        Ver detalhes ›
      </a>
    </div>
  );
}
