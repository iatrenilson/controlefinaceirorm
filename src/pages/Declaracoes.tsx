import { Fragment, useState, useRef, useEffect, useCallback, lazy, Suspense } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { usuarioAtual } from "@/lib/usuarioAtual";
import { useToast } from "@/hooks/use-toast";
import { toast as sonnerToast } from "sonner";
import { useUserRole } from "@/hooks/useUserRole";
import { useEscComPdf } from "@/hooks/useEscComPdf";
import { lerDocumento, lerComprovanteEndereco, lerProfissao } from "@/lib/lerDocumento";
import { ConferirDocumento, faltaConferir, pendente, trocarPaisNaConferencia, type EstadoConferencia } from "@/components/ConferirDocumento";
import { carregarMarca, ehAdminDeVerdade, logoDataUrl, useMarca } from "@/lib/marca";
import { casaComBusca } from "@/lib/buscaCliente";
import { idadeEmAnos } from "@/lib/idade";
import { limparResponsavel, RESPONSAVEL_PADRAO, responsaveisDe } from "@/lib/responsavel";
import { BuscaCliente } from "@/components/BuscaCliente";
import { BotaoCarteira } from "@/components/BotaoCarteira";
import { BotaoWhatsApp } from "@/components/BotaoWhatsApp";
import { EnviarParaAssinar } from "@/components/EnviarParaAssinar";
import { configurarPasta, guardarNaPasta } from "@/lib/pastaCliente";
import { avisarPdf, type PdfParaAssinar } from "@/lib/pdfGerado";
import { BotaoPasta, podeAbrirPasta } from "@/components/BotaoPasta";
import { IconeDocCR } from "@/components/IconeDocCR";
import { ArrastarArquivo } from "@/components/ArrastarArquivo";
import { JuntarPdfs } from "@/components/JuntarPdfs";
import { BotaoAcompanhamento } from "@/components/BotaoAcompanhamento";
import { FileText, Plus, Download, Paperclip, X, UserPlus, Users, Pencil, Trash2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Check, Eye, EyeOff, LayoutGrid, List, CalendarDays, Search, Trophy, Share2, Upload, FileCheck2, FileX2, ExternalLink, BarChart2, LogIn, NotebookPen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { OndeConsultar, type Destino } from "@/components/OndeConsultar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { clienteNaEtapa, situacoesLidas, type SituacaoLida, desistiuDaTaxa, esperandoDocumento, naOrdemDeEntrada } from "@/lib/situacaoProcesso";
import { Calendar } from "@/components/ui/calendar";
import { CampoTelefone } from "@/components/CampoTelefone";
import { FinanceiroDoCliente, salvarLancamentos, type LancPendente } from "@/components/FinanceiroDoCliente";
import { cn, norm } from "@/lib/utils";
import { format, parseISO, differenceInDays } from "date-fns";
import { ptBR } from "date-fns/locale";

// ─── Documentos CR ─────────────────────────────────────────────────────────
const DOCS_CR = [
  { id: "ant_federal",       label: "Certidão negativa de antecedentes criminais da Justiça Federal",              tag: "" },
  { id: "ant_estadual",      label: "Certidão negativa de antecedentes criminais da Justiça Estadual",             tag: "" },
  { id: "ant_eleitoral",     label: "Certidão negativa de antecedentes criminais da Justiça Eleitoral",            tag: "" },
  { id: "ant_militar",       label: "Certidão negativa de antecedentes criminais da Justiça Militar",              tag: "" },
  { id: "comp_ocupacao",     label: "Comprovante de ocupação lícita ou aposentadoria",                             tag: "" },
  { id: "comp_residencia",   label: "Comprovante de residência fixa",                                              tag: "" },
  { id: "comp_2_end",        label: "Comprovante de segundo endereço para guarda do acervo",                       tag: "" },
  { id: "cap_tecnica",       label: "Comprovante de capacidade técnica para o manuseio de arma de fogo",          tag: "" },
  { id: "laudo_psico",       label: "Comprovante de aptidão psicológica para o manuseio de arma de fogo",         tag: "" },
  { id: "decl_inquerito",    label: "Declaração de não estar respondendo a inquérito policial ou a processo criminal", tag: "" },
  { id: "comp_filiacao",     label: "Comprovante de filiação a entidade de tiro desportivo",                       tag: "" },
  { id: "decl_habitualidade", label: "Comprovante de habitualidade de tiro desportivo",                            tag: "" },
] as const;
type DocCRTipo = typeof DOCS_CR[number]["id"];
// RG / CNH do cliente: fica FORA dos 12 do CR (não conta no x/12 nem muda a ordem do Portal PF). A extensão
// Passarinho anexa este arquivo no GT do Sinarm CAC ("Documento de Identificação Pessoal" › Carteira de Identidade)
const DOC_IDENT = { id: "doc_ident", label: "RG / Documento de identificação (CNH)", tag: "" } as const;
// RG primeiro (o usuário pediu no topo, separado por uma linha dos 12 do CR)
const DOCS_FICHA = [DOC_IDENT, ...DOCS_CR];
// Tipos de comprovante de ocupação lícita com o texto exato da lista do Portal PF: o tipo escolhido ao anexar vai no
// nome do arquivo ("Comprovante de ocupação lícita ou aposentadoria - Contracheque ou holerite ou CTPS.pdf") e a
// extensão Passarinho escolhe a mesma opção ao anexar no portal
const TIPOS_OCUPACAO_PF = [
  "Contracheque ou holerite ou CTPS",
  "Registros municipais ou DECORE (3 meses)",
  "OAB e certidão de regularidade do ano vigente",
  "Ficha cadastral simplificada da Junta Comercial ou comprovante de inscrição e situação cadastral do CNPJ (60 dias)",
  "CCMEI e DASN-SIMEI ou DAS-MEI (60 dias)",
  "Comprovante de rendimento do INSS (60 dias)",
  "Comprovante de rendimento ou similar de instituição pública",
  "Outros",
];
// Itens 11 e 12 na Autorização de Compra de caça: o Portal PF pede outros documentos no lugar da filiação a clube de
// tiro e da habitualidade. Escolhido "Caça" ao anexar, o arquivo leva o nome do documento de caça do portal, e a
// extensão Passarinho escolhe a opção de caça pelo nome
const NOMES_CACA: Record<string, string> = {
  comp_filiacao: "Comprovante de filiação a entidade de caça",
  decl_habitualidade: "Documento expedido pelo Ibama para abate a fauna invasora",
};
// Título do documento do cliente: o 11 e o 12 salvos como caça (ou escolhidos como caça, no cadastro novo) mostram o
// nome de caça do Portal PF no lugar do de tiro desportivo
const rotuloDocCR = (doc: { id: string; label: string }, nomeArquivo?: string, subTipo?: string) =>
  NOMES_CACA[doc.id] && (subTipo === "Caça" || nomeArquivo?.startsWith(NOMES_CACA[doc.id])) ? NOMES_CACA[doc.id] : doc.label;
// Documentos que perguntam o tipo ao anexar, com as opções de cada um (null: não pergunta)
const opcoesSubTipo = (docId: string): string[] | null =>
  docId === "comp_ocupacao" ? TIPOS_OCUPACAO_PF
    : docId === "comp_residencia" || docId === "comp_2_end" ? ["Telefone", "Luz", "Água", "Gás"]
    : docId in NOMES_CACA ? ["Tiro desportivo", "Caça"]
    : null;
// Itens 11 e 12 em lote ou arrastados: o nome do arquivo já diz se é de caça ou de tiro; só pergunta quando não diz
const tiroOuCacaPeloNome = (docId: string, nomeArquivo: string): string | undefined => {
  if (!(docId in NOMES_CACA)) return undefined;
  const n = norm(nomeArquivo);
  if (n.includes("caca") || n.includes("ibama") || n.includes("fauna")) return "Caça";
  if (n.includes("tiro") || n.includes("desportiv") || n.includes("clube")) return "Tiro desportivo";
  return undefined;
};
// Quantos dos 12 documentos o cliente tem. Documento de tipo antigo que saiu da lista ("doc_ident", Documento de
// Identificação Pessoal) continua no banco mas não aparece nem conta: fazia o cliente com 11 mostrar 12/12
const TIPOS_DOCS_CR = new Set<string>(DOCS_CR.map(d => d.id));
const qtdDocsCR = (docs: { tipo: string }[]) => new Set(docs.map(d => d.tipo).filter(t => TIPOS_DOCS_CR.has(t))).size;
interface DocCRItem { id: string; tipo: DocCRTipo; fileName: string; storagePath: string; fileUrl: string; }
type DocCRRow = { id: string; cliente_id: string; tipo: string; file_name: string | null; storage_path: string | null; file_url: string | null };
const toDocCRItem = (r: DocCRRow): DocCRItem => ({
  id: r.id, tipo: r.tipo as DocCRTipo, fileName: r.file_name ?? "", storagePath: r.storage_path ?? "", fileUrl: r.file_url ?? "",
});

// ─── Cliente ───────────────────────────────────────────────────────────────
type ClienteStatus = "doc" | "docaut" | "deferido" | "analise" | "autor" | "craf" | "doccraf" | "docrencraf" | "rencraf" | "gt" | "gtanalise" | "completo";

// Cores das etapas: cinza = documentação, amarelo = em análise, verde = deferido/concluído
const COR_ETAPA = { doc: "bg-stone-700/50 text-stone-200", analise: "bg-yellow-400/15 text-yellow-300", ok: "bg-green-500/15 text-green-300" };
const GRUPOS_STATUS: { servico: string; etapas: { status: ClienteStatus; etapa: string; cor: string }[] }[] = [
  { servico: "CR", etapas: [
    { status: "doc", etapa: "Documentação", cor: COR_ETAPA.doc },
    { status: "analise", etapa: "Em análise", cor: COR_ETAPA.analise },
    { status: "deferido", etapa: "Deferido", cor: COR_ETAPA.ok }] },
  { servico: "Autorização", etapas: [
    { status: "docaut", etapa: "Documentação", cor: COR_ETAPA.doc },
    { status: "autor", etapa: "Em análise", cor: COR_ETAPA.analise }] },
  { servico: "CRAF", etapas: [
    { status: "doccraf", etapa: "Documentação", cor: COR_ETAPA.doc },
    { status: "craf", etapa: "Em análise", cor: COR_ETAPA.analise }] },
  { servico: "Renov. CRAF", etapas: [
    { status: "docrencraf", etapa: "Documentação", cor: COR_ETAPA.doc },
    { status: "rencraf", etapa: "Em análise", cor: COR_ETAPA.analise }] },
  { servico: "Guia de tráfego", etapas: [
    { status: "gt", etapa: "Documentação", cor: COR_ETAPA.doc },
    { status: "gtanalise", etapa: "Em análise", cor: COR_ETAPA.analise }] },
  { servico: "Finalizados", etapas: [{ status: "completo", etapa: "Concluído", cor: COR_ETAPA.ok }] },
];
const COR_NEGADO = "bg-red-500/15 text-red-300";
const COR_PAGAR = "bg-sky-500/15 text-sky-300", PAGAR = "Em compensação";
type EtapaTopo = keyof typeof COR_ETAPA | "negado" | "pagar";
const ETAPAS_TOPO: { id: EtapaTopo | null; nome: string; cor: string; ponto?: string; dica: string }[] = [
  { id: null, nome: "Todos", cor: "bg-muted text-foreground", dica: "Todos os clientes" },
  { id: "doc", nome: "Documentação", cor: COR_ETAPA.doc, ponto: "bg-stone-400", dica: "Juntando os papéis, ainda sem entrada" },
  { id: "pagar", nome: PAGAR, cor: COR_PAGAR, ponto: "bg-sky-400", dica: "Aguardando a compensação do pagamento da taxa" },
  { id: "analise", nome: "Em análise", cor: COR_ETAPA.analise, ponto: "bg-yellow-400", dica: "Já está em análise na Polícia Federal" },
  { id: "ok", nome: "Concluído", cor: COR_ETAPA.ok, ponto: "bg-green-500", dica: "Deferido ou concluído" },
  { id: "negado", nome: "Pendência", cor: COR_NEGADO, ponto: "bg-red-500", dica: "Precisa de atenção: escolha a nova situação" },
];
// Ordem dos clientes na tela: por situação e, dentro dela, quem está há menos dias primeiro. Concluídos e deferidos ficam
// juntos, com quem foi concluído por último em cima e os sem data no fim (2026-12-27, o usuário pediu)
const ORDEM_SITUACAO: Record<string, number> = { doc: 0, docaut: 1, analise: 2, craf: 3, autor: 4, deferido: 5, completo: 5 };
function ordemDosClientes(a: Cliente, b: Cliente): number {
  const sa = ORDEM_SITUACAO[a.status ?? "doc"] ?? 0, sb = ORDEM_SITUACAO[b.status ?? "doc"] ?? 0;
  if (sa !== sb) return sa - sb;
  const nome = a.nome.localeCompare(b.nome, "pt-BR");
  if (sa === ORDEM_SITUACAO.completo)
    return (b.dataDeferimento || "").localeCompare(a.dataDeferimento || "") || (b.dataEntradaProcesso || "").localeCompare(a.dataEntradaProcesso || "") || nome;
  const dias = (c: Cliente) => (c.dataEntradaProcesso ? differenceInDays(new Date(), parseISO(c.dataEntradaProcesso)) : -1);
  return dias(a) - dias(b) || nome;
}

// Situação do cliente (2026-12-24, o usuário: "tem muito tipo doc alguma coisa, tinha que simplificar"): o botão mostra só o
// serviço, na cor da etapa; ao abrir, uma linha por serviço com as etapas, iguais às caixinhas do topo
// "completo": no quadradinho cabe também a etapa ("CR · Em análise"); na lista vai só o serviço
// "negado": a Polícia Federal indeferiu/arquivou este serviço; mostra só isso, em vermelho, no lugar de "Em análise"
function SeletorSituacao({ status, completo, negado, pagar, onEscolher }: { status: ClienteStatus; completo?: boolean; negado?: string; pagar?: boolean; onEscolher: (s: ClienteStatus) => void }) {
  const [aberto, setAberto] = useState(false);
  const grupo = GRUPOS_STATUS.find(g => g.etapas.some(e => e.status === status)) ?? GRUPOS_STATUS[0];
  const etapaAtual = grupo.etapas.find(e => e.status === status) ?? grupo.etapas[0];
  const atual = negado ? { ...etapaAtual, etapa: negado, cor: COR_NEGADO } : pagar ? { ...etapaAtual, etapa: PAGAR, cor: COR_PAGAR } : etapaAtual;
  const final = status === "completo";
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" title={`${final ? "" : grupo.servico + ": "}${atual.etapa} (clique para mudar)`} aria-label={`Situação: ${grupo.servico}, ${atual.etapa}`}
          className={`flex h-5 min-w-0 items-center gap-1 rounded-full border border-white/20 px-1.5 text-[10px] font-semibold ${atual.cor}`}>
          <span className="truncate">{final ? atual.etapa : completo ? `${grupo.servico} · ${atual.etapa}` : grupo.servico}</span><ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-[calc(100vw-1rem)] p-2" collisionPadding={8}>
        <div className="space-y-1">
          {GRUPOS_STATUS.map(g => (
            <div key={g.servico} className="flex items-center gap-1">
              <span className="w-[5.6rem] shrink-0 whitespace-nowrap text-xs font-semibold">{g.servico}</span>
              {g.etapas.map(e => (
                <button key={e.status} type="button" aria-pressed={e.status === status && !negado}
                  onClick={() => { setAberto(false); if (e.status !== status) onEscolher(e.status); }}
                  className={`rounded-lg px-2 py-1 text-[11px] ${e.cor} ${e.status === status && !negado ? "ring-2 ring-white/70" : "hover:brightness-125"}`}>
                  {e.etapa}
                </button>
              ))}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Ao lado da situação: outro serviço andando na Polícia Federal (amarelo)
function OutrasSituacoes({ status, lida, curto }: { status: ClienteStatus; lida?: SituacaoLida; curto?: boolean }) {
  if (!lida) return null;
  const nome = (s: string) => GRUPOS_STATUS.find(g => g.etapas.some(e => e.status === s))?.servico ?? "";
  return (
    <>
      {[...lida.andando].filter(s => s !== status).map(s => (
        <span key={s} title={`${nome(s)} também está em andamento na Polícia Federal`}
          className={`rounded-full px-1.5 text-[10px] font-semibold leading-[18px] ${lida.pagar.has(s) ? COR_PAGAR : COR_ETAPA.analise}`}>+ {nome(s)}{curto ? "" : ` · ${lida.pagar.has(s) ? PAGAR : "Em análise"}`}</span>
      ))}
    </>
  );
}

interface Cliente {
  id: string;
  codigoAcompanhamento?: string; // link curto do acompanhamento (iniciais do nome, ex.: rmc)
  nome: string;
  rg: string;
  orgaoEmissor: string;
  dataExpedicao: string;
  cpf: string;
  nomePai: string;
  nomeMae: string;
  estadoCivil: string;
  dataNascimento: string;
  localNascimento: string;
  ufNascimento: string;
  endereco: string;
  numero: string;
  complemento: string;
  bairro: string;
  cep: string;
  cidade: string;
  estado: string;
  email: string;
  telefone: string;
  profissao: string;
  tipo_ocupacao: string;
  tituloEleitor: string;
  // "masculino" | "feminino" | "" (vazio = a extensão tenta adivinhar pelo nome)
  genero: string;
  tipoSanguineo: string;
  // "sim" | "nao" | "" ; alergias = quais (só quando "sim")
  alergia: string;
  alergias: string;
  senhaGov: string;
  dataEntradaProcesso: string;
  dataDeferimento: string;
  nomeClube: string;
  loginClube: string;
  senhaClube: string;
  responsavel?: string; // outro despachante para quem o serviço é prestado; vazio = cliente do escritório
  origem?: string; // "link" = veio pela carteira (CAC em Dia); vazio = cliente do escritório
  status?: ClienteStatus;
  status2?: ClienteStatus;
  owner_id?: string;
}

type ClienteForm = Omit<Cliente, "id">;

const EMPTY_CLIENTE: ClienteForm = {
  nome: "", rg: "", orgaoEmissor: "SSP-AM", dataExpedicao: "",
  cpf: "", nomePai: "", nomeMae: "", estadoCivil: "Solteiro(a)",
  dataNascimento: "", localNascimento: "", ufNascimento: "AM", endereco: "", numero: "", complemento: "", bairro: "", cep: "", cidade: "Manaus", estado: "AM",
  email: "", telefone: "", profissao: "", tipo_ocupacao: "", tituloEleitor: "", genero: "", tipoSanguineo: "", alergia: "", alergias: "",
  senhaGov: "", dataEntradaProcesso: "", dataDeferimento: "", nomeClube: "", loginClube: "", senhaClube: "", responsavel: "", status: "doc", status2: "doc",
};

// ─── Declaração de Inquérito ───────────────────────────────────────────────
interface FormData {
  nome: string; estadoCivil: string; dataNascimento: string;
  nomePai: string; nomeMae: string; endereco: string; numero: string; complemento: string; bairro: string;
  cep: string; cidade: string; estado: string; rg: string;
  orgaoEmissor: string; dataExpedicao: string; cpf: string;
}
const EMPTY_FORM: FormData = {
  nome: "", estadoCivil: "Solteiro(a)", dataNascimento: "", nomePai: "", nomeMae: "",
  endereco: "", numero: "", complemento: "", bairro: "", cep: "", cidade: "MANAUS", estado: "AM",
  rg: "", orgaoEmissor: "SSP-AM", dataExpedicao: "", cpf: "",
};

// ─── Declaração de Acervo ──────────────────────────────────────────────────
interface FormDataAcervo {
  nome: string; rg: string; orgaoEmissor: string; cpf: string;
  nomePai: string; nomeMae: string; cidade: string; estado: string;
}
const EMPTY_FORM_ACERVO: FormDataAcervo = {
  nome: "", rg: "", orgaoEmissor: "SSP-AM", cpf: "",
  nomePai: "", nomeMae: "", cidade: "Manaus", estado: "AM",
};

// ─── DSA — Declaração de Segurança do Acervo ──────────────────────────────
interface FormDataDSA {
  nome: string; naturalidade: string; dataNascimento: string;
  profissao: string; endereco: string; numero: string; complemento: string;
  bairro: string; cep: string; cidade: string; estado: string; cpf: string;
}
const EMPTY_FORM_DSA: FormDataDSA = {
  nome: "", naturalidade: "MANAUS/AM", dataNascimento: "", profissao: "",
  endereco: "", numero: "", complemento: "s/c", bairro: "", cep: "",
  cidade: "Manaus", estado: "AM", cpf: "",
};

// ─── Declaração de Residência ──────────────────────────────────────────────
interface FormDataResidencia {
  nomeDeclarante: string; rgDeclarante: string; orgaoDeclarante: string; cpfDeclarante: string;
  nomeDeclarado: string; rgDeclarado: string; orgaoDeclarado: string; cpfDeclarado: string;
  nomePai: string; nomeMae: string; endereco: string; numero: string; complemento: string; bairro: string; cep: string; cidade: string; estado: string;
}
const EMPTY_FORM_RES: FormDataResidencia = {
  nomeDeclarante: "", rgDeclarante: "", orgaoDeclarante: "SSP-AM", cpfDeclarante: "",
  nomeDeclarado: "", rgDeclarado: "", orgaoDeclarado: "SSP-AM", cpfDeclarado: "",
  nomePai: "", nomeMae: "", endereco: "", numero: "", complemento: "", bairro: "", cep: "", cidade: "Manaus", estado: "AM",
};

// ─── Helpers ───────────────────────────────────────────────────────────────
function formatDate(value: string) {
  if (!value) return "";
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
}

// logo da conta logada (Configurações → Minha marca); sem marca própria, a do dono do sistema (2026-12-04)
async function loadLogoPassarinho(): Promise<string | null> {
  return logoDataUrl((await carregarMarca()).logo);
}

let _watermarkCache: string | null = null;
async function loadWatermarkImg(): Promise<string | null> {
  if (_watermarkCache) return _watermarkCache;
  try {
    const base = (import.meta as any).env?.BASE_URL ?? "/";
    const resp = await fetch(base + "watermark-logo.png");
    const blob = await resp.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => { _watermarkCache = reader.result as string; resolve(_watermarkCache); };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch { return null; }
}
function addWatermark(doc: any, imgData: string) {
  const W = 210, H = 297, size = 140;
  doc.setGState(doc.GState({ opacity: 0.07 }));
  doc.addImage(imgData, "PNG", (W - size) / 2, (H - size) / 2, size, size);
  doc.setGState(doc.GState({ opacity: 1 }));
}

function getSiteDate(): Date {
  try {
    const raw = localStorage.getItem("clock_override");
    if (raw) {
      const { date, time } = JSON.parse(raw);
      return new Date(`${date}T${time}:00`);
    }
  } catch {}
  return new Date();
}
function dataExtenso(): string {
  const raw = format(getSiteDate(), "d 'de' MMMM 'de' yyyy", { locale: ptBR });
  return raw.replace(/\bde ([a-z])/, (_, l) => `de ${l.toUpperCase()}`);
}
function maskCpf(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 11);
  if (d.length > 9) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{1,2})/, "$1.$2.$3-$4");
  if (d.length > 6) return d.replace(/(\d{3})(\d{3})(\d{1,3})/, "$1.$2.$3");
  if (d.length > 3) return d.replace(/(\d{3})(\d{1,3})/, "$1.$2");
  return d;
}
function maskRg(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length <= 1) return d;
  return d.slice(0, d.length - 1) + "-" + d.slice(-1);
}
function maskCep(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  if (d.length > 5) return d.replace(/(\d{2})(\d{3})(\d{1,3})/, "$1.$2-$3");
  if (d.length > 2) return d.replace(/(\d{2})(\d{1,3})/, "$1.$2");
  return d;
}
function maskTelefone(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 11);
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3");
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3");
  if (d.length > 6)   return d.replace(/(\d{2})(\d{4,5})(\d*)/, "($1) $2-$3");
  if (d.length > 2)   return d.replace(/(\d{2})(\d+)/, "($1) $2");
  if (d.length > 0)   return `(${d}`;
  return d;
}
function titleCase(s: string) { return s.replace(/(^|\s)(\S)/g, (_, sp, c) => sp + c.toUpperCase()); }
async function buscarCep(cepMasked: string): Promise<{ logradouro: string; bairro: string; localidade: string; uf: string } | null> {
  const d = cepMasked.replace(/\D/g, "");
  if (d.length !== 8) return null;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`);
    const j = await r.json();
    return j.erro ? null : j;
  } catch { return null; }
}

// ─── Foto vira PDF ───────────────────────────────────────────────────────────
// Comprovante enviado como foto é anexado já em PDF: uma página A4 com a imagem inteira centralizada
// (lado maior até 2000 px, JPEG 85%: legível e leve). createImageBitmap já aplica a rotação da foto do celular.
async function fotoParaPDF(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  try {
    const escala = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    const { jsPDF } = (window as any).jspdf;
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: c.width > c.height ? "landscape" : "portrait", compress: true });
    const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight(), margem = 8;
    const k = Math.min((pw - 2 * margem) / c.width, (ph - 2 * margem) / c.height);
    const w = c.width * k, h = c.height * k;
    doc.addImage(c.toDataURL("image/jpeg", 0.85), "JPEG", (pw - w) / 2, (ph - h) / 2, w, h);
    return new File([doc.output("blob")], file.name.replace(/\.[^.]+$/, "") + ".pdf", { type: "application/pdf" });
  } finally {
    bmp.close();
  }
}

// ─── Redimensiona imagem ─────────────────────────────────────────────────────
async function fitImageToPage(
  dataUrl: string,
  maxW = 700, maxH = 950, quality = 0.70
): Promise<string> {
  if (!dataUrl.startsWith("data:image")) return dataUrl;

  const drawBitmap = (src: HTMLImageElement | ImageBitmap, w: number, h: number): string => {
    const scale = Math.min(maxW / w, maxH / h, 1);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src as CanvasImageSource, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", quality);
  };

  // 1ª tentativa: createImageBitmap (suporta TIFF, HEIC, WebP, etc. e é mais robusto)
  try {
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const bmp = await createImageBitmap(blob);
    const result = drawBitmap(bmp, bmp.width, bmp.height);
    bmp.close();
    return result;
  } catch { /* falhou — tenta via <img> */ }

  // 2ª tentativa: HTMLImageElement
  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(drawBitmap(img, img.naturalWidth, img.naturalHeight));
    // Se ambas falharam: retorna placeholder branco (NUNCA a original que pode ser gigante)
    img.onerror = () => {
      const c = document.createElement("canvas");
      c.width = maxW; c.height = maxH;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, maxW, maxH);
      resolve(c.toDataURL("image/jpeg", 0.5));
    };
    img.src = dataUrl;
  });
}

// ─── Mescla frente e verso do RG em uma única imagem (mesma folha) ────────
async function mergeImagesVertical(url1: string, url2: string): Promise<string> {
  const loadImg = (src: string) => new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src;
  });
  const [img1, img2] = await Promise.all([loadImg(url1), loadImg(url2)]);

  const PAGE_W = 760;
  const SLOT_H = 480;
  const GAP = 18;

  const scaleImg = (img: HTMLImageElement) =>
    Math.min(PAGE_W / img.naturalWidth, SLOT_H / img.naturalHeight, 1);

  const s1 = scaleImg(img1), s2 = scaleImg(img2);
  const w1 = Math.round(img1.naturalWidth * s1), h1 = Math.round(img1.naturalHeight * s1);
  const w2 = Math.round(img2.naturalWidth * s2), h2 = Math.round(img2.naturalHeight * s2);

  const c = document.createElement("canvas");
  c.width = PAGE_W;
  c.height = h1 + GAP + h2;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.drawImage(img1, Math.round((PAGE_W - w1) / 2), 0, w1, h1);
  ctx.drawImage(img2, Math.round((PAGE_W - w2) / 2), h1 + GAP, w2, h2);

  return c.toDataURL("image/jpeg", 0.82);
}


// ─── PDF generators ───────────────────────────────────────────────────────
function capitalize(s: string) { return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); }

// Escreve parágrafo justificado com trechos bold/italic/normal intercalados
function writeInlinePara(
  doc: any,
  segments: Array<{ text: string; bold?: boolean; italic?: boolean }>,
  x: number, startY: number, maxW: number, lineH: number
): number {
  type Word = { text: string; style: string; w: number; noSpaceBefore: boolean };
  const allWords: Word[] = [];

  // larguras reais da Helvetica (larguraHelv), não o getTextWidth do jsPDF, que mede as maiúsculas a menos e grudava
  // palavras em negrito (2026-12-21: "TAYANBARROS" na declaração de residência)
  const pt = doc.getFontSize();
  for (const seg of segments) {
    const style = seg.bold ? "bold" : seg.italic ? "italic" : "normal";
    doc.setFont("helvetica", style);
    const tokens = seg.text.split(/\s+/).filter(t => t.length > 0);
    for (const token of tokens) {
      allWords.push({
        text: token, style,
        w: larguraHelv(token, style === "bold", pt),
        noSpaceBefore: /^[,.:;!?)»\]\-–—]/.test(token),
      });
    }
  }

  doc.setFont("helvetica", "normal");
  const spW = larguraHelv(" ", false, pt);

  // Greedy line wrapping
  type Line = { words: Word[]; totalW: number };
  const lines: Line[] = [];
  let cur: Line = { words: [], totalW: 0 };
  for (const word of allWords) {
    const addSp = cur.words.length > 0 && !word.noSpaceBefore;
    const needed = cur.totalW + (addSp ? spW : 0) + word.w;
    if (cur.words.length > 0 && needed > maxW) {
      lines.push(cur);
      cur = { words: [word], totalW: word.w };
    } else {
      cur.totalW = needed;
      cur.words.push(word);
    }
  }
  if (cur.words.length > 0) lines.push(cur);

  // Render cada linha justificada (última linha: alinhada à esquerda)
  let cy = startY;
  for (let li = 0; li < lines.length; li++) {
    const { words, totalW } = lines[li];
    const isLast = li === lines.length - 1;
    let gapCount = 0;
    for (let wi = 1; wi < words.length; wi++) { if (!words[wi].noSpaceBefore) gapCount++; }
    const extra = isLast || gapCount === 0 ? 0 : maxW - totalW;
    const gapW = spW + (gapCount > 0 ? extra / gapCount : 0);
    let cx = x;
    for (let wi = 0; wi < words.length; wi++) {
      const w = words[wi];
      doc.setFont("helvetica", w.style);
      doc.text(w.text, cx, cy);
      if (wi < words.length - 1) cx += w.w + (words[wi + 1].noSpaceBefore ? 0 : gapW);
    }
    cy += lineH;
  }
  return cy;
}

// assinar: quem assina; depois de salvar, o PDF vai sozinho para o WhatsApp do cliente com o pedido de assinatura (Gov.br)
async function salvarPDF(doc: any, filename: string, assinar?: Omit<PdfParaAssinar, "blob" | "arquivo">): Promise<boolean> {
  const blob = doc.output("blob");
  const mandarAssinar = () => { if (assinar) avisarPdf({ ...assinar, blob, arquivo: filename }); };
  // direto na pasta do cliente, em "Assinar" (2026-12-26). Na de residência a pasta é a do cliente, não a do dono do imóvel
  const cliente = assinar?.contato?.nome.trim() || assinar?.de.nome || "";
  if (guardarNaPasta(blob, filename, cliente, true)) {
    sonnerToast.success("PDF gerado!", { description: `Guardando na pasta de ${cliente.toUpperCase()}, em Assinar.`, duration: 5000 });
    mandarAssinar();
    return true;
  }
  if (typeof (window as any).showSaveFilePicker === "function") {
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      sonnerToast.success("PDF salvo com sucesso!", {
        description: "Verifique a pasta que você selecionou.",
        duration: 4000,
      });
      mandarAssinar();
      return true;
    } catch (e: any) {
      if (e?.name === "AbortError") return false; // usuário cancelou
    }
  }
  doc.save(filename);
  sonnerToast.success("PDF baixado!", {
    description: "Verifique a pasta de Downloads.",
    duration: 4000,
  });
  mandarAssinar();
  return true;
}

// Duas cores principais da logo (2026-12-04, marca de outra conta): a mais escura vai nas linhas grossas e na faixa do
// rodapé, a outra nas linhas finas de destaque. Fundo transparente, branco, cinza e quase preto não contam (são fundo,
// texto ou contorno). Logo de uma cor só: a segunda é a mesma, mais clara. Sem cor nenhuma (preto e branco): null
type RGB = [number, number, number];
function coresDaLogo(img: HTMLImageElement): { escura: RGB; destaque: RGB } | null {
  try {
    const c = document.createElement("canvas"), lado = 80;
    const esc = Math.min(1, lado / Math.max(img.naturalWidth || lado, img.naturalHeight || lado));
    c.width = Math.max(1, Math.round((img.naturalWidth || lado) * esc)); c.height = Math.max(1, Math.round((img.naturalHeight || lado) * esc));
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const p = ctx.getImageData(0, 0, c.width, c.height).data;
    const grupos = new Map<string, { n: number; r: number; g: number; b: number }>();
    for (let i = 0; i < p.length; i += 4) {
      const [r, g, b, a] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
      if (a < 200) continue;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max - min < 40 || max < 35) continue; // cinza, branco ou quase preto
      const k = `${r >> 5},${g >> 5},${b >> 5}`;
      const v = grupos.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
      v.n++; v.r += r; v.g += g; v.b += b; grupos.set(k, v);
    }
    const lista = [...grupos.values()].filter(v => v.n >= 3).sort((a, b) => b.n - a.n)
      .map(v => [Math.round(v.r / v.n), Math.round(v.g / v.n), Math.round(v.b / v.n)] as RGB);
    if (!lista.length) return null;
    const dist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const lum = (a: RGB) => 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2];
    const primeira = lista[0];
    const segunda = lista.find(c2 => dist(c2, primeira) > 90)
      ?? (primeira.map(v => Math.round(v + (255 - v) * 0.45)) as RGB);
    const [escura, destaque] = lum(primeira) <= lum(segunda) ? [primeira, segunda] : [segunda, primeira];
    return { escura, destaque };
  } catch { return null; }
}

// ─── Layout padrão Passarinho (logo + linhas douradas + marca d'água + rodapé) ──
async function aplicarLayoutPassarinho(doc: any, semLogo = false) {
  const W = 210, H = 297, ML = 15, MR = 15, CW = W - ML - MR;
  // cores da Passarinho; com marca própria vêm da logo da conta (abaixo)
  let cGold: [number,number,number]      = [198, 155, 55];
  let cDarkGreen: [number,number,number] = [27,  82,  22];

  // Modo folha limpa: sem nenhum elemento gráfico, só margens
  if (semLogo) {
    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(...cDarkGreen);
    doc.setLineWidth(0.4);
    return { startY: ML + 5, W, H, ML, MR, CW, footerY: H - 10 };
  }

  const logo = await loadLogoPassarinho();
  const marca = await carregarMarca();

  // Pré-processa a logo em tamanhos otimizados (evita embedar PNG 1535×1024 bruto)
  let logoHeaderData: string | null = null;   // PNG 270×180 — preserva transparência
  let logoWatermarkData: string | null = null; // JPEG 500×333 a 15% qualidade — ~5KB
  // proporção da logo (a de cada conta é diferente; a padrão é 1535×1024)
  let ratio = 1024 / 1535;
  if (logo) {
    const img = new Image();
    img.src = logo;
    await new Promise<void>(r => { img.onload = () => r(); img.onerror = () => r(); });
    const nw = img.naturalWidth || 1535, nh = img.naturalHeight || 1024;
    ratio = nh / nw;
    // marca de outra conta: as linhas e a faixa do rodapé com as cores da logo dela (2026-12-04, o usuário pediu)
    if (marca.propria) {
      const cores = coresDaLogo(img);
      if (cores) { cDarkGreen = cores.escura; cGold = cores.destaque; }
    }

    // Cabeçalho: 900px JPEG 92% com fundo branco
    const cvH = document.createElement("canvas");
    cvH.width = 900; cvH.height = Math.round(900 * ratio);
    const ctxH = cvH.getContext("2d")!;
    ctxH.imageSmoothingEnabled = true; ctxH.imageSmoothingQuality = "high";
    ctxH.fillStyle = "#ffffff";
    ctxH.fillRect(0, 0, cvH.width, cvH.height);
    ctxH.drawImage(img, 0, 0, cvH.width, cvH.height);
    logoHeaderData = cvH.toDataURL("image/jpeg", 0.92);

    // Marca d'água: 900px largura, fundo branco, 7% opacidade, JPEG 65%
    const cvW = document.createElement("canvas");
    cvW.width = 900; cvW.height = Math.round(900 * ratio);
    const ctxW = cvW.getContext("2d")!;
    ctxW.imageSmoothingEnabled = true; ctxW.imageSmoothingQuality = "high";
    ctxW.fillStyle = "#ffffff";
    ctxW.fillRect(0, 0, cvW.width, cvW.height);
    ctxW.globalAlpha = 0.055;
    ctxW.drawImage(img, 0, 0, cvW.width, cvW.height);
    logoWatermarkData = cvW.toDataURL("image/jpeg", 0.65);
  }

  // Marca d'água (200mm de largura na página, centrada) — omitida em modo semLogo
  if (logoWatermarkData) {
    const wmW = ratio > 1 ? 200 / ratio : 200, wmH = wmW * ratio;
    doc.addImage(logoWatermarkData, "JPEG", W / 2 - wmW / 2, H / 2 - wmH / 2, wmW, wmH);
  }

  // Cabeçalho: logo centralizada + linhas laterais
  // logo alta (quadrada ou em pé) fica com no máximo 30 mm de altura no cabeçalho
  const logoW = Math.min(45, 30 / ratio), logoH = logoW * ratio;
  const logoX = W / 2 - logoW / 2, logoY = 4;
  const lineGap = 5;
  const leftEnd = logoX - lineGap, rightStart = logoX + logoW + lineGap;

  const lineY1 = logoY + logoH * 0.38;
  doc.setDrawColor(...cDarkGreen); doc.setLineWidth(1.6);
  doc.line(ML, lineY1, leftEnd, lineY1);
  doc.line(rightStart, lineY1, W - MR, lineY1);

  const lineY2 = lineY1 + 3;
  doc.setDrawColor(...cGold); doc.setLineWidth(0.7);
  doc.line(ML, lineY2, leftEnd, lineY2);
  doc.line(rightStart, lineY2, W - MR, lineY2);

  if (logoHeaderData) doc.addImage(logoHeaderData, "JPEG", logoX, logoY, logoW, logoH);

  const lineYBottom = logoY + logoH + 4;
  doc.setDrawColor(...cDarkGreen); doc.setLineWidth(0.6);
  doc.line(ML, lineYBottom, W - MR, lineYBottom);

  // Rodapé verde + linha dourada
  const barH = 16, barY = H - barH - 2;
  doc.setFillColor(...cDarkGreen);
  doc.rect(0, barY, W, barH + 2, "F");
  doc.setDrawColor(...cGold); doc.setLineWidth(1.5);
  doc.line(0, barY, W, barY);
  // texto do rodapé branco no fundo escuro, preto se a cor da logo for clara
  const [fr, fg, fb] = cDarkGreen;
  if (0.299 * fr + 0.587 * fg + 0.114 * fb > 160) doc.setTextColor(0, 0, 0); else doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
  // nome da conta (Minha marca); a linha de baixo é a descrição da Passarinho e só sai na marca padrão
  doc.text(marca.nome.toUpperCase(), W / 2, barY + (marca.propria ? 9.5 : 7), { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
  if (!marca.propria) doc.text("Assessoria Bélica Especializada | CR, CRAF, Guias de Tráfego, Compras, Transferências e Regularizações — Manaus/AM", W / 2, barY + 13, { align: "center" });

  doc.setTextColor(0, 0, 0);
  // Reset estado de linha para o conteúdo (verde escuro fino = igual DSA original)
  doc.setDrawColor(...cDarkGreen);
  doc.setLineWidth(0.4);
  return { startY: lineYBottom + 8, W, H, ML, MR, CW, footerY: barY };
}

async function gerarPDF(data: FormData, semLogo = false) {
  const primeiroNome = capitalize(data.nome.trim().split(/\s+/)[0] || "Declaração");
  const dia = format(getSiteDate(), "dd");
  const mes = format(getSiteDate(), "MMMM", { locale: ptBR }).toLowerCase();
  const ano = format(getSiteDate(), "yyyy");
  const numStr = data.numero ? `, ${data.numero}` : "";
  const cepStr = data.cep ? `, Cep - ${data.cep}` : "";
  const bairroStr = data.bairro ? ` - ${data.bairro}` : "";
  const enderecoCompleto = `${data.endereco}${numStr}${cepStr}${bairroStr}, ${data.cidade}, ${data.estado}`;

  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  const { jsPDF } = (window as any).jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  const { startY, W, ML, MR, CW } = await aplicarLayoutPassarinho(doc, semLogo);
  let y = startY;

  // ── Título ──────────────────────────────────────────────────────────────────
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("DECLARAÇÃO DE INEXISTÊNCIA DE INQUÉRITOS POLICIAIS OU", W / 2, y, { align: "center" });
  y += 6;
  doc.text("PROCESSOS CRIMINAIS", W / 2, y, { align: "center" });
  y += 14;

  // ── Parágrafo 1 — nome do cliente em negrito ─────────────────────────────────
  doc.setFontSize(12);
  const segsInq: Array<{ text: string; bold?: boolean }> = [
    { text: "Eu, " },
    { text: data.nome.toUpperCase(), bold: true },
    { text: `, portador (a) do RG nº ${data.rg} e do CPF n°${data.cpf}, residente ${enderecoCompleto}.` },
  ];
  y = writeInlinePara(doc, segsInq, ML, y, CW, 6);
  y += 6;

  // ── Parágrafo 2 ──────────────────────────────────────────────────────────────
  const p2 = ` Declaro sob as penas da lei, que não respondo processo criminal e/ou inquérito policial, e estou ciente de que, em caso de falsidade ideológica, ficarei sujeito às sanções prescritas no Código Penal e às demais cominações legais aplicáveis.`;
  const p2Lines = doc.splitTextToSize(p2, CW);
  doc.text(p2Lines, ML, y, { align: "justify", maxWidth: CW });
  y += p2Lines.length * 6 + 10;

  // ── Art. 299 ─────────────────────────────────────────────────────────────────
  doc.text('"Art. 299', ML, y);
  y += 6;
  doc.text("_", ML, y);
  y += 6;
  const artBody = ` Omitir, em documento público ou particular, declaração que nele deveria constar, ou nele inserir ou fazer inserir declaração falsa ou diversa da que devia ser escrita, com o fim de prejudicar direito, criar obrigação ou alterar a verdade sobre o fato juridicamente relevante.\nPena: reclusão de 1 (um) a 5 (cinco) anos e multa, se o documento é público e reclusão de 1 (um) a 3 (três) anos, se o documento é particular."`;
  const artLines = doc.splitTextToSize(artBody, CW);
  doc.text(artLines, ML, y, { align: "justify", maxWidth: CW });
  y += artLines.length * 6 + 20;

  // ── Data ─────────────────────────────────────────────────────────────────────
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`${data.cidade.toUpperCase()}, ${data.estado.toUpperCase()}-${dia} de ${mes} de ${ano}`, W - MR, y, { align: "right" });
  y += 30;

  // ── Assinatura digital ────────────────────────────────────────────────────────
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const sigLabel = "Assinatura digital (.gov.br ou ICP-Brasil) requerente: ";
  doc.text(sigLabel, ML, y);
  const sigLabelW = doc.getTextWidth(sigLabel);
  doc.line(ML + sigLabelW, y - 0.5, W - MR, y - 0.5);

  return await salvarPDF(doc, `10 Declaração de não estar respondendo a inquérito policial ou a processo criminal - ${primeiroNome}.pdf`,
    { titulo: "Declaração de não estar respondendo a inquérito policial ou a processo criminal", papel: "requerente", de: data });
}

async function gerarPDFAcervo(data: FormDataAcervo, semLogo = false) {
  const primeiroNome = capitalize(data.nome.trim().split(/\s+/)[0] || "Declaração");
  const dia = format(getSiteDate(), "dd");
  const mes = format(getSiteDate(), "MMMM", { locale: ptBR }).toLowerCase();
  const ano = format(getSiteDate(), "yyyy");
  const paiAcervo = data.nomePai?.trim() ? data.nomePai.toUpperCase() : "";
  const maeAcervo = data.nomeMae?.trim() ? data.nomeMae.toUpperCase() : "";
  const filhoDeAcervo = paiAcervo && maeAcervo ? `${paiAcervo} e ${maeAcervo}` : paiAcervo || maeAcervo;

  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  const { jsPDF } = (window as any).jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  const { startY, W, ML, MR, CW } = await aplicarLayoutPassarinho(doc, semLogo);
  let y = startY;

  // Título: bold, underline, uppercase, centered, 12pt
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  const titleAc = "COMPROVANTE DE SEGUNDO ENDEREÇO DE GUARDA DO ACERVO";
  const titleAcLines = doc.splitTextToSize(titleAc, CW);
  titleAcLines.forEach((line: string, i: number) => {
    doc.text(line, W / 2, y + i * 6, { align: "center" });
  });
  y += titleAcLines.length * 6 + 14;

  // Corpo com nomes em negrito
  doc.setFontSize(12);
  const segsAc: Array<{ text: string; bold?: boolean }> = [
    { text: "Eu, " },
    { text: data.nome.toUpperCase(), bold: true },
    { text: `, portador da cédula de identidade RG nº ${data.rg} / ${data.orgaoEmissor.toUpperCase()}, CPF nº ${data.cpf}` },
  ];
  if (paiAcervo && maeAcervo) {
    segsAc.push({ text: ", filho de " });
    segsAc.push({ text: paiAcervo, bold: true });
    segsAc.push({ text: " e " });
    segsAc.push({ text: maeAcervo, bold: true });
  } else if (filhoDeAcervo) {
    segsAc.push({ text: ", filho de " });
    segsAc.push({ text: filhoDeAcervo, bold: true });
  }
  segsAc.push({ text: ", DECLARO que não possuo segundo endereço de guarda de acervo." });
  y = writeInlinePara(doc, segsAc, ML, y, CW, 6.5);
  y += 10;

  doc.setFont("helvetica", "normal");
  doc.text("Por ser verdade, firmo o presente.", W / 2, y, { align: "center" });
  y += 30;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`${data.cidade.toUpperCase()}, ${data.estado.toUpperCase()}-${dia} de ${mes} de ${ano}`, W - MR, y, { align: "right" });
  y += 30;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const sigLabelAc = "Assinatura digital (.gov.br ou ICP-Brasil) requerente: ";
  doc.text(sigLabelAc, ML, y);
  const sigLabelAcW = doc.getTextWidth(sigLabelAc);
  doc.line(ML + sigLabelAcW, y - 0.5, W - MR, y - 0.5);

  return await salvarPDF(doc, `8 Comprovante de Segundo Endereço de Guarda do Acervo - ${primeiroNome}.pdf`,
    { titulo: "Comprovante de Segundo Endereço de Guarda do Acervo", papel: "requerente", de: data });
}

// ─── DSA — Declaração de Segurança do Acervo ──────────────────────────────
async function gerarPDFDSA(data: FormDataDSA, tipo: "registro" | "aquisicao" = "registro", semLogo = false) {
  const primeiroNome = capitalize(data.nome.trim().split(/\s+/)[0] || "DSA");

  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  const { jsPDF } = (window as any).jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  const { startY, W, ML, MR, CW } = await aplicarLayoutPassarinho(doc, semLogo);
  let y = startY;

  // ── TÍTULO ──────────────────────────────────────────────────────────────────
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("ANEXO A", W / 2, y, { align: "center" });
  y += 7;
  doc.setFontSize(12);
  doc.text("DECLARAÇÃO DE SEGURANÇA DO ACERVO (DSA)", W / 2, y, { align: "center" });
  y += 10;

  // ── CORPO ────────────────────────────────────────────────────────────────────
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);

  const comp = data.complemento.trim() ? ` ${data.complemento.toUpperCase()},` : "";
  const enderecoStr = `${data.endereco.toUpperCase()}, ${data.numero.toUpperCase()} -${comp} ${data.bairro.toUpperCase()}, ${data.cidade.toUpperCase()}/${data.estado.toUpperCase()} - CEP: ${data.cep}`;

  const finalidade = tipo === "aquisicao"
    ? "Autorização para Aquisição de Arma de Fogo"
    : "Concessão de registro";

  const segs: Array<{ text: string; bold?: boolean }> = [
    { text: "EU, " },
    { text: data.nome.toUpperCase(), bold: true },
    { text: `, brasileiro(a), natural de ${data.naturalidade.toUpperCase()}, nascido em ${formatDate(data.dataNascimento)}${data.profissao.trim() ? `, profissão ${data.profissao.toUpperCase()}` : ``}, residindo em ${enderecoStr}, e CPF nº ${data.cpf}. DECLARO, para fim de ${finalidade}, que o local de guarda do meu acervo de Atirador possui cofre ou lugar seguro, com tranca, para armazenamento das armas de fogo desmuniciadas de que sou proprietário, e de que adotarei as medidas necessárias para impedir que menor de dezoito anos de idade ou pessoa civilmente incapaz se apodere de arma de fogo sob minha posse ou de minha propriedade, observado o disposto no art. 13 da Lei nº 10.826, de 2003.` },
  ];

  y = writeInlinePara(doc, segs, ML, y, CW, 5.5);
  y += 10;

  const dia = format(getSiteDate(), "dd");
  const mes = format(getSiteDate(), "MMMM", { locale: ptBR }).toLowerCase();
  const ano = format(getSiteDate(), "yyyy");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`${data.cidade.toUpperCase()}, ${data.estado.toUpperCase()}-${dia} de ${mes} de ${ano}`, W - MR, y, { align: "right" });
  y += 30;

  // ── ASSINATURA DIGITAL ──────────────────────────────────────────────────────
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const sigLabel = "Assinatura digital (.gov.br ou ICP-Brasil) requerente: ";
  doc.text(sigLabel, ML, y);
  const sigLabelW = doc.getTextWidth(sigLabel);
  doc.line(ML + sigLabelW, y - 0.5, W - MR, y - 0.5);

  const sufixo = tipo === "aquisicao"
    ? "10 Declaração de Segurança do Acervo - Aquisição"
    : "10 Declaração de Segurança do Acervo - Concessão";
  return await salvarPDF(doc, `${sufixo} - ${primeiroNome}.pdf`,
    { titulo: "Declaração de Segurança do Acervo", papel: "requerente", de: data });
}

// ─── Carrega script CDN dinamicamente ────────────────────────────────────
async function loadScript(src: string): Promise<void> {
  if (document.querySelector(`script[src="${src}"]`)) return;
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.onload = () => resolve(); s.onerror = reject;
    document.head.appendChild(s);
  });
}

// ─── Renderiza 1ª página de PDF para JPEG usando PDF.js ──────────────────
// maxW/maxH funcionam igual ao fitImageToPage: a página é escalonada para caber
// dentro do limite de pixels, mantendo proporção. Assim PDF e imagem produzem
// arquivos de tamanho equivalente.
async function renderPdfPageToJpeg(pdfDataUrl: string, maxW = 680, maxH = 960, quality = 0.76): Promise<string> {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js");
  const lib = (window as any).pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf = await lib.getDocument(pdfDataUrl).promise;
  const page = await pdf.getPage(1);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = Math.min(maxW / vp1.width, maxH / vp1.height, 2.5);
  const vp = page.getViewport({ scale });
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c.toDataURL("image/jpeg", quality);
}

// Renderiza TODAS as páginas de um PDF para JPEG (compressão iLovePDF-style)
async function renderPdfToJpegs(pdfDataUrl: string, maxW = 750, maxH = 1060, quality = 0.82): Promise<string[]> {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js");
  const lib = (window as any).pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf = await lib.getDocument(pdfDataUrl).promise;
  const results: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(maxW / vp1.width, maxH / vp1.height, 2.5);
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    results.push(c.toDataURL("image/jpeg", quality));
  }
  return results;
}

async function gerarPDFResidencia(data: FormDataResidencia, rgDataUrl: string | null, rgDataUrl2: string | null, compDataUrl: string | null, semLogo = false) {
  const primeiroNome = capitalize(data.nomeDeclarado.trim().split(/\s+/)[0] || "Declaração");
  const dataEscrita = dataExtenso();
  const normAddrR = (s: string) =>
    s.replace(/(\d)\s*[-]+\s*([A-Za-zÀ-ÿ])/g, "$1 - $2").replace(/\s{2,}/g, " ").trim();
  const numResStr = data.numero ? `, Nº ${data.numero}` : "";
  const compResNorm = normAddrR((data.complemento ?? "").replace(/[-\s]+$/, "").trim());
  const compResStr = compResNorm ? `, ${compResNorm.toUpperCase()}` : "";
  const bairroResStr = data.bairro ? ` - ${normAddrR(data.bairro).toUpperCase()},` : ",";
  const endFormatado = `${data.endereco.toUpperCase()}${numResStr}${compResStr}${bairroResStr} Cep: ${data.cep} – ${data.cidade.toUpperCase()}-${data.estado.toUpperCase()}`
    .replace(/(\d)-(\s*[A-Za-zÀ-ÿ])/g, (_, d, after) => `${d} - ${after.trimStart()}`);

  // ── Pré-converte anexos para JPEG com configurações otimizadas ───────────
  const attachmentList: Array<{ dataUrl: string; label: string }> = [];

  // Pág 2 – Comprovante de Residência
  if (compDataUrl?.startsWith("data:image")) {
    attachmentList.push({ dataUrl: await fitImageToPage(compDataUrl, 800, 1130, 0.83), label: "Anexo: Comprovante de Residência" });
  } else if (compDataUrl?.startsWith("data:application/pdf")) {
    attachmentList.push({ dataUrl: await renderPdfPageToJpeg(compDataUrl, 840, 1190, 0.86), label: "Anexo: Comprovante de Residência" });
  }

  // Pág 3 – RG/CNH
  if (rgDataUrl && rgDataUrl2) {
    attachmentList.push({ dataUrl: await mergeImagesVertical(rgDataUrl, rgDataUrl2), label: "Anexo: Documento de Identidade (RG)" });
  } else if (rgDataUrl?.startsWith("data:image")) {
    attachmentList.push({ dataUrl: await fitImageToPage(rgDataUrl, 820, 1090, 0.82), label: "Anexo: Documento de Identidade (RG)" });
  } else if (rgDataUrl?.startsWith("data:application/pdf")) {
    attachmentList.push({ dataUrl: await renderPdfPageToJpeg(rgDataUrl, 1400, 1900, 0.91), label: "Anexo: Documento de Identidade (RG)" });
  }

  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  const { jsPDF } = (window as any).jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  const { startY, W, ML, MR, CW } = await aplicarLayoutPassarinho(doc, semLogo);
  let y = startY;

  // Título: bold, underline, 14pt, centered
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  const titleRes = "DECLARAÇÃO DE RESIDÊNCIA";
  doc.text(titleRes, W / 2, y, { align: "center" });
  y += 7 + 14;

  // Corpo principal — trechos em negrito conforme original
  doc.setFontSize(12);
  const segsRes: Array<{ text: string; bold?: boolean }> = [
    { text: data.nomeDeclarante.toUpperCase(), bold: true },
    { text: ", RG nº " },
    { text: `${data.rgDeclarante}/${data.orgaoDeclarante.toUpperCase()}`, bold: true },
    { text: ", CPF nº " },
    { text: data.cpfDeclarante, bold: true },
    { text: ", " },
    { text: "DECLARO", bold: true },
    { text: " para fins de comprovação de residência, sob as penas da lei (art. 2°da lei 7.115/83) que o Sr.(a) " },
    { text: data.nomeDeclarado.toUpperCase(), bold: true },
    { text: ", portador da cédula de identidade (RG) nº " },
    { text: `${data.rgDeclarado} - ${data.orgaoDeclarado.toUpperCase()}`, bold: true },
    { text: ", CPF nº " },
    { text: data.cpfDeclarado, bold: true },
    { text: ", filho(a) de " },
    { text: data.nomePai.toUpperCase(), bold: true },
    { text: " e " },
    { text: data.nomeMae.toUpperCase(), bold: true },
    { text: ", é residente e domiciliada na " },
    { text: endFormatado, bold: true },
  ];
  y = writeInlinePara(doc, segsRes, ML, y, CW, 6.7);
  y += 3;

  // "Declaro ainda..." — "in verbis" em itálico (line-height 1.5 ≈ 6.35mm)
  y = writeInlinePara(doc, [
    { text: "Declaro ainda, está ciente de que a declaração falsa pode implicar na sanção penal prevista no art. 299 do código penal, " },
    { text: "in verbis", italic: true },
    { text: ":" },
  ], ML, y, CW, 6.4);
  y += 8;

  // Art. 299 (italic, text-indent 2cm apenas na 1ª linha, justificado manualmente)
  doc.setFont("helvetica", "italic");
  const artRes = "Art. 299 – Omitir, em documento público ou particular, declaração que nela deveria constar, ou nele inserir ou fazer inserir declaração falsa ou diversa da que devia ser escrita, com o fim de prejudicar direito, criar obrigação ou alterar a verdade sobre o fato juridicamente relevante.";

  type ArtLine299 = { text: string; x: number; maxW: number };
  const artLines299: ArtLine299[] = [];
  const words299 = artRes.split(" ");
  let curLine299 = "";
  let isFirst299 = true;
  for (const word of words299) {
    const lineMaxW = isFirst299 ? CW - 20 : CW;
    const test = curLine299 ? curLine299 + " " + word : word;
    if (curLine299 && doc.getTextWidth(test) > lineMaxW) {
      artLines299.push({ text: curLine299, x: isFirst299 ? ML + 20 : ML, maxW: lineMaxW });
      isFirst299 = false;
      curLine299 = word;
    } else {
      curLine299 = test;
    }
  }
  if (curLine299) artLines299.push({ text: curLine299, x: isFirst299 ? ML + 20 : ML, maxW: isFirst299 ? CW - 20 : CW });

  for (let i = 0; i < artLines299.length; i++) {
    const { text, x, maxW } = artLines299[i];
    const isLast = i === artLines299.length - 1;
    if (isLast) {
      doc.text(text, x, y);
    } else {
      const ws = text.split(" ");
      const totalW = ws.reduce((s: number, w: string) => s + doc.getTextWidth(w), 0);
      const gaps = ws.length - 1;
      const gapW = gaps > 0 ? (maxW - totalW) / gaps : 0;
      let cx = x;
      for (let wi = 0; wi < ws.length; wi++) {
        doc.text(ws[wi], cx, y);
        if (wi < ws.length - 1) cx += doc.getTextWidth(ws[wi]) + gapW;
      }
    }
    y += 6.4;
  }
  y += 2;

  // Pena (italic, sem indent, justificado manualmente)
  const penaRes = "Pena: reclusão de 1 (um) a 5 (cinco) anos e multa, se o documento é público e reclusão de 1 (um) a 3 (três) anos, se o documento é particular.";
  const penaLines299 = doc.splitTextToSize(penaRes, CW);
  for (let i = 0; i < penaLines299.length; i++) {
    const text = penaLines299[i];
    const isLast = i === penaLines299.length - 1;
    if (isLast) {
      doc.text(text, ML, y);
    } else {
      const ws = text.split(" ");
      const totalW = ws.reduce((s: number, w: string) => s + doc.getTextWidth(w), 0);
      const gaps = ws.length - 1;
      const gapW = gaps > 0 ? (CW - totalW) / gaps : 0;
      let cx = ML;
      for (let wi = 0; wi < ws.length; wi++) {
        doc.text(ws[wi], cx, y);
        if (wi < ws.length - 1) cx += doc.getTextWidth(ws[wi]) + gapW;
      }
    }
    y += 6.4;
  }
  doc.setFont("helvetica", "normal");

  // Data + assinatura digital (padrão Passarinho)
  y += 20;
  const diaRes = format(getSiteDate(), "dd");
  const mesRes = format(getSiteDate(), "MMMM", { locale: ptBR }).toLowerCase();
  const anoRes = format(getSiteDate(), "yyyy");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text(`${data.cidade.toUpperCase()}, ${data.estado.toUpperCase()}-${diaRes} de ${mesRes} de ${anoRes}`, W - MR, y, { align: "right" });
  y += 30;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const sigLabelRes = "Assinatura digital (.gov.br ou ICP-Brasil) requerente: ";
  doc.text(sigLabelRes, ML, y);
  const sigLabelResW = doc.getTextWidth(sigLabelRes);
  doc.line(ML + sigLabelResW, y - 0.5, W - MR, y - 0.5);

  // Páginas 2+ — imagens pré-comprimidas (RG e comprovante)
  for (const att of attachmentList) {
    doc.addPage();
    // Título do anexo no topo — esquerda, sem negrito
    doc.setFont("helvetica", "normal");
    doc.setFontSize(12);
    doc.text(att.label, ML, 15);
    // Imagem centralizada no espaço restante (abaixo do título)
    const imgEl = document.createElement("img");
    imgEl.src = att.dataUrl;
    await new Promise<void>(r => { imgEl.onload = () => r(); });
    const ratio = imgEl.naturalWidth / imgEl.naturalHeight;
    const maxImgW = 170, maxImgH = 268;
    let dw = maxImgW, dh = maxImgW / ratio;
    if (dh > maxImgH) { dh = maxImgH; dw = maxImgH * ratio; }
    const dx = (W - dw) / 2, dy = 22;
    doc.addImage(att.dataUrl, "JPEG", dx, dy, dw, dh);
  }

  return await salvarPDF(doc, `6 Comprovante de Residência Fixa - ${primeiroNome}.pdf`,
    { titulo: "Declaração de Residência", papel: "requerente", de: { nome: data.nomeDeclarante, cpf: data.cpfDeclarante },
      contato: { nome: data.nomeDeclarado, cpf: data.cpfDeclarado } });
}

// ─── Docs Emissão de CRAF (Nota Fiscal + Autorização de Compra + CNH) ─────
async function gerarPDFCraf(nome: string, anexosRaw: Array<{ label: string; dataUrl: string }>) {
  if (anexosRaw.length === 0) return;
  const primeiroNome = capitalize(nome.trim().split(/\s+/)[0] || "Craf");
  const filename = `Docs Emissão de CRAF - ${primeiroNome}.pdf`;

  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js");
  const { PDFDocument, rgb, StandardFonts } = (window as any).PDFLib;

  const merged = await PDFDocument.create();
  const font = await merged.embedFont(StandardFonts.HelveticaBold);
  const A4W = 595.28, A4H = 841.89;

  for (const a of anexosRaw) {
    if (a.dataUrl.startsWith("data:application/pdf")) {
      const isNotaFiscal = a.label.toLowerCase().includes("nota");
      if (isNotaFiscal) {
        // Nota Fiscal: copia verbatim — mantém texto selecionável e copiável
        const b64 = a.dataUrl.split(",")[1];
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((pg: any, idx: number) => {
          merged.addPage(pg);
          if (idx === 0) {
            const { width: pw, height: ph } = pg.getSize();
            pg.drawRectangle({ x: 0, y: ph - 16, width: pw, height: 16, color: rgb(1, 1, 1) });
            pg.drawText(`Anexo: ${a.label}`, { x: 8, y: ph - 12, size: 9, font, color: rgb(0, 0, 0) });
          }
        });
      } else {
        // Outros PDFs (Autorização de Compra, etc.): renderiza como JPEG alta qualidade
        const pages = await renderPdfToJpegs(a.dataUrl, 1400, 2000, 0.92);
        for (let i = 0; i < pages.length; i++) {
          const b64 = pages[i].split(",")[1];
          const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
          const img = await merged.embedJpg(bytes);
          const pg = merged.addPage([A4W, A4H]);
          if (i === 0) pg.drawText(`Anexo: ${a.label}`, { x: 8, y: A4H - 12, size: 9, font, color: rgb(0, 0, 0) });
          const dims = img.scaleToFit(A4W - 20, A4H - 26);
          pg.drawImage(img, { x: (A4W - dims.width) / 2, y: A4H - dims.height - 18, width: dims.width, height: dims.height });
        }
      }
    } else if (a.dataUrl.startsWith("data:image")) {
      // Imagem: alta resolução para CNH e demais anexos
      const jpegDataUrl = await fitImageToPage(a.dataUrl, 1300, 1840, 0.90);
      const b64 = jpegDataUrl.split(",")[1];
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const img = await merged.embedJpg(bytes);
      const pg = merged.addPage([A4W, A4H]);
      pg.drawText(`Anexo: ${a.label}`, { x: 8, y: A4H - 12, size: 9, font, color: rgb(0, 0, 0) });
      const dims = img.scaleToFit(A4W - 20, A4H - 26);
      pg.drawImage(img, { x: (A4W - dims.width) / 2, y: A4H - dims.height - 18, width: dims.width, height: dims.height });
    }
  }

  const pdfBytes = await merged.save();
  const blob = new Blob([pdfBytes], { type: "application/pdf" });
  if (guardarNaPasta(blob, filename, nome, false)) return true; // não tem assinatura: fica na própria pasta do cliente
  if (typeof (window as any).showSaveFilePicker === "function") {
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob); await writable.close(); return true;
    } catch (e: any) {
      if (e?.name === "AbortError") return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const el = document.createElement("a");
  el.href = url; el.download = filename;
  document.body.appendChild(el); el.click();
  document.body.removeChild(el);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

// ─── Botão copiar ─────────────────────────────────────────────────────────
// ─── Contrato de prestação de serviços de assessoria bélica ──────────────────
interface FormContrato {
  nome: string; nacionalidade: string; estadoCivil: string; profissao: string;
  cpf: string; rg: string; endereco: string; cep: string; cidadeUf: string;
  telefone: string; email: string;
  servicos: string[]; categoriaCR: string; identificacaoArma: string;
  valorTotal: string; formaPagamento: string; inclusos: string[];
  foro: string; local: string; data: string;
}

// Dados do contratado (a assessoria) ficam no banco (app_config), nunca no código:
// o repositório e o site são públicos
interface DadosContratado {
  nome: string; nacionalidade: string; estadoCivil: string; cpf: string; rg: string;
  endereco: string; cep: string; cidadeUf: string; telefone: string; email: string;
}
const CONTRATADO_VAZIO: DadosContratado = {
  nome: "", nacionalidade: "", estadoCivil: "", cpf: "", rg: "",
  endereco: "", cep: "", cidadeUf: "", telefone: "", email: "",
};
// Serviços oferecidos (ordem e texto do PDF); o CR recebe a categoria escolhida. "prefixo" abre o nome do arquivo
// ("CR Contrato de Assessoria - Fulano", como o usuário nomeia os contratos)
const SERVICOS_CONTRATO: Array<{ key: string; label: string; prefixo: string; texto: (f: FormContrato) => string }> = [
  { key: "cr",             label: "Concessão de CR",                  prefixo: "CR",
    texto: f => `Concessão de Certificado de Registro (CR) de pessoa física, na categoria ${(f.categoriaCR || "Atirador Desportivo").trim()};` },
  { key: "aquisicao",      label: "Autorização de aquisição de arma", prefixo: "Autorização",    texto: () => "Autorização de aquisição de arma de fogo;" },
  { key: "registro",       label: "Registro de arma + CRAF",          prefixo: "CRAF",           texto: () => "Registro de arma de fogo e emissão do respectivo CRAF;" },
  { key: "guia",           label: "Guia de trânsito / tráfego",       prefixo: "Guia",           texto: () => "Emissão de guia de trânsito ou guia de tráfego, conforme o procedimento aplicável;" },
  { key: "cr_renovacao",   label: "Renovação de CR",                  prefixo: "Renovação CR",   texto: () => "Renovação de Certificado de Registro (CR);" },
  { key: "craf_renovacao", label: "Renovação do registro + CRAF",     prefixo: "Renovação CRAF", texto: () => "Renovação do registro de arma de fogo e do respectivo CRAF;" },
];

// O que o valor do contrato já cobre (o contratado providencia e paga); todos vêm marcados.
// "curto" é o nome usado na cláusula de desistência (6.3)
const INCLUSOS_CONTRATO: Array<{ key: string; label: string; texto: (qtdPedidos: number) => string; curto: (qtdPedidos: number) => string }> = [
  { key: "psico",   label: "Exame psicológico",           texto: () => "o exame de aptidão psicológica para o manuseio de arma de fogo;",
    curto: () => "o exame de aptidão psicológica" },
  { key: "tecnica", label: "Teste de capacidade técnica", texto: () => "o teste de capacidade técnica para o manuseio de arma de fogo;",
    curto: () => "o teste de capacidade técnica" },
  { key: "clube",   label: "Clube de tiro (1 ano)",       texto: () => "a filiação do(a) CONTRATANTE a clube de tiro, pelo período de 1 (um) ano;",
    curto: () => "a filiação ao clube de tiro" },
  { key: "gru",     label: "Taxa do serviço (GRU)",
    texto: n => n > 1
      ? "as taxas dos serviços cobradas pela Polícia Federal, pagas por meio de GRU (Guia de Recolhimento da União);"
      : "a taxa do serviço cobrada pela Polícia Federal, paga por meio de GRU (Guia de Recolhimento da União);",
    curto: n => (n > 1 ? "as taxas GRU" : "a taxa GRU") },
];

// Formas de pagamento com um clique: o texto vai para a cláusula 5.1 e ainda pode ser editado no campo
const FORMAS_PAGAMENTO = [
  { label: "PIX",    texto: "à vista, via PIX" },
  { label: "Cartão", texto: "no cartão de crédito" },
  { label: "Boleto", texto: "por boleto bancário" },
];

function novoFormContrato(): FormContrato {
  return {
    nome: "", nacionalidade: "Brasileiro(a)", estadoCivil: "", profissao: "", cpf: "", rg: "",
    endereco: "", cep: "", cidadeUf: "", telefone: "", email: "",
    servicos: [], categoriaCR: "Atirador Desportivo", identificacaoArma: "",
    valorTotal: "1.950,00", formaPagamento: "", inclusos: INCLUSOS_CONTRATO.map(i => i.key), // valor padrão: dá para apagar e digitar outro
    foro: "Manaus/AM", local: "Manaus/AM", data: format(getSiteDate(), "yyyy-MM-dd"),
  };
}

// "1.500,00" / "1500" / "1500,5" / "1.500" → número
function lerValor(v: string): number | null {
  let s = (v || "").replace(/[R$\s]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/\.\d{3}$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}
const fmtReais = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// 1500 → "mil e quinhentos reais"; 1999,99 → "mil novecentos e noventa e nove reais e noventa e nove centavos"
function valorPorExtenso(valor: number): string {
  const U = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze",
    "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
  const D = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  const C = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
  const ate999 = (n: number): string => {
    if (n === 100) return "cem";
    const partes: string[] = [];
    if (n >= 100) partes.push(C[Math.floor(n / 100)]);
    const r = n % 100;
    if (r) partes.push(r < 20 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? " e " + U[r % 10] : ""));
    return partes.join(" e ");
  };
  const inteiro = (n: number): string => {
    if (n === 0) return "zero";
    const mi = Math.floor(n / 1e6), mil = Math.floor((n % 1e6) / 1000), resto = n % 1000;
    const grupos: string[] = [];
    if (mi) grupos.push(mi === 1 ? "um milhão" : ate999(mi) + " milhões");
    if (mil) grupos.push(mil === 1 ? "mil" : ate999(mil) + " mil");
    if (resto) grupos.push(ate999(resto));
    if (grupos.length === 1) return grupos[0];
    // "e" antes do último grupo quando ele é menor que cem ou centena exata: mil e quinhentos, dois mil e vinte
    const ultimo = resto || mil;
    const ultimoTxt = grupos.pop()!;
    return grupos.join(" ") + (ultimo < 100 || ultimo % 100 === 0 ? " e " : " ") + ultimoTxt;
  };
  const reais = Math.floor(valor + 1e-9), centavos = Math.round((valor - reais) * 100);
  const txtReais = reais === 0 ? "" : reais === 1 ? "um real"
    : inteiro(reais) + (reais % 1e6 === 0 ? " de reais" : " reais");
  const txtCent = centavos === 0 ? "" : inteiro(centavos) + (centavos === 1 ? " centavo" : " centavos");
  return [txtReais, txtCent].filter(Boolean).join(" e ") || "zero reais";
}

// Larguras reais da Helvetica (tabela AFM, caracteres 32–255, em milésimos do tamanho da fonte):
// são as que o leitor de PDF usa. O getTextWidth do jsPDF mede até ~4% a menos nas maiúsculas,
// e com isso palavras como "CONTRATANTE" ficavam grudadas na seguinte.
const AFM_HELV = "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500";
const AFM_HELV_B = "278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556";
const AFM_EXTRA: Record<string, [number, number]> = { "–": [556, 556], "—": [1000, 1000], "’": [222, 278], "“": [333, 500], "”": [333, 500] };
let _afm: [number[], number[]] | null = null;
// Largura do texto em mm, no tamanho de fonte (pt) informado
function larguraHelv(s: string, bold: boolean, pt: number): number {
  _afm ??= [AFM_HELV.split(",").map(Number), AFM_HELV_B.split(",").map(Number)];
  const tab = _afm[bold ? 1 : 0];
  let w = 0;
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 255 ? tab[c - 32] : (AFM_EXTRA[ch]?.[bold ? 1 : 0] ?? 556);
  }
  return (w * pt) / 1000 * (25.4 / 72);
}

// Qualificação no estilo de contrato: só entra o que estiver preenchido (sem linhas em branco)
function qualificacao(p: DadosContratado & { profissao?: string }, generico: boolean): string {
  const a = (masc: string) => (generico ? `${masc}(a)` : masc);
  const minusc = (s?: string) => (s || "").trim().toLowerCase();
  const local = [p.endereco, p.cep && `CEP ${p.cep}`, p.cidadeUf].map(s => (s || "").trim()).filter(Boolean).join(", ");
  return [
    minusc(p.nacionalidade), minusc(p.estadoCivil), minusc(p.profissao),
    p.cpf && `${a("inscrito")} no CPF sob o nº ${p.cpf}`,
    p.rg && `${a("portador")} do RG nº ${p.rg}`,
    local && `${a("residente e domiciliado")} em ${local}`,
    p.telefone && `telefone/WhatsApp ${p.telefone}`,
    p.email && `e-mail ${p.email}`,
  ].filter(Boolean).join(", ");
}

async function gerarPDFContrato(f: FormContrato, ct: DadosContratado, semLogo = false) {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  const { jsPDF } = (window as any).jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  let layout = await aplicarLayoutPassarinho(doc, semLogo);
  const { W, ML, CW } = layout;
  let y = layout.startY;
  const FS = 10, LH = 5;
  // O rodapé deixa a fonte em 7,5: volta ao tamanho do texto, senão o parágrafo que continua na página nova sai miúdo
  const novaPagina = async () => { doc.addPage(); layout = await aplicarLayoutPassarinho(doc, semLogo); y = layout.startY; doc.setFontSize(FS); };
  const garantir = async (h: number) => { if (y + h > layout.footerY - 8) await novaPagina(); };

  type Seg = { text: string; bold?: boolean };
  type Palavra = { text: string; style: string; w: number; colado: boolean };
  // Quebra em linhas (mesma lógica do writeInlinePara), para poder trocar de página no meio do parágrafo
  const linhasDe = (segs: Seg[], maxW: number) => {
    const palavras: Palavra[] = [];
    const pt = doc.getFontSize();
    for (const s of segs) {
      const style = s.bold ? "bold" : "normal";
      for (const t of s.text.split(/\s+/).filter(Boolean))
        palavras.push({ text: t, style, w: larguraHelv(t, !!s.bold, pt), colado: /^[,.:;!?)\]]/.test(t) });
    }
    const esp = larguraHelv(" ", false, pt);
    const linhas: Array<{ ps: Palavra[]; w: number }> = [];
    let cur = { ps: [] as Palavra[], w: 0 };
    for (const p of palavras) {
      const need = cur.w + (cur.ps.length && !p.colado ? esp : 0) + p.w;
      if (cur.ps.length && need > maxW) { linhas.push(cur); cur = { ps: [p], w: p.w }; }
      else { cur.w = need; cur.ps.push(p); }
    }
    if (cur.ps.length) linhas.push(cur);
    return { linhas, esp };
  };
  const desenhar = (l: { ps: Palavra[]; w: number }, esp: number, x: number, maxW: number, justificar: boolean) => {
    let gaps = 0;
    for (let i = 1; i < l.ps.length; i++) if (!l.ps[i].colado) gaps++;
    // Linha muito curta (palavra longa, como um e-mail, foi para a linha de baixo): não estica
    const esticar = justificar && gaps > 0 && l.w >= maxW * 0.8;
    const gapW = esp + (esticar ? (maxW - l.w) / gaps : 0);
    let cx = x;
    l.ps.forEach((p, i) => {
      doc.setFont("helvetica", p.style);
      doc.text(p.text, cx, y);
      if (i < l.ps.length - 1) cx += p.w + (l.ps[i + 1].colado ? 0 : gapW);
    });
  };
  const par = async (segs: Seg[], x = ML, w = CW, depois = 2.2) => {
    doc.setFontSize(FS);
    const { linhas, esp } = linhasDe(segs, w);
    for (let i = 0; i < linhas.length; i++) {
      await garantir(LH);
      desenhar(linhas[i], esp, x, w, i < linhas.length - 1);
      y += LH;
    }
    y += depois;
  };
  const t = (text: string): Seg => ({ text });
  const n = (text: string): Seg => ({ text, bold: true });
  const clausula = async (titulo: string) => {
    await garantir(LH * 4);
    y += 2;
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5);
    doc.text(titulo, ML, y);
    y += 6;
  };

  // ── Título ──
  doc.setFont("helvetica", "bold"); doc.setFontSize(13.5);
  doc.text("CONTRATO DE PRESTAÇÃO DE SERVIÇOS", W / 2, y, { align: "center" }); y += 6.5;
  doc.text("DE ASSESSORIA BÉLICA", W / 2, y, { align: "center" }); y += 10;

  // ── Partes ──
  await par([n("CONTRATANTE: "), n(f.nome.trim().toUpperCase()), t(", " + qualificacao(f, true) + ".")]);
  await par([n("CONTRATADO: "), n(ct.nome.trim().toUpperCase()), t(", " + qualificacao(ct, false) + ", que atua sob o nome " + (await carregarMarca()).nome.toUpperCase() + ".")]);
  await par([t("As partes acima identificadas têm entre si justo e contratado o presente contrato de prestação de serviços, que se regerá pelas cláusulas a seguir.")], ML, CW, 1);

  // ── Cláusula 1 – Objeto ──
  await clausula("CLÁUSULA 1 – DO OBJETO");
  await par([t("1.1. O presente contrato tem por objeto a prestação, pelo CONTRATADO, de serviços de "),
    n("assessoria documental, protocolo, acompanhamento e diligências administrativas lícitas perante a Polícia Federal"),
    t(", buscando o deferimento dos pedidos do(a) CONTRATANTE expressamente selecionados a seguir:")], ML, CW, 1);
  const escolhidos = SERVICOS_CONTRATO.filter(s => f.servicos.includes(s.key));
  for (let i = 0; i < escolhidos.length; i++) {
    let txt = escolhidos[i].texto(f);
    if (i === escolhidos.length - 1) txt = txt.replace(/;$/, ".");
    await par([n(`${String.fromCharCode(97 + i)}) `), t(txt)], ML + 6, CW - 6, 0.6);
  }
  y += 1.6;
  let item = 2;
  if (f.identificacaoArma.trim())
    await par([t(`1.${item++}. Arma objeto do(s) pedido(s): ${f.identificacaoArma.trim()}.`)]);
  await par([t(`1.${item++}. Os serviços compreendem: a orientação sobre os documentos e requisitos exigidos e a conferência da documentação (assessoria documental); o preenchimento e o protocolo dos requerimentos nos sistemas oficiais (protocolo); o acompanhamento do andamento dos pedidos (acompanhamento); e o atendimento às exigências formuladas pela Polícia Federal relativas aos pedidos contratados (diligências administrativas).`)]);
  await par([t(`1.${item++}. Não estão incluídos neste contrato os serviços não listados no item 1.1, os recursos administrativos, os novos pedidos após eventual indeferimento e quaisquer medidas judiciais, que dependerão de novo ajuste entre as partes, bem como os atos privativos de advogado.`)]);

  // ── Cláusula 2 – Obrigações do contratado ──
  await clausula("CLÁUSULA 2 – DAS OBRIGAÇÕES DO CONTRATADO");
  await par([t("2.1. Executar os serviços com zelo, diligência e dentro da legalidade, empregando os meios adequados para buscar o deferimento dos pedidos.")]);
  await par([t("2.2. Informar ao(à) CONTRATANTE, de forma clara, quais documentos, exames e comparecimentos são necessários para cada pedido.")]);
  await par([t("2.3. Protocolar os requerimentos após receber a documentação completa e os pagamentos devidos, fornecendo ao(à) CONTRATANTE o número do protocolo.")]);
  await par([t("2.4. Acompanhar os pedidos até a decisão da Polícia Federal, mantendo o(a) CONTRATANTE informado(a) sobre exigências, decisões e prazos.")]);
  await par([t("2.5. Guardar sigilo sobre os dados e documentos recebidos, utilizando-os somente para a execução deste contrato.")]);

  // ── Cláusula 3 – Obrigações do contratante ──
  await clausula("CLÁUSULA 3 – DAS OBRIGAÇÕES DO(A) CONTRATANTE");
  await par([t("3.1. Fornecer informações verdadeiras e documentos autênticos, válidos e completos, respondendo pela veracidade de tudo o que apresentar.")]);
  // Antecedentes: se o cliente omitir inquérito/processo e o pedido for indeferido, a culpa não é do contratado (em negrito)
  await par([t("3.2. O(A) CONTRATANTE declara, sob as penas da lei, que não está respondendo a inquérito policial nem a processo criminal. Se essa declaração não for verdadeira, ou se o(a) CONTRATANTE passar a responder a inquérito ou processo durante a análise, e isso causar o indeferimento de qualquer pedido, "),
    n("o CONTRATADO não terá culpa nem responsabilidade, e os valores pagos não serão devolvidos"), t(".")]);
  await par([t("3.3. Comparecer pessoalmente, nas datas e nos locais agendados, aos exames e testes exigidos e a qualquer outro ato que dependa da sua presença, inclusive perante a Polícia Federal.")]);
  await par([t("3.4. Atender às solicitações de documentos e informações do CONTRATADO no menor prazo possível, especialmente quando houver exigência com prazo fixado pela Polícia Federal.")]);
  await par([t("3.5. Efetuar os pagamentos na forma e nos prazos previstos neste contrato.")]);
  await par([t("3.6. Comunicar ao CONTRATADO qualquer alteração em seus dados cadastrais e qualquer notificação recebida diretamente da Polícia Federal.")]);

  // ── Cláusula 4 – Natureza do serviço ──
  await clausula("CLÁUSULA 4 – DA NATUREZA DO SERVIÇO");
  await par([t("4.1. A obrigação do CONTRATADO é de meio, e não de resultado. A análise e a decisão sobre os pedidos competem exclusivamente à Polícia Federal, razão pela qual o CONTRATADO não garante o deferimento nem o prazo de conclusão da análise.")]);
  await par([t("4.2. O CONTRATADO não responde por demora, exigências, indisponibilidade de sistemas, mudanças nas normas ou indeferimentos decorrentes da atuação da Polícia Federal ou de fatos alheios à sua atuação, respondendo, porém, por falhas próprias na prestação do serviço.")]);
  await par([t("4.3. O protocolo do pedido não autoriza, por si só, a aquisição, a posse, o porte ou o transporte de arma de fogo.")]);

  // ── Cláusula 5 – Valor ──
  await clausula("CLÁUSULA 5 – DO VALOR E DA FORMA DE PAGAMENTO");
  const total = lerValor(f.valorTotal) ?? 0;
  const forma = f.formaPagamento.trim();
  await par([t("5.1. Pelos serviços contratados, o(a) CONTRATANTE pagará ao CONTRATADO o valor total de "),
    n(`R$ ${fmtReais(total)} (${valorPorExtenso(total)})`),
    t(forma ? `, da seguinte forma: ${forma.replace(/\.$/, "")}.` : ".")]);
  const inclusos = INCLUSOS_CONTRATO.filter(i => f.inclusos.includes(i.key));
  let itemValor = 2;
  if (inclusos.length) {
    await par([t(`5.${itemValor++}. Estão incluídos no valor acima, e serão providenciados e pagos pelo CONTRATADO, sem custo adicional para o(a) CONTRATANTE:`)], ML, CW, 1);
    for (let i = 0; i < inclusos.length; i++) {
      let txt = inclusos[i].texto(escolhidos.length);
      if (i === inclusos.length - 1) txt = txt.replace(/;$/, ".");
      await par([n(`${String.fromCharCode(97 + i)}) `), t(txt)], ML + 6, CW - 6, 0.6);
    }
    y += 1.6;
    await par([t(`5.${itemValor++}. Outras despesas, não listadas no item 5.2, não estão incluídas no valor deste contrato.`)]);
  } else {
    await par([t(`5.${itemValor++}. Não estão incluídos no valor acima as taxas, os exames e as demais despesas necessárias aos pedidos, que correm por conta do(a) CONTRATANTE.`)]);
  }
  // Despesas que o contratado já pagou não voltam ao cliente (indeferimento ou rescisão)
  const despesasPagas = inclusos.length ? " e às despesas do item 5.2 já pagas pelo CONTRATADO" : "";
  await par([t(`5.${itemValor++}. O indeferimento do pedido pela Polícia Federal não gera devolução dos valores referentes aos serviços já prestados${despesasPagas}, ressalvados os casos de falha do CONTRATADO.`)]);

  // ── Cláusula 6 – Vigência e rescisão ──
  await clausula("CLÁUSULA 6 – DA VIGÊNCIA E DA RESCISÃO");
  await par([t("6.1. Este contrato vigora desde a sua assinatura até a decisão final da Polícia Federal sobre os pedidos contratados e a entrega dos respectivos documentos ao(à) CONTRATANTE.")]);
  await par([t("6.2. Qualquer das partes poderá rescindir o contrato mediante comunicação por escrito, inclusive por WhatsApp ou e-mail.")]);
  // Desistência do cliente: sem devolução, em negrito para ficar bem visível (o contratado já pagou os itens do 5.2)
  const curtos = inclusos.map(i => i.curto(escolhidos.length));
  const arcaCom = curtos.length
    ? ` e arca com ${curtos.length > 1 ? curtos.slice(0, -1).join(", ") + " e " + curtos[curtos.length - 1] : curtos[0]}` : "";
  await par([t("6.3. Em caso de desistência ou rescisão por iniciativa do(a) CONTRATANTE, "), n("os valores pagos não serão devolvidos"),
    t(`. O(A) CONTRATANTE declara estar ciente de que, com a contratação, o CONTRATADO inicia a prestação dos serviços${arcaCom}, razão pela qual esses valores não têm como ser restituídos.`)]);
  await par([t(`6.4. Se a rescisão partir do CONTRATADO, sem culpa do(a) CONTRATANTE, serão devolvidos os valores correspondentes aos serviços ainda não executados${inclusos.length ? ", descontadas as despesas do item 5.2 já pagas" : ""}, em até 10 (dez) dias úteis.`)]);
  await par([t("6.5. Na rescisão, o CONTRATADO entregará ao(à) CONTRATANTE os protocolos, os documentos e as informações sobre o andamento dos pedidos.")]);

  // ── Cláusula 7 – Dados pessoais ──
  await clausula("CLÁUSULA 7 – DA PROTEÇÃO DE DADOS");
  await par([t("7.1. Os dados pessoais e documentos do(a) CONTRATANTE serão tratados exclusivamente para a execução deste contrato e para o cumprimento de obrigações legais, nos termos da Lei nº 13.709/2018 (Lei Geral de Proteção de Dados), sendo compartilhados apenas com a Polícia Federal e com terceiros indispensáveis à prestação do serviço.")]);

  // ── Cláusula 8 – Disposições gerais ──
  await clausula("CLÁUSULA 8 – DISPOSIÇÕES GERAIS");
  await par([t("8.1. O CONTRATADO não é servidor nem possui vínculo com a Polícia Federal, não promete qualquer facilidade ou prioridade perante agentes públicos, e nenhum valor deste contrato se destina a pagamento a servidor público.")]);
  await par([t("8.2. Este contrato não envolve a compra, a venda, a guarda ou o transporte de armas e munições pelo CONTRATADO.")]);
  await par([t("8.3. Quando necessário, o(a) CONTRATANTE outorgará procuração específica ao CONTRATADO, em documento separado.")]);
  await par([t("8.4. As comunicações entre as partes poderão ser feitas pelos telefones (WhatsApp) e e-mails indicados neste contrato.")]);

  // ── Cláusula 9 – Foro ──
  await clausula("CLÁUSULA 9 – DO FORO");
  await par([t(`9.1. Fica eleito o foro da comarca de ${(f.foro || "Manaus/AM").trim()} para dirimir quaisquer questões oriundas deste contrato, ressalvado o direito do(a) CONTRATANTE de demandar no foro de seu domicílio, quando aplicável.`)]);
  await par([t("E, por estarem de acordo, as partes assinam o presente contrato eletronicamente, por meio de assinatura digital (gov.br ou ICP-Brasil), que tem plena validade jurídica.")]);

  // ── Assinaturas e, embaixo delas, local e data (bloco junto na mesma página) ──
  // Padrão dos outros PDFs: rótulo com a linha ao lado (mesma cor do layout); nome e CPF embaixo da linha.
  // Cada linha tem ~3 cm livres acima para o carimbo da assinatura digital (gov.br) de cada parte
  await garantir(98);
  const assinaturas = [["contratante", f.nome, f.cpf], ["contratado", ct.nome, ct.cpf]];
  const rotulo = (papel: string) => `Assinatura digital (.gov.br ou ICP-Brasil) ${papel}: `;
  const x0 = ML + Math.max(...assinaturas.map(([papel]) => larguraHelv(rotulo(papel), false, FS)));
  const x1 = W - layout.MR, meio = (x0 + x1) / 2;
  for (const [papel, nome, cpf] of assinaturas) {
    y += 32;
    doc.setFont("helvetica", "normal"); doc.setFontSize(FS);
    doc.text(rotulo(papel), ML, y);
    doc.line(x0, y - 0.5, x1, y - 0.5);
    const nomeUp = nome.trim().toUpperCase();
    doc.setFont("helvetica", "bold"); doc.setFontSize(Math.min(9, (9 * (x1 - x0)) / larguraHelv(nomeUp, true, 9)));
    doc.text(nomeUp, meio, y + 4.5, { align: "center" });
    if (cpf) { doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(`CPF ${cpf}`, meio, y + 8.6, { align: "center" }); }
    y += 9;
  }
  const dataExt = f.data ? format(parseISO(f.data), "d 'de' MMMM 'de' yyyy", { locale: ptBR }) : "";
  y += 14;
  doc.setFont("helvetica", "normal"); doc.setFontSize(FS);
  doc.text(`${(f.local || "Manaus/AM").trim()}, ${dataExt}.`, W - layout.MR, y, { align: "right" });

  // "CR Contrato de Assessoria - Fulano"; com mais de um serviço, "CR + Autorização Contrato de Assessoria - Fulano"
  const nomeArq = titleCase((f.nome || "Cliente").toLowerCase());
  const prefixo = escolhidos.map(s => s.prefixo).join(" + ");
  return await salvarPDF(doc, `${prefixo ? prefixo + " " : ""}Contrato de Assessoria - ${nomeArq}.pdf`,
    { titulo: "Contrato de Assessoria", papel: "contratante", de: f });
}

// ─── Procuração do cliente para o despachante (Polícia Federal: Sinarm CAC e Portal PF) ───────────────
// O outorgado é o mesmo "contratado" do contrato (dados no banco, app_config). Só o cliente (outorgante) assina.
interface FormProcuracao {
  nome: string; nacionalidade: string; estadoCivil: string; profissao: string;
  cpf: string; rg: string; endereco: string; cep: string; cidadeUf: string;
  telefone: string; email: string;
  poderes: string[]; validade: string; local: string; data: string;
}
// Poderes que vão na procuração (ordem do PDF); só o substabelecimento vem desmarcado
const PODERES_PROCURACAO: Array<{ key: string; label: string; texto: string }> = [
  // O Sinarm CAC e o Portal PF só abrem com o gov.br do próprio cliente: o procurador prepara e confere, quem envia é o cliente
  { key: "sistemas", label: "Preparar e conferir os pedidos (Sinarm CAC / Portal PF)",
    texto: "preparar e conferir os requerimentos e os documentos que o(a) OUTORGANTE enviará nos sistemas eletrônicos da Polícia Federal, em especial o SINARM-CAC e o Portal de Serviços da Polícia Federal (portal.pf.gov.br), cujo acesso é feito exclusivamente pelo(a) OUTORGANTE, com a sua conta gov.br;" },
  { key: "remoto", label: "Acompanhar o envio pelo gov.br (remoto)",
    texto: "acompanhar e orientar o(a) OUTORGANTE, inclusive de forma remota (por chamada de vídeo, compartilhamento de tela ou mensagens), no preenchimento e no envio de requerimentos pela conta gov.br do(a) próprio(a) OUTORGANTE, sendo o acesso a essa conta e a confirmação do envio feitos pessoalmente pelo(a) OUTORGANTE;" },
  { key: "email", label: "E-mails à PF para tirar dúvidas",
    texto: "enviar e receber e-mails e demais comunicações dirigidas à Polícia Federal, para esclarecer dúvidas, prestar informações e solicitar orientações sobre os processos do(a) OUTORGANTE;" },
  { key: "documentos", label: "Juntar documentos e cumprir exigências",
    texto: "apresentar, juntar e substituir documentos, cumprir exigências e responder a notificações relativas aos processos do(a) OUTORGANTE, nas unidades da Polícia Federal ou por e-mail;" },
  { key: "andamento", label: "Consultar andamento e decisões",
    texto: "consultar o andamento dos processos, tomar ciência de despachos, exigências e decisões, e obter vistas e cópias dos autos, nas unidades da Polícia Federal ou por e-mail;" },
  { key: "retirar", label: "Retirar documentos emitidos (CR, CRAF, guias)",
    texto: "requerer, receber e retirar certidões, protocolos, comprovantes e documentos emitidos em nome do(a) OUTORGANTE, como o Certificado de Registro (CR), o CRAF e guias;" },
  { key: "atendimento", label: "Agendar e comparecer à PF",
    texto: "agendar atendimentos e comparecer às unidades da Polícia Federal para tratar dos processos do(a) OUTORGANTE, acompanhando-o(a) ou não;" },
  { key: "gru", label: "Emitir GRU",
    texto: "emitir Guias de Recolhimento da União (GRU) relativas aos serviços requeridos e acompanhar a confirmação do seu pagamento;" },
  // o usuário pediu (2026-12-07): poder pagar a GRU em nome do cliente
  { key: "pagar_gru", label: "Pagar GRU",
    texto: "efetuar, em nome do(a) OUTORGANTE, o pagamento das Guias de Recolhimento da União (GRU) e das taxas relativas aos serviços requeridos, com recursos fornecidos pelo(a) OUTORGANTE, e receber os respectivos comprovantes;" },
  { key: "substabelecer", label: "Pode substabelecer",
    texto: "substabelecer esta procuração, no todo ou em parte, com reserva de iguais poderes;" },
];
const VALIDADES_PROCURACAO = [
  { label: "1 ano",        texto: "1 (um) ano, contado da data da assinatura" },
  { label: "Até concluir", texto: "até a conclusão dos processos e pedidos nela referidos" },
];
function novoFormProcuracao(): FormProcuracao {
  return {
    nome: "", nacionalidade: "Brasileiro(a)", estadoCivil: "", profissao: "", cpf: "", rg: "",
    endereco: "", cep: "", cidadeUf: "", telefone: "", email: "",
    poderes: PODERES_PROCURACAO.filter(p => p.key !== "substabelecer").map(p => p.key),
    validade: VALIDADES_PROCURACAO[0].texto,
    local: "Manaus/AM", data: format(getSiteDate(), "yyyy-MM-dd"),
  };
}

async function gerarPDFProcuracao(f: FormProcuracao, ct: DadosContratado, semLogo = false) {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
  const { jsPDF } = (window as any).jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });

  let layout = await aplicarLayoutPassarinho(doc, semLogo);
  const { W, ML, CW } = layout;
  let y = layout.startY;
  const FS = 10, LH = 5;
  // mesmo texto justificado do contrato (larguraHelv), com troca de página no meio do parágrafo
  const novaPagina = async () => { doc.addPage(); layout = await aplicarLayoutPassarinho(doc, semLogo); y = layout.startY; doc.setFontSize(FS); };
  const garantir = async (h: number) => { if (y + h > layout.footerY - 8) await novaPagina(); };
  type Seg = { text: string; bold?: boolean };
  type Palavra = { text: string; style: string; w: number; colado: boolean };
  const par = async (segs: Seg[], x = ML, maxW = CW, depois = 2.2) => {
    doc.setFontSize(FS);
    const palavras: Palavra[] = [];
    for (const s of segs)
      for (const t of s.text.split(/\s+/).filter(Boolean))
        palavras.push({ text: t, style: s.bold ? "bold" : "normal", w: larguraHelv(t, !!s.bold, FS), colado: /^[,.:;!?)\]]/.test(t) });
    const esp = larguraHelv(" ", false, FS);
    const linhas: Array<{ ps: Palavra[]; w: number }> = [];
    let cur = { ps: [] as Palavra[], w: 0 };
    for (const p of palavras) {
      const need = cur.w + (cur.ps.length && !p.colado ? esp : 0) + p.w;
      if (cur.ps.length && need > maxW) { linhas.push(cur); cur = { ps: [p], w: p.w }; }
      else { cur.w = need; cur.ps.push(p); }
    }
    if (cur.ps.length) linhas.push(cur);
    for (let li = 0; li < linhas.length; li++) {
      await garantir(LH);
      const l = linhas[li];
      let gaps = 0;
      for (let i = 1; i < l.ps.length; i++) if (!l.ps[i].colado) gaps++;
      const esticar = li < linhas.length - 1 && gaps > 0 && l.w >= maxW * 0.8;
      const gapW = esp + (esticar ? (maxW - l.w) / gaps : 0);
      let cx = x;
      l.ps.forEach((p, i) => {
        doc.setFont("helvetica", p.style);
        doc.text(p.text, cx, y);
        if (i < l.ps.length - 1) cx += p.w + (l.ps[i + 1].colado ? 0 : gapW);
      });
      y += LH;
    }
    y += depois;
  };
  const t = (text: string): Seg => ({ text });
  const n = (text: string): Seg => ({ text, bold: true });

  doc.setFont("helvetica", "bold"); doc.setFontSize(13.5);
  doc.text("PROCURAÇÃO", W / 2, y, { align: "center" }); y += 10;

  await par([n("OUTORGANTE: "), n(f.nome.trim().toUpperCase()), t(", " + qualificacao(f, true) + ".")]);
  await par([n("OUTORGADO: "), n(ct.nome.trim().toUpperCase()), t(", " + qualificacao(ct, false) + ", representante da " + (await carregarMarca()).nome.toUpperCase() + ".")]);

  await par([n("PODERES: "), t("pelo presente instrumento particular, o(a) OUTORGANTE nomeia e constitui o OUTORGADO seu procurador, para representá-lo(a) "),
    n("perante a Polícia Federal"), t(", em suas unidades, por e-mail e pelos demais canais de atendimento, em todos os processos e pedidos de seu interesse relativos à atividade de colecionador, atirador desportivo e caçador (CAC), como a concessão e a renovação do Certificado de Registro (CR), a autorização de aquisição, o registro e a renovação do registro de arma de fogo (CRAF) e as guias de trânsito ou de tráfego, podendo, para isso:")], ML, CW, 1);
  const poderes = PODERES_PROCURACAO.filter(p => f.poderes.includes(p.key));
  for (let i = 0; i < poderes.length; i++) {
    let txt = poderes[i].texto;
    if (i === poderes.length - 1) txt = txt.replace(/;$/, ".");
    await par([n(`${String.fromCharCode(97 + i)}) `), t(txt)], ML + 6, CW - 6, 0.6);
  }
  y += 1.6;
  if (!f.poderes.includes("substabelecer")) await par([t("É vedado o substabelecimento.")]);
  await par([n("LIMITES: "), t("esta procuração não autoriza o OUTORGADO a utilizar a senha ou a conta gov.br do(a) OUTORGANTE, a adquirir, receber, guardar ou transportar armas de fogo, munições ou acessórios em nome do(a) OUTORGANTE, nem a firmar as declarações pessoais que a lei exige do(a) próprio(a) OUTORGANTE.")]);
  await par([n("VALIDADE: "), t(`${(f.validade || VALIDADES_PROCURACAO[0].texto).trim().replace(/\.$/, "")}, podendo ser revogada a qualquer tempo pelo(a) OUTORGANTE, mediante comunicação ao OUTORGADO.`)]);
  await par([t("O(A) OUTORGANTE assina esta procuração eletronicamente, por meio de assinatura digital (gov.br ou ICP-Brasil), que tem plena validade jurídica.")]);

  // Assinatura do outorgante no padrão dos outros PDFs (rótulo com a linha ao lado, ~3 cm livres para o carimbo gov.br)
  await garantir(64);
  const rotulo = "Assinatura digital (.gov.br ou ICP-Brasil) outorgante: ";
  const x0 = ML + larguraHelv(rotulo, false, FS), x1 = W - layout.MR, meio = (x0 + x1) / 2;
  y += 32;
  doc.setFont("helvetica", "normal"); doc.setFontSize(FS);
  doc.text(rotulo, ML, y);
  doc.line(x0, y - 0.5, x1, y - 0.5);
  const nomeUp = f.nome.trim().toUpperCase();
  doc.setFont("helvetica", "bold"); doc.setFontSize(Math.min(9, (9 * (x1 - x0)) / larguraHelv(nomeUp, true, 9)));
  doc.text(nomeUp, meio, y + 4.5, { align: "center" });
  if (f.cpf) { doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.text(`CPF ${f.cpf}`, meio, y + 8.6, { align: "center" }); }
  y += 23;
  const dataExt = f.data ? format(parseISO(f.data), "d 'de' MMMM 'de' yyyy", { locale: ptBR }) : "";
  doc.setFont("helvetica", "normal"); doc.setFontSize(FS);
  doc.text(`${(f.local || "Manaus/AM").trim()}, ${dataExt}.`, W - layout.MR, y, { align: "right" });

  return await salvarPDF(doc, `Procuração - ${titleCase((f.nome || "Cliente").toLowerCase())}.pdf`,
    { titulo: "Procuração", papel: "outorgante", de: f });
}

// Botão "Anexar ..." dos anexos de uma declaração: abre o seletor ao clicar e também aceita o arquivo arrastado para ele
function BotaoAnexo({ rotulo, onArquivo }: { rotulo: string; onArquivo: (f: File) => void }) {
  const [arrastando, setArrastando] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const soltar = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setArrastando(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    if (f.type === "application/pdf" || f.type.startsWith("image/")) onArquivo(f);
    else sonnerToast.error("Arquivo não aceito: arraste um PDF ou uma foto.");
  };
  return (
    <>
      <input ref={ref} type="file" accept="image/*,application/pdf" className="hidden"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onArquivo(f); }} />
      <Button type="button" variant="outline" size="sm"
        className={`h-9 text-xs gap-1.5 w-full justify-start ${arrastando ? "border-primary border-dashed bg-primary/15 text-primary" : ""}`}
        onClick={() => ref.current?.click()}
        onDragOver={e => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; if (!arrastando) setArrastando(true); }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false); }}
        onDrop={soltar}>
        <Paperclip className="h-3.5 w-3.5" />{arrastando ? "Solte o arquivo aqui" : rotulo}
        {!arrastando && <span className="ml-auto text-[10px] font-normal text-muted-foreground">clique ou arraste</span>}
      </Button>
    </>
  );
}

// Caixa "Importar ..." do cadastro do cliente: aceita PDF ou foto pelo botão ou arrastando o arquivo para ela
function CaixaImportar({ titulo, descricao, lendo, progresso, onArquivo }: {
  titulo: string; descricao: string; lendo: boolean; progresso: string; onArquivo: (f: File) => void;
}) {
  const [arrastando, setArrastando] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const soltar = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setArrastando(false);
    const f = e.dataTransfer.files?.[0];
    if (!f || lendo) return;
    if (f.type === "application/pdf" || f.type.startsWith("image/") || /\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(f.name)) onArquivo(f);
    else sonnerToast.error("Arquivo não aceito: arraste um PDF ou uma foto.");
  };
  return (
    <div className={`flex items-center justify-between gap-3 p-3 rounded-xl border border-dashed transition-colors ${arrastando ? "border-primary bg-primary/15" : "border-primary/40 bg-primary/5"}`}
      onDragOver={e => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy"; if (!arrastando) setArrastando(true); }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false); }}
      onDrop={soltar}>
      <div>
        <p className="text-xs font-semibold text-primary">{arrastando ? "Solte o arquivo aqui" : titulo}</p>
        <p className="text-[10px] text-muted-foreground mt-0.5">{descricao}</p>
      </div>
      <Button type="button" size="sm" variant="outline"
        className="h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/10 shrink-0"
        onClick={() => ref.current?.click()}
        disabled={lendo}>
        <Paperclip className="h-3.5 w-3.5" />
        {lendo ? (progresso || "Lendo...") : "Selecionar arquivo"}
      </Button>
      <input ref={ref} type="file" accept="application/pdf,image/*" className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) onArquivo(f); e.target.value = ""; }} />
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    // Campos de data guardam "AAAA-MM-DD"; outros sites esperam "DD/MM/AAAA" (senão a data fica embaralhada ao colar)
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
    const texto = iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : value;
    navigator.clipboard.writeText(texto).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <button
      onClick={handleCopy}
      className="flex-shrink-0 p-0.5 rounded text-muted-foreground hover:text-primary transition-colors"
      title="Copiar"
    >
      {copied
        ? <Check className="h-3 w-3 text-green-500" />
        : <Copy className="h-3 w-3" />}
    </button>
  );
}

// ─── Seletor de cliente reutilizável (pesquisa igual à de Laudos) ─────────
function ClienteSelector({ clientes, label, onSelect }: {
  clientes: Cliente[];
  label: string;
  onSelect: (c: Cliente) => void;
}) {
  if (clientes.length === 0) return null;
  return <BuscaCliente clientes={clientes} label={label} onSelect={onSelect} />;
}

// ─── Helpers DB ────────────────────────────────────────────────────────────
function rowToCliente(row: Record<string, unknown>): Cliente {
  return {
    id: row.id as string,
    nome: (row.nome as string) ?? "",
    rg: (row.rg as string) ?? "",
    orgaoEmissor: (row.orgao_emissor as string) ?? "SSP-AM",
    dataExpedicao: (row.data_expedicao as string) ?? "",
    cpf: (row.cpf as string) ?? "",
    nomePai: ((row.nome_pai as string) ?? "").toUpperCase(),
    nomeMae: ((row.nome_mae as string) ?? "").toUpperCase(),
    estadoCivil: (row.estado_civil as string) ?? "Solteiro(a)",
    dataNascimento: (row.data_nascimento as string) ?? "",
    localNascimento: (row.local_nascimento as string) ?? "",
    ufNascimento: (row.uf_nascimento as string) ?? "AM",
    endereco: (row.endereco as string) ?? "",
    numero: (row.numero as string) ?? "",
    complemento: (row.complemento as string) ?? "",
    bairro: (row.bairro as string) ?? "",
    cep: (row.cep as string) ?? "",
    cidade: (row.cidade as string) ?? "Manaus",
    estado: (row.estado as string) ?? "AM",
    email: (row.email as string) ?? "",
    telefone: maskTelefone((row.telefone as string) ?? ""),
    profissao: (row.profissao as string) ?? "",
    tipo_ocupacao: (row.tipo_ocupacao as string) ?? "",
    tituloEleitor: (row.titulo_eleitor as string) ?? "",
    genero: (row.genero as string) ?? "",
    tipoSanguineo: (row.tipo_sanguineo as string) ?? "",
    alergia: (row.alergia as string) ?? "",
    alergias: (row.alergias as string) ?? "",
    senhaGov: (row.senha_gov as string) ?? "",
    dataEntradaProcesso: (row.data_entrada_processo as string) ?? "",
    dataDeferimento: (row.data_deferimento as string) ?? "",
    nomeClube: (row.nome_clube as string) ?? "",
    loginClube: (row.login_clube as string) ?? "",
    senhaClube: (row.senha_clube as string) ?? "",
    responsavel: (row.responsavel as string) ?? "",
    origem: (row.origem as string) ?? "",
  };
}

// ─── Componente principal ──────────────────────────────────────────────────
// Converte DD/MM/YYYY colado para YYYY-MM-DD esperado pelo input type="date"
function onPasteDate(e: React.ClipboardEvent<HTMLInputElement>, setter: (v: string) => void) {
  const txt = e.clipboardData.getData("text").trim();
  const m = txt.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    e.preventDefault();
    setter(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  }
}

function baixarBlob(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function DocPreviewModal({ url, nome, onClose }: { url: string; nome: string; onClose: () => void }) {
  const isImage = /\.(png|jpg|jpeg|gif|webp)$/i.test(nome);
  const janela = useRef<HTMLDivElement>(null);
  useEscComPdf(janela); // Esc fecha mesmo depois de clicar no PDF
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent ref={janela} aria-describedby={undefined} className="max-w-[96vw] w-[96vw] h-[94vh] p-0 gap-0 flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 pr-12 border-b border-border/40 flex-shrink-0">
          <DialogTitle className="text-sm font-semibold truncate flex-1">{nome}</DialogTitle>
          <a href={url} download={nome} className="text-xs px-3 py-1.5 rounded-md border border-border/60 hover:bg-muted flex items-center gap-1.5 flex-shrink-0">
            <Download className="h-3.5 w-3.5" /> Baixar
          </a>
        </div>
        <div className="flex-1 min-h-0 flex items-center justify-center bg-black/40">
          {isImage
            ? <img src={url} alt={nome} className="max-w-full max-h-full object-contain" />
            : <iframe src={url} title={nome} className="w-full h-full border-0 bg-white" />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Texto do botão "Compartilhar dados" (cartão e lista). A idade vai junto: o psicólogo pede (2026-12-23, o usuário)
function textoCompartilhar(c: Cliente): string {
  const endParts = [c.endereco ? c.endereco.toUpperCase() : "", c.numero ? `Nº ${c.numero}` : "", c.complemento ? c.complemento.toUpperCase() : ""].filter(Boolean).join(", ");
  const fmtEnd = c.bairro ? `${endParts} - ${c.bairro.toUpperCase()}` : endParts;
  return [
    `Nome: ${c.nome}`,
    c.cpf              ? `CPF: ${c.cpf}` : null,
    c.rg               ? `RG: ${c.rg}` : null,
    c.dataNascimento   ? `Nascimento: ${formatDate(c.dataNascimento)}` : null,
    idadeEmAnos(c.dataNascimento) ? `Idade: ${idadeEmAnos(c.dataNascimento)}` : null,
    c.telefone         ? `Tel: ${c.telefone}` : null,
    c.email            ? `E-mail: ${c.email}` : null,
    c.cep              ? `CEP: ${c.cep}` : null,
    fmtEnd             ? `Endereço: ${fmtEnd}` : null,
    c.estadoCivil      ? `Estado Civil: ${c.estadoCivil}` : null,
    c.profissao        ? `Profissão: ${c.profissao.toUpperCase()}` : null,
    c.nomePai          ? `Pai: ${c.nomePai}` : null,
    c.nomeMae          ? `Mãe: ${c.nomeMae}` : null,
    c.tipoSanguineo    ? `Tipo Sanguíneo: ${c.tipoSanguineo}` : null,
    c.alergia === "sim" ? `Alergia: Sim${c.alergias ? ` - ${c.alergias}` : ""}` : c.alergia === "nao" ? "Alergia: Não" : null,
  ].filter(Boolean).join("\n\n");
}

// Título de cada parte da ficha do cliente
function ParteDaFicha({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="flex items-center gap-2 pt-2 text-xs font-bold uppercase tracking-wider text-primary after:h-px after:flex-1 after:bg-primary/30">{titulo}</h3>
      {children}
    </section>
  );
}

// Todos os documentos do cliente numa janela só, cada um com o número e o nome (2026-11-25). Um por vez, passando para
// o lado como a fila de números de cima (2026-12-23, o usuário pediu; antes ficavam um embaixo do outro)
type DocParaVer = { num: string; titulo: string; storagePath: string; fileName: string };
function DocsTodosModal({ nomeCliente, docs, onClose }: { nomeCliente: string; docs: DocParaVer[]; onClose: () => void }) {
  const janela = useRef<HTMLDivElement>(null);
  useEscComPdf(janela);
  const [urls, setUrls] = useState<Record<string, string | "erro">>({});
  useEffect(() => {
    let vivo = true;
    const criadas: string[] = [];
    docs.forEach(async d => {
      try {
        const { data, error } = await supabase.storage.from("cac-docs").download(d.storagePath);
        if (error || !data) throw new Error();
        const blob = /\.pdf$/i.test(d.fileName) ? new Blob([data], { type: "application/pdf" }) : data;
        const u = URL.createObjectURL(blob);
        criadas.push(u);
        if (vivo) setUrls(prev => ({ ...prev, [d.storagePath]: u }));
      } catch {
        if (vivo) setUrls(prev => ({ ...prev, [d.storagePath]: "erro" }));
      }
    });
    return () => { vivo = false; criadas.forEach(u => URL.revokeObjectURL(u)); };
  }, [docs]);
  const [atual, setAtual] = useState(0);
  const passar = useCallback((passo: number) => setAtual(i => Math.min(docs.length - 1, Math.max(0, i + passo))), [docs.length]);
  // Setas ← e → (e PageUp/PageDown) passam para o documento anterior/seguinte (2026-12-12)
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return;
      const passo = e.key === "ArrowRight" || e.key === "PageDown" ? 1 : e.key === "ArrowLeft" || e.key === "PageUp" ? -1 : 0;
      if (!passo) return;
      e.preventDefault();
      passar(passo);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [passar]);
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent ref={janela} aria-describedby={undefined} className="max-w-[96vw] w-[96vw] h-[94vh] p-0 gap-0 flex flex-col overflow-hidden">
        <div className="px-4 py-3 pr-12 border-b border-border/40 flex-shrink-0 space-y-2">
          <DialogTitle className="text-sm font-semibold truncate">Documentos de {nomeCliente} ({docs.length}) <span className="ml-2 text-[11px] font-normal text-muted-foreground">use as setas ← → para passar</span></DialogTitle>
          <div className="flex flex-wrap items-center gap-1">
            <Button type="button" variant="outline" size="icon" className="h-7 w-9" title="Documento anterior" disabled={atual === 0} onClick={() => passar(-1)}><ChevronLeft className="h-4 w-4" /></Button>
            {docs.map((d, i) => (
              <button key={d.num} type="button" title={d.titulo} onClick={() => setAtual(i)}
                className={`text-[11px] font-bold min-w-7 px-2 py-0.5 rounded-md border border-primary/40 ${docs[atual]?.num === d.num ? "bg-primary text-primary-foreground" : "text-primary hover:bg-primary/15"}`}>{d.num}</button>
            ))}
            <Button type="button" variant="outline" size="icon" className="h-7 w-9" title="Próximo documento" disabled={atual >= docs.length - 1} onClick={() => passar(1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
        {/* onScroll: o navegador não pode deslocar a fila sozinho (foco num documento de fora) */}
        <div className="flex-1 min-h-0 overflow-hidden bg-black/40" onScroll={e => { e.currentTarget.scrollLeft = 0; }}>
          <div className="flex h-full transition-transform duration-300" style={{ transform: `translateX(-${atual * 100}%)` }}>
          {docs.map((d, i) => {
            const u = urls[d.storagePath];
            const imagem = /\.(png|jpg|jpeg|gif|webp)$/i.test(d.fileName);
            return (
              <section key={d.num} data-doc={d.num} aria-hidden={i !== atual} className="w-full h-full flex-shrink-0 flex flex-col">
                <div className="flex items-center gap-3 px-3 py-2 bg-card border-b border-border/50 flex-shrink-0">
                  <span className="text-lg font-black text-primary w-9 text-center flex-shrink-0">{d.num}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-green-300 leading-tight">{d.titulo}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{d.fileName}</p>
                  </div>
                </div>
                <div className="flex-1 min-h-0 flex items-center justify-center bg-black/30">
                  {!u ? <span className="text-sm text-muted-foreground">Carregando…</span>
                    : u === "erro" ? <span className="text-sm text-destructive">Não foi possível abrir este arquivo</span>
                    : imagem ? <img src={u} alt={d.titulo} className="max-w-full max-h-full object-contain" />
                    : <iframe src={u} title={d.titulo} className="w-full h-full border-0 bg-white" />}
                </div>
              </section>
            );
          })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Anotações numa janela por cima de Clientes Armas (2026-12-18, o usuário pediu: botão ao lado de Exportar Excel, Esc fecha).
// É a mesma tela do menu Anotações (mesmos dados), carregada só quando a janela abre.
const AnotacoesPagina = lazy(() => import("./Anotacoes"));

export default function Declaracoes() {
  const [anotacoesAberta, setAnotacoesAberta] = useState(false);
  const { toast } = useToast();
  const { isAdmin } = useUserRole();
  const marcaConta = useMarca();
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    usuarioAtual().then(user => setUserId(user?.id ?? null));
  }, []);

  // O site não roda mais comandos de configuração do banco ao abrir: tabelas, colunas e regras já existem (76 itens
  // conferidos em 27/10/2026). Eles rodavam de novo em todo navegador sem histórico e faziam o banco recarregar a
  // estrutura, peso à toa na máquina pequena. Só sobram os de recuperação ao salvar cliente (coluna faltando).

  // Auto-provisiona papel de moderador para glendaleite88@gmail.com
  useEffect(() => {
    if (!isAdmin) return;
    const MODERATOR_EMAIL = "glendaleite88@gmail.com";
    (async () => {
      try {
        // Busca o user_id pelo email na tabela profiles
        const { data: profile } = await supabase
          .from("profiles")
          .select("user_id")
          .eq("email", MODERATOR_EMAIL)
          .maybeSingle();
        if (!profile?.user_id) return; // Usuário ainda não fez login
        // Verifica se já tem o papel de moderador
        const { data: existing } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", profile.user_id)
          .eq("role", "moderator")
          .maybeSingle();
        if (existing) return; // Já tem o papel
        // Insere o papel de moderador (admin tem permissão via RLS)
        await supabase.from("user_roles").insert({
          user_id: profile.user_id,
          role: "moderator",
        });
      } catch { /* silencioso */ }
    })();
  }, [isAdmin]);

  // Clientes cadastrados — inicia do cache para não piscar "Carregando" ao voltar
  const [clientes, setClientes] = useState<Cliente[]>(() => {
    try { return JSON.parse(sessionStorage.getItem("decl_clientes_cache") ?? "[]"); } catch { return []; }
  });
  const [loadingClientes, setLoadingClientes] = useState(
    () => sessionStorage.getItem("decl_clientes_cache") === null
  );
  // não conseguiu buscar no banco: a tela avisa, em vez de dizer que não há clientes (2026-12-22)
  const [erroClientes, setErroClientes] = useState(false);
  const [dialogClienteOpen, setDialogClienteOpen] = useState(false);
  // valores do Financeiro cadastrados no formulário do cliente, gravados junto ao salvar (2026-12-12)
  const [finPendentes, setFinPendentes] = useState<LancPendente[]>([]);
  useEffect(() => { if (dialogClienteOpen) setFinPendentes([]); }, [dialogClienteOpen]);
  const [mostrarClientes, setMostrarClientes] = useState(true);
  // Carteira digital de cada cliente: a carteira guarda o CPF do cliente → id da carteira por CPF (só números)
  const [carteiraPorCpf, setCarteiraPorCpf] = useState<Record<string, string>>({});
  // código do link da carteira (primeiro nome: /carteira/carlos) por id da carteira
  const [codigoCarteira, setCodigoCarteira] = useState<Record<string, string>>({});
  useEffect(() => {
    supabase.from("carteira_clientes" as any).select("id, cpf, codigo").then(({ data }) => {
      const m: Record<string, string> = {}, cod: Record<string, string> = {};
      for (const k of (data ?? []) as any[]) { const cpf = (k.cpf || "").replace(/\D/g, ""); if (cpf) m[cpf] = k.id; if (k.codigo) cod[k.id] = k.codigo; }
      setCarteiraPorCpf(m);
      setCodigoCarteira(cod);
    });
  }, []);
  const carteiraDo = (cpf?: string) => carteiraPorCpf[(cpf || "").replace(/\D/g, "")];
  const [dadosVisiveis, setDadosVisiveis] = useState(true);
  const [buscaCliente, setBuscaCliente] = useState("");
  const [filtroEtapa, setFiltroEtapa] = useState<EtapaTopo | null>(null);
  const [filtroStatusBadge, setFiltroStatusBadge] = useState<ClienteStatus | null>(null);
  // Responsável (outro despachante): faixa com o nome no topo do cartão e filtro. "" = só os clientes do escritório
  const [filtroResponsavel, setFiltroResponsavel] = useState<string | null>(null);
  // cliente em branco é do escritório: só na conta do dono do sistema aparece "PASSARINHO" (2026-12-23, o usuário pediu)
  const [respPadrao, setRespPadrao] = useState("");
  useEffect(() => { ehAdminDeVerdade().then(sim => setRespPadrao(sim ? RESPONSAVEL_PADRAO : "")); }, []);
  useEffect(() => { configurarPasta(podeAbrirPasta(isAdmin), clientes.map(c => c.nome)); }, [isAdmin, clientes]);
  const respDe = (c: { responsavel?: string }) => limparResponsavel(c.responsavel) || respPadrao;
  const responsaveis = responsaveisDe(clientes.map(c => ({ responsavel: respDe(c) })));
  // o último cliente daquele responsável mudou de nome ou saiu: o filtro não pode esconder a lista toda
  const respAtivo = filtroResponsavel !== null && (filtroResponsavel ? responsaveis.has(filtroResponsavel) : responsaveis.size > 0) ? filtroResponsavel : null;
  const doResponsavel = (c: Cliente) => respAtivo === null || respDe(c) === respAtivo;
  // Pelo link (2026-12-26, o usuário: saber o que é cliente meu e o que veio pelo link)
  const [filtroOrigem, setFiltroOrigem] = useState<"link" | "meus" | null>(null);
  const ehLink = (c: Cliente) => (c.origem || "") === "link";
  const daOrigem = (c: Cliente) => filtroOrigem === null || (filtroOrigem === "link" ? ehLink(c) : !ehLink(c));
  // Abre sempre em grade (pedido do usuário); o botão troca para lista só até sair da página
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const toggleViewMode = () => setViewMode(prev => (prev === "grid" ? "list" : "grid"));
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [formCliente, setFormCliente] = useState<ClienteForm>(EMPTY_CLIENTE);
  const [savingCliente, setSavingCliente] = useState(false);
  const [mostrarClubeSection, setMostrarClubeSection] = useState(false);
  const [mostrarSenhaClubeForm, setMostrarSenhaClubeForm] = useState(false);
  const [parsendoCNH, setParsendoCNH] = useState(false);
  const [progressoDoc, setProgressoDoc] = useState("");
  // conferência da CNH/RG lida (recorte do documento ao lado de cada campo, letras duvidosas em amarelo — 2026-12-01)
  const [conferencia, setConferencia] = useState<EstadoConferencia | null>(null);
  const [conferenciaAberta, setConferenciaAberta] = useState(true);
  const [lendoComprovante, setLendoComprovante] = useState(false);
  const [progressoComprovante, setProgressoComprovante] = useState("");
  // Documentos CR
  const [docsCliente, setDocsCliente] = useState<Map<string, DocCRItem[]>>(new Map());
  const [uploadingDocTipo, setUploadingDocTipo] = useState<string | null>(null);
  const [abaDashboard, setAbaDashboard] = useState(false);
  const [abaDocsForm, setAbaDocsForm] = useState(false);
  const docUploadRef = useRef<HTMLInputElement>(null);
  const [docUploadTipo, setDocUploadTipo] = useState<string>("");
  const [subTipoDialogOpen, setSubTipoDialogOpen] = useState(false);
  const [subTipoPendente, setSubTipoPendente] = useState<string>("");
  const docLoteRef = useRef<HTMLInputElement>(null);
  const [uploadingLote, setUploadingLote] = useState(false);
  const [loteSubTipoDialogOpen, setLoteSubTipoDialogOpen] = useState(false);
  const [loteSubTipoArquivo, setLoteSubTipoArquivo] = useState("");
  const [loteSubTipoDocId, setLoteSubTipoDocId] = useState("");
  const loteSubTipoResolveRef = useRef<((v: string) => void) | null>(null);
  const [inqTipoDialogOpen, setInqTipoDialogOpen] = useState(false);
  const inqTipoResolveRef = useRef<((v: string) => void) | null>(null);
  const [docPreview, setDocPreview] = useState<{ url: string; nome: string } | null>(null);
  const [docsTodos, setDocsTodos] = useState<{ nome: string; docs: DocParaVer[] } | null>(null);
  // "Consultar todos os processos" (2026-11-27): põe na fila da Passarinho um pedido "automatico" para cada cliente com
  // processo em andamento e login gov no cadastro (a mesma regra da consulta do dia, criarConsultaGeral em site-funcs.js
  // da extensão). Os pedidos dos próprios clientes continuam passando na frente.
  // Em qual computador: o usuário escolhe em OndeConsultar, Servidor ou este (2026-12-30)
  const [ondeConsultar, setOndeConsultar] = useState(false);
  // senha do gov.br recusada: a consulta não tenta mais até trocarem a senha (o banco libera sozinho) ou "Já resolvi" (2026-12-30)
  const [govRecusas, setGovRecusas] = useState<Record<string, string>>({});
  useEffect(() => {
    const ler = async () => {
      const { data } = await supabase.from("gov_recusas" as any).select("cliente_id,motivo");
      if (data) setGovRecusas(Object.fromEntries((data as any[]).map(r => [r.cliente_id, r.motivo])));
    };
    const t = setTimeout(ler, 1500);
    window.addEventListener("focus", ler);
    return () => { clearTimeout(t); window.removeEventListener("focus", ler); };
  }, [clientes]);
  const liberarGov = async (c: { id: string; nome: string }) => {
    if (!window.confirm(`Já falou com ${c.nome} e a senha do cadastro está certa? A Passarinho volta a tentar entrar no gov.br.`)) return;
    const { error } = await supabase.from("gov_recusas" as any).delete().eq("cliente_id", c.id);
    if (error) { sonnerToast.error("Não deu para liberar: " + error.message); return; }
    setGovRecusas(({ [c.id]: _, ...resto }) => resto);
    sonnerToast.success("Liberado. A próxima consulta tenta de novo.");
  };
  const avisoGov = (c: { id: string; nome: string }) => govRecusas[c.id] ? (
    <div className="flex items-center justify-between gap-1.5 rounded border border-red-500/40 bg-red-500/10 px-1.5 py-1 text-[10px] leading-tight text-red-500">
      <span>{/^conta/.test(govRecusas[c.id]) ? "Conta gov.br bloqueada" : "Senha gov.br errada"}: fale com o cliente para trocar</span>
      <button type="button" onClick={e => { e.stopPropagation(); liberarGov(c); }} className="flex-shrink-0 font-semibold underline">Já resolvi</button>
    </div>
  ) : null;
  const consultarTodos = async ({ maquina, nome, aqui }: Destino) => {
    setOndeConsultar(false);
    const quem = aqui ? "este computador" : `o ${nome}`;
    const FINAL = /^(deferid|indeferid|cancelad|arquivad|conclu|finalizad|encerrad|desistid)/i;
    const tid = sonnerToast.loading("Montando a lista de consultas…");
    try {
      const { data: procs, error } = await supabase.from("processos_pf" as any).select("cliente_id,status,descricao,gru,data_solicitacao,status_mudou_em,origem,servico,documento_guardado_em,status_desde");
      if (error) throw error;
      const aConsultar = ((procs ?? []) as any[])
        .filter(p => p.status && (!FINAL.test(String(p.status).trim()) || esperandoDocumento(p)) && !/rascunho/i.test(p.descricao || "") && !desistiuDaTaxa(p));
      const andamento = new Set(aConsultar.map(p => p.cliente_id as string));
      // quem consulta é só o computador escolhido; o que já esperava na fila de outro passa para ele
      const { data: vieram, error: e1 } = await supabase.from("pedidos_atualizacao" as any).update({ maquina } as any)
        .eq("automatico", true).eq("status", "pendente").or(`maquina.is.null,maquina.neq.${maquina}`).in("cliente_id", clientes.map(c => c.id)).select("id");
      if (e1) throw e1;
      const passaram = vieram?.length ?? 0;
      const { data: fila } = await supabase.from("pedidos_atualizacao" as any).select("cliente_id").in("status", ["pendente", "rodando"]);
      for (const f of (fila ?? []) as any[]) andamento.delete(f.cliente_id);
      // etiqueta "Concluído" = nada mais a consultar; só aparece se o próprio cliente pedir pelo app (2026-12-16, o usuário)
      const com = clientes.filter(c => andamento.has(c.id) && c.status !== "completo" && c.cpf && c.senhaGov).map(c => ({ cliente_id: c.id, automatico: true, maquina }));
      if (!com.length && passaram) { sonnerToast.success(`${passaram} cliente(s) que já esperavam na fila: agora quem consulta é ${quem}.`); return; }
      if (!com.length) { sonnerToast.info("Nenhum processo em andamento para consultar (ou já estão na fila)."); return; }
      const { error: e2 } = await supabase.from("pedidos_atualizacao" as any).insert(naOrdemDeEntrada(com, aConsultar) as any);
      if (e2) throw e2;
      // o andamento aparece no quadro "Consulta geral" da tela (ConsultaGeralAoVivo); no sino só chega o resumo do fim
      sonnerToast.success(`${com.length + passaram} cliente(s) na fila. ${aqui ? "Este computador consulta um por vez (cerca de 1 a 2 minutos cada). Deixe o Chrome e este site abertos." : `O ${nome} consulta um por vez (cerca de 1 a 2 minutos cada). Pode fechar esta tela: acompanhe em Servidor, e o resumo chega no sino.`}`, { duration: 9000 });
    } catch (e) {
      sonnerToast.error("Não deu para montar a consulta: " + (e instanceof Error ? e.message : String((e as any)?.message ?? e)));
    } finally { sonnerToast.dismiss(tid); }
  };
  // "Login PF" do cartão: pede à Passarinho (site-ponte.js da extensão) para abrir o Portal PF já entrando na conta gov
  // do cliente. A página só manda o id; o CPF e a senha a extensão busca no sistema.
  const loginPortalPf = (c: { id: string; nome: string; cpf: string; senhaGov: string }) => {
    if (!c.cpf || !c.senhaGov) { sonnerToast.error(`Cadastre o CPF e a Senha GOV.br de ${c.nome} para o login automático.`); return; }
    if (!document.documentElement.dataset.passarinho) {
      sonnerToast.error("A Passarinho não respondeu nesta página. Aperte F5 (ela pode ter sido atualizada) e tente de novo.");
      return;
    }
    // Passarinho atualizada sem F5: a ponte antiga da página responde "Aperte F5" e a nova (posta sozinha pela extensão)
    // responde certo; espera um pouco pela resposta certa antes de mostrar o erro (2026-11-27)
    let erro = "", resolvido = false;
    const terminar = () => { resolvido = true; window.removeEventListener("message", aoResponder); };
    const aoResponder = (e: MessageEvent) => {
      if (resolvido || e.source !== window || e.data?.passarinho !== "loginPfResp") return;
      if (e.data.ok) { terminar(); sonnerToast.success(`Abrindo o Portal PF na conta de ${c.nome}…`); return; }
      erro = e.data.erro || "erro na Passarinho";
    };
    window.addEventListener("message", aoResponder);
    setTimeout(() => {
      if (resolvido) return;
      terminar();
      sonnerToast.error(`Não deu para abrir: ${erro || "a Passarinho não respondeu. Aperte F5 e tente de novo."}`);
    }, 2500);
    window.postMessage({ passarinho: "loginPf", clienteId: c.id }, window.location.origin);
  };

  // devolve true quando leu algum campo (aí o arquivo também vai para o item RG dos Docs CR)
  const importarDocumento = useCallback(async (file: File): Promise<boolean> => {
    setParsendoCNH(true);
    setProgressoDoc("Abrindo documento...");
    try {
      const d = await lerDocumento(file, setProgressoDoc);
      const novos: Partial<ClienteForm> = {};
      if (d.nome) novos.nome = d.nome;
      if (d.cpf) novos.cpf = maskCpf(d.cpf);
      if (d.rg) novos.rg = d.rgEhCpf ? maskCpf(d.rg) : maskRg(d.rg);
      if (d.orgaoEmissor) novos.orgaoEmissor = d.orgaoEmissor;
      if (d.dataExpedicao) novos.dataExpedicao = d.dataExpedicao;
      if (d.dataNascimento) novos.dataNascimento = d.dataNascimento;
      if (d.localNascimento) novos.localNascimento = d.localNascimento;
      if (d.ufNascimento) novos.ufNascimento = d.ufNascimento;
      if (d.nomePai) novos.nomePai = d.nomePai;
      if (d.nomeMae) novos.nomeMae = d.nomeMae;
      if (d.estadoCivil) novos.estadoCivil = d.estadoCivil;
      const n = Object.keys(novos).length;
      if (n > 0) {
        // o "SSP-AM" padrão não pode parecer lido do documento
        setFormCliente(prev => ({
          ...prev, ...novos,
          ...(!d.orgaoEmissor && prev.orgaoEmissor === EMPTY_CLIENTE.orgaoEmissor ? { orgaoEmissor: "" } : {}),
        }));
        // quadro "Confira com o documento": recorte de cada campo lido e as letras duvidosas
        setConferencia(d.conferir ? {
          conferir: d.conferir, ok: [],
          lidos: { nome: novos.nome, nomeMae: novos.nomeMae, nomePai: novos.nomePai, dataNascimento: novos.dataNascimento, cpf: novos.cpf },
        } : null);
        setConferenciaAberta(true);
        const duvidosos = d.conferir ? Object.values(d.conferir).filter(c => c?.duvidas?.length).length : 0;
        sonnerToast.success(`✓ ${n} campo(s) preenchido(s) a partir do documento. Confira com o recorte do documento antes de salvar.`
          + (duvidosos ? ` ⚠️ ${duvidosos} campo(s) com letra duvidosa (em amarelo).` : "")
          + (d.orgaoEmissor ? "" : " Órgão emissor não encontrado no documento: preencha à mão."));
        return true;
      }
      sonnerToast.warning("Não consegui ler os dados. Envie o PDF original da CNH/RG ou uma foto mais nítida.");
      return false;
    } catch (err) {
      sonnerToast.error("Erro ao ler o documento: " + (err instanceof Error ? err.message : String(err)));
      return false;
    } finally {
      setParsendoCNH(false);
      setProgressoDoc("");
    }
  }, []);

  // Comprovante de residência: endereço lido da conta e completado pelo ViaCEP (rua por extenso, bairro com acento,
  // cidade e UF). O endereço tem que bater com o comprovante: rua e bairro do ViaCEP só entram quando são os mesmos
  // da conta (o CEP pode ser da rua principal ou do condomínio); senão vale o que está na conta.
  const importarComprovante = useCallback(async (file: File) => {
    setLendoComprovante(true);
    setProgressoComprovante("Abrindo comprovante...");
    try {
      const d = await lerComprovanteEndereco(file, setProgressoComprovante);
      if (!d.cep && !d.logradouro) {
        sonnerToast.warning("Não consegui ler o endereço. Envie o PDF da conta (do aplicativo ou site da empresa) ou uma foto mais nítida.");
        return;
      }
      const via = d.cep ? await buscarCep(d.cep) : null;
      const TIPOS = /^(RUA|AVENIDA|ALAMEDA|TRAVESSA|BECO|ESTRADA|RODOVIA|CONJUNTO|CONDOMINIO|LARGO|VILA|PRACA)$/;
      const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
      // palavras que identificam o nome (numeral romano e número contam: "BERMUDAS I" não é "BERMUDAS")
      const palavras = (s: string) => norm(s).filter(p => !TIPOS.test(p) && !/^(DE|DA|DO|DAS|DOS|E)$/.test(p) && (p.length >= 3 || /^([IVX]+|\d+)$/.test(p)));
      // "COL SANTO ANTONIO" = "Colônia Santo Antônio"; "TRAVESSA BERMUDAS I" ≠ "Rua Bermudas"
      const bate = (conta?: string, viacep?: string) => {
        if (!conta || !viacep) return false;
        const ta = norm(conta)[0], tb = norm(viacep)[0];
        if (TIPOS.test(ta ?? "") && TIPOS.test(tb ?? "") && ta !== tb) return false;
        const a = palavras(conta), b = palavras(viacep);
        return a.length > 0 && a.every(p => b.some(q => q.startsWith(p))) && b.every(q => a.some(p => q.startsWith(p)));
      };
      const rua = via?.logradouro && (!d.logradouro || bate(d.logradouro, via.logradouro)) ? via.logradouro : d.logradouro;
      const bairro = via?.bairro && (!d.bairro || bate(d.bairro, via.bairro)) ? via.bairro : d.bairro;
      const iniciais = (s: string) => titleCase(s.toLowerCase());
      const novos: Partial<ClienteForm> = {};
      if (d.cep) novos.cep = maskCep(d.cep);
      if (rua) novos.endereco = iniciais(rua);
      if (d.numero) novos.numero = d.numero;
      if (d.complemento) novos.complemento = d.complemento.toUpperCase();
      if (bairro) novos.bairro = iniciais(bairro);
      const cidade = via?.localidade || (d.cidade ? iniciais(d.cidade) : "");
      if (cidade) novos.cidade = cidade;
      const uf = via?.uf || d.uf;
      if (uf) novos.estado = uf.toUpperCase();
      setFormCliente(prev => ({ ...prev, ...novos }));
      sonnerToast.success(`✓ ${Object.keys(novos).length} campo(s) do endereço preenchido(s) pelo comprovante. Confira antes de salvar.`
        + (d.cep ? "" : " O CEP não ficou legível: preencha à mão.")
        + (d.numero ? "" : " Número não encontrado no comprovante: preencha à mão."));
    } catch (err) {
      sonnerToast.error("Erro ao ler o comprovante: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setLendoComprovante(false);
      setProgressoComprovante("");
    }
  }, []);

  // ─── Documentos CR ────────────────────────────────────────────────────────
  const fetchDocsCR = useCallback(async (clienteId: string) => {
    const { data } = await supabase.from("declaracao_docs_cr").select("*").eq("cliente_id", clienteId);
    if (data) setDocsCliente(prev => new Map(prev).set(clienteId, (data as DocCRRow[]).map(toDocCRItem)));
  }, []);

  const uploadDocCR = useCallback(async (clienteId: string, tipo: string, file: File, subTipo?: string, aviso = "Documento enviado!") => {
    setUploadingDocTipo(tipo);
    try {
      // Comprovante de residência (e o do 2º endereço) enviado como foto: anexa já convertido em PDF
      if ((tipo === "comp_residencia" || tipo === "comp_2_end") && (file.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name))) {
        try { file = await fotoParaPDF(file); }
        catch { sonnerToast.warning("Não consegui converter a foto em PDF; ela foi anexada como imagem."); }
      }
      const ext = file.name.split(".").pop() ?? "pdf";
      const docDef = DOCS_FICHA.find(d => d.id === tipo);
      // 11 e 12: "Caça" troca o nome inteiro pelo do documento de caça; "Tiro desportivo" fica com o nome normal
      const nomeBase = !docDef ? null
        : tipo in NOMES_CACA ? (subTipo === "Caça" ? NOMES_CACA[tipo] : docDef.label)
        : `${docDef.label}${subTipo ? ` - ${subTipo}` : ""}`;
      const displayName = nomeBase ? `${nomeBase.replace(/[/\\?%*:|"<>]/g, "-")}.${ext}` : file.name;
      const path = `${clienteId}/${tipo}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("cac-docs").upload(path, file, { upsert: true });
      if (upErr) throw upErr;
      const { data: { publicUrl } } = supabase.storage.from("cac-docs").getPublicUrl(path);
      const { error: dbErr } = await supabase.from("declaracao_docs_cr").upsert(
        { cliente_id: clienteId, tipo, file_name: displayName, storage_path: path, file_url: publicUrl },
        { onConflict: "cliente_id,tipo" }
      );
      if (dbErr) throw dbErr;
      setDocsCliente(prev => {
        const cur = (prev.get(clienteId) ?? []).filter(d => d.tipo !== tipo);
        cur.push({ id: "", tipo: tipo as DocCRTipo, fileName: displayName, storagePath: path, fileUrl: publicUrl });
        return new Map(prev).set(clienteId, cur);
      });
      sonnerToast.success(aviso);
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err);
      sonnerToast.error(`Erro ao enviar: ${msg}`);
      return false;
    }
    finally { setUploadingDocTipo(null); }
  }, []);

  const deleteDocCR = useCallback(async (clienteId: string, tipo: string, storagePath: string) => {
    await supabase.storage.from("cac-docs").remove([storagePath]);
    await supabase.from("declaracao_docs_cr").delete().eq("cliente_id", clienteId).eq("tipo", tipo);
    setDocsCliente(prev => {
      const cur = (prev.get(clienteId) ?? []).filter(d => d.tipo !== tipo);
      return new Map(prev).set(clienteId, cur);
    });
    sonnerToast.success("Documento removido.");
  }, []);

  // Detecta o tipo de doc CR pelo nome do arquivo
  function detectarTipoPorNome(fileName: string): DocCRTipo | null {
    const n = norm(fileName).replace(/_/g, " "); // baixado do gov.br: Declaracao_de_Filiacao_assinado.pdf
    if (n.includes("federal"))                                        return "ant_federal";
    if (n.includes("estadual"))                                       return "ant_estadual";
    if (n.includes("eleitoral"))                                      return "ant_eleitoral";
    if (n.includes("militar"))                                        return "ant_militar";
    if (n.includes("habitualidade") || n.includes("habitual"))        return "decl_habitualidade";
    if (n.includes("ibama") || n.includes("fauna invasora"))          return "decl_habitualidade"; // 12 de caça
    if (n.includes("filiacao") || n.includes("filiaca") || n.includes("clube") || n.includes("entidade de tiro") || n.includes("entidade de caca")) return "comp_filiacao";
    if (n.includes("inquerito") || n.includes("processo criminal") || n.includes("nao estar")) return "decl_inquerito";
    if (n.includes("psico") || n.includes("laudo psic") || n.includes("aptidao")) return "laudo_psico";
    if (n.includes("capacidade tecnica") || n.includes("cap tec") || n.includes("cap tecnica")) return "cap_tecnica";
    if (n.includes("segundo end") || n.includes("2 end") || n.includes("guarda do acervo") || n.includes("comp 2")) return "comp_2_end";
    if (n.includes("residencia") || n.includes("residenc"))           return "comp_residencia";
    if (n.includes("ocupacao") || n.includes("ocupac") || n.includes("aposentad") || n.includes("licit")) return "comp_ocupacao";
    // por último (não é nenhum dos 12): RG / CNH vai para o item RG, fora da contagem do CR
    if (/(^|[^a-z])(rg|cnh)([^a-z]|$)/.test(n) || n.includes("identidade") || n.includes("identificacao") || n.includes("habilitacao")) return "doc_ident" as DocCRTipo;
    return null;
  }

  function pedirSubTipoLote(fileName: string, docId: string): Promise<string> {
    setLoteSubTipoArquivo(fileName);
    setLoteSubTipoDocId(docId);
    setLoteSubTipoDialogOpen(true);
    return new Promise(resolve => { loteSubTipoResolveRef.current = resolve; });
  }

  // Cliente novo ainda não tem id: os documentos escolhidos ficam pendentes e são enviados logo depois de salvar
  const [docsPendentes, setDocsPendentes] = useState<Map<string, { file: File; subTipo?: string }>>(new Map());
  // Profissão lida do comprovante de ocupação (item 5), só quando o campo está em branco (2026-12-23, o usuário pediu:
  // "caso eu esqueça de preencher"). Sem clienteId é o cadastro novo: vai só para a ficha aberta.
  const fichaAgora = useRef({ aberta: false, id: null as string | null, vez: 0, form: formCliente });
  fichaAgora.current = { ...fichaAgora.current, aberta: dialogClienteOpen, id: editandoId, form: formCliente };
  const lidas = useRef(new WeakMap<File, Promise<string>>());
  const preencherProfissao = async (clienteId: string | null, file: File, subTipo?: string) => {
    const vez = fichaAgora.current.vez;
    const naFicha = () => fichaAgora.current.aberta && fichaAgora.current.id === clienteId && (!!clienteId || fichaAgora.current.vez === vez);
    try {
      if (naFicha() && fichaAgora.current.form.profissao?.trim()) return;
      let dados: { nome: string; genero: string } = fichaAgora.current.form;
      if (clienteId) {
        const { data, error } = await supabase.from("declaracao_clientes" as any).select("nome, genero, profissao").eq("id", clienteId).single();
        const cli = data as unknown as { nome: string; genero: string | null; profissao: string | null } | null;
        if (error || !cli || cli.profissao?.trim()) return;
        dados = { nome: cli.nome, genero: cli.genero ?? "" };
      }
      let leitura = lidas.current.get(file);
      if (!leitura) {
        leitura = lerProfissao(file, { nome: dados.nome, subTipo, feminino: dados.genero === "feminino" });
        lidas.current.set(file, leitura);
      }
      const profissao = await leitura;
      const quem = clienteId ? ` de ${dados.nome.toUpperCase()}` : "";
      if (naFicha() && fichaAgora.current.form.profissao?.trim()) return; // preencheram à mão enquanto lia
      if (!profissao) {
        if (clienteId || naFicha()) sonnerToast.warning(`Não achei a profissão${quem} no documento. Preencha à mão.`);
        return;
      }
      if (clienteId) {
        const { data, error } = await supabase.from("declaracao_clientes" as any).update({ profissao } as any).eq("id", clienteId)
          .or("profissao.is.null,profissao.eq.").select("id");
        if (error) throw error;
        if (!data?.length) return;
        setClientes(prev => prev.map(c => c.id === clienteId ? { ...c, profissao } : c));
      } else if (!naFicha()) return; // salvou ou fechou antes de terminar: enviarPendentes cuida
      if (naFicha()) setFormCliente(prev => prev.profissao?.trim() ? prev : { ...prev, profissao });
      sonnerToast.success(`Profissão${quem} preenchida pelo documento: ${profissao}. Confira.`, { duration: 8000 });
    } catch (e) {
      console.error("[profissão]", e);
      sonnerToast.warning("Não consegui ler a profissão no documento. Preencha à mão.");
    }
  };
  const enviarDocCR = async (tipo: string, file: File, subTipo?: string) => {
    if (editandoId) {
      if (await uploadDocCR(editandoId, tipo, file, subTipo) && tipo === "comp_ocupacao") void preencherProfissao(editandoId, file, subTipo);
      return;
    }
    setDocsPendentes(prev => new Map(prev).set(tipo, { file, subTipo }));
    if (tipo === "comp_ocupacao") void preencherProfissao(null, file, subTipo);
  };
  // Vários arquivos no mesmo documento (ex.: habitualidade de dois clubes): o Portal PF aceita um PDF por item, então
  // abre a janela de juntar, que mostra as páginas na ordem final antes de anexar (2026-12-23)
  const [juntar, setJuntar] = useState<{ arquivos: File[]; anexar?: (f: File) => Promise<void>; fim?: () => void } | null>(null);
  const enviarJuntosDocCR = async (tipo: string, files: File[], subTipo?: string) => {
    if (files.length > 1) setJuntar({ arquivos: files, anexar: f => enviarDocCR(tipo, f, subTipo) });
    else if (files[0]) await enviarDocCR(tipo, files[0], subTipo);
  };
  const enviarPendentes = async (clienteId: string) => {
    for (const [tipo, { file, subTipo }] of docsPendentes) {
      // salvou antes de a leitura da profissão terminar: ela vai direto para o cadastro
      if (await uploadDocCR(clienteId, tipo, file, subTipo) && tipo === "comp_ocupacao" && !formCliente.profissao?.trim()) void preencherProfissao(clienteId, file, subTipo);
    }
    setDocsPendentes(new Map());
  };

  const uploadEmLote = async (files: FileList | File[]) => {
    setUploadingLote(true);
    const arr = Array.from(files);
    const naoReconhecidos: string[] = [];
    for (const file of arr) {
      const tipo = detectarTipoPorNome(file.name);
      if (!tipo) { naoReconhecidos.push(file.name); continue; }
      let subTipo: string | undefined;
      if (opcoesSubTipo(tipo)) {
        subTipo = tiroOuCacaPeloNome(tipo, file.name) ?? await pedirSubTipoLote(file.name, tipo);
      }
      await enviarDocCR(tipo, file, subTipo);
    }
    setUploadingLote(false);
    const ok = arr.length - naoReconhecidos.length;
    const feito = editandoId ? "enviados" : "separados (vão ser enviados ao salvar o cliente)";
    if (naoReconhecidos.length > 0) {
      sonnerToast.warning(`${ok} ${feito}. Não reconhecidos: ${naoReconhecidos.join(", ")}`);
    } else {
      sonnerToast.success(`${ok} documento(s) ${feito}.`);
    }
  };

  // PDF solto no quadradinho do cliente, sem abrir a ficha (2026-12-23, o usuário pediu). O nome do arquivo diz qual é o
  // documento; se não disser, vale o número do item no começo do nome ("5.pdf", "05 - fulano.pdf"); senão, pergunta.
  // Item que já tem documento só é trocado com o ok.
  const [qualDoc, setQualDoc] = useState<{ arquivo: string; cliente: Cliente; escolher: (tipo: string | null) => void } | null>(null);
  // Janela que passa os documentos do cliente um a um; só os 12 do CR: o RG não entra (usuário pediu, 2026-11-25)
  const verTodosDocs = (clienteId: string, nome: string) => {
    const lista = docsCliente.get(clienteId) ?? [];
    const docs = DOCS_CR.flatMap((doc, i): DocParaVer[] => {
      const item = lista.find(d => d.tipo === doc.id);
      return item ? [{ num: String(i + 1), titulo: rotuloDocCR(doc, item.fileName), storagePath: item.storagePath, fileName: item.fileName }] : [];
    });
    if (!docs.length) { sonnerToast.info(`${nome} ainda não tem documentos do CR.`); return; }
    setDocsTodos({ nome, docs });
  };

  const soltarNoCliente = async (c: Cliente, arquivos: File[]) => {
    const porTipo = new Map<string, File[]>();
    for (const f of arquivos) {
      const num = Number(f.name.match(/^\s*(\d{1,2})(?=\s|_|\)|[-.](?!\d))/)?.[1] ?? 0);
      const tipo = detectarTipoPorNome(f.name) ?? DOCS_CR[num - 1]?.id
        ?? await new Promise<string | null>(resolve => setQualDoc({ arquivo: f.name, cliente: c, escolher: resolve }));
      setQualDoc(null);
      if (tipo) porTipo.set(tipo, [...(porTipo.get(tipo) ?? []), f]);
    }
    for (const [tipo, files] of porTipo) {
      const i = DOCS_CR.findIndex(d => d.id === tipo);
      const titulo = i < 0 ? DOC_IDENT.label : `${i + 1}. ${DOCS_CR[i].label}`;
      const atual = (docsCliente.get(c.id) ?? []).find(d => d.tipo === tipo);
      if (atual && !window.confirm(`${c.nome.toUpperCase()} já tem este documento:\n\n${titulo}\n\nTrocar pelo arquivo novo (${files.map(f => f.name).join(", ")})?`)) continue;
      let subTipo: string | undefined;
      if (opcoesSubTipo(tipo)) {
        subTipo = tiroOuCacaPeloNome(tipo, files[0].name) ?? await pedirSubTipoLote(files[0].name, tipo);
        if (!subTipo) continue; // fechou a escolha: não envia
      }
      const enviar = async (f: File) => {
        if (await uploadDocCR(c.id, tipo, f, subTipo, `Guardado em ${c.nome.toUpperCase()}: ${titulo}`) && tipo === "comp_ocupacao") void preencherProfissao(c.id, f, subTipo);
      };
      if (files.length > 1) await new Promise<void>(fim => setJuntar({ arquivos: files, anexar: enviar, fim }));
      else await enviar(files[0]);
    }
  };

  // Arquivo arrastado para os Documentos CR: solto num documento, entra como aquele documento (igual ao botão dele);
  // solto na caixa de "vários arquivos", cada um vai pelo nome (detecção automática). Aceita o mesmo que os botões.
  const [arrastandoDocCR, setArrastandoDocCR] = useState<string | null>(null);
  const arrastarSobreDocCR = (e: React.DragEvent, alvo: string) => {
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "copy";
    if (arrastandoDocCR !== alvo) setArrastandoDocCR(alvo);
  };
  const sairDoArrasteDocCR = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastandoDocCR(null);
  };
  const soltarDocCR = async (e: React.DragEvent, alvo: string) => {
    e.preventDefault(); e.stopPropagation(); setArrastandoDocCR(null);
    const arquivos = Array.from(e.dataTransfer.files ?? []);
    const validos = arquivos.filter(f => f.type === "application/pdf" || f.type.startsWith("image/") || /\.(pdf|jpe?g|png|webp)$/i.test(f.name));
    if (validos.length < arquivos.length) sonnerToast.warning("Só PDF ou foto (JPG, PNG): os outros arquivos ficaram de fora.");
    if (!validos.length) return;
    if (alvo === "lote") { await uploadEmLote(validos); return; }
    const precisaSubTipo = !!opcoesSubTipo(alvo);
    const subTipo = precisaSubTipo ? (tiroOuCacaPeloNome(alvo, validos[0].name) ?? await pedirSubTipoLote(validos[0].name, alvo)) : undefined;
    if (precisaSubTipo && !subTipo) return; // fechou a escolha do tipo: não envia (igual ao botão)
    await enviarJuntosDocCR(alvo, validos, subTipo);
  };

  // Salva clientes na tabela compartilhada declaracao_clientes (acessível por admin e moderador)
  // Retorna true se salvou com sucesso, false caso contrário
  const saveClientesToCloud = useCallback(async (list: Cliente[]): Promise<boolean> => {
    if (list.length === 0) return true;
    try {
      const me = await usuarioAtual();
      const myId = me?.id ?? "";
      const isUUID = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const rows = list.map(c => ({
        ...(isUUID(c.id) ? { id: c.id } : {}),
        ...(myId ? { owner_id: myId } : {}),
        nome: c.nome,
        rg: c.rg,
        orgao_emissor: c.orgaoEmissor,
        data_expedicao: c.dataExpedicao,
        cpf: c.cpf,
        nome_pai: c.nomePai,
        nome_mae: c.nomeMae,
        estado_civil: c.estadoCivil,
        data_nascimento: c.dataNascimento,
        local_nascimento: c.localNascimento,
        uf_nascimento: c.ufNascimento,
        endereco: c.endereco,
        numero: c.numero,
        complemento: c.complemento,
        bairro: c.bairro,
        cep: c.cep,
        cidade: c.cidade,
        estado: c.estado,
        email: c.email || null,
        telefone: c.telefone || null,
        profissao: c.profissao || null,
        ...(c.tipo_ocupacao ? { tipo_ocupacao: c.tipo_ocupacao } : {}),
        // só manda se tiver: cópia antiga sem o campo não apaga o título salvo no banco
        ...(c.tituloEleitor ? { titulo_eleitor: c.tituloEleitor } : {}),
        ...(c.genero ? { genero: c.genero } : {}),
        ...(c.tipoSanguineo ? { tipo_sanguineo: c.tipoSanguineo } : {}),
        ...(c.alergia ? { alergia: c.alergia, alergias: c.alergia === "sim" ? c.alergias || null : null } : {}),
        senha_gov: c.senhaGov,
        data_entrada_processo: c.dataEntradaProcesso || null,
        data_deferimento: c.dataDeferimento || null,
        nome_clube: c.nomeClube,
        login_clube: c.loginClube,
        senha_clube: c.senhaClube,
        ...(c.responsavel ? { responsavel: c.responsavel } : {}),
        status: c.status ?? "doc",
        status2: c.status2 ?? "doc",
      }));
      const { error } = await supabase.from("declaracao_clientes").upsert(rows, { onConflict: "id" });
      if (error) {
        console.error("[saveClientesToCloud] upsert error:", error.message, error);
        const rowsSemStatus = rows.map(({ status: _s, status2: _s2, ...r }) => r);
        const { error: error2 } = await supabase.from("declaracao_clientes").upsert(rowsSemStatus, { onConflict: "id" });
        if (error2) {
          console.error("[saveClientesToCloud] fallback error:", error2.message);
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  }, []);

  const exportarExcel = async () => {
    if (clientes.length === 0) { toast({ title: "Nenhum cliente para exportar", variant: "destructive" }); return; }
    toast({ title: "Gerando planilha..." });

    const fmtD = (d: string) => { try { return d ? format(parseISO(d), "dd/MM/yyyy") : ""; } catch { return d ?? ""; } };
    const fmtS = (s?: string) => ({ doc: "Doc. CR", docaut: "Doc. Aut.", deferido: "CR defer.", analise: "CR Analise", autor: "Aut. Analise", craf: "Craf. Analise", doccraf: "Doc Craf", docrencraf: "Doc Ren. Craf", rencraf: "Ren. Craf Anal.", gt: "Doc GT", gtanalise: "GT Analise", completo: "Concluído" }[s ?? "doc"] ?? "");

    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = "SINARM CAC";
    const ws = wb.addWorksheet("Clientes SINARM CAC", { views: [{ state: "frozen", ySplit: 4 }] });

    const thin = { style: "thin" as const, color: { argb: "FFD0D0D0" } };
    const border = { top: thin, bottom: thin, left: thin, right: thin };
    const boldWhite = { bold: true, color: { argb: "FFFFFFFF" }, size: 10, name: "Calibri" };

    // ── Linha 1: Título ────────────────────────────────────────────────────────
    ws.mergeCells("A1:Z1");
    const titleCell = ws.getCell("A1");
    titleCell.value = "CLIENTES SINARM CAC";
    titleCell.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" }, name: "Calibri" };
    titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A3A5C" } };
    titleCell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(1).height = 32;

    // ── Linha 2: Info ──────────────────────────────────────────────────────────
    ws.mergeCells("A2:Z2");
    const infoCell = ws.getCell("A2");
    infoCell.value = `Total: ${clientes.length} cliente(s)   |   Gerado em: ${format(new Date(), "dd/MM/yyyy 'às' HH:mm")}`;
    infoCell.font = { size: 10, color: { argb: "FFFFFFFF" }, name: "Calibri" };
    infoCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2D5986" } };
    infoCell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(2).height = 20;

    // ── Linha 3: Grupos de colunas ────────────────────────────────────────────
    const groupRow = ws.getRow(3);
    groupRow.height = 18;
    const groups = [
      { label: "", cols: 1, color: "FF3D3D3D" },           // Nº
      { label: "IDENTIFICAÇÃO", cols: 5, color: "FF1A3A5C" },
      { label: "DADOS PESSOAIS", cols: 6, color: "FF1A5C44" },
      { label: "ENDEREÇO", cols: 7, color: "FF5C3D1A" },
      { label: "PROCESSO", cols: 5, color: "FF4A1A5C" },
      { label: "CLUBE", cols: 2, color: "FF1A4A5C" },
    ];
    let col = 1;
    for (const g of groups) {
      if (g.cols > 1) {
        const start = ws.getColumn(col).letter;
        const end = ws.getColumn(col + g.cols - 1).letter;
        ws.mergeCells(`${start}3:${end}3`);
      }
      const cell = groupRow.getCell(col);
      cell.value = g.label;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9, name: "Calibri" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: g.color } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      col += g.cols;
    }

    // ── Linha 4: Cabeçalhos ────────────────────────────────────────────────────
    const colDefs = [
      { header: "Nº",                  width: 5,  color: "FF4A4A4A" },
      { header: "Nome Completo",        width: 32, color: "FF1E4A70" },
      { header: "CPF",                  width: 14, color: "FF1E4A70" },
      { header: "RG",                   width: 14, color: "FF1E4A70" },
      { header: "Órgão Emissor",        width: 12, color: "FF1E4A70" },
      { header: "Data Expedição",       width: 14, color: "FF1E4A70" },
      { header: "Nome do Pai",          width: 26, color: "FF1E6B4A" },
      { header: "Nome da Mãe",          width: 26, color: "FF1E6B4A" },
      { header: "Estado Civil",         width: 14, color: "FF1E6B4A" },
      { header: "Data Nasc.",           width: 12, color: "FF1E6B4A" },
      { header: "Local Nasc.",          width: 18, color: "FF1E6B4A" },
      { header: "UF Nasc.",             width: 9,  color: "FF1E6B4A" },
      { header: "Endereço",             width: 28, color: "FF704A1E" },
      { header: "Nº",                   width: 7,  color: "FF704A1E" },
      { header: "Complemento",          width: 16, color: "FF704A1E" },
      { header: "Bairro",               width: 18, color: "FF704A1E" },
      { header: "CEP",                  width: 11, color: "FF704A1E" },
      { header: "Cidade",               width: 16, color: "FF704A1E" },
      { header: "Estado",               width: 8,  color: "FF704A1E" },
      { header: "Data Entrada",         width: 13, color: "FF5C1E70" },
      { header: "Data Deferimento",     width: 16, color: "FF5C1E70" },
      { header: "Situação Doc",         width: 13, color: "FF5C1E70" },
      { header: "Situação Processo",    width: 18, color: "FF5C1E70" },
      { header: "Senha Gov",            width: 14, color: "FF5C1E70" },
      { header: "Nome Clube",           width: 20, color: "FF1E5C70" },
      { header: "Login Clube",          width: 20, color: "FF1E5C70" },
    ];

    ws.columns = colDefs.map(c => ({ width: c.width }));
    const hdrRow = ws.getRow(4);
    hdrRow.height = 22;
    colDefs.forEach((def, i) => {
      const cell = hdrRow.getCell(i + 1);
      cell.value = def.header;
      cell.font = boldWhite;
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: def.color } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: false };
      cell.border = border;
    });

    // Ativa filtro automático na linha de cabeçalhos
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: colDefs.length } };

    // ── Dados ──────────────────────────────────────────────────────────────────
    const statusFill: Record<string, string> = {
      deferido: "FFC6EFCE",
      analise:  "FFFFEB9C",
      docaut:   "FFDCE6F1",
      doc:      "FFFFFFFF",
      autor:    "FFFFE0B2",
      craf:     "FFE0F7FA",
    };

    clientes.forEach((c, i) => {
      const isEven = i % 2 === 0;
      const baseFill = isEven ? "FFF5F8FF" : "FFFFFFFF";
      const statusKey = c.status ?? "doc";

      const row = ws.addRow([
        i + 1, c.nome, c.cpf, c.rg, c.orgaoEmissor, fmtD(c.dataExpedicao),
        c.nomePai, c.nomeMae, c.estadoCivil,
        fmtD(c.dataNascimento), c.localNascimento, c.ufNascimento,
        c.endereco, c.numero, c.complemento, c.bairro, c.cep, c.cidade, c.estado,
        fmtD(c.dataEntradaProcesso), fmtD(c.dataDeferimento),
        fmtS(c.status), fmtS(c.status2), c.senhaGov,
        c.nomeClube, c.loginClube,
      ]);
      row.height = 18;
      row.eachCell({ includeEmpty: true }, (cell, colNum) => {
        cell.border = border;
        cell.font = { size: 10, name: "Calibri" };
        cell.alignment = { vertical: "middle", wrapText: false };
        // Colunas de situação recebem cor do status
        if (colNum === 22 || colNum === 23) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: statusFill[statusKey] ?? "FFFFFFFF" } };
          cell.font = { size: 10, name: "Calibri", bold: true };
          cell.alignment = { horizontal: "center", vertical: "middle" };
        } else {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: baseFill } };
        }
        if (colNum === 1) cell.alignment = { horizontal: "center", vertical: "middle" };
      });
    });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `clientes_sinarm_${format(new Date(), "dd-MM-yyyy")}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: `Planilha gerada: ${clientes.length} cliente(s)` });
  };

  const fetchClientes = useCallback(async () => {
    try {
      const me = await usuarioAtual();
      const myId = me?.id ?? "";
      if (!myId) return;
      // Busca apenas clientes do próprio usuário
      const { data: rows, error } = await supabase
        .from("declaracao_clientes")
        .select("*")
        .eq("owner_id", myId)
        .order("nome", { ascending: true });

      setErroClientes(!!error);
      if (error) {
        // mostra a última lista guardada neste navegador enquanto o banco não responde
        setClientes(prev => {
          if (prev.length) return prev;
          try { return JSON.parse(localStorage.getItem(`sinarm_backup_${myId}`) ?? "[]"); } catch { return prev; }
        });
      }

      if (!error && rows && rows.length > 0) {
        const clientes: Cliente[] = rows.map((r: any) => ({
          id: r.id,
          codigoAcompanhamento: r.codigo_acompanhamento ?? undefined,
          nome: r.nome,
          rg: r.rg,
          orgaoEmissor: r.orgao_emissor,
          dataExpedicao: r.data_expedicao,
          cpf: r.cpf,
          nomePai: (r.nome_pai ?? "").toUpperCase(),
          nomeMae: (r.nome_mae ?? "").toUpperCase(),
          estadoCivil: r.estado_civil,
          dataNascimento: r.data_nascimento,
          localNascimento: r.local_nascimento ?? "",
          ufNascimento: r.uf_nascimento ?? "AM",
          endereco: r.endereco,
          numero: r.numero,
          complemento: r.complemento ?? "",
          bairro: r.bairro,
          cep: r.cep,
          cidade: r.cidade,
          estado: r.estado,
          email: r.email ?? "",
          telefone: maskTelefone(r.telefone ?? ""),
          profissao: r.profissao ?? "",
          tituloEleitor: r.titulo_eleitor ?? "",
          genero: r.genero ?? "",
          tipoSanguineo: r.tipo_sanguineo ?? "",
          alergia: r.alergia ?? "",
          alergias: r.alergias ?? "",
          senhaGov: r.senha_gov,
          dataEntradaProcesso: r.data_entrada_processo ?? "",
          dataDeferimento: r.data_deferimento ?? "",
          nomeClube: r.nome_clube ?? "",
          loginClube: r.login_clube ?? "",
          senhaClube: r.senha_clube ?? "",
          responsavel: r.responsavel ?? "",
          origem: r.origem ?? "",
          status: (r.status ?? "doc") as ClienteStatus,
          status2: (r.status2 ?? "doc") as ClienteStatus,
          owner_id: r.owner_id ?? undefined,
        }));
        setClientes(clientes);
        try { sessionStorage.setItem("decl_clientes_cache", JSON.stringify(clientes)); } catch {}
        try { localStorage.setItem(`sinarm_backup_${myId}`, JSON.stringify(clientes)); } catch {}

        // Migra dados antigos do user_metadata se existirem
        const user = await usuarioAtual();
        const oldCloud: Cliente[] = user?.user_metadata?.decl_clientes ?? [];
        if (oldCloud.length > 0) {
          const merged = [...clientes];
          for (const lc of oldCloud) {
            if (!clientes.find(c => c.cpf === lc.cpf && c.nome === lc.nome)) merged.push(lc);
          }
          let saveDeu = true;
          if (merged.length > clientes.length) {
            saveDeu = await saveClientesToCloud(merged);
            if (saveDeu) setClientes(merged);
          }
          // Só limpa metadata se o save foi confirmado com sucesso
          if (saveDeu) {
            await supabase.auth.updateUser({ data: { decl_clientes: null } });
          }
        }
      } else if (!error && rows && rows.length === 0) {
        // Banco retornou vazio sem erro = nenhum cliente cadastrado
        const user = await usuarioAtual();
        const cloud: Cliente[] = user?.user_metadata?.decl_clientes ?? [];
        if (cloud.length > 0) {
          const saved = await saveClientesToCloud(cloud);
          setClientes(cloud);
          if (saved) {
            await supabase.auth.updateUser({ data: { decl_clientes: null } });
          }
        } else {
          // Banco retornou 0 sem erro = estado legítimo (ex: dados transferidos para outro usuário)
          // Limpa backup local desatualizado para não mostrar aviso falso
          try { localStorage.removeItem(`sinarm_backup_${myId}`); } catch {}
          setClientes([]);
          try { sessionStorage.setItem("decl_clientes_cache", "[]"); } catch {}
        }
      }
      // Se error !== null, mantém dados existentes no state (não limpa UI por erro temporário do DB)
    } catch {
      setErroClientes(true);
      // mantém dados cacheados em caso de erro de rede
    }
    setLoadingClientes(false);
  }, [saveClientesToCloud, isAdmin]);

  useEffect(() => {
    const init = async () => {
      // Limpa cache inválido (pode ter sido gravado como [] por erro anterior)
      const cached = sessionStorage.getItem("decl_clientes_cache");
      if (cached === "[]") sessionStorage.removeItem("decl_clientes_cache");
      await fetchClientes();
      // Carrega docs de todos os clientes para exibir nos cards
      const me2 = await usuarioAtual();
      if (me2?.id) {
        const { data: allDocs } = await supabase.from("declaracao_docs_cr").select("*");
        if (allDocs && allDocs.length > 0) {
          const map = new Map<string, DocCRItem[]>();
          for (const d of allDocs as DocCRRow[]) {
            const arr = map.get(d.cliente_id) ?? [];
            arr.push(toDocCRItem(d));
            map.set(d.cliente_id, arr);
          }
          setDocsCliente(map);
        }
      }
    };
    init();
  }, [fetchClientes]);

  // Situação automática (2026-12-24): o banco muda a situação quando a Passarinho lê o processo; a tela busca de novo ao
  // voltar para ela e a cada minuto, sem F5. Também traz os serviços em andamento e os indeferidos de cada cliente.
  const [lidasPf, setLidasPf] = useState<Map<string, SituacaoLida>>(new Map());
  const ultimaEscolha = useRef(0);
  useEffect(() => {
    let vivo = true, ultima = 0;
    const buscar = async () => {
      if (document.visibilityState !== "visible" || Date.now() - ultima < 10_000) return;
      const inicio = ultima = Date.now();
      const me = await usuarioAtual();
      if (!me?.id) return;
      const [procs, sits] = await Promise.all([
        supabase.from("processos_pf" as any).select("cliente_id,servico,status,descricao").not("status", "ilike", "deferid%"),
        supabase.from("declaracao_clientes").select("id,status,data_entrada_processo,data_deferimento").eq("owner_id", me.id),
      ]);
      if (!vivo) return;
      if (!procs.error && procs.data) setLidasPf(situacoesLidas(procs.data as any));
      // ele acabou de escolher à mão: esta leitura pode ser de antes da escolha
      if (sits.error || !sits.data || ultimaEscolha.current > inicio - 5_000) return;
      const novas = new Map((sits.data as any[]).map(r => [r.id as string, {
        status: (r.status ?? "doc") as ClienteStatus, dataEntradaProcesso: (r.data_entrada_processo ?? "") as string, dataDeferimento: (r.data_deferimento ?? "") as string,
      }]));
      const mudou = (c: Cliente) => {
        const n = novas.get(c.id);
        return !!n && (n.status !== (c.status ?? "doc") || n.dataEntradaProcesso !== (c.dataEntradaProcesso || "") || n.dataDeferimento !== (c.dataDeferimento || ""));
      };
      setClientes(prev => prev.some(mudou) ? prev.map(c => mudou(c) ? { ...c, ...novas.get(c.id)! } : c) : prev);
    };
    buscar();
    const relogio = setInterval(buscar, 60_000);
    window.addEventListener("focus", buscar);
    document.addEventListener("visibilitychange", buscar);
    return () => { vivo = false; clearInterval(relogio); window.removeEventListener("focus", buscar); document.removeEventListener("visibilitychange", buscar); };
  }, []);
  // o cliente com dois serviços andando aparece nos dois
  const negadoDe = (c: Cliente) => lidasPf.get(c.id)?.negados.get((c.status ?? "doc") as any); // "Indeferido", "Arquivado"…
  const estaNa = (c: Cliente, val: ClienteStatus) => ((c.status ?? "doc") === val && !negadoDe(c)) || !!lidasPf.get(c.id)?.andando.has(val as any);
  const faltaPagar = (c: Cliente, val = c.status ?? "doc") => !!lidasPf.get(c.id)?.pagar.has(val as any);
  const naEtapa = (c: Cliente, e: EtapaTopo) => clienteNaEtapa(c.status, lidasPf.get(c.id), e);

  const setC = (field: keyof ClienteForm, value: string) =>
    setFormCliente(prev => ({ ...prev, [field]: value }));

  const abrirNovoCliente = () => {
    fichaAgora.current.vez++;
    setEditandoId(null);
    setConferencia(null);
    setDocsPendentes(new Map());
    setFormCliente(EMPTY_CLIENTE);
    setMostrarClubeSection(false);
    setMostrarSenhaClubeForm(false);
    setDialogClienteOpen(true);
  };
  const datasAoAbrir = useRef({ ent: "", def: "" });
  const abrirEditarCliente = (c: Cliente) => {
    fichaAgora.current.vez++;
    setEditandoId(c.id);
    setConferencia(null);
    setDocsPendentes(new Map());
    const { id: _id, ...rest } = c;
    setFormCliente(rest);
    datasAoAbrir.current = { ent: c.dataEntradaProcesso || "", def: c.dataDeferimento || "" };
    const temClube = !!(c.nomeClube || c.loginClube || c.senhaClube);
    setMostrarClubeSection(temClube);
    if (temClube && !c.loginClube && c.cpf) rest.loginClube = c.cpf;
    setMostrarSenhaClubeForm(false);
    setDialogClienteOpen(true);
    fetchDocsCR(c.id);
  };
  const valoresConferir = { nome: formCliente.nome, nomeMae: formCliente.nomeMae, nomePai: formCliente.nomePai,
    dataNascimento: formCliente.dataNascimento, cpf: formCliente.cpf };
  const salvarCliente = async () => {
    if (!formCliente.nome) { toast({ title: "Preencha o Nome.", variant: "destructive" }); return; }
    // campo lido do documento com letra duvidosa e ainda não conferido: pergunta antes de salvar (2026-12-01)
    const falta = faltaConferir(conferencia, valoresConferir);
    if (falta && !window.confirm(`Ainda não conferido com o documento (letra duvidosa): ${falta}.\n\nConfira com o recorte do documento no quadro "Confira com o documento". Salvar assim mesmo?`)) {
      setConferenciaAberta(true);
      return;
    }
    setSavingCliente(true);
    const payload = {
      nome: formCliente.nome,
      rg: formCliente.rg,
      orgao_emissor: formCliente.orgaoEmissor,
      data_expedicao: formCliente.dataExpedicao,
      cpf: formCliente.cpf,
      nome_pai: formCliente.nomePai,
      nome_mae: formCliente.nomeMae,
      estado_civil: formCliente.estadoCivil,
      data_nascimento: formCliente.dataNascimento,
      local_nascimento: formCliente.localNascimento,
      uf_nascimento: formCliente.ufNascimento,
      endereco: formCliente.endereco,
      numero: formCliente.numero,
      complemento: formCliente.complemento,
      bairro: formCliente.bairro,
      cep: formCliente.cep,
      cidade: formCliente.cidade,
      estado: formCliente.estado,
      email: formCliente.email || null,
      telefone: formCliente.telefone || null,
      profissao: formCliente.profissao || null,
      ...(formCliente.tipo_ocupacao ? { tipo_ocupacao: formCliente.tipo_ocupacao } : {}),
      titulo_eleitor: (formCliente.tituloEleitor || "").trim() || null,
      genero: formCliente.genero || null,
      tipo_sanguineo: formCliente.tipoSanguineo || null,
      alergia: formCliente.alergia || null,
      alergias: formCliente.alergia === "sim" ? (formCliente.alergias || "").trim() || null : null,
      senha_gov: formCliente.senhaGov,
      data_entrada_processo: formCliente.dataEntradaProcesso || null,
      data_deferimento: formCliente.dataDeferimento || null,
      nome_clube: formCliente.nomeClube,
      login_clube: formCliente.loginClube,
      senha_clube: formCliente.senhaClube,
      responsavel: (r => r && r !== respPadrao ? r : null)(limparResponsavel(formCliente.responsavel)),
      status: formCliente.status ?? "doc",
      status2: formCliente.status2 ?? "doc",
      updated_at: new Date().toISOString(),
    };
    // devolve o id do cliente (o novo vem do insert, para os documentos pendentes irem para ele)
    const doSave = async (p: typeof payload): Promise<string | null> => {
      if (editandoId) {
        // a situação só muda pelo botão dela ou sozinha: a da ficha aberta pode estar velha
        const { status: _s, status2: _s2, ...resto } = p;
        // as datas também entram sozinhas: só grava as que ele mexeu nesta ficha
        const semSituacao: Partial<typeof resto> = { ...resto };
        if ((p.data_entrada_processo || "") === datasAoAbrir.current.ent) delete semSituacao.data_entrada_processo;
        if ((p.data_deferimento || "") === datasAoAbrir.current.def) delete semSituacao.data_deferimento;
        // .select("id") makes Supabase return the updated rows so we can detect 0-row silent failures
        const { data: updated, error } = await supabase
          .from("declaracao_clientes")
          .update(semSituacao as any)
          .eq("id", editandoId)
          .select("id");
        if (error) throw error;
        if (!updated || updated.length === 0) {
          // 0 rows updated: try adding missing columns then retry once
          await supabase.functions.invoke("run-migration", {
            body: { sql: "DO $$ BEGIN ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS complemento TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS local_nascimento TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS uf_nascimento TEXT NOT NULL DEFAULT 'AM'; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS nome_clube TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS login_clube TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS senha_clube TEXT NOT NULL DEFAULT ''; PERFORM pg_notify('pgrst', 'reload schema'); END $$;" },
          }).catch(() => {});
          await new Promise(r => setTimeout(r, 1500));
          const { data: retry, error: err2 } = await supabase
            .from("declaracao_clientes")
            .update(semSituacao as any)
            .eq("id", editandoId)
            .select("id");
          if (err2) throw err2;
          if (!retry || retry.length === 0) throw new Error("Sem permissão para atualizar este cliente. Verifique se você está logado corretamente.");
        }
        return editandoId;
      } else {
        const currentUser = await usuarioAtual();
        const ownerId = currentUser?.id ?? userId;
        const { data: novo, error } = await supabase.from("declaracao_clientes").insert({ ...p, owner_id: ownerId }).select("id").single();
        if (error) throw error;
        return (novo as { id?: string } | null)?.id ?? null;
      }
    };
    // Cliente novo salvo: manda os documentos que ficaram pendentes no cadastro
    // e os valores do Financeiro cadastrados no formulário (cliente novo ou edição)
    const mandarPendentes = async (id: string | null) => {
      if (id && finPendentes.length) {
        const erroFin = await salvarLancamentos(id, finPendentes);
        if (erroFin) sonnerToast.error("O cliente foi salvo, mas os valores do Financeiro não: " + erroFin);
        else setFinPendentes([]);
      }
      if (editandoId || !id || docsPendentes.size === 0) return;
      const tid = sonnerToast.loading(`Enviando ${docsPendentes.size} documento(s)...`);
      try { await enviarPendentes(id); } finally { sonnerToast.dismiss(tid); }
    };
    try {
      await mandarPendentes(await doSave(payload));
      setDialogClienteOpen(false);
      toast({ title: editandoId ? "Cliente atualizado!" : "Cliente cadastrado!" });
      await fetchClientes();
    } catch (e: unknown) {
      const errMsg: string = (e as any)?.message ?? "";
      // Column missing — apply migration + reload schema cache then retry
      if (errMsg.includes("complemento") || errMsg.includes("local_nascimento") || errMsg.includes("uf_nascimento") || errMsg.includes("nome_clube") || errMsg.includes("login_clube") || errMsg.includes("senha_clube") || errMsg.includes("email") || errMsg.includes("telefone") || (e as any)?.code === "42703") {
        try {
          await supabase.functions.invoke("run-migration", {
            body: { sql: "DO $$ BEGIN ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS complemento TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS local_nascimento TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS uf_nascimento TEXT NOT NULL DEFAULT 'AM'; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS nome_clube TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS login_clube TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS senha_clube TEXT NOT NULL DEFAULT ''; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS email TEXT; ALTER TABLE declaracao_clientes ADD COLUMN IF NOT EXISTS telefone TEXT; PERFORM pg_notify('pgrst', 'reload schema'); END $$;" },
          });
          // Wait for PostgREST schema cache to reload
          await new Promise(r => setTimeout(r, 2500));
          await mandarPendentes(await doSave(payload));
          setDialogClienteOpen(false);
          toast({ title: editandoId ? "Cliente atualizado!" : "Cliente cadastrado!" });
          await fetchClientes();
          return;
        } catch (e2: unknown) {
          toast({ title: "Erro ao salvar", description: (e2 as any)?.message ?? errMsg, variant: "destructive" });
          return;
        }
      }
      toast({ title: "Erro ao salvar", description: errMsg || "Erro desconhecido", variant: "destructive" });
    } finally {
      setSavingCliente(false);
    }
  };
  // Ctrl+S (ou Cmd+S) salva a ficha aberta (2026-12-23, o usuário pediu). Com outra janela por cima dela, não salva
  const aoCtrlS = useRef<() => void>(() => {});
  aoCtrlS.current = () => {
    const janelas = [...document.querySelectorAll('[role="dialog"][data-state="open"]')].filter(j => !j.closest("[data-radix-popper-content-wrapper]"));
    if (!savingCliente && janelas.length === 1) void salvarCliente();
  };
  useEffect(() => {
    if (!dialogClienteOpen) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return;
      e.preventDefault(); // senão o navegador abre "Salvar página"
      if (!e.repeat) aoCtrlS.current();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [dialogClienteOpen]);
  const excluirCliente = async (id: string, nome?: string) => {
    if (!confirm(`Excluir o cliente ${nome ? nome.toUpperCase() : ""}?\n\nIsso apaga o cadastro dele e não dá para desfazer.`)) return;
    const user = await usuarioAtual();
    if (!user?.id) return;
    const { error } = await supabase.from("declaracao_clientes").delete().eq("id", id).eq("owner_id", user.id);
    if (!error) setClientes(prev => prev.filter(c => c.id !== id));
  };

  const alterarStatus = async (id: string, status: ClienteStatus) => {
    ultimaEscolha.current = Date.now();
    // concluído à mão, sem data: fica a de hoje (se foi outro dia, ele troca na ficha)
    const semData = (status === "completo" || status === "deferido") && !clientes.find(c => c.id === id)?.dataDeferimento;
    const hoje = format(new Date(), "yyyy-MM-dd");
    setClientes(prev => prev.map(c => c.id === id ? { ...c, status, ...(semData ? { dataDeferimento: hoje } : {}) } : c));
    await supabase.from("declaracao_clientes").update({ status, ...(semData ? { data_deferimento: hoje } : {}) } as any).eq("id", id);
    if (semData) sonnerToast.info("Data de conclusão: hoje. Se foi em outro dia, mude na ficha do cliente.");
  };

  const alterarStatus2 = async (id: string, status2: ClienteStatus) => {
    setClientes(prev => prev.map(c => c.id === id ? { ...c, status2 } : c));
    await supabase.from("declaracao_clientes").update({ status2 }).eq("id", id);
  };

  // Opção global: folha sem logo/marca d'água
  const [semLogo, setSemLogo] = useState(false);

  // Diálogo 1 — Inquérito
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<FormData>(EMPTY_FORM);
  const set = (field: keyof FormData, value: string) => setForm(prev => ({ ...prev, [field]: value }));

  // Diálogo 2 — Acervo
  const [dialogAcervoOpen, setDialogAcervoOpen] = useState(false);

  // Diálogo 4 — DSA
  const [dialogDSAOpen, setDialogDSAOpen] = useState(false);

  // ── Contrato de assessoria ──
  const [dialogContratoOpen, setDialogContratoOpen] = useState(false);
  const [formContrato, setFormContrato] = useState<FormContrato>(novoFormContrato);
  const [contratado, setContratado] = useState<DadosContratado>(CONTRATADO_VAZIO);
  const [editandoContratado, setEditandoContratado] = useState(false);
  const [gerandoContrato, setGerandoContrato] = useState(false);
  const setFormC = <K extends keyof FormContrato>(k: K, v: FormContrato[K]) => setFormContrato(p => ({ ...p, [k]: v }));
  const setContratadoCampo = (k: keyof DadosContratado, v: string) => setContratado(p => ({ ...p, [k]: v }));

  // Contratado (contrato) / outorgado (procuração) da CONTA logada (2026-12-04: a procuração de outra conta saía com o
  // nome do dono do sistema): o admin usa os do app_config, como sempre; cada outra conta, os dela (marca_conta)
  const lerContratado = async (): Promise<Partial<DadosContratado> | undefined> => {
    if (await ehAdminDeVerdade()) {
      const { data } = await supabase.from("app_config" as any).select("valor").eq("chave", "contratado").maybeSingle();
      return (data as any)?.valor;
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return undefined;
    const { data } = await supabase.from("marca_conta" as any).select("contratado").eq("owner_id", user.id).maybeSingle();
    return (data as any)?.contratado ?? undefined;
  };

  const abrirContrato = async () => {
    setFormContrato(novoFormContrato()); setDialogContratoOpen(true);
    const salvo = await lerContratado();
    if (salvo?.nome) { setContratado({ ...CONTRATADO_VAZIO, ...salvo }); setEditandoContratado(false); }
    else { setContratado(CONTRATADO_VAZIO); setEditandoContratado(true); }
  };

  const salvarContratado = async () => {
    if (!contratado.nome.trim()) { alert("Preencha ao menos o nome do contratado."); return; }
    let error: { message: string } | null = null;
    if (await ehAdminDeVerdade()) {
      ({ error } = await supabase.from("app_config" as any)
        .upsert({ chave: "contratado", valor: contratado, updated_at: new Date().toISOString() }));
    } else {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { sonnerToast.error("Entre de novo no sistema."); return; }
      ({ error } = await supabase.from("marca_conta" as any).upsert({ owner_id: user.id, contratado, atualizado_em: new Date().toISOString() }));
    }
    if (error) { sonnerToast.error("Não foi possível salvar: " + error.message); return; }
    sonnerToast.success("Dados do contratado salvos.");
    setEditandoContratado(false);
  };

  const preencherContratante = (c: Cliente) => {
    setFormContrato(p => ({
      ...p,
      nome: (c.nome || "").toUpperCase(),
      estadoCivil: c.estadoCivil || "",
      profissao: c.profissao || "",
      cpf: c.cpf || "",
      rg: [c.rg, (c.orgaoEmissor || "").replace("-", "/")].filter(Boolean).join(" "),
      endereco: [c.endereco, c.numero ? `número ${c.numero}` : "", c.complemento, c.bairro].filter(Boolean).join(", "),
      cep: c.cep || "",
      cidadeUf: [c.cidade, c.estado].filter(Boolean).join("/"),
      telefone: c.telefone || "",
      email: c.email || "",
    }));
  };
  // ── Procuração (cliente → despachante) ──
  const [dialogProcOpen, setDialogProcOpen] = useState(false);
  const [formProc, setFormProc] = useState<FormProcuracao>(novoFormProcuracao);
  const [gerandoProc, setGerandoProc] = useState(false);
  const setFormP = <K extends keyof FormProcuracao>(k: K, v: FormProcuracao[K]) => setFormProc(p => ({ ...p, [k]: v }));
  const abrirProcuracao = async () => {
    setFormProc(novoFormProcuracao()); setDialogProcOpen(true);
    const salvo = await lerContratado();
    setContratado(salvo?.nome ? { ...CONTRATADO_VAZIO, ...salvo } : CONTRATADO_VAZIO);
  };
  const preencherOutorgante = (c: Cliente) => {
    setFormProc(p => ({
      ...p,
      nome: (c.nome || "").toUpperCase(),
      estadoCivil: c.estadoCivil || "",
      profissao: c.profissao || "",
      cpf: c.cpf || "",
      rg: [c.rg, (c.orgaoEmissor || "").replace("-", "/")].filter(Boolean).join(" "),
      endereco: [c.endereco, c.numero ? `número ${c.numero}` : "", c.complemento, c.bairro].filter(Boolean).join(", "),
      cep: c.cep || "",
      cidadeUf: [c.cidade, c.estado].filter(Boolean).join("/"),
      telefone: c.telefone || "",
      email: c.email || "",
    }));
  };
  const [formDSA, setFormDSA] = useState<FormDataDSA>(EMPTY_FORM_DSA);
  const setDSA = (field: keyof FormDataDSA, value: string) => setFormDSA(prev => ({ ...prev, [field]: value }));
  const [dsaTipo, setDsaTipo] = useState<"registro" | "aquisicao">("registro");
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [formAcervo, setFormAcervo] = useState<FormDataAcervo>(EMPTY_FORM_ACERVO);
  const setA = (field: keyof FormDataAcervo, value: string) => setFormAcervo(prev => ({ ...prev, [field]: value }));

  // Diálogo 3 — Residência
  const [dialogResOpen, setDialogResOpen] = useState(false);
  const [formRes, setFormRes] = useState<FormDataResidencia>(EMPTY_FORM_RES);
  const setR = (field: keyof FormDataResidencia, value: string) => setFormRes(prev => ({ ...prev, [field]: value }));
  // Declaração de Residência: CNH/RG arrastado preenche o Declarado (mesmo leitor do cadastro de cliente)
  const [lendoDocRes, setLendoDocRes] = useState<"" | "declarante" | "declarado">("");
  const [progressoDocRes, setProgressoDocRes] = useState("");
  // conferência da CNH/RG lida de cada um (recorte do documento e letras duvidosas — 2026-12-01)
  const [conferenciaRes, setConferenciaRes] = useState<{ declarante: EstadoConferencia | null; declarado: EstadoConferencia | null }>({ declarante: null, declarado: null });
  const valoresRes = (quem: "declarante" | "declarado") => quem === "declarante"
    ? { nome: formRes.nomeDeclarante, cpf: formRes.cpfDeclarante }
    : { nome: formRes.nomeDeclarado, cpf: formRes.cpfDeclarado, nomePai: formRes.nomePai, nomeMae: formRes.nomeMae };
  const importarDocRes = async (file: File, quem: "declarante" | "declarado") => {
    setLendoDocRes(quem);
    setProgressoDocRes("Abrindo documento...");
    try {
      const d = await lerDocumento(file, setProgressoDocRes);
      const novos: Partial<FormDataResidencia> = {};
      const sufixo = quem === "declarante" ? "Declarante" : "Declarado";
      if (d.nome) novos[`nome${sufixo}`] = d.nome;
      if (d.cpf) novos[`cpf${sufixo}`] = maskCpf(d.cpf);
      if (d.rg) novos[`rg${sufixo}`] = d.rgEhCpf ? maskCpf(d.rg) : maskRg(d.rg);
      if (d.orgaoEmissor) novos[`orgao${sufixo}`] = d.orgaoEmissor;
      // filiação só existe no declarado
      if (quem === "declarado" && d.nomePai) novos.nomePai = d.nomePai;
      if (quem === "declarado" && d.nomeMae) novos.nomeMae = d.nomeMae;
      const n = Object.keys(novos).length;
      if (n > 0) {
        setFormRes(prev => ({ ...prev, ...novos }));
        // conferência só dos campos que esta declaração usa (o declarante não tem filiação; ninguém tem nascimento aqui)
        const conferir = d.conferir ? { ...d.conferir } : undefined;
        if (conferir) {
          delete conferir.dataNascimento;
          if (quem === "declarante") { delete conferir.nomePai; delete conferir.nomeMae; }
        }
        setConferenciaRes(prev => ({ ...prev, [quem]: conferir && Object.keys(conferir).length ? {
          conferir, ok: [],
          lidos: { nome: novos[`nome${sufixo}`], cpf: novos[`cpf${sufixo}`], nomePai: novos.nomePai, nomeMae: novos.nomeMae },
        } : null }));
        const duvidosos = conferir ? Object.values(conferir).filter(c => c?.duvidas?.length).length : 0;
        sonnerToast.success(`✓ ${n} campo(s) do ${quem} preenchido(s) a partir do documento. Confira com o recorte do documento antes de gerar.`
          + (duvidosos ? ` ⚠️ ${duvidosos} campo(s) com letra duvidosa (em amarelo).` : "")
          + (d.orgaoEmissor ? "" : " Órgão emissor não encontrado no documento: confira à mão."));
      } else {
        sonnerToast.warning("Não consegui ler os dados. Envie o PDF original da CNH/RG ou uma foto mais nítida.");
      }
    } catch (err) {
      sonnerToast.error("Erro ao ler o documento: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setLendoDocRes("");
      setProgressoDocRes("");
    }
  };
  const [rgDataUrl, setRgDataUrl] = useState<string | null>(null);
  const [rgNome, setRgNome] = useState("");
  const [rgDataUrl2, setRgDataUrl2] = useState<string | null>(null);
  const [rgNome2, setRgNome2] = useState("");
  const [compDataUrl, setCompDataUrl] = useState<string | null>(null);
  const [compNome, setCompNome] = useState("");
  const rgInputRef = useRef<HTMLInputElement>(null);
  const rgInputRef2 = useRef<HTMLInputElement>(null);
  const compInputRef = useRef<HTMLInputElement>(null);

  // Diálogo 5 — Docs Emissão de CRAF
  const [dialogCrafOpen, setDialogCrafOpen] = useState(false);
  const [crafNome, setCrafNome] = useState("");
  const [notaFiscalUrl, setNotaFiscalUrl] = useState<string | null>(null);
  const [notaFiscalNome, setNotaFiscalNome] = useState("");
  const notaFiscalRef = useRef<HTMLInputElement>(null);
  const [autorizacaoCompraUrl, setAutorizacaoCompraUrl] = useState<string | null>(null);
  const [autorizacaoCompraNome, setAutorizacaoCompraNome] = useState("");
  const autorizacaoCompraRef = useRef<HTMLInputElement>(null);
  const [cnhCrafUrl, setCnhCrafUrl] = useState<string | null>(null);
  const [cnhCrafNome, setCnhCrafNome] = useState("");
  const cnhCrafRef = useRef<HTMLInputElement>(null);

  // Abre dialog via URL param ?open=inquerito|acervo|residencia|dsa|craf
  useEffect(() => {
    const open = searchParams.get("open");
    if (!open) return;
    if (open === "inquerito") { setForm(EMPTY_FORM); setDialogOpen(true); }
    else if (open === "acervo") { setFormAcervo(EMPTY_FORM_ACERVO); setDialogAcervoOpen(true); }
    else if (open === "residencia") { setFormRes(EMPTY_FORM_RES); setConferenciaRes({ declarante: null, declarado: null }); clearRg(); clearComp(); setDialogResOpen(true); }
    else if (open === "dsa") { setFormDSA(EMPTY_FORM_DSA); setDialogDSAOpen(true); }
    else if (open === "craf") { setCrafNome(""); clearNotaFiscal(); clearAutorizacaoCompra(); clearCnhCraf(); setDialogCrafOpen(true); }
    // "Cadastrar cliente" da tela Atendimento (WhatsApp, 2026-12-18): abre o cadastro já com o nome e o telefone
    else if (open === "cliente") {
      abrirNovoCliente();
      let d: { nome?: string; tel?: string } = {};
      try { d = JSON.parse(sessionStorage.getItem("novo_cliente_whats") || "{}"); } catch { /* sem dados */ }
      sessionStorage.removeItem("novo_cliente_whats");
      setFormCliente(p => ({ ...p, nome: String(d.nome || "").toUpperCase(), telefone: String(d.tel || "") }));
    }
    setSearchParams({}, { replace: true });
  }, [searchParams]);

  const lerAnexo = (file: File, setUrl: (v: string | null) => void, setName: (v: string) => void) => {
    setName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => setUrl(ev.target?.result as string);
    reader.readAsDataURL(file);
  };
  const clearRg = () => { setRgDataUrl(null); setRgNome(""); if (rgInputRef.current) rgInputRef.current.value = ""; };
  const clearRg2 = () => { setRgDataUrl2(null); setRgNome2(""); if (rgInputRef2.current) rgInputRef2.current.value = ""; };
  const clearComp = () => { setCompDataUrl(null); setCompNome(""); if (compInputRef.current) compInputRef.current.value = ""; };
  const clearNotaFiscal = () => { setNotaFiscalUrl(null); setNotaFiscalNome(""); if (notaFiscalRef.current) notaFiscalRef.current.value = ""; };
  const clearAutorizacaoCompra = () => { setAutorizacaoCompraUrl(null); setAutorizacaoCompraNome(""); if (autorizacaoCompraRef.current) autorizacaoCompraRef.current.value = ""; };
  const clearCnhCraf = () => { setCnhCrafUrl(null); setCnhCrafNome(""); if (cnhCrafRef.current) cnhCrafRef.current.value = ""; };

  return (
    <>
    {docPreview && (
      <DocPreviewModal url={docPreview.url} nome={docPreview.nome} onClose={() => { URL.revokeObjectURL(docPreview.url); setDocPreview(null); }} />
    )}
    <Dialog open={anotacoesAberta} onOpenChange={setAnotacoesAberta}>
      <DialogContent aria-describedby={undefined} className="max-w-[96vw] w-[96vw] h-[90vh] p-0 gap-0 overflow-y-auto">
        <DialogTitle className="sr-only">Anotações</DialogTitle>
        {anotacoesAberta && (
          <Suspense fallback={<div className="p-4 text-sm text-muted-foreground">Carregando…</div>}>
            <AnotacoesPagina />
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
    {ondeConsultar && <OndeConsultar onEscolher={consultarTodos} onFechar={() => setOndeConsultar(false)} />}
    {docsTodos && <DocsTodosModal nomeCliente={docsTodos.nome} docs={docsTodos.docs} onClose={() => setDocsTodos(null)} />}
    <div className="min-h-screen bg-background p-6">
      <div className="max-w-[1500px] mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <FileText className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Clientes Armas</h1>
            <p className="text-sm text-muted-foreground">Área restrita — Administradores e Moderadores</p>
          </div>
        </div>

        {/* ── Acesso rápido: Ferramentas ── */}
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2 uppercase tracking-wide">Ferramentas</p>
          <div className="flex flex-wrap gap-2">
            {[
              { label: "Inquérito Policial",            action: () => { setForm(EMPTY_FORM); setDialogOpen(true); } },
              { label: "Comp. 2º End. de Guarda",      action: () => { setFormAcervo(EMPTY_FORM_ACERVO); setDialogAcervoOpen(true); } },
              { label: "DSA",                           action: () => { setFormDSA(EMPTY_FORM_DSA); setDialogDSAOpen(true); } },
              { label: "Declaração de Residência",      action: () => { setFormRes(EMPTY_FORM_RES); setConferenciaRes({ declarante: null, declarado: null }); clearRg(); clearComp(); setDialogResOpen(true); } },
              { label: "Docs Emissão de CRAF",          action: () => { setCrafNome(""); clearNotaFiscal(); clearAutorizacaoCompra(); clearCnhCraf(); setDialogCrafOpen(true); } },
              { label: "Contrato de Assessoria",        action: () => { abrirContrato(); } },
              { label: "Procuração",                    action: () => { abrirProcuracao(); } },
              { label: "Juntar PDFs assinados",         action: () => setJuntar({ arquivos: [] }) },
            { label: "Imagem para PDF",               action: () => navigate("/imagem-para-pdf") },
            ].map(({ label, action }) => (
              <button
                key={label}
                type="button"
                onClick={action}
                className="flex items-center gap-1.5 rounded-full border border-border/60 bg-card px-3 py-1.5 text-xs font-medium hover:bg-primary/10 hover:border-primary/50 hover:text-primary transition-colors"
              >
                <Plus className="h-3 w-3" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Clientes cadastrados */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-y-2 pb-2">
            <button
              type="button"
              className="flex items-center gap-2 text-left flex-1 min-w-0"
              onClick={() => setMostrarClientes(v => !v)}
            >
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />Clientes Cadastrados
                {clientes.length > 0 && (
                  <span className="ml-1 text-xs font-normal bg-primary/10 text-primary rounded-full px-2 py-0.5">{clientes.length}</span>
                )}
              </CardTitle>
              <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform flex-shrink-0 ${mostrarClientes ? "rotate-180" : ""}`} />
            </button>
            <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto">
              {mostrarClientes && (
                <>
                  <Button
                    size="icon" variant="ghost"
                    className="h-8 w-8"
                    title={dadosVisiveis ? "Ocultar dados" : "Mostrar dados"}
                    onClick={() => setDadosVisiveis(v => !v)}
                  >
                    {dadosVisiveis ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                  <Button
                    size="icon" variant="ghost"
                    className="h-8 w-8"
                    title={viewMode === "grid" ? "Modo lista" : "Modo grade"}
                    onClick={toggleViewMode}
                  >
                    {viewMode === "grid" ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
                  </Button>
                  <Button
                    size="icon" variant={abaDashboard ? "default" : "ghost"}
                    className="h-8 w-8"
                    title="Dashboard de Documentos CR"
                    onClick={async () => {
                      if (!abaDashboard) {
                        for (const c of clientes) { fetchDocsCR(c.id); }
                      }
                      setAbaDashboard(o => !o);
                    }}
                  >
                    <BarChart2 className="h-4 w-4" />
                  </Button>
                </>
              )}
              {isAdmin && clientes.length > 0 && (
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 border-sky-400/40 text-sky-300" onClick={() => setOndeConsultar(true)}
                  title="A Passarinho consulta no Portal PF (e no Sinarm CAC) todos os clientes com processo em andamento">
                  <Search className="h-3.5 w-3.5" />Consultar todos os processos
                </Button>
              )}
              {/* caderneta em destaque (2026-12-18, o usuário pediu o símbolo da caderneta e uma cor) */}
              <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 border-amber-400/70 bg-amber-400/15 text-amber-300 font-semibold hover:bg-amber-400/25 hover:text-amber-200" onClick={() => setAnotacoesAberta(true)} title="Ver e escrever suas anotações">
                <NotebookPen className="h-4 w-4" />Anotações
              </Button>
              {clientes.length > 0 && (
                <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={exportarExcel} title="Exportar planilha Excel">
                  <Download className="h-3.5 w-3.5" />Exportar Excel
                </Button>
              )}
              <Button size="sm" className="h-8 text-xs gap-1.5" onClick={abrirNovoCliente}>
                <UserPlus className="h-3.5 w-3.5" />Cadastrar Cliente
              </Button>
            </div>
          </CardHeader>
          {mostrarClientes && (
            <CardContent>
              {clientes.length > 0 && (
                <>
                  <div className="relative mb-3">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Buscar por nome, CPF ou telefone (4 últimos números)..."
                      value={buscaCliente}
                      onChange={(e) => setBuscaCliente(e.target.value)}
                      className="pl-8 h-9"
                    />
                  </div>
                  {/* Uma linha só com as etapas; os serviços só aparecem na etapa clicada (2026-12-24, o usuário: seis caixas eram "muita informação") */}
                  <div className="mb-3 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {ETAPAS_TOPO.map(e => {
                        const n = e.id ? clientes.filter(c => naEtapa(c, e.id!)).length : clientes.length;
                        const marcado = filtroEtapa === e.id;
                        if ((e.id === "negado" || e.id === "pagar") && !n && !marcado) return null;
                        return (
                          <button key={e.nome} type="button" aria-pressed={marcado} title={e.dica}
                            onClick={() => { setFiltroEtapa(marcado ? null : e.id); setFiltroStatusBadge(null); }}
                            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${marcado ? `${e.cor} ring-1 ring-current` : "bg-muted/40 text-foreground hover:bg-muted"}`}>
                            {e.ponto && <span className={`h-2 w-2 rounded-full ${e.ponto}`} />}
                            {e.nome} <span className={marcado ? "" : "text-muted-foreground"}>{n}</span>
                          </button>
                        );
                      })}
                    </div>
                    {(filtroEtapa === "doc" || filtroEtapa === "analise") && (
                      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
                        <span className="mr-1 text-muted-foreground">Serviço:</span>
                        {GRUPOS_STATUS.flatMap(g => g.etapas.filter(e => e.cor === COR_ETAPA[filtroEtapa]).map(e => {
                          const grupo = clientes.filter(c => estaNa(c, e.status) && !faltaPagar(c, e.status));
                          const marcado = filtroStatusBadge === e.status;
                          if (!grupo.length && !marcado) return null;
                          const hoje = new Date(); hoje.setHours(0,0,0,0);
                          const nomes = grupo.map(c => {
                            if (!c.dataEntradaProcesso) return c.nome;
                            const ini = new Date(c.dataEntradaProcesso); ini.setHours(0,0,0,0);
                            return `${c.nome} (${Math.round((hoje.getTime() - ini.getTime()) / 86400000)}d)`;
                          }).join("\n");
                          return (
                            <button key={e.status} type="button" title={nomes} aria-pressed={marcado}
                              onClick={() => setFiltroStatusBadge(prev => prev === e.status ? null : e.status)}
                              className={`rounded-md px-2 py-0.5 ${marcado ? `${e.cor} font-semibold ring-1 ring-current` : "text-foreground hover:bg-muted"}`}>
                              {g.servico} <span className={marcado ? "" : "text-muted-foreground"}>{grupo.length}</span>
                            </button>
                          );
                        }))}
                      </div>
                    )}
                  </div>
                  {[...responsaveis.keys()].some(n => n !== respPadrao) && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-3">
                      <span className="text-[10px] text-muted-foreground">Responsável:</span>
                      {[...(respPadrao ? [] : [["", { cor: "border border-border text-foreground", n: clientes.filter(c => !respDe(c)).length }] as const]), ...responsaveis].map(([nome, r]) => (
                        <button key={nome} type="button" onClick={() => setFiltroResponsavel(respAtivo === nome ? null : nome)}
                          title={respAtivo === nome ? "Mostrar todos de novo" : nome ? `Ver só os clientes de ${nome}` : "Ver só os seus clientes"}
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition-all ${r.cor} ${respAtivo === nome ? "ring-2 ring-white/70" : "opacity-85 hover:opacity-100"}`}>
                          {nome || "Meus"}: {r.n}
                        </button>
                      ))}
                    </div>
                  )}
                  {clientes.some(ehLink) && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-3">
                      <span className="text-[10px] text-muted-foreground">Origem:</span>
                      {([["meus", "Meus clientes"], ["link", "🔗 Pelo link"]] as const).map(([k, lbl]) => {
                        const n = clientes.filter(c => k === "link" ? ehLink(c) : !ehLink(c)).length;
                        return (
                          <button key={k} type="button" onClick={() => setFiltroOrigem(filtroOrigem === k ? null : k)}
                            title={k === "link" ? "Clientes que vieram pela carteira (CAC em Dia)" : "Os seus clientes de assessoria"}
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-all ${k === "link" ? "border-sky-500/40 bg-sky-500/10 text-sky-300" : "border-border text-foreground"} ${filtroOrigem === k ? "ring-2 ring-white/70" : "opacity-85 hover:opacity-100"}`}>
                            {lbl}: {n}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
              {erroClientes && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-yellow-500/50 bg-yellow-500/10 p-3 text-sm">
                  <span>⚠️ Não deu para buscar os clientes agora. <b>Nada foi apagado.</b> Tente de novo ou saia e entre no site.</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => fetchClientes()}>Tentar de novo</Button>
                </div>
              )}
              {loadingClientes && clientes.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">Carregando clientes...</p>
              ) : clientes.length === 0 && erroClientes ? null : clientes.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">
                  Nenhum cliente cadastrado. Cadastre clientes para preencher declarações automaticamente.
                </p>
              ) : abaDashboard ? (
                /* ── Dashboard Documentos CR ── */
                <div className="overflow-x-auto rounded-xl border border-border/40">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border/40 bg-muted/30">
                        <th className="text-left px-3 py-2 font-semibold text-muted-foreground min-w-[160px] sticky left-0 bg-muted/30">Cliente</th>
                        <th className="px-2 py-2 font-semibold text-center text-muted-foreground min-w-[40px]">OK</th>
                        {DOCS_CR.map((d, i) => (
                          <th key={d.id} className="px-1 py-2 text-center min-w-[28px]" title={d.label}>
                            <span className="text-[10px] text-muted-foreground font-bold">{i + 1}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...clientes].filter(c => casaComBusca(c.nome, c.cpf, buscaCliente, c.telefone)  && doResponsavel(c) && daOrigem(c)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map(c => {
                        const docs = docsCliente.get(c.id) ?? [];
                        const ok = qtdDocsCR(docs);
                        const cor = ok === DOCS_CR.length ? "text-green-400" : ok > 0 ? "text-yellow-400" : "text-muted-foreground";
                        return (
                          <tr key={c.id} className="border-b border-border/20 hover:bg-muted/10">
                            <td className="px-3 py-2 font-semibold truncate max-w-[200px] sticky left-0 bg-card">{c.nome}</td>
                            <td className={`px-2 py-2 text-center font-bold ${cor}`}>{ok}/{DOCS_CR.length}</td>
                            {DOCS_CR.map(d => {
                              const item = docs.find(x => x.tipo === d.id);
                              return (
                                <td key={d.id} className="px-1 py-2 text-center">
                                  {item
                                    ? <a href={item.fileUrl} target="_blank" rel="noopener noreferrer" title={`${rotuloDocCR(d, item.fileName)} — ${item.fileName}`}><FileCheck2 className="h-3.5 w-3.5 text-green-400 mx-auto" /></a>
                                    : <FileX2 className="h-3.5 w-3.5 text-red-400/40 mx-auto" />}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <div className="px-3 py-2 border-t border-border/20 bg-muted/10">
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {DOCS_CR.map((d, i) => (
                        <span key={d.id} className="text-[10px] text-muted-foreground"><span className="font-bold text-foreground">{i + 1}</span> — <IconeDocCR id={d.id} className="h-3.5 w-3.5 mr-1" />{d.label}{d.tag ? <span className="text-amber-400/70 ml-1">({d.tag})</span> : ""}</span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : viewMode === "grid" ? (
                /* sempre 4 por linha no computador: a ficha encolhe com a janela (2026-12-29, o usuário mexia no zoom para caber) */
                <div className="grade-fichas grid gap-3">
                  {[...clientes].filter(c => casaComBusca(c.nome, c.cpf, buscaCliente, c.telefone)  && doResponsavel(c) && daOrigem(c) && (!filtroEtapa || naEtapa(c, filtroEtapa)) && (!filtroStatusBadge || estaNa(c, filtroStatusBadge))).sort(ordemDosClientes).map(c => (
                    <ArrastarArquivo key={c.id} varios aceitar=".pdf,application/pdf,image/*" onArquivos={fs => soltarNoCliente(c, fs)}
                      className="ficha-cliente rounded-2xl border border-border bg-card overflow-hidden shadow-lg">

                      {/* Responsável (outro despachante): faixa com o nome, na frente de tudo (2026-12-23, o usuário pediu) */}
                      {respDe(c) && (
                        <div title={`Responsável: ${respDe(c)}`}
                          className={`px-3 py-1 text-xs font-bold tracking-wide truncate ${responsaveis.get(respDe(c))?.cor}`}>{respDe(c)}</div>
                      )}
                      {ehLink(c) && <div className="px-3 py-1 text-[10px] font-bold tracking-wide bg-sky-500/15 text-sky-300">🔗 PELO LINK (CARTEIRA)</div>}
                      {/* Cabeçalho: logo (linha 1) + nome (linha 2) */}
                      <div className="pl-0 pr-2 pt-2 pb-2">
                        {/* Linha 1: logo+status juntos (esquerda) | editar/excluir (direita) */}
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-0 min-w-0">
                            <svg viewBox="0 0 78 36" width="78" height="28" fill="none" xmlns="http://www.w3.org/2000/svg" className="ficha-logo flex-shrink-0">
                              <circle cx="18" cy="18" r="16"  stroke="#e5e7eb" strokeWidth="1.5"/>
                              <circle cx="18" cy="18" r="10"  stroke="#e5e7eb" strokeWidth="1.5"/>
                              <circle cx="18" cy="18" r="3.5" fill="#e5e7eb"/>
                              <line x1="18" y1="1"  x2="18" y2="7"   stroke="#e5e7eb" strokeWidth="1.5"/>
                              <line x1="18" y1="29" x2="18" y2="35"  stroke="#e5e7eb" strokeWidth="1.5"/>
                              <line x1="1"  y1="18" x2="7"   y2="18" stroke="#e5e7eb" strokeWidth="1.5"/>
                              <line x1="29" y1="18" x2="35"  y2="18" stroke="#e5e7eb" strokeWidth="1.5"/>
                              <text x="40" y="17" fontSize="11" fill="white" fontWeight="bold" fontFamily="Arial" letterSpacing="0.5">SINARM</text>
                              <text x="40" y="29" fontSize="9"  fill="#9ca3af" fontWeight="600" fontFamily="Arial" letterSpacing="1">CAC</text>
                            </svg>
                          </div>
                          <div className="ficha-icones flex items-center gap-0 flex-shrink-0">
                            <Button variant="ghost" size="icon" className="h-7 w-6 text-muted-foreground hover:text-primary" title="Compartilhar dados" onClick={() => {
                              navigator.clipboard.writeText(textoCompartilhar(c));
                              sonnerToast.success("Dados copiados!");
                            }}>
                              <Share2 className="h-3.5 w-3.5" />
                            </Button>
                            <BotaoWhatsApp nome={c.nome} telefone={c.telefone} onSemTelefone={() => abrirEditarCliente(c)} />
                            {podeAbrirPasta(isAdmin) && <BotaoPasta nome={c.nome} />}
                            <BotaoAcompanhamento clienteId={c.id} codigo={c.codigoAcompanhamento} carteira={codigoCarteira[carteiraDo(c.cpf) ?? ""]} nome={c.nome} telefone={c.telefone} />
                            <BotaoCarteira carteiraId={carteiraDo(c.cpf)} codigo={codigoCarteira[carteiraDo(c.cpf) ?? ""]} clienteId={c.id} />
                            <Button variant="ghost" size="icon" className="h-7 w-6" title="Editar" onClick={() => abrirEditarCliente(c)}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon" className="h-7 w-6 text-destructive hover:text-destructive" title="Excluir cliente" onClick={() => excluirCliente(c.id, c.nome)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                        <p className="text-xs font-bold uppercase tracking-wide truncate mt-1 pl-3">{c.nome}</p>
                        <div className="mt-1 mb-1.5 pl-3 flex flex-wrap items-center gap-1">
                          <SeletorSituacao completo negado={negadoDe(c)} pagar={faltaPagar(c)} status={c.status ?? "doc"} onEscolher={v => alterarStatus(c.id, v)} />
                          <OutrasSituacoes status={c.status ?? "doc"} lida={lidasPf.get(c.id)} />
                        </div>
                      </div>

                      <div className="pl-3 pr-3 pb-2 flex flex-col gap-0.5">
                        {c.cpf && (
                          <div className="flex items-center justify-between">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="text-[9px] text-muted-foreground uppercase tracking-wider flex-shrink-0">CPF</span>
                              <span className="text-xs font-mono font-semibold truncate">
                                {dadosVisiveis ? c.cpf : "•••.•••.•••-••"}
                              </span>
                            </div>
                            <CopyButton value={c.cpf} />
                          </div>
                        )}
                        {c.senhaGov && (
                          <div className="flex items-center justify-between">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="text-[9px] text-muted-foreground uppercase tracking-wider flex-shrink-0">SENHA</span>
                              <span className="text-xs font-mono font-semibold truncate">
                                {dadosVisiveis ? c.senhaGov : "••••••••"}
                              </span>
                            </div>
                            <CopyButton value={c.senhaGov} />
                          </div>
                        )}
                        {avisoGov(c)}
                        {c.rg && (
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[9px] text-muted-foreground uppercase tracking-wider flex-shrink-0">RG</span>
                            <span className="text-xs font-mono font-semibold">
                              {dadosVisiveis ? c.rg : "•••••••-•"}
                            </span>
                          </div>
                        )}
                        {c.dataNascimento && (
                          <div className="flex items-center justify-between">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="text-[9px] text-muted-foreground uppercase tracking-wider flex-shrink-0">NASC.</span>
                              <span className="text-xs font-mono font-semibold text-yellow-400">
                                {dadosVisiveis ? formatDate(c.dataNascimento) : "••/••/••••"}
                              </span>
                            </div>
                            <CopyButton value={formatDate(c.dataNascimento)} />
                          </div>
                        )}
                        {(c.dataEntradaProcesso || c.dataDeferimento) && (
                          <div className="flex flex-wrap items-center gap-x-1.5 border-t border-white/5 pt-1 mt-0.5">
                            {c.dataEntradaProcesso && (
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] text-muted-foreground uppercase tracking-wider">ENT.</span>
                                <span className="text-xs font-mono font-semibold text-blue-400">{formatDate(c.dataEntradaProcesso)}</span>
                              </div>
                            )}
                            {c.dataEntradaProcesso && (
                              <>
                                <span className="text-muted-foreground/30 text-xs select-none">|</span>
                                <span className="text-xs font-bold text-red-400">
                                  {c.dataDeferimento
                                    ? differenceInDays(parseISO(c.dataDeferimento), parseISO(c.dataEntradaProcesso))
                                    : differenceInDays(new Date(), parseISO(c.dataEntradaProcesso))}d
                                </span>
                                {c.dataDeferimento && <span className="text-muted-foreground/30 text-xs select-none">|</span>}
                              </>
                            )}
                            {c.dataDeferimento && (
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] text-muted-foreground uppercase tracking-wider">CONCL.</span>
                                <span className="text-xs font-mono font-semibold text-green-400">{formatDate(c.dataDeferimento)}</span>
                              </div>
                            )}
                          </div>
                        )}
                        {c.nomeClube && (
                          <div className="flex items-center gap-1.5 border-t border-white/5 pt-1 mt-0.5">
                            <Trophy className="h-3 w-3 text-yellow-400/70 flex-shrink-0" />
                            <span className="text-[9px] font-semibold text-yellow-400/80 uppercase tracking-wide truncate">{c.nomeClube}</span>
                          </div>
                        )}
                        {(() => {
                          const docs = docsCliente.get(c.id) ?? [];
                          const ok = qtdDocsCR(docs);
                          const total = DOCS_CR.length;
                          const cor = ok === total ? "border-green-500/40 text-green-400" : ok > 0 ? "border-yellow-500/40 text-yellow-400" : "border-border/30 text-muted-foreground";
                          const faltam = DOCS_CR.map((d, i) => ({ ...d, num: i + 1 })).filter(d => !docs.some(x => x.tipo === d.id));
                          const semRg = !docs.some(x => (x.tipo as string) === DOC_IDENT.id);
                          return (
                            <div className="border-t border-white/5 pt-1 mt-0.5 flex items-center gap-1.5 flex-wrap">
                              {/* O que falta, sem abrir a ficha; a falta só aparece depois do clique (2026-12-23, o usuário pediu) */}
                              <Popover>
                                <PopoverTrigger asChild>
                                  <button type="button" title="Clique: quais documentos faltam. Botão direito: abrir os documentos para conferir"
                                    onContextMenu={e => { e.preventDefault(); verTodosDocs(c.id, c.nome); }}
                                    className="flex items-center gap-1 rounded-full border border-primary/40 text-primary px-2 py-0.5 text-[9px] font-semibold hover:opacity-100 opacity-80 transition-opacity">
                                    <Search className="h-2.5 w-2.5" />
                                    Consultar
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent side="right" align="start" className="w-72 p-2">
                                  <p className="text-[10px] font-bold text-muted-foreground mb-2 uppercase tracking-wider">{faltam.length ? "Documentos que faltam" : "Documentos do CR completos"} — {c.nome}</p>
                                  <div className="space-y-1">
                                    {faltam.map(d => (
                                      <div key={d.id} className="flex items-start gap-1.5">
                                        <span className="text-[10px] text-muted-foreground w-4 text-right flex-shrink-0">{d.num}</span>
                                        <IconeDocCR id={d.id} className="h-3.5 w-3.5 flex-shrink-0" />
                                        <span className="text-[11px] leading-tight text-red-200">{d.label}
                                          {d.id === "comp_2_end" && <span className="text-muted-foreground"> (só se o acervo ficar em outro endereço)</span>}</span>
                                      </div>
                                    ))}
                                    {semRg && (
                                      <p className={`text-[10px] text-muted-foreground ${faltam.length ? "border-t border-border/40 pt-1" : ""}`}>Também não tem o RG / CNH (não conta nos {total}).</p>
                                    )}
                                  </div>
                                </PopoverContent>
                              </Popover>
                              {/* Login PF (2026-11-26): abre o Portal PF na janela anônima já entrando na conta gov do cliente */}
                              <button type="button" onClick={() => loginPortalPf(c)}
                                title="Abrir o Portal PF já entrando na conta gov deste cliente (pela Passarinho, na janela anônima)"
                                className="flex items-center gap-1 rounded-full border border-sky-400/40 text-sky-300 px-2 py-0.5 text-[9px] font-semibold hover:opacity-100 opacity-80 transition-opacity order-2">
                                <LogIn className="h-2.5 w-2.5" />
                                Login PF
                              </button>
                              <Popover>
                                <PopoverTrigger asChild>
                                  <button type="button" className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold hover:opacity-100 opacity-80 transition-opacity ${cor}`}>
                                    <FileText className="h-2.5 w-2.5" />
                                    Docs CR {ok}/{total}
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent side="right" align="start" className="w-72 p-2">
                                  <p className="text-[10px] font-bold text-muted-foreground mb-2 uppercase tracking-wider">Documentos CR — {c.nome}</p>
                                  <div className="space-y-0.5">
                                    {DOCS_CR.map((d, i) => {
                                      const item = docs.find(x => x.tipo === d.id);
                                      return (
                                        <div key={d.id} className="flex items-center gap-1.5">
                                          <span className="text-[9px] text-muted-foreground w-4 text-right flex-shrink-0">{i + 1}</span>
                                          {item
                                            ? <FileCheck2 className="h-3 w-3 text-green-400 flex-shrink-0" />
                                            : <FileX2 className="h-3 w-3 text-red-400/50 flex-shrink-0" />}
                                          <IconeDocCR id={d.id} className="h-3.5 w-3.5" />
                                          <span className={`text-[10px] leading-tight ${item ? "text-green-300" : "text-foreground/60"}`}>{rotuloDocCR(d, item?.fileName)}</span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </PopoverContent>
                              </Popover>
                            </div>
                          );
                        })()}
                      </div>
                    </ArrastarArquivo>
                  ))}
                </div>
              ) : (
                /* ── Modo Lista ── */
                <div className="overflow-x-auto rounded-xl border border-border">
                <div className="min-w-[720px] divide-y divide-border">
                  {/* Cabeçalho da tabela */}
                  <div className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-x-3 items-center px-3 py-1.5 bg-muted/40">
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Nome</span>
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider w-32 text-center">CPF / Senha</span>
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider w-20 text-center">RG</span>
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider w-28 text-center">Status</span>
                    <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider w-44 text-center">Ações</span>
                  </div>
                  {[...clientes].filter(c => casaComBusca(c.nome, c.cpf, buscaCliente, c.telefone)  && doResponsavel(c) && daOrigem(c) && (!filtroEtapa || naEtapa(c, filtroEtapa)) && (!filtroStatusBadge || estaNa(c, filtroStatusBadge))).sort(ordemDosClientes).map(c => (
                    <ArrastarArquivo key={c.id} varios aceitar=".pdf,application/pdf,image/*" onArquivos={fs => soltarNoCliente(c, fs)}
                      className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-x-3 items-center px-3 py-2 hover:bg-muted/20 transition-colors">
                      {/* Nome */}
                      <div className="min-w-0">
                        {respDe(c) && (
                          <span title={`Responsável: ${respDe(c)}`}
                            className={`inline-block max-w-full truncate rounded px-1.5 py-0.5 mb-0.5 text-[10px] font-bold ${responsaveis.get(respDe(c))?.cor}`}>{respDe(c)}</span>
                        )}
                        <p className="text-xs font-bold uppercase truncate">{c.nome}{ehLink(c) && <span className="ml-1.5 align-middle rounded border border-sky-500/40 bg-sky-500/10 px-1 text-[9px] font-semibold text-sky-300">🔗 link</span>}</p>
                      </div>

                      {/* CPF + Senha + Nasc */}
                      <div className="w-32 flex flex-col gap-0.5">
                        {c.cpf && (
                          <div className="flex items-center gap-1">
                            <span className="text-[9px] text-muted-foreground uppercase w-9 flex-shrink-0">CPF</span>
                            <span className="text-[10px] font-mono font-semibold truncate">
                              {dadosVisiveis ? c.cpf : "•••.•••-••"}
                            </span>
                            <CopyButton value={c.cpf} />
                          </div>
                        )}
                        {c.senhaGov && (
                          <div className="flex items-center gap-1">
                            <span className="text-[9px] text-muted-foreground uppercase w-9 flex-shrink-0">SENHA</span>
                            <span className="text-[10px] font-mono font-semibold truncate">
                              {dadosVisiveis ? c.senhaGov : "••••••••"}
                            </span>
                            <CopyButton value={c.senhaGov} />
                          </div>
                        )}
                        {avisoGov(c)}
                        {c.dataNascimento && (
                          <div className="flex items-center gap-1">
                            <span className="text-[9px] text-muted-foreground uppercase w-9 flex-shrink-0">NASC.</span>
                            <span className="text-[10px] font-mono font-semibold text-yellow-400">
                              {dadosVisiveis ? formatDate(c.dataNascimento) : "••/••/••••"}
                            </span>
                            <CopyButton value={formatDate(c.dataNascimento)} />
                          </div>
                        )}
                        {(c.dataEntradaProcesso || c.dataDeferimento) && (
                          <div className="flex items-center gap-2 border-t border-white/5 pt-0.5 mt-0.5">
                            {c.dataEntradaProcesso && (
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] text-muted-foreground uppercase">ENT.</span>
                                <span className="text-[10px] font-mono font-semibold text-blue-400">{formatDate(c.dataEntradaProcesso)}</span>
                              </div>
                            )}
                            {c.dataEntradaProcesso && (
                              <>
                                <span className="text-muted-foreground/30 text-[10px] select-none">|</span>
                                <span className="text-[10px] font-bold text-red-400">
                                  {c.dataDeferimento
                                    ? differenceInDays(parseISO(c.dataDeferimento), parseISO(c.dataEntradaProcesso))
                                    : differenceInDays(new Date(), parseISO(c.dataEntradaProcesso))}d
                                </span>
                                {c.dataDeferimento && <span className="text-muted-foreground/30 text-[10px] select-none">|</span>}
                              </>
                            )}
                            {c.dataDeferimento && (
                              <div className="flex items-center gap-1">
                                <span className="text-[9px] text-muted-foreground uppercase">CONCL.</span>
                                <span className="text-[10px] font-mono font-semibold text-green-400">{formatDate(c.dataDeferimento)}</span>
                              </div>
                            )}
                          </div>
                        )}
                        {c.nomeClube && (
                          <div className="flex items-center gap-1.5 border-t border-white/5 pt-0.5 mt-0.5">
                            <Trophy className="h-3 w-3 text-yellow-400/70 flex-shrink-0" />
                            <span className="text-[9px] font-semibold text-yellow-400/80 uppercase tracking-wide truncate">{c.nomeClube}</span>
                          </div>
                        )}
                      </div>

                      {/* RG */}
                      <div className="w-20 text-center">
                        {c.rg && (
                          <span className="text-[10px] font-mono font-semibold">
                            {dadosVisiveis ? c.rg : "•••••-•"}
                          </span>
                        )}
                      </div>

                      {/* Status pills */}
                      <div className="w-28 flex flex-wrap items-center gap-1 justify-center">
                        <SeletorSituacao negado={negadoDe(c)} pagar={faltaPagar(c)} status={c.status ?? "doc"} onEscolher={v => alterarStatus(c.id, v)} />
                        <OutrasSituacoes curto status={c.status ?? "doc"} lida={lidasPf.get(c.id)} />
                      </div>

                      {/* Ações */}
                      <div className="w-44 flex items-center gap-0.5 justify-center">
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-primary" title="Compartilhar dados" onClick={() => {
                          navigator.clipboard.writeText(textoCompartilhar(c));
                          sonnerToast.success("Dados copiados!");
                        }}>
                          <Share2 className="h-3 w-3" />
                        </Button>
                        <BotaoWhatsApp nome={c.nome} telefone={c.telefone} onSemTelefone={() => abrirEditarCliente(c)} pequeno />
                        {podeAbrirPasta(isAdmin) && <BotaoPasta nome={c.nome} pequeno />}
                        <BotaoAcompanhamento clienteId={c.id} codigo={c.codigoAcompanhamento} carteira={codigoCarteira[carteiraDo(c.cpf) ?? ""]} nome={c.nome} telefone={c.telefone} pequeno />
                        <BotaoCarteira carteiraId={carteiraDo(c.cpf)} codigo={codigoCarteira[carteiraDo(c.cpf) ?? ""]} clienteId={c.id} pequeno />
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => abrirEditarCliente(c)}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" onClick={() => excluirCliente(c.id, c.nome)}>
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </ArrastarArquivo>
                  ))}
                </div>
                </div>
              )}
            </CardContent>
          )}
        </Card>

      </div>

      {/* ── Dialog: Cadastro de Cliente ── */}
      <Dialog open={dialogClienteOpen} onOpenChange={setDialogClienteOpen}>
        <DialogContent
          // minmax(0,1fr): nome de arquivo comprido não alarga a janela (cortava a lixeira e o enviar dos documentos)
          // letras dos campos preenchidos mais fortes (2026-11-24: conferir lado a lado com o Portal PF)
          className="[&>button.absolute]:z-20 max-w-2xl max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)] [&_input]:font-semibold [&_input]:text-[15px] [&_input]:text-white [&_input::placeholder]:font-normal [&_input::placeholder]:text-muted-foreground [&_button[role=combobox]]:font-semibold [&_button[role=combobox]]:text-[15px]"
          onInteractOutside={e => e.preventDefault()}
          // Arquivo solto fora da área de importar: o navegador abriria o arquivo e o formulário seria perdido
          onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = "none"; }}
          onDrop={e => e.preventDefault()}
        >
          {/* fica parado em cima enquanto a ficha rola, com o salvar sempre à mão (2026-12-23, o usuário pediu) */}
          <DialogHeader className="sticky -top-6 z-10 -mx-6 -mt-6 border-b border-border/40 bg-background px-6 py-3 pr-14">
            <div className="flex items-center justify-between gap-3">
              <DialogTitle className="text-sm flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-primary" />
                {editandoId ? "Editar Cliente" : "Cadastrar Cliente"}
              </DialogTitle>
              <Button type="button" size="sm" className="h-8 text-xs gap-1.5" onClick={salvarCliente} disabled={savingCliente} title="Salvar (Ctrl+S)">
                <Check className="h-3.5 w-3.5" />{savingCliente ? "Salvando..." : editandoId ? "Salvar Alterações" : "Cadastrar"}
              </Button>
            </div>
          </DialogHeader>
          {/* ── Documentos CR (no cadastro novo, ficam pendentes e vão junto ao salvar) ── */}
          {(
            <div className="mt-1">
              <input ref={docUploadRef} type="file" accept=".pdf,.jpg,.jpeg,.png" multiple className="hidden"
                onChange={e => {
                  const fs = Array.from(e.target.files ?? []);
                  if (fs.length && docUploadTipo) enviarJuntosDocCR(docUploadTipo, fs, subTipoPendente || undefined);
                  e.target.value = "";
                  setSubTipoPendente("");
                }} />
              <input ref={docLoteRef} type="file" accept=".pdf,.jpg,.jpeg,.png" multiple className="hidden"
                onChange={e => {
                  if (e.target.files) uploadEmLote(e.target.files);
                  e.target.value = "";
                }} />
              <button type="button"
                className="w-full flex items-center justify-between rounded-lg border border-dashed border-primary/40 px-3 py-2 text-xs text-primary hover:border-primary/80 transition-colors"
                onClick={() => setAbaDocsForm(o => !o)}>
                <span className="flex items-center gap-1.5 font-semibold">
                  <FileText className="h-3.5 w-3.5" />
                  Documentos CR
                  {(() => {
                    const ok = editandoId ? qtdDocsCR(docsCliente.get(editandoId) ?? []) : docsPendentes.size;
                    return ok > 0 ? <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${ok === DOCS_CR.length ? "bg-green-500/20 text-green-400" : "bg-yellow-500/20 text-yellow-400"}`}>{ok}/{DOCS_CR.length}</span> : null;
                  })()}
                </span>
                {abaDocsForm ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {abaDocsForm && (
                <div className="mt-2 space-y-1 rounded-lg border border-border/40 bg-muted/10 p-2">
                  {/* Envio em lote (clique ou arraste os arquivos para cá) */}
                  <button type="button" disabled={uploadingLote}
                    className={`w-full flex items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-[11px] transition-colors disabled:opacity-50 mb-2 ${arrastandoDocCR === "lote" ? "border-primary bg-primary/15 text-primary" : "border-primary/30 text-primary/70 hover:border-primary/60 hover:text-primary hover:bg-primary/5"}`}
                    onClick={() => docLoteRef.current?.click()}
                    onDragOver={e => arrastarSobreDocCR(e, "lote")} onDragLeave={sairDoArrasteDocCR} onDrop={e => soltarDocCR(e, "lote")}>
                    <Upload className="h-3 w-3" />
                    {uploadingLote ? "Enviando..." : arrastandoDocCR === "lote" ? "Solte os arquivos aqui (detecção automática)"
                      : "Enviar vários arquivos de uma vez: clique ou arraste (detecção automática)"}
                  </button>
                  {editandoId && qtdDocsCR(docsCliente.get(editandoId) ?? []) > 0 && (
                    <button type="button"
                      className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-blue-400/40 px-3 py-2 text-[11px] font-semibold text-blue-300 hover:bg-blue-400/10 mb-2"
                      onClick={() => verTodosDocs(editandoId, formCliente.nome)}>
                      <Eye className="h-3.5 w-3.5" /> Ver todos os documentos de uma vez
                    </button>
                  )}
                  <p className="px-1 pb-1 text-[10px] text-muted-foreground">Dois ou mais PDFs para o mesmo documento (ex.: habitualidade de clubes diferentes)? Escolha ou arraste todos juntos nele: o site mostra as páginas para você conferir a ordem e junta em um PDF só.</p>
                  {DOCS_FICHA.map(doc => {
                    const item = editandoId ? (docsCliente.get(editandoId) ?? []).find(d => d.tipo === doc.id) : undefined;
                    const pendente = editandoId ? undefined : docsPendentes.get(doc.id);
                    const uploading = uploadingDocTipo === doc.id;
                    const alvo = arrastandoDocCR === doc.id;
                    return (
                      <Fragment key={doc.id}>
                      <div
                        className={`flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors ${alvo ? "bg-primary/15 border border-primary ring-1 ring-primary/40" : item ? "bg-green-500/10 border border-green-500/20" : pendente ? "bg-amber-500/10 border border-amber-500/30" : "bg-muted/20"}`}
                        onDragOver={e => arrastarSobreDocCR(e, doc.id)} onDragLeave={sairDoArrasteDocCR} onDrop={e => soltarDocCR(e, doc.id)}>
                        <span className="text-[10px] text-muted-foreground w-4 text-right flex-shrink-0">{doc.id === "doc_ident" ? "RG" : DOCS_CR.findIndex(d => d.id === doc.id) + 1}</span>
                        {item ? <FileCheck2 className="h-3.5 w-3.5 text-green-400 flex-shrink-0" />
                          : pendente ? <FileCheck2 className="h-3.5 w-3.5 text-amber-400 flex-shrink-0" />
                          : <FileX2 className="h-3.5 w-3.5 text-muted-foreground/40 flex-shrink-0" />}
                        <IconeDocCR id={doc.id} className="h-5 w-5" />
                        <div className="flex-1 min-w-0">
                          <p className={`text-[11px] leading-tight ${item ? "text-green-300" : pendente ? "text-amber-300" : "text-foreground/70"}`}>{rotuloDocCR(doc, item?.fileName, pendente?.subTipo)}</p>
                          {alvo ? <p className="text-[9px] text-primary font-semibold">Solte o arquivo aqui{item || pendente ? " (substitui o atual)" : ""}</p>
                            : item ? <p className="text-[9px] text-muted-foreground truncate">{item.fileName}</p>
                            : pendente && <p className="text-[9px] text-amber-300/80 truncate">{pendente.file.name} — vai ser enviado ao salvar o cliente</p>}
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {pendente && (
                            <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" title="Tirar"
                              onClick={() => setDocsPendentes(prev => { const m = new Map(prev); m.delete(doc.id); return m; })}>
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                          {item && (
                            <>
                              <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-blue-400 hover:text-blue-300" title="Visualizar"
                                onClick={async () => {
                                  const tid = sonnerToast.loading("Carregando...");
                                  try {
                                    const { data, error } = await supabase.storage.from("cac-docs").download(item.storagePath);
                                    if (error || !data) throw new Error(error?.message ?? "arquivo não encontrado");
                                    const blob = /\.pdf$/i.test(item.fileName) ? new Blob([data], { type: "application/pdf" }) : data;
                                    setDocPreview({ url: URL.createObjectURL(blob), nome: item.fileName });
                                  } catch (err) {
                                    sonnerToast.error("Erro ao abrir: " + (err instanceof Error ? err.message : String(err)));
                                  } finally { sonnerToast.dismiss(tid); }
                                }}>
                                <ExternalLink className="h-3 w-3" />
                              </Button>
                              <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-amber-400 hover:text-amber-300" title="Baixar"
                                onClick={async () => {
                                  const tid = sonnerToast.loading("Baixando...");
                                  try {
                                    const { data, error } = await supabase.storage.from("cac-docs").download(item.storagePath);
                                    if (error || !data) throw new Error(error?.message ?? "arquivo não encontrado");
                                    baixarBlob(data, item.fileName);
                                  } catch (err) {
                                    sonnerToast.error("Erro ao baixar: " + (err instanceof Error ? err.message : String(err)));
                                  } finally { sonnerToast.dismiss(tid); }
                                }}>
                                <Download className="h-3 w-3" />
                              </Button>
                              <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" title="Remover"
                                onClick={() => deleteDocCR(editandoId!, doc.id, item.storagePath)}>
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </>
                          )}
                          <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-primary hover:text-primary/80" title="Enviar documento"
                            disabled={uploading}
                            onClick={() => {
                              setDocUploadTipo(doc.id);
                              if (opcoesSubTipo(doc.id)) {
                                setSubTipoDialogOpen(true);
                              } else {
                                setTimeout(() => docUploadRef.current?.click(), 0);
                              }
                            }}>
                            {uploading ? <span className="text-[9px]">...</span> : <Upload className="h-3 w-3" />}
                          </Button>
                        </div>
                      </div>
                      {/* linha separando o RG dos 12 documentos do CR */}
                      {doc.id === "doc_ident" && <div className="border-t-2 border-yellow-400 my-2" />}
                      </Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label htmlFor="responsavel-cliente" className="text-xs">Responsável</Label>
              <Input id="responsavel-cliente" autoComplete="off" maxLength={40} className="h-9 text-sm uppercase" placeholder={respPadrao || "Em branco = cliente seu"}
                value={formCliente.responsavel ?? ""} onChange={e => setC("responsavel", e.target.value.toUpperCase())} />
              {responsaveis.size > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[...responsaveis].map(([nome, r]) => {
                    const marcado = respDe(formCliente) === nome;
                    return (
                      <button key={nome} type="button" onClick={() => setC("responsavel", marcado || nome === respPadrao ? "" : nome)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${r.cor} ${marcado ? "ring-2 ring-white/70" : "opacity-85 hover:opacity-100"}`}>{nome}</button>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Importar documentos: preenchem o cadastro (PDF ou foto, pelo botão ou arrastando) */}
            <div className="space-y-2">
              <CaixaImportar titulo="Importar CNH ou RG"
                descricao="Arraste aqui ou selecione: PDF ou foto — preenche nome, CPF, RG, nascimento, naturalidade e filiação, e já anexa no item RG dos Docs CR"
                lendo={parsendoCNH} progresso={progressoDoc}
                onArquivo={async f => { if (await importarDocumento(f)) await enviarDocCR("doc_ident", f); }} />
              <CaixaImportar titulo="Importar comprovante de residência"
                descricao="Arraste aqui ou selecione: conta de luz ou água (PDF ou foto) — preenche CEP, endereço, número, complemento, bairro e cidade"
                lendo={lendoComprovante} progresso={progressoComprovante} onArquivo={importarComprovante} />
              {conferencia && (conferenciaAberta
                ? <ConferirDocumento estado={conferencia} valores={valoresConferir}
                    onTrocarPais={() => {
                      setFormCliente(p => ({ ...p, nomePai: p.nomeMae, nomeMae: p.nomePai }));
                      setConferencia(trocarPaisNaConferencia);
                    }}
                    onConferido={k => setConferencia(c => c && { ...c, ok: [...c.ok, k] })}
                    onFechar={() => setConferenciaAberta(false)} />
                : <button type="button" onClick={() => setConferenciaAberta(true)}
                    className="text-[11px] text-primary hover:underline">📷 Mostrar a conferência com o documento</button>)}
            </div>
            {/* Ficha em partes, na ordem de quem cadastra (2026-12-23, o usuário pediu para organizar) */}
            <ParteDaFicha titulo="Dados pessoais">
              <div className="space-y-1">
                <Label className="text-xs">Nome Completo *</Label>
                <div className="flex gap-1.5">
                  <Input className={`h-9 text-sm uppercase ${pendente(conferencia, "nome", formCliente.nome) ? "ring-2 ring-amber-400" : ""}`} placeholder="Nome completo"
                    value={formCliente.nome} onChange={e => setC("nome", e.target.value.toUpperCase())} />
                  <CopyButton value={formCliente.nome} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">CPF</Label>
                  <div className="flex gap-1.5">
                    <Input className={`h-9 text-sm font-mono ${pendente(conferencia, "cpf", formCliente.cpf) ? "ring-2 ring-amber-400" : ""}`} placeholder="000.000.000-00"
                      value={formCliente.cpf} onChange={e => setC("cpf", maskCpf(e.target.value))} />
                    <CopyButton value={formCliente.cpf} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">RG</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm font-mono" placeholder="0000000-0"
                      value={formCliente.rg} onChange={e => setC("rg", maskRg(e.target.value))} />
                    <CopyButton value={formCliente.rg} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Órgão Emissor RG</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm uppercase" placeholder="SSP-AM"
                      value={formCliente.orgaoEmissor} onChange={e => setC("orgaoEmissor", e.target.value)} />
                    <CopyButton value={formCliente.orgaoEmissor} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Data de Expedição RG</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm" type="date"
                      value={formCliente.dataExpedicao} onChange={e => setC("dataExpedicao", e.target.value)} />
                    <CopyButton value={formCliente.dataExpedicao} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-yellow-400 font-semibold">Data de Nascimento</Label>
                  <div className="flex gap-1.5">
                    <Input className={`h-9 text-sm text-yellow-400 font-semibold ${pendente(conferencia, "dataNascimento", formCliente.dataNascimento) ? "ring-2 ring-amber-400" : ""}`} type="date"
                      value={formCliente.dataNascimento} onChange={e => setC("dataNascimento", e.target.value)}
                      onPaste={e => onPasteDate(e, v => setC("dataNascimento", v))} />
                    <CopyButton value={formCliente.dataNascimento} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-yellow-400 font-semibold">Idade</Label>
                  <div className="flex gap-1.5">
                    <Input readOnly tabIndex={-1} aria-label="Idade" className="h-9 text-sm bg-muted/30" placeholder="Pela data"
                      value={idadeEmAnos(formCliente.dataNascimento)} />
                    <CopyButton value={idadeEmAnos(formCliente.dataNascimento)} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Gênero</Label>
                  <Select value={formCliente.genero || ""} onValueChange={v => setC("genero", v)}>
                    <SelectTrigger className={`h-9 text-sm ${formCliente.genero ? "" : "text-muted-foreground"}`}><SelectValue placeholder="Escolher" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="masculino">Masculino</SelectItem>
                      <SelectItem value="feminino">Feminino</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {/* Naturalidade */}
              <div className="grid grid-cols-4 gap-3">
                <div className="col-span-3 space-y-1">
                  <Label className="text-xs">Local de Nascimento</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm uppercase" placeholder="Ex: Manaus"
                      value={formCliente.localNascimento} onChange={e => setC("localNascimento", e.target.value.toUpperCase())} />
                    <CopyButton value={formCliente.localNascimento} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">UF Nascimento</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm uppercase" placeholder="AM" maxLength={2}
                      value={formCliente.ufNascimento} onChange={e => setC("ufNascimento", e.target.value.toUpperCase())} />
                    <CopyButton value={formCliente.ufNascimento} />
                  </div>
                </div>
              </div>
              {/* Pais */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Nome do Pai</Label>
                  <div className="flex gap-1.5">
                    <Input className={`h-9 text-sm uppercase ${pendente(conferencia, "nomePai", formCliente.nomePai) ? "ring-2 ring-amber-400" : ""}`} placeholder="Nome do pai"
                      value={formCliente.nomePai} onChange={e => setC("nomePai", e.target.value.toUpperCase())} />
                    <CopyButton value={formCliente.nomePai} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Nome da Mãe</Label>
                  <div className="flex gap-1.5">
                    <Input className={`h-9 text-sm uppercase ${pendente(conferencia, "nomeMae", formCliente.nomeMae) ? "ring-2 ring-amber-400" : ""}`} placeholder="Nome da mãe"
                      value={formCliente.nomeMae} onChange={e => setC("nomeMae", e.target.value.toUpperCase())} />
                    <CopyButton value={formCliente.nomeMae} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Estado Civil</Label>
                  <div className="flex gap-1.5">
                    <Select value={formCliente.estadoCivil} onValueChange={v => setC("estadoCivil", v)}>
                      <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Solteiro(a)">Solteiro(a)</SelectItem>
                        <SelectItem value="Casado(a)">Casado(a)</SelectItem>
                        <SelectItem value="Divorciado(a)">Divorciado(a)</SelectItem>
                        <SelectItem value="Viúvo(a)">Viúvo(a)</SelectItem>
                        <SelectItem value="União Estável">União Estável</SelectItem>
                      </SelectContent>
                    </Select>
                    <CopyButton value={formCliente.estadoCivil} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Profissão</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm" placeholder="Ex: Servidor Público, Comerciante..."
                      value={formCliente.profissao} onChange={e => setC("profissao", e.target.value)} />
                    <CopyButton value={formCliente.profissao} />
                  </div>
                </div>
              </div>
              {/* "Tipo de Comprovante de Ocupação Lícita" saiu do cadastro (2026-12-02, o usuário: "não tem necessidade");
                  o valor já salvo nos clientes continua no banco */}
              {/* Título de Eleitor (o cadastro inicial do SisGCorp pede; a extensão preenche de lá) */}
              <div className="space-y-1">
                <Label className="text-xs">Nº Título de Eleitor</Label>
                <div className="flex gap-1.5">
                  <Input className="h-9 text-sm" placeholder="0000 0000 0000" inputMode="numeric"
                    value={formCliente.tituloEleitor} onChange={e => setC("tituloEleitor", e.target.value.replace(/[^\d ]/g, ""))} />
                  <CopyButton value={formCliente.tituloEleitor} />
                </div>
              </div>
              {/* Tipo sanguíneo + Alergia (Sim/Não; no Sim aparece o campo de quais) */}
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Tipo Sanguíneo</Label>
                  <Select value={formCliente.tipoSanguineo || ""} onValueChange={v => setC("tipoSanguineo", v)}>
                    <SelectTrigger className={`h-9 text-sm ${formCliente.tipoSanguineo ? "" : "text-muted-foreground"}`}><SelectValue placeholder="Escolher" /></SelectTrigger>
                    <SelectContent>
                      {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Tem alergia?</Label>
                  <div className="flex gap-1.5">
                    {[["sim", "Sim"], ["nao", "Não"]].map(([v, rot]) => (
                      <Button key={v} type="button" size="sm" variant={formCliente.alergia === v ? "default" : "outline"} className="h-9 flex-1 text-xs"
                        onClick={() => setC("alergia", formCliente.alergia === v ? "" : v)}>{rot}</Button>
                    ))}
                  </div>
                </div>
                {formCliente.alergia === "sim" && (
                  <div className="space-y-1">
                    <Label className="text-xs">Quais alergias?</Label>
                    <Input className="h-9 text-sm uppercase" placeholder="Ex.: dipirona, camarão"
                      value={formCliente.alergias} onChange={e => setC("alergias", e.target.value.toUpperCase())} />
                  </div>
                )}
              </div>
            </ParteDaFicha>
            <ParteDaFicha titulo="Contato">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Telefone</Label>
                  <div className="flex gap-1.5">
                    <CampoTelefone className="h-9 text-sm" placeholder="(92) 9 0000-0000"
                      value={formCliente.telefone} onChange={v => setC("telefone", maskTelefone(v))} />
                    <CopyButton value={formCliente.telefone} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">E-mail</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm" placeholder="exemplo@email.com"
                      value={formCliente.email} onChange={e => setC("email", e.target.value)} />
                    <CopyButton value={formCliente.email} />
                  </div>
                </div>
              </div>
            </ParteDaFicha>
            <ParteDaFicha titulo="Endereço">
              <div className="space-y-1">
                <Label className="text-xs">CEP</Label>
                <div className="flex gap-1.5 max-w-[160px]">
                  <Input className="h-9 text-sm font-mono" placeholder="00.000-000"
                    value={formCliente.cep} onChange={async e => {
                      const masked = maskCep(e.target.value);
                      setC("cep", masked);
                      const addr = await buscarCep(masked);
                      if (addr) {
                        if (addr.logradouro) setC("endereco", titleCase(addr.logradouro));
                        if (addr.bairro) setC("bairro", titleCase(addr.bairro));
                        if (addr.localidade) setC("cidade", addr.localidade);
                        if (addr.uf) setC("estado", addr.uf.toUpperCase());
                      }
                    }} />
                  <CopyButton value={formCliente.cep} />
                </div>
              </div>
              <div className="grid grid-cols-4 gap-3">
                <div className="col-span-3 space-y-1">
                  <Label className="text-xs">Endereço (Rua/Beco)</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm" placeholder="Ex: Beco São Francisco"
                      value={formCliente.endereco} onChange={e => setC("endereco", titleCase(e.target.value))} />
                    <CopyButton value={formCliente.endereco} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Nº</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm" placeholder="58"
                      value={formCliente.numero} onChange={e => setC("numero", e.target.value)} />
                    <CopyButton value={formCliente.numero} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Complemento</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm" placeholder="BL-10, Apt 201, s/c"
                      value={formCliente.complemento} onChange={e => setC("complemento", e.target.value.toUpperCase())} />
                    <CopyButton value={formCliente.complemento} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Bairro</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm" placeholder="Bairro"
                      value={formCliente.bairro} onChange={e => setC("bairro", titleCase(e.target.value))} />
                    <CopyButton value={formCliente.bairro} />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Cidade</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm"
                      value={formCliente.cidade} onChange={e => setC("cidade", e.target.value)} />
                    <CopyButton value={formCliente.cidade} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Estado (sigla)</Label>
                  <div className="flex gap-1.5">
                    <Input className="h-9 text-sm uppercase w-24" placeholder="AM"
                      value={formCliente.estado} onChange={e => setC("estado", e.target.value)} />
                    <CopyButton value={formCliente.estado} />
                  </div>
                </div>
              </div>
            </ParteDaFicha>
            <ParteDaFicha titulo="Gov.br e processo">
              <div className="space-y-1">
                <Label className="text-xs flex items-center gap-1.5">
                  Senha GOV.br
                  <span className="text-[10px] font-normal text-muted-foreground">(não vai nos dados compartilhados)</span>
                </Label>
                <div className="flex gap-1.5">
                  <Input className="h-9 text-sm font-mono" placeholder="Senha de acesso gov.br"
                    type="text"
                    value={formCliente.senhaGov} onChange={e => setC("senhaGov", e.target.value)} />
                  <CopyButton value={formCliente.senhaGov} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Data de Entrada do Processo</Label>
                  <div className="flex gap-1.5">
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("flex-1 justify-start text-left font-normal h-9 text-sm", !formCliente.dataEntradaProcesso && "text-muted-foreground")}>
                          <CalendarDays className="mr-2 h-4 w-4" />
                          {formCliente.dataEntradaProcesso
                            ? format(parseISO(formCliente.dataEntradaProcesso), "dd/MM/yyyy", { locale: ptBR })
                            : "Selecione a data"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 z-50" align="start">
                        <Calendar
                          mode="single"
                          selected={formCliente.dataEntradaProcesso ? parseISO(formCliente.dataEntradaProcesso) : undefined}
                          onSelect={(d) => setC("dataEntradaProcesso", d ? format(d, "yyyy-MM-dd") : "")}
                          initialFocus
                          locale={ptBR}
                        />
                      </PopoverContent>
                    </Popover>
                    {formCliente.dataEntradaProcesso && (
                      <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive flex-shrink-0"
                        onClick={() => setC("dataEntradaProcesso", "")}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Data de Conclusão</Label>
                  <div className="flex gap-1.5">
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("flex-1 justify-start text-left font-normal h-9 text-sm", !formCliente.dataDeferimento && "text-muted-foreground")}>
                          <CalendarDays className="mr-2 h-4 w-4" />
                          {formCliente.dataDeferimento
                            ? format(parseISO(formCliente.dataDeferimento), "dd/MM/yyyy", { locale: ptBR })
                            : "Selecione a data"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 z-50" align="start">
                        <Calendar
                          mode="single"
                          selected={formCliente.dataDeferimento ? parseISO(formCliente.dataDeferimento) : undefined}
                          onSelect={(d) => setC("dataDeferimento", d ? format(d, "yyyy-MM-dd") : "")}
                          initialFocus
                          locale={ptBR}
                        />
                      </PopoverContent>
                    </Popover>
                    {formCliente.dataDeferimento && (
                      <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive flex-shrink-0"
                        onClick={() => setC("dataDeferimento", "")}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </ParteDaFicha>
            {/* Clube */}
            <div>
              <button
                type="button"
                className="w-full flex items-center justify-between rounded-lg border border-dashed border-muted-foreground/30 px-3 py-2 text-xs text-muted-foreground hover:border-muted-foreground/60 hover:text-foreground transition-colors"
                onClick={() => {
                  const abrindo = !mostrarClubeSection;
                  setMostrarClubeSection(abrindo);
                  if (!abrindo) { setC("nomeClube", ""); setC("loginClube", ""); setC("senhaClube", ""); }
                  else if (!formCliente.loginClube && formCliente.cpf) setC("loginClube", formCliente.cpf);
                }}
              >
                <span className="flex items-center gap-1.5"><Trophy className="h-3.5 w-3.5" /> Dados do Clube (opcional)</span>
                {mostrarClubeSection ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {mostrarClubeSection && (
                <div className="mt-3 space-y-3 rounded-lg border border-muted-foreground/20 bg-muted/10 p-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Nome do Clube</Label>
                    <div className="flex gap-1.5">
                      <Input className="h-9 text-sm uppercase" placeholder="Ex: CSAM"
                        value={formCliente.nomeClube} onChange={e => setC("nomeClube", e.target.value.toUpperCase())} />
                      <CopyButton value={formCliente.nomeClube} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Login</Label>
                      <div className="flex gap-1.5">
                        <Input className="h-9 text-sm" placeholder="Usuário ou e-mail"
                          autoComplete="off" name="clube-login"
                          value={formCliente.loginClube} onChange={e => setC("loginClube", e.target.value)} />
                        <CopyButton value={formCliente.loginClube} />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-yellow-400/80">Senha</Label>
                      <div className="flex gap-1.5">
                        <div className="relative flex-1">
                          <Input className="h-9 text-sm font-mono pr-8" placeholder="••••••••"
                            type={mostrarSenhaClubeForm ? "text" : "password"}
                            autoComplete="new-password" name="clube-senha"
                            value={formCliente.senhaClube} onChange={e => setC("senhaClube", e.target.value)} />
                          <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            onClick={() => setMostrarSenhaClubeForm(o => !o)}>
                            {mostrarSenhaClubeForm ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                        <CopyButton value={formCliente.senhaClube} />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          {/* Financeiro do cliente: fechado (um botão), abre só quando clicar (o usuário pediu, 2026-12-12) */}
          <FinanceiroDoCliente clienteId={editandoId || null} pendentes={finPendentes} onPendentes={setFinPendentes} />
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => { setDialogClienteOpen(false); setAbaDocsForm(false); }}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" onClick={salvarCliente} disabled={savingCliente}>
              <UserPlus className="h-3.5 w-3.5" />{savingCliente ? "Salvando..." : editandoId ? "Salvar Alterações" : "Cadastrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog sub-tipo para upload em lote ── */}
      <Dialog open={loteSubTipoDialogOpen} onOpenChange={open => { if (!open) { loteSubTipoResolveRef.current?.(""); loteSubTipoResolveRef.current = null; setLoteSubTipoDialogOpen(false); } }}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle className="text-sm">{loteSubTipoDocId in NOMES_CACA ? "Tiro desportivo ou caça?" : "Tipo de comprovante"}</DialogTitle>
            <p className="text-[11px] text-muted-foreground truncate">{loteSubTipoArquivo}</p>
          </DialogHeader>
          <div className="space-y-2 py-1">
            {(opcoesSubTipo(loteSubTipoDocId) ?? []).map(sub => (
              <button key={sub} type="button"
                className="w-full text-left rounded-lg border border-border/50 px-4 py-3 text-sm hover:bg-primary/10 hover:border-primary/50 transition-colors"
                onClick={() => {
                  loteSubTipoResolveRef.current?.(sub);
                  loteSubTipoResolveRef.current = null;
                  setLoteSubTipoDialogOpen(false);
                }}>
                {sub}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── PDF solto no quadradinho do cliente sem nome conhecido: qual documento é? ── */}
      <EnviarParaAssinar clientes={clientes} ativo={isAdmin} />
      <Dialog open={!!qualDoc} onOpenChange={open => { if (!open) qualDoc?.escolher(null); }}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm">Qual documento é este?</DialogTitle>
            <p className="text-[11px] text-muted-foreground break-all">{qualDoc?.arquivo}</p>
            <p className="text-xs font-bold uppercase">{qualDoc?.cliente.nome}</p>
          </DialogHeader>
          <div className="space-y-1">
            {DOCS_FICHA.map((d, i) => {
              const tem = (docsCliente.get(qualDoc?.cliente.id ?? "") ?? []).some(x => x.tipo === d.id);
              return (
                <button key={d.id} type="button" onClick={() => qualDoc?.escolher(d.id)}
                  className="w-full flex items-center gap-2 text-left rounded-lg border border-border/50 px-2 py-1.5 text-[11px] leading-tight hover:bg-primary/10 hover:border-primary/50 transition-colors">
                  <span className="w-5 text-right text-muted-foreground flex-shrink-0">{i || "RG"}</span>
                  <IconeDocCR id={d.id} className="h-4 w-4 flex-shrink-0" />
                  <span className="flex-1">{d.label}</span>
                  {tem && <span className="text-[9px] text-green-400 flex-shrink-0">já tem</span>}
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Dialog sub-tipo comprovante de residência / ocupação ── */}
      <Dialog open={subTipoDialogOpen} onOpenChange={setSubTipoDialogOpen}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle className="text-sm">{docUploadTipo in NOMES_CACA ? "Tiro desportivo ou caça?" : "Tipo de comprovante"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-1">
            {(opcoesSubTipo(docUploadTipo) ?? []).map(tipo => (
              <button key={tipo} type="button"
                className="w-full text-left rounded-lg border border-border/50 px-4 py-3 text-sm hover:bg-primary/10 hover:border-primary/50 transition-colors"
                onClick={() => {
                  setSubTipoPendente(tipo);
                  setSubTipoDialogOpen(false);
                  setTimeout(() => docUploadRef.current?.click(), 100);
                }}>
                {tipo}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: Contrato de prestação de serviços de assessoria bélica ── */}
      <Dialog open={dialogContratoOpen} onOpenChange={setDialogContratoOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 pr-6">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1">Contrato de Prestação de Serviços de Assessoria Bélica</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto flex-shrink-0">
                <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap">Sem logo</span>
                <div onClick={() => setSemLogo(v => !v)} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${semLogo ? "bg-amber-500" : "bg-muted"}`}>
                  <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${semLogo ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </div>
              </label>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Busca do cliente cadastrado → preenche o contratante */}
            <BuscaCliente clientes={clientes} label="Buscar cliente cadastrado (nome, CPF ou telefone)" onSelect={preencherContratante} />

            {/* Contratante */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Contratante (cliente)</p>
              <div className="space-y-1">
                <Label className="text-xs">Nome completo</Label>
                <Input className="h-9 text-sm uppercase" value={formContrato.nome} onChange={e => setFormC("nome", e.target.value)} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1"><Label className="text-xs">Nacionalidade</Label>
                  <Input className="h-9 text-sm" value={formContrato.nacionalidade} onChange={e => setFormC("nacionalidade", e.target.value)} /></div>
                <div className="space-y-1"><Label className="text-xs">Estado civil</Label>
                  <Input className="h-9 text-sm" value={formContrato.estadoCivil} onChange={e => setFormC("estadoCivil", e.target.value)} /></div>
                <div className="space-y-1"><Label className="text-xs">Profissão</Label>
                  <Input className="h-9 text-sm" value={formContrato.profissao} onChange={e => setFormC("profissao", e.target.value)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">CPF</Label>
                  <Input className="h-9 text-sm font-mono" value={formContrato.cpf} onChange={e => setFormC("cpf", maskCpf(e.target.value))} /></div>
                <div className="space-y-1"><Label className="text-xs">RG (com órgão)</Label>
                  <Input className="h-9 text-sm" placeholder="0000000-0 SSP/AM" value={formContrato.rg} onChange={e => setFormC("rg", e.target.value)} /></div>
              </div>
              <div className="space-y-1"><Label className="text-xs">Endereço</Label>
                <Input className="h-9 text-sm" placeholder="Rua, número, complemento, bairro" value={formContrato.endereco} onChange={e => setFormC("endereco", e.target.value)} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">CEP</Label>
                  <Input className="h-9 text-sm font-mono" value={formContrato.cep} onChange={e => setFormC("cep", maskCep(e.target.value))} /></div>
                <div className="space-y-1"><Label className="text-xs">Cidade/UF</Label>
                  <Input className="h-9 text-sm" placeholder="Manaus/AM" value={formContrato.cidadeUf} onChange={e => setFormC("cidadeUf", e.target.value)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">Telefone/WhatsApp</Label>
                  <Input className="h-9 text-sm" value={formContrato.telefone} onChange={e => setFormC("telefone", maskTelefone(e.target.value))} /></div>
                <div className="space-y-1"><Label className="text-xs">E-mail</Label>
                  <Input className="h-9 text-sm" value={formContrato.email} onChange={e => setFormC("email", e.target.value)} /></div>
              </div>
            </div>

            {/* Serviços */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Serviços do contrato</p>
              <div className="flex flex-wrap gap-2">
                {SERVICOS_CONTRATO.map(s => {
                  const on = formContrato.servicos.includes(s.key);
                  return (
                    <button key={s.key} type="button"
                      onClick={() => setFormC("servicos", on ? formContrato.servicos.filter(x => x !== s.key) : [...formContrato.servicos, s.key])}
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "border-border/60 bg-card hover:border-primary/50 hover:text-primary"}`}>
                      {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}{s.label}
                    </button>
                  );
                })}
              </div>
              {formContrato.servicos.includes("cr") && (
                <div className="space-y-1"><Label className="text-xs">Categoria do CR</Label>
                  <Input className="h-9 text-sm" placeholder="ex.: Atirador Desportivo" value={formContrato.categoriaCR} onChange={e => setFormC("categoriaCR", e.target.value)} /></div>
              )}
            </div>

            {/* Valor */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Valor total do contrato (R$)</Label>
                <Input className="h-9 text-sm" inputMode="decimal" placeholder="1.950,00" value={formContrato.valorTotal} onFocus={e => e.target.select()} onChange={e => setFormC("valorTotal", e.target.value)} />
                {(() => {
                  const v = lerValor(formContrato.valorTotal);
                  return v !== null && v > 0
                    ? <p className="text-[11px] text-muted-foreground">R$ {fmtReais(v)} ({valorPorExtenso(v)})</p> : null;
                })()}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Forma de pagamento</Label>
                <Input className="h-9 text-sm" placeholder="escolha abaixo ou escreva" value={formContrato.formaPagamento} onChange={e => setFormC("formaPagamento", e.target.value)} />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {FORMAS_PAGAMENTO.map(fp => {
                    const on = formContrato.formaPagamento === fp.texto;
                    return (
                      <button key={fp.label} type="button"
                        onClick={() => setFormC("formaPagamento", on ? "" : fp.texto)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "border-border/60 bg-card hover:border-primary/50 hover:text-primary"}`}>
                        {fp.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* O que o valor já cobre (vai no contrato como "incluído no valor") */}
            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Incluso no valor</p>
              <div className="flex flex-wrap gap-2">
                {INCLUSOS_CONTRATO.map(s => {
                  const on = formContrato.inclusos.includes(s.key);
                  return (
                    <button key={s.key} type="button"
                      onClick={() => setFormC("inclusos", on ? formContrato.inclusos.filter(x => x !== s.key) : [...formContrato.inclusos, s.key])}
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "border-border/60 bg-card hover:border-primary/50 hover:text-primary"}`}>
                      {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}{s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Campos opcionais do contrato */}
            <details className="rounded-md border border-border/60 p-3">
              <summary className="text-xs font-semibold cursor-pointer select-none">Mais detalhes (opcional): arma, foro, local e data</summary>
              <div className="space-y-3 mt-3">
                <div className="space-y-1"><Label className="text-xs">Arma do pedido (espécie, marca, modelo, calibre e nº de série) — só entra no contrato se preencher</Label>
                  <Input className="h-9 text-sm" value={formContrato.identificacaoArma} onChange={e => setFormC("identificacaoArma", e.target.value)} /></div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Foro</Label>
                    <Input className="h-9 text-sm" value={formContrato.foro} onChange={e => setFormC("foro", e.target.value)} /></div>
                  <div className="space-y-1"><Label className="text-xs">Local</Label>
                    <Input className="h-9 text-sm" value={formContrato.local} onChange={e => setFormC("local", e.target.value)} /></div>
                  <div className="space-y-1"><Label className="text-xs">Data</Label>
                    <Input className="h-9 text-sm" type="date" value={formContrato.data} onChange={e => setFormC("data", e.target.value)} /></div>
                </div>
              </div>
            </details>

            {/* Contratado (a assessoria) — fica salvo no banco, não no código */}
            <div className="rounded-md border border-border/60 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Contratado (assessoria)</p>
                {!editandoContratado && (
                  <Button variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => setEditandoContratado(true)}>
                    <Pencil className="h-3 w-3" />Editar
                  </Button>
                )}
              </div>
              {!editandoContratado ? (
                <p className="text-xs text-muted-foreground">{contratado.nome}{contratado.cpf ? ` · CPF ${contratado.cpf}` : ""}</p>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-muted-foreground">Preencha uma vez e salve: fica guardado no sistema para os próximos contratos.</p>
                  <div className="space-y-1"><Label className="text-xs">Nome completo</Label>
                    <Input className="h-9 text-sm uppercase" value={contratado.nome} onChange={e => setContratadoCampo("nome", e.target.value.toUpperCase())} /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-xs">Nacionalidade</Label>
                      <Input className="h-9 text-sm" value={contratado.nacionalidade} onChange={e => setContratadoCampo("nacionalidade", e.target.value)} /></div>
                    <div className="space-y-1"><Label className="text-xs">Estado civil</Label>
                      <Input className="h-9 text-sm" value={contratado.estadoCivil} onChange={e => setContratadoCampo("estadoCivil", e.target.value)} /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-xs">CPF</Label>
                      <Input className="h-9 text-sm font-mono" value={contratado.cpf} onChange={e => setContratadoCampo("cpf", maskCpf(e.target.value))} /></div>
                    <div className="space-y-1"><Label className="text-xs">RG (com órgão)</Label>
                      <Input className="h-9 text-sm" value={contratado.rg} onChange={e => setContratadoCampo("rg", e.target.value)} /></div>
                  </div>
                  <div className="space-y-1"><Label className="text-xs">Endereço</Label>
                    <Input className="h-9 text-sm" value={contratado.endereco} onChange={e => setContratadoCampo("endereco", e.target.value)} /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-xs">CEP</Label>
                      <Input className="h-9 text-sm font-mono" value={contratado.cep} onChange={e => setContratadoCampo("cep", e.target.value)} /></div>
                    <div className="space-y-1"><Label className="text-xs">Cidade/UF</Label>
                      <Input className="h-9 text-sm" value={contratado.cidadeUf} onChange={e => setContratadoCampo("cidadeUf", e.target.value)} /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-xs">Telefone/WhatsApp</Label>
                      <Input className="h-9 text-sm" value={contratado.telefone} onChange={e => setContratadoCampo("telefone", e.target.value)} /></div>
                    <div className="space-y-1"><Label className="text-xs">E-mail</Label>
                      <Input className="h-9 text-sm" value={contratado.email} onChange={e => setContratadoCampo("email", e.target.value)} /></div>
                  </div>
                  <Button size="sm" className="h-8 text-xs" onClick={salvarContratado}>Salvar dados do contratado</Button>
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDialogContratoOpen(false)}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" disabled={gerandoContrato} onClick={async () => {
              if (!formContrato.nome.trim()) { alert("Busque o cliente ou preencha o nome do contratante."); return; }
              if (!formContrato.cpf.trim()) { alert("Preencha o CPF do contratante."); return; }
              if (!formContrato.servicos.length) { alert("Escolha ao menos um serviço."); return; }
              const total = lerValor(formContrato.valorTotal);
              if (total === null || total <= 0) { alert("Informe o valor do contrato."); return; }
              if (!contratado.nome.trim()) { alert("Preencha e salve os dados do contratado (assessoria)."); return; }
              setGerandoContrato(true);
              try {
                const ok = await gerarPDFContrato(formContrato, contratado, semLogo);
                if (ok) setDialogContratoOpen(false);
              } finally { setGerandoContrato(false); }
            }}><Download className="h-3.5 w-3.5" />{gerandoContrato ? "Gerando…" : "Gerar PDF"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: Procuração do cliente para o despachante ── */}
      <Dialog open={dialogProcOpen} onOpenChange={setDialogProcOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 pr-6">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1">Procuração — Polícia Federal (Sinarm CAC e Portal PF)</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto flex-shrink-0">
                <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap">Sem logo</span>
                <div onClick={() => setSemLogo(v => !v)} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${semLogo ? "bg-amber-500" : "bg-muted"}`}>
                  <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${semLogo ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </div>
              </label>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <BuscaCliente clientes={clientes} label="Buscar cliente cadastrado (nome, CPF ou telefone)" onSelect={preencherOutorgante} />

            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Outorgante (cliente)</p>
              <div className="space-y-1">
                <Label className="text-xs">Nome completo</Label>
                <Input className="h-9 text-sm uppercase" value={formProc.nome} onChange={e => setFormP("nome", e.target.value)} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1"><Label className="text-xs">Nacionalidade</Label>
                  <Input className="h-9 text-sm" value={formProc.nacionalidade} onChange={e => setFormP("nacionalidade", e.target.value)} /></div>
                <div className="space-y-1"><Label className="text-xs">Estado civil</Label>
                  <Input className="h-9 text-sm" value={formProc.estadoCivil} onChange={e => setFormP("estadoCivil", e.target.value)} /></div>
                <div className="space-y-1"><Label className="text-xs">Profissão</Label>
                  <Input className="h-9 text-sm" value={formProc.profissao} onChange={e => setFormP("profissao", e.target.value)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">CPF</Label>
                  <Input className="h-9 text-sm font-mono" value={formProc.cpf} onChange={e => setFormP("cpf", maskCpf(e.target.value))} /></div>
                <div className="space-y-1"><Label className="text-xs">RG (com órgão)</Label>
                  <Input className="h-9 text-sm" placeholder="0000000-0 SSP/AM" value={formProc.rg} onChange={e => setFormP("rg", e.target.value)} /></div>
              </div>
              <div className="space-y-1"><Label className="text-xs">Endereço</Label>
                <Input className="h-9 text-sm" placeholder="Rua, número, complemento, bairro" value={formProc.endereco} onChange={e => setFormP("endereco", e.target.value)} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">CEP</Label>
                  <Input className="h-9 text-sm font-mono" value={formProc.cep} onChange={e => setFormP("cep", maskCep(e.target.value))} /></div>
                <div className="space-y-1"><Label className="text-xs">Cidade/UF</Label>
                  <Input className="h-9 text-sm" placeholder="Manaus/AM" value={formProc.cidadeUf} onChange={e => setFormP("cidadeUf", e.target.value)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label className="text-xs">Telefone/WhatsApp</Label>
                  <Input className="h-9 text-sm" value={formProc.telefone} onChange={e => setFormP("telefone", maskTelefone(e.target.value))} /></div>
                <div className="space-y-1"><Label className="text-xs">E-mail</Label>
                  <Input className="h-9 text-sm" value={formProc.email} onChange={e => setFormP("email", e.target.value)} /></div>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">O que você poderá fazer pelo cliente</p>
              <div className="flex flex-wrap gap-2">
                {PODERES_PROCURACAO.map(s => {
                  const on = formProc.poderes.includes(s.key);
                  return (
                    <button key={s.key} type="button"
                      onClick={() => setFormP("poderes", on ? formProc.poderes.filter(x => x !== s.key) : [...formProc.poderes, s.key])}
                      className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "border-border/60 bg-card hover:border-primary/50 hover:text-primary"}`}>
                      {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}{s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Validade</Label>
              <Input className="h-9 text-sm" value={formProc.validade} onChange={e => setFormP("validade", e.target.value)} />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {VALIDADES_PROCURACAO.map(v => {
                  const on = formProc.validade === v.texto;
                  return (
                    <button key={v.label} type="button" onClick={() => setFormP("validade", v.texto)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${on ? "bg-primary text-primary-foreground border-primary" : "border-border/60 bg-card hover:border-primary/50 hover:text-primary"}`}>
                      {v.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label className="text-xs">Local</Label>
                <Input className="h-9 text-sm" value={formProc.local} onChange={e => setFormP("local", e.target.value)} /></div>
              <div className="space-y-1"><Label className="text-xs">Data</Label>
                <Input className="h-9 text-sm" type="date" value={formProc.data} onChange={e => setFormP("data", e.target.value)} /></div>
            </div>

            {/* Outorgado: os mesmos dados do Contratado do contrato (guardados no banco) */}
            <div className="rounded-md border border-border/60 p-3">
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Outorgado (procurador)</p>
              <p className="text-xs text-muted-foreground mt-1">
                {contratado.nome
                  ? `${contratado.nome}${contratado.cpf ? ` · CPF ${contratado.cpf}` : ""} · representante da ${marcaConta.nome}`
                  : "Sem dados: preencha o Contratado no Contrato de Assessoria (são os mesmos)."}
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDialogProcOpen(false)}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" disabled={gerandoProc} onClick={async () => {
              if (!formProc.nome.trim()) { alert("Busque o cliente ou preencha o nome do outorgante."); return; }
              if (!formProc.cpf.trim()) { alert("Preencha o CPF do outorgante."); return; }
              if (!formProc.poderes.length) { alert("Escolha ao menos um poder."); return; }
              if (!contratado.nome.trim()) { alert("Faltam os dados do procurador: preencha o Contratado no Contrato de Assessoria."); return; }
              setGerandoProc(true);
              try {
                const ok = await gerarPDFProcuracao(formProc, contratado, semLogo);
                if (ok) setDialogProcOpen(false);
              } finally { setGerandoProc(false); }
            }}><Download className="h-3.5 w-3.5" />{gerandoProc ? "Gerando…" : "Gerar PDF"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog 1: Inquérito Policial ── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 pr-6">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1">Declaração de Inexistência de Inquéritos Policiais ou Processos Criminais</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto flex-shrink-0">
                <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap">Sem logo</span>
                <div onClick={() => setSemLogo(v => !v)} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${semLogo ? "bg-amber-500" : "bg-muted"}`}>
                  <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${semLogo ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </div>
              </label>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <ClienteSelector clientes={clientes} label="Selecionar cliente cadastrado" onSelect={c => {
              setForm({
                nome: c.nome, estadoCivil: c.estadoCivil, dataNascimento: c.dataNascimento,
                nomePai: c.nomePai, nomeMae: c.nomeMae, endereco: c.endereco, numero: c.numero, complemento: c.complemento, bairro: c.bairro,
                cep: c.cep, cidade: c.cidade.toUpperCase(), estado: c.estado,
                rg: c.rg, orgaoEmissor: c.orgaoEmissor, dataExpedicao: c.dataExpedicao, cpf: c.cpf,
              });
            }} />
            {clientes.length > 0 && <div className="border-t border-dashed border-border/60" />}
            <div className="space-y-1">
              <Label className="text-xs">Nome Completo</Label>
              <Input className="h-9 text-sm uppercase" value={form.nome} onChange={e => set("nome", e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Estado Civil</Label>
                <Select value={form.estadoCivil} onValueChange={v => set("estadoCivil", v)}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Solteiro(a)">Solteiro(a)</SelectItem>
                    <SelectItem value="Casado(a)">Casado(a)</SelectItem>
                    <SelectItem value="Divorciado(a)">Divorciado(a)</SelectItem>
                    <SelectItem value="Viúvo(a)">Viúvo(a)</SelectItem>
                    <SelectItem value="União Estável">União Estável</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Data de Nascimento</Label>
                <Input className="h-9 text-sm" type="date" value={form.dataNascimento} onChange={e => set("dataNascimento", e.target.value)}
                  onPaste={e => onPasteDate(e, v => set("dataNascimento", v))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Nome do Pai</Label>
                <Input className="h-9 text-sm uppercase" value={form.nomePai} onChange={e => set("nomePai", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Nome da Mãe</Label>
                <Input className="h-9 text-sm uppercase" value={form.nomeMae} onChange={e => set("nomeMae", e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-4 gap-3">
              <div className="col-span-3 space-y-1">
                <Label className="text-xs">Endereço (Rua/Beco)</Label>
                <Input className="h-9 text-sm" value={form.endereco} onChange={e => set("endereco", titleCase(e.target.value))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Nº</Label>
                <Input className="h-9 text-sm" placeholder="58" value={form.numero} onChange={e => set("numero", e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Complemento</Label>
                <Input className="h-9 text-sm" placeholder="BL-10, Apt 201, s/c" value={form.complemento} onChange={e => set("complemento", e.target.value.toUpperCase())} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bairro</Label>
                <Input className="h-9 text-sm" value={form.bairro} onChange={e => set("bairro", titleCase(e.target.value))} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">CEP</Label>
                <Input className="h-9 text-sm font-mono" value={form.cep} onChange={async e => {
                  const masked = maskCep(e.target.value); set("cep", masked);
                  const addr = await buscarCep(masked);
                  if (addr) {
                    if (addr.logradouro) set("endereco", titleCase(addr.logradouro));
                    if (addr.bairro) set("bairro", titleCase(addr.bairro));
                    if (addr.localidade) set("cidade", addr.localidade);
                    if (addr.uf) set("estado", addr.uf.toUpperCase());
                  }
                }} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Cidade</Label>
                <Input className="h-9 text-sm" value={form.cidade} onChange={e => set("cidade", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Estado</Label>
                <Input className="h-9 text-sm uppercase w-24" placeholder="AM" value={form.estado} onChange={e => set("estado", e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">RG</Label>
                <Input className="h-9 text-sm font-mono" placeholder="0000000-0" value={form.rg} onChange={e => set("rg", maskRg(e.target.value))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Órgão Emissor</Label>
                <Input className="h-9 text-sm uppercase" value={form.orgaoEmissor} onChange={e => set("orgaoEmissor", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Data de Expedição</Label>
                <Input className="h-9 text-sm" type="date" value={form.dataExpedicao} onChange={e => set("dataExpedicao", e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">CPF</Label>
              <Input className="h-9 text-sm font-mono" value={form.cpf} onChange={e => set("cpf", maskCpf(e.target.value))} />
            </div>
            <p className="text-[11px] text-muted-foreground bg-muted/40 rounded p-2">
              Data preenchida automaticamente: {format(getSiteDate(), "dd/MM/yyyy")}.
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDialogOpen(false)}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" onClick={async () => {
              if (!form.nome || !form.dataNascimento || !form.rg) { alert("Preencha Nome, Data de Nascimento e RG."); return; }
              const tipo = await new Promise<string>(resolve => { inqTipoResolveRef.current = resolve; setInqTipoDialogOpen(true); });
              if (!tipo) return;
              if (tipo === "CR") {
                const ok = await gerarPDF(form, semLogo);
                if (ok) setDialogOpen(false);
              }
            }}><Download className="h-3.5 w-3.5" />Gerar PDF</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog: tipo de declaração de inquérito ── */}
      <Dialog open={inqTipoDialogOpen} onOpenChange={open => { if (!open) { inqTipoResolveRef.current?.(""); inqTipoResolveRef.current = null; setInqTipoDialogOpen(false); } }}>
        <DialogContent className="max-w-xs">
          <DialogHeader>
            <DialogTitle className="text-sm">Tipo de declaração</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-1">
            {[
              { label: "CR", disponivel: true },
              { label: "Autorização", disponivel: false },
              { label: "Renovação", disponivel: false },
            ].map(({ label, disponivel }) => (
              <button key={label} type="button" disabled={!disponivel}
                className={`w-full text-left rounded-lg border px-4 py-3 text-sm transition-colors ${disponivel ? "border-border/50 hover:bg-primary/10 hover:border-primary/50" : "border-border/20 text-muted-foreground opacity-40 cursor-not-allowed"}`}
                onClick={() => {
                  if (!disponivel) return;
                  inqTipoResolveRef.current?.(label);
                  inqTipoResolveRef.current = null;
                  setInqTipoDialogOpen(false);
                }}>
                {label}{!disponivel && <span className="ml-2 text-[10px]">em breve</span>}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Dialog 2: Acervo ── */}
      <Dialog open={dialogAcervoOpen} onOpenChange={setDialogAcervoOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 pr-6">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1">Comprovante de Segundo Endereço de Guarda do Acervo</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto flex-shrink-0">
                <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap">Sem logo</span>
                <div onClick={() => setSemLogo(v => !v)} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${semLogo ? "bg-amber-500" : "bg-muted"}`}>
                  <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${semLogo ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </div>
              </label>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <ClienteSelector clientes={clientes} label="Selecionar cliente cadastrado" onSelect={c => {
              setFormAcervo({ nome: c.nome, rg: c.rg, orgaoEmissor: c.orgaoEmissor, cpf: c.cpf, nomePai: c.nomePai, nomeMae: c.nomeMae, cidade: c.cidade, estado: c.estado });
            }} />
            {clientes.length > 0 && <div className="border-t border-dashed border-border/60" />}
            <div className="space-y-1">
              <Label className="text-xs">Nome Completo</Label>
              <Input className="h-9 text-sm uppercase" value={formAcervo.nome} onChange={e => setA("nome", e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">RG</Label>
                <Input className="h-9 text-sm font-mono" placeholder="0000000-0" value={formAcervo.rg} onChange={e => setA("rg", maskRg(e.target.value))} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Órgão Emissor</Label>
                <Input className="h-9 text-sm uppercase" value={formAcervo.orgaoEmissor} onChange={e => setA("orgaoEmissor", e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">CPF</Label>
              <Input className="h-9 text-sm font-mono" value={formAcervo.cpf} onChange={e => setA("cpf", maskCpf(e.target.value))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Nome do Pai</Label>
                <Input className="h-9 text-sm uppercase" value={formAcervo.nomePai} onChange={e => setA("nomePai", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Nome da Mãe</Label>
                <Input className="h-9 text-sm uppercase" value={formAcervo.nomeMae} onChange={e => setA("nomeMae", e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Cidade</Label>
                <Input className="h-9 text-sm" value={formAcervo.cidade} onChange={e => setA("cidade", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Estado</Label>
                <Input className="h-9 text-sm uppercase w-20" value={formAcervo.estado} onChange={e => setA("estado", e.target.value)} />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground bg-muted/40 rounded p-2">
              Data gerada automaticamente por extenso ({dataExtenso()}).
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDialogAcervoOpen(false)}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" onClick={async () => {
              if (!formAcervo.nome || !formAcervo.rg || !formAcervo.cpf) { alert("Preencha Nome, RG e CPF."); return; }
              const ok = await gerarPDFAcervo(formAcervo, semLogo);
              if (ok) setDialogAcervoOpen(false);
            }}><Download className="h-3.5 w-3.5" />Gerar PDF</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog 4: DSA ── */}
      <Dialog open={dialogDSAOpen} onOpenChange={setDialogDSAOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 pr-6">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1">Declaração de Segurança do Acervo (DSA)</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto flex-shrink-0">
                <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap">Sem logo</span>
                <div onClick={() => setSemLogo(v => !v)} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${semLogo ? "bg-amber-500" : "bg-muted"}`}>
                  <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${semLogo ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </div>
              </label>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Tipo de DSA */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDsaTipo("registro")}
                className={`h-9 rounded-md border text-xs font-medium transition-colors ${dsaTipo === "registro" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:border-primary/60"}`}
              >
                Concessão de Registro
              </button>
              <button
                type="button"
                onClick={() => setDsaTipo("aquisicao")}
                className={`h-9 rounded-md border text-xs font-medium transition-colors ${dsaTipo === "aquisicao" ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:border-primary/60"}`}
              >
                Autorização de Aquisição
              </button>
            </div>
            <ClienteSelector clientes={clientes} label="Selecionar cliente cadastrado" onSelect={c => {
              setFormDSA(prev => ({
                ...prev,
                nome: c.nome, dataNascimento: c.dataNascimento,
                naturalidade: `${c.localNascimento}/${c.ufNascimento}`.toUpperCase(),
                endereco: c.endereco, numero: c.numero, complemento: c.complemento, bairro: c.bairro,
                cep: c.cep, cidade: c.cidade, estado: c.estado, cpf: c.cpf,
              }));
            }} />
            {clientes.length > 0 && <div className="border-t border-dashed border-border/60" />}
            <div className="space-y-1">
              <Label className="text-xs">Nome Completo</Label>
              <Input className="h-9 text-sm uppercase" value={formDSA.nome} onChange={e => setDSA("nome", e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Naturalidade</Label>
                <Input className="h-9 text-sm uppercase" placeholder="MANAUS/AM" value={formDSA.naturalidade} onChange={e => setDSA("naturalidade", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Data de Nascimento</Label>
                <Input className="h-9 text-sm" type="date" value={formDSA.dataNascimento} onChange={e => setDSA("dataNascimento", e.target.value)}
                  onPaste={e => onPasteDate(e, v => setDSA("dataNascimento", v))} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Profissão</Label>
              <Input className="h-9 text-sm uppercase" value={formDSA.profissao} onChange={e => setDSA("profissao", e.target.value)} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Endereço (Rua/Beco)</Label>
                <Input className="h-9 text-sm uppercase" value={formDSA.endereco} onChange={e => setDSA("endereco", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Nº</Label>
                <Input className="h-9 text-sm" value={formDSA.numero} onChange={e => setDSA("numero", e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Complemento</Label>
                <Input className="h-9 text-sm" placeholder="s/c" value={formDSA.complemento} onChange={e => setDSA("complemento", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Bairro</Label>
                <Input className="h-9 text-sm uppercase" value={formDSA.bairro} onChange={e => setDSA("bairro", e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">CEP</Label>
                <Input className="h-9 text-sm font-mono" value={formDSA.cep} onChange={async e => {
                  const masked = maskCep(e.target.value); setDSA("cep", masked);
                  const addr = await buscarCep(masked);
                  if (addr) {
                    if (addr.logradouro) setDSA("endereco", titleCase(addr.logradouro));
                    if (addr.bairro) setDSA("bairro", titleCase(addr.bairro));
                    if (addr.localidade) setDSA("cidade", addr.localidade);
                    if (addr.uf) setDSA("estado", addr.uf.toUpperCase());
                  }
                }} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Cidade</Label>
                <Input className="h-9 text-sm" value={formDSA.cidade} onChange={e => setDSA("cidade", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Estado</Label>
                <Input className="h-9 text-sm uppercase" value={formDSA.estado} onChange={e => setDSA("estado", e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">CPF</Label>
              <Input className="h-9 text-sm font-mono" value={formDSA.cpf} onChange={e => setDSA("cpf", maskCpf(e.target.value))} />
            </div>
            <p className="text-[11px] text-muted-foreground bg-muted/40 rounded p-2">
              Data preenchida automaticamente: {format(getSiteDate(), "dd/MM/yyyy")}.
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDialogDSAOpen(false)}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" onClick={async () => {
              if (!formDSA.nome || !formDSA.dataNascimento || !formDSA.cpf) { alert("Preencha Nome, Data de Nascimento e CPF."); return; }
              const ok = await gerarPDFDSA(formDSA, dsaTipo, semLogo);
              if (ok) setDialogDSAOpen(false);
            }}><Download className="h-3.5 w-3.5" />Gerar PDF</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog 3: Residência ── */}
      <Dialog open={dialogResOpen} onOpenChange={setDialogResOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}
          // Arquivo solto fora dos botões de anexo: o navegador abriria o arquivo e o formulário seria perdido
          onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = "none"; }}
          onDrop={e => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 pr-6">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1">Declaração de Residência</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto flex-shrink-0">
                <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap">Sem logo</span>
                <div onClick={() => setSemLogo(v => !v)} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${semLogo ? "bg-amber-500" : "bg-muted"}`}>
                  <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${semLogo ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </div>
              </label>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-5 py-2">
            {/* Declarante */}
            <div>
              <p className="text-xs font-semibold text-primary mb-2 uppercase tracking-wide">Declarante (quem assina)</p>
              <div className="space-y-3">
                <ClienteSelector clientes={clientes} label="Selecionar declarante" onSelect={c => {
                  setR("nomeDeclarante", c.nome); setR("rgDeclarante", c.rg);
                  setR("orgaoDeclarante", c.orgaoEmissor); setR("cpfDeclarante", c.cpf);
                }} />
                <CaixaImportar titulo="Importar CNH ou RG do declarante"
                  descricao="Arraste aqui ou selecione: PDF ou foto — preenche nome, RG, órgão emissor e CPF"
                  lendo={lendoDocRes === "declarante"} progresso={lendoDocRes === "declarante" ? progressoDocRes : ""}
                  onArquivo={f => importarDocRes(f, "declarante")} />
                {conferenciaRes.declarante && (
                  <ConferirDocumento estado={conferenciaRes.declarante} valores={valoresRes("declarante")} titulo="Confira o declarante com o documento"
                    onConferido={k => setConferenciaRes(p => ({ ...p, declarante: p.declarante && { ...p.declarante, ok: [...p.declarante.ok, k] } }))}
                    onFechar={() => setConferenciaRes(p => ({ ...p, declarante: null }))} />
                )}
                <div className="space-y-1">
                  <Label className="text-xs">Nome Completo</Label>
                  <Input className="h-9 text-sm uppercase" value={formRes.nomeDeclarante} onChange={e => setR("nomeDeclarante", e.target.value)} />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">RG</Label>
                    <Input className="h-9 text-sm font-mono" placeholder="0000000-0" value={formRes.rgDeclarante} onChange={e => setR("rgDeclarante", maskRg(e.target.value))} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Órgão Emissor</Label>
                    <Input className="h-9 text-sm uppercase" value={formRes.orgaoDeclarante} onChange={e => setR("orgaoDeclarante", e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">CPF</Label>
                    <Input className="h-9 text-sm font-mono" value={formRes.cpfDeclarante} onChange={e => setR("cpfDeclarante", maskCpf(e.target.value))} />
                  </div>
                </div>
              </div>
            </div>
            <div className="border-t border-border/50" />
            {/* Declarado */}
            <div>
              <p className="text-xs font-semibold text-primary mb-2 uppercase tracking-wide">Declarado (quem reside)</p>
              <div className="space-y-3">
                <ClienteSelector clientes={clientes} label="Selecionar declarado" onSelect={c => {
                  setR("nomeDeclarado", c.nome); setR("rgDeclarado", c.rg);
                  setR("orgaoDeclarado", c.orgaoEmissor); setR("cpfDeclarado", c.cpf);
                  setR("nomePai", c.nomePai); setR("nomeMae", c.nomeMae);
                  setR("endereco", c.endereco); setR("numero", c.numero); setR("complemento", c.complemento); setR("bairro", c.bairro);
                  setR("cep", c.cep); setR("cidade", c.cidade); setR("estado", c.estado);
                }} />
                <CaixaImportar titulo="Importar CNH ou RG do declarado"
                  descricao="Arraste aqui ou selecione: PDF ou foto — preenche nome, RG, órgão emissor, CPF e filiação"
                  lendo={lendoDocRes === "declarado"} progresso={lendoDocRes === "declarado" ? progressoDocRes : ""}
                  onArquivo={f => importarDocRes(f, "declarado")} />
                {conferenciaRes.declarado && (
                  <ConferirDocumento estado={conferenciaRes.declarado} valores={valoresRes("declarado")} titulo="Confira o declarado com o documento"
                    onTrocarPais={() => {
                      setFormRes(p => ({ ...p, nomePai: p.nomeMae, nomeMae: p.nomePai }));
                      setConferenciaRes(p => ({ ...p, declarado: trocarPaisNaConferencia(p.declarado) }));
                    }}
                    onConferido={k => setConferenciaRes(p => ({ ...p, declarado: p.declarado && { ...p.declarado, ok: [...p.declarado.ok, k] } }))}
                    onFechar={() => setConferenciaRes(p => ({ ...p, declarado: null }))} />
                )}
                <div className="space-y-1">
                  <Label className="text-xs">Nome Completo</Label>
                  <Input className="h-9 text-sm uppercase" value={formRes.nomeDeclarado} onChange={e => setR("nomeDeclarado", e.target.value)} />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">RG</Label>
                    <Input className="h-9 text-sm font-mono" placeholder="0000000-0" value={formRes.rgDeclarado} onChange={e => setR("rgDeclarado", maskRg(e.target.value))} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Órgão Emissor</Label>
                    <Input className="h-9 text-sm uppercase" value={formRes.orgaoDeclarado} onChange={e => setR("orgaoDeclarado", e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">CPF</Label>
                    <Input className="h-9 text-sm font-mono" value={formRes.cpfDeclarado} onChange={e => setR("cpfDeclarado", maskCpf(e.target.value))} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Nome do Pai</Label>
                    <Input className="h-9 text-sm uppercase" value={formRes.nomePai} onChange={e => setR("nomePai", e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Nome da Mãe</Label>
                    <Input className="h-9 text-sm uppercase" value={formRes.nomeMae} onChange={e => setR("nomeMae", e.target.value)} />
                  </div>
                </div>
              </div>
            </div>
            <div className="border-t border-border/50" />
            {/* Endereço */}
            <div>
              <p className="text-xs font-semibold text-primary mb-2 uppercase tracking-wide">Endereço</p>
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-3">
                  <div className="col-span-3 space-y-1">
                    <Label className="text-xs">Endereço (Rua/Beco)</Label>
                    <Input className="h-9 text-sm" value={formRes.endereco} onChange={e => setR("endereco", titleCase(e.target.value))} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Nº</Label>
                    <Input className="h-9 text-sm" placeholder="58" value={formRes.numero} onChange={e => setR("numero", e.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Complemento</Label>
                    <Input className="h-9 text-sm" placeholder="BL-10, Apt 201, s/c" value={formRes.complemento} onChange={e => setR("complemento", e.target.value.toUpperCase())} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Bairro</Label>
                    <Input className="h-9 text-sm" placeholder="Ex: Cidade Nova" value={formRes.bairro} onChange={e => setR("bairro", titleCase(e.target.value))} />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">CEP</Label>
                    <Input className="h-9 text-sm font-mono" value={formRes.cep} onChange={async e => {
                      const masked = maskCep(e.target.value); setR("cep", masked);
                      const addr = await buscarCep(masked);
                      if (addr) {
                        if (addr.logradouro) setR("endereco", titleCase(addr.logradouro));
                        if (addr.bairro) setR("bairro", titleCase(addr.bairro));
                        if (addr.localidade) setR("cidade", addr.localidade);
                        if (addr.uf) setR("estado", addr.uf.toUpperCase());
                      }
                    }} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Cidade</Label>
                    <Input className="h-9 text-sm" value={formRes.cidade} onChange={e => setR("cidade", e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Estado</Label>
                    <Input className="h-9 text-sm uppercase" value={formRes.estado} onChange={e => setR("estado", e.target.value)} />
                  </div>
                </div>
              </div>
            </div>
            <div className="border-t border-border/50" />
            {/* Anexos */}
            <div>
              <p className="text-xs font-semibold text-primary mb-2 uppercase tracking-wide">Anexos (opcional)</p>
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">RG (imagem ou PDF)</Label>
                  {/* RG Frente */}
                  {rgDataUrl ? (
                    <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-muted/30 text-sm">
                      <Paperclip className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                      <span className="truncate flex-1 text-xs">{rgNome}</span>
                      <button onClick={clearRg}><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
                    </div>
                  ) : (
                    <BotaoAnexo rotulo="Anexar RG (Frente)" onArquivo={f => lerAnexo(f, setRgDataUrl, setRgNome)} />
                  )}
                  {/* RG Verso — aparece sempre (com ou sem frente) */}
                  {rgDataUrl2 ? (
                    <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-muted/30 text-sm">
                      <Paperclip className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                      <span className="truncate flex-1 text-xs">{rgNome2}</span>
                      <button onClick={clearRg2}><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
                    </div>
                  ) : (
                    <BotaoAnexo rotulo="Anexar RG (Verso)" onArquivo={f => lerAnexo(f, setRgDataUrl2, setRgNome2)} />
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Comprovante de Residência (imagem ou PDF)</Label>
                  {compDataUrl ? (
                    <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-muted/30 text-sm">
                      <Paperclip className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                      <span className="truncate flex-1 text-xs">{compNome}</span>
                      <button onClick={clearComp}><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
                    </div>
                  ) : (
                    <BotaoAnexo rotulo="Anexar Comprovante de Residência" onArquivo={f => lerAnexo(f, setCompDataUrl, setCompNome)} />
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground bg-muted/40 rounded p-2">
                  Anexos impressos em páginas separadas. Data: {dataExtenso()}.
                </p>
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDialogResOpen(false)}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" onClick={async () => {
              if (!formRes.nomeDeclarante || !formRes.nomeDeclarado || !formRes.endereco) {
                alert("Preencha Declarante, Declarado e Endereço."); return;
              }
              // letra duvidosa da CNH/RG lida ainda não conferida: pergunta antes de gerar (2026-12-01)
              const falta = [faltaConferir(conferenciaRes.declarante, valoresRes("declarante")), faltaConferir(conferenciaRes.declarado, valoresRes("declarado"))]
                .filter(Boolean).join(", ");
              if (falta && !window.confirm(`Ainda não conferido com o documento (letra duvidosa): ${falta}.\n\nGerar assim mesmo?`)) return;
              const ok = await gerarPDFResidencia(formRes, rgDataUrl, rgDataUrl2, compDataUrl, semLogo);
              if (ok) setDialogResOpen(false);
            }}><Download className="h-3.5 w-3.5" />Gerar PDF</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Dialog 5: Docs Emissão de CRAF ── */}
      {juntar && <JuntarPdfs iniciais={juntar.arquivos} onPronto={juntar.anexar} onFechar={() => { setJuntar(null); juntar.fim?.(); }} />}

      <Dialog open={dialogCrafOpen} onOpenChange={setDialogCrafOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2 pr-6">
              <FileText className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1">Docs Emissão de CRAF</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto flex-shrink-0">
                <span className="text-[10px] font-normal text-muted-foreground whitespace-nowrap">Sem logo</span>
                <div onClick={() => setSemLogo(v => !v)} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${semLogo ? "bg-amber-500" : "bg-muted"}`}>
                  <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${semLogo ? "translate-x-4.5" : "translate-x-0.5"}`} />
                </div>
              </label>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <ClienteSelector clientes={clientes} label="Selecionar cliente cadastrado" onSelect={c => setCrafNome(c.nome)} />
            {clientes.length > 0 && <div className="border-t border-dashed border-border/60" />}
            <div className="space-y-1">
              <Label className="text-xs">Nome Completo</Label>
              <Input className="h-9 text-sm uppercase" value={crafNome} onChange={e => setCrafNome(e.target.value)} />
            </div>
            <div className="border-t border-border/50" />
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Nota Fiscal (imagem ou PDF)</Label>
                {notaFiscalUrl ? (
                  <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-muted/30 text-sm">
                    <Paperclip className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                    <span className="truncate flex-1 text-xs">{notaFiscalNome}</span>
                    <button onClick={clearNotaFiscal}><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
                  </div>
                ) : (
                  <BotaoAnexo rotulo="Anexar Nota Fiscal" onArquivo={f => lerAnexo(f, setNotaFiscalUrl, setNotaFiscalNome)} />
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Autorização de Compra (imagem ou PDF)</Label>
                {autorizacaoCompraUrl ? (
                  <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-muted/30 text-sm">
                    <Paperclip className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                    <span className="truncate flex-1 text-xs">{autorizacaoCompraNome}</span>
                    <button onClick={clearAutorizacaoCompra}><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
                  </div>
                ) : (
                  <BotaoAnexo rotulo="Anexar Autorização de Compra" onArquivo={f => lerAnexo(f, setAutorizacaoCompraUrl, setAutorizacaoCompraNome)} />
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">CNH (imagem ou PDF)</Label>
                {cnhCrafUrl ? (
                  <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-muted/30 text-sm">
                    <Paperclip className="h-3.5 w-3.5 text-primary flex-shrink-0" />
                    <span className="truncate flex-1 text-xs">{cnhCrafNome}</span>
                    <button onClick={clearCnhCraf}><X className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" /></button>
                  </div>
                ) : (
                  <BotaoAnexo rotulo="Anexar CNH" onArquivo={f => lerAnexo(f, setCnhCrafUrl, setCnhCrafNome)} />
                )}
              </div>
              <p className="text-[11px] text-muted-foreground bg-muted/40 rounded p-2">
                Cada documento é anexado em uma página separada do PDF final.
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setDialogCrafOpen(false)}>Cancelar</Button>
            <Button size="sm" className="h-8 text-xs gap-1.5" onClick={async () => {
              const anexos = [
                notaFiscalUrl ? { label: "Nota Fiscal", dataUrl: notaFiscalUrl } : null,
                autorizacaoCompraUrl ? { label: "Autorização de Compra", dataUrl: autorizacaoCompraUrl } : null,
                cnhCrafUrl ? { label: "CNH", dataUrl: cnhCrafUrl } : null,
              ].filter((a): a is { label: string; dataUrl: string } => a !== null);
              if (anexos.length === 0) { alert("Anexe ao menos um documento."); return; }
              const ok = await gerarPDFCraf(crafNome, anexos);
              if (ok) setDialogCrafOpen(false);
            }}><Download className="h-3.5 w-3.5" />Gerar PDF</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </>
  );
}
