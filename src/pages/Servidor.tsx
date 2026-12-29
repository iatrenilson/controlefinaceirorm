// Tela "Servidor" (2026-12-29, o usuário: "uma tela de servidor que fica mostrando só as consultas, e eu deixo o notebook
// nessa tela"; depois: "devia ter tudo, mais chique, com cara de servidor"). Só mostra, não consulta nem muda nada: quem
// consulta é a Passarinho. Sempre escura. Num notebook de 1366 × 768 em tela cheia cabe tudo sem rolar.
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, ChevronRight, Clock, FileCheck2, Laptop, Maximize2, MessageCircle, Minimize2, RefreshCw, Smartphone, Bot, X } from "lucide-react";
import { useAppContext } from "@/hooks/useAppContext";
import { clienteNaEtapa, processoEmAndamento, type EtapaCliente } from "@/lib/situacaoProcesso";
import { useServidor, type Geral, type Pedido } from "@/hooks/useServidor";
import PassarinhoChaveFila from "@/components/PassarinhoChaveFila";
import Mapa, { type Lado, type Ponto } from "@/components/servidor/Mapa";
import Colunas from "@/components/servidor/Colunas";
import { dia, Gaveta, hora, Linhas, ListaCarteiras, ListaDocumentos, ListaEsperando, Mensagens, Nada } from "@/components/servidor/Detalhes";
import { grupoDaSituacao, ordenarProcessos } from "@/components/ResultadoConsulta";
import { conferirVersao } from "@/lib/atualizarApp";
import { avisoDaConsulta, inicioDoDiaManaus, juntarEventos, lendoAgora, porDia, porHora, type Evento, naoLida, type Lidas } from "@/lib/telaServidor";

const frase = (n: number, nome: string) => `${n} ${nome}${n === 1 ? "" : "s"}`;
// as mesmas etapas e a mesma conta das caixinhas de Clientes Armas (clienteNaEtapa)
const emAndamentoPf = (p: Geral["processos"][number]) => processoEmAndamento(p.status, "");
const ETAPAS: { id: EtapaCliente; nome: string; cor: string; resumo: string }[] = [
  { id: "doc", nome: "Documentação", cor: "#7c8a94", resumo: "Juntando os papéis, ainda sem entrada" },
  { id: "pagar", nome: "Em compensação", cor: "#338ced", resumo: "Aguardando a compensação do pagamento da taxa" },
  { id: "analise", nome: "Em análise", cor: "#d28e05", resumo: "Já estão em análise na Polícia Federal" },
  { id: "ok", nome: "Concluído", cor: "#0aac23", resumo: "Deferido ou concluído" },
  { id: "negado", nome: "Pendência", cor: "#eb6263", resumo: "Indeferido ou arquivado: escolha a nova situação em Clientes Armas" },
];
type Detalhe = "clientes" | "consultas" | "fila" | "problemas" | "documentos" | "recebidas" | "robo" | "esperando" | "carteiras";

// "Limpar" de cada lista (2026-12-29, o usuário pediu): esconde o que já foi visto, só neste computador; nada é apagado.
// Guarda a hora em que limpou; em "Esperando você", a última mensagem vista de cada pessoa (mensagem nova aparece de novo).
// Carteiras pagas é fixo e a fila anda sozinha: esses dois não têm o botão.
const LIMPAVEIS = ["clientes", "consultas", "problemas", "documentos", "recebidas", "robo", "esperando"] as const;
type Limpo = Partial<Record<Detalhe, number>> & { vistos?: string[]; lidas?: Lidas };
const LIMPO = "rw_servidor_limpo";
const lerLimpo = (): Limpo => { try { return JSON.parse(localStorage.getItem(LIMPO) || "{}") || {}; } catch { return {}; } };
const marcaEsperando = (e: { id: string; ultima: string }) => `${e.id}|${e.ultima}`;

const TELA_CHEIA = "rw_servidor_tela_cheia";
const FUSO = "America/Manaus";
const nomeDe = (x: { declaracao_clientes: { nome: string } | null }) => x.declaracao_clientes?.nome || "Cliente";
// "CARLOS EXEMPLO DE ALMEIDA CAVALCANTE" vira "CARLOS CAVALCANTE"
const nomeCurto = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 2 ? `${p[0]} ${p[p.length - 1]}` : n; };
const quando = (iso: string | null | undefined) => +new Date(iso || 0);
const haQuanto = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000));
  return m < 1 ? "agora" : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.floor(m / 60)} h` : `há ${Math.floor(m / 1440)} ${m < 2880 ? "dia" : "dias"}`;
};

const SELO = {
  negado: { nome: "Indeferido", cor: "#eb6263", classe: "border-[#eb6263]/40 bg-[#eb6263]/15 text-[#ffb3b3]" },
  analise: { nome: "Em análise", cor: "#d28e05", classe: "border-[#d28e05]/40 bg-[#d28e05]/15 text-[#f5cd74]" },
  aguardando: { nome: "Aguardando", cor: "#338ced", classe: "border-[#338ced]/40 bg-[#338ced]/15 text-[#a9d0fa]" },
  aprovado: { nome: "Deferido", cor: "#0aac23", classe: "border-[#0aac23]/40 bg-[#0aac23]/15 text-[#8fe39b]" },
};
const Selo = ({ status, n = 1 }: { status: string; n?: number }) => (
  <span className={`inline-block whitespace-nowrap rounded-md border px-1.5 py-px text-[11px] font-semibold ${SELO[grupoDaSituacao(status)].classe}`}>{n > 1 && `${n} × `}{status}</span>
);

const EVENTO: Record<Evento["tipo"], { icone: typeof Check; cor: string }> = {
  ok: { icone: Check, cor: "#3ecf6a" }, erro: { icone: X, cor: "#eb6263" }, pedido: { icone: Smartphone, cor: "#7fb8f5" },
  cliente: { icone: MessageCircle, cor: "#00c2a0" }, robo: { icone: Bot, cor: "#e6b23c" }, mudou: { icone: RefreshCw, cor: "#b9adf5" }, doc: { icone: FileCheck2, cor: "#3ecf6a" },
};

export default function Servidor() {
  const { user } = useAppContext();
  const { pedidos, pcs, situacoes, mudancas, msgs, esperando, geral, lidoEm, falhou, resposta, dif } = useServidor(user?.id);
  const [relogio, setRelogio] = useState(Date.now());
  const [cheia, setCheia] = useState(() => localStorage.getItem(TELA_CHEIA) === "1");
  const [aberto, setAberto] = useState<Detalhe | null>(null);
  // processo em andamento que as últimas consultas não conseguiram ler
  const leituraAntiga = (p: Geral["processos"][number]) => emAndamentoPf(p) && agora - quando(p.consultado_em) > 24 * 3600000;
  const [verGrupo, setVerGrupo] = useState<EtapaCliente | null>(null);
  const [limpo, setLimpo] = useState<Limpo>(lerLimpo);
  const guardarLimpo = (l: Limpo) => { setLimpo(l); try { localStorage.setItem(LIMPO, JSON.stringify(l)); } catch { /* sem espaço: vale até fechar a tela */ } };
  const [voltas, setVoltas] = useState(0); // "Mostrar de novo" nas mensagens: monta a lista outra vez
  const agora = relogio + dif.current;

  useEffect(() => {
    const t = setInterval(() => setRelogio(Date.now()), 1000);
    // versão nova do site: recarrega sozinha, menos no meio de uma consulta (data-ocupado)
    const v = setInterval(() => conferirVersao().catch(() => {}), 10 * 60000);
    return () => { clearInterval(t); clearInterval(v); };
  }, []);

  // a tela do notebook não apaga enquanto esta página está na frente (o Chrome solta a trava ao trocar de aba)
  useEffect(() => {
    let trava: { release: () => Promise<void> } | null = null, saiu = false;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (navigator as any).wakeLock?.request("screen").then((t: any) => { if (saiu) t.release().catch(() => {}); else trava = t; }).catch(() => {});
    };
    pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => { saiu = true; document.removeEventListener("visibilitychange", pedir); trava?.release().catch(() => {}); };
  }, []);

  const trocarTela = () => {
    const v = !cheia;
    setCheia(v);
    localStorage.setItem(TELA_CHEIA, v ? "1" : "0");
    if (v) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };

  const inicioHoje = inicioDoDiaManaus(agora);
  const todos = pedidos ?? [];
  // "rodando" parado há mais de 10 min morreu no meio (a Passarinho põe de volta na fila depois)
  const rodando = todos.filter(p => p.status === "rodando" && agora - quando(p.atualizado_em || p.pedido_em) < 10 * 60000);
  const fila = todos.filter(p => p.status === "pendente").sort((a, b) => Number(a.automatico) - Number(b.automatico) || quando(a.pedido_em) - quando(b.pedido_em));
  const terminados = todos.filter(p => p.status === "feito" || (p.status === "erro" && p.mensagem !== "consulta geral parada"));
  const hoje = terminados.filter(p => quando(p.atualizado_em) >= inicioHoje);
  // o que aparece nos números de cima: de hoje e depois do último "Limpar"
  const desde = (k: Detalhe) => Math.max(inicioHoje, (limpo[k] ?? 0) + 1);
  const feitas = hoje.filter(p => p.status === "feito" && quando(p.atualizado_em) >= desde("consultas"));
  const erros = hoje.filter(p => p.status === "erro" && quando(p.atualizado_em) >= desde("problemas"));
  // pedidos que o próprio cliente fez pelo celular (2026-12-29, o usuário pediu): "automatico" é só a consulta geral do
  // escritório. Quem ainda está na fila ou sendo consultado aparece sempre, em cima, mesmo pedido ontem ou depois do Limpar
  const emAndamento = (p: Pedido) => p.status === "pendente" || p.status === "rodando";
  const doCelular = todos.filter(p => !p.automatico && (emAndamento(p) || (terminados.includes(p) && quando(p.pedido_em) >= desde("clientes"))))
    .sort((a, b) => Number(emAndamento(b)) - Number(emAndamento(a)) || quando(b.pedido_em) - quando(a.pedido_em));
  const docsHoje = (geral?.docs ?? []).filter(d => quando(d.created_at) >= desde("documentos"));
  const esperandoVer = esperando?.filter(e => !limpo.vistos?.includes(marcaEsperando(e))) ?? null;
  // leu a conversa: sai de "Mensagens recebidas" (o que é de outro dia não precisa ficar guardado)
  const lerConversa = (id: string, ate: number) => guardarLimpo({ ...limpo, lidas: { ...Object.fromEntries(Object.entries(limpo.lidas ?? {}).filter(([, t]) => t >= inicioHoje)), [id]: Math.max(ate, limpo.lidas?.[id] ?? 0) } });
  const ligado = (p: { visto_em: string }) => agora - quando(p.visto_em) < 90000;
  const atendendo = pcs.filter(p => ligado(p) && p.atende);
  const semLer = falhou || (lidoEm > 0 && relogio - lidoEm > 90000);
  const carregando = pedidos === null && !falhou;

  // contas que só mudam quando chega dado novo (ou vira o minuto), não a cada segundo
  const minuto = Math.floor(agora / 60000);
  const zap = useMemo(() => {
    const t = minuto * 60000 + 59999, l = (msgs ?? []).filter(m => quando(m.criada_em) <= t && m.status !== "pendente" && m.status !== "erro");
    const h = l.filter(m => quando(m.criada_em) >= inicioDoDiaManaus(t));
    return { horas: porHora(l, t), recebidas: h.filter(m => m.de === "cliente" && quando(m.criada_em) > (limpo.recebidas ?? 0) && naoLida(m, limpo.lidas)).length, robo: h.filter(m => m.de === "robo" && quando(m.criada_em) > (limpo.robo ?? 0)).length, voce: h.filter(m => m.de === "eu").length,
      ultima: Math.max(0, ...l.map(m => quando(m.criada_em))) };
  }, [msgs, minuto, limpo.recebidas, limpo.robo, limpo.lidas]);
  const dias = useMemo(() => porDia(geral?.dias ?? [], minuto * 60000), [geral, minuto]);
  const etapas = useMemo(() => Object.fromEntries(ETAPAS.map(e => [e.id, (geral?.clientes ?? []).filter(c => clienteNaEtapa(c.status, geral?.lidas.get(c.id), e.id))])) as Record<EtapaCliente, Geral["clientes"]>, [geral]);
  const registro = useMemo(() => juntarEventos([
    ...todos.map(p => ({ t: quando(p.pedido_em), tipo: "pedido" as const, texto: p.automatico ? "Consulta geral pedida" : `${nomeDe(p)} pediu consulta` })),
    ...terminados.map(p => ({ t: quando(p.atualizado_em), tipo: p.status === "erro" ? "erro" as const : "ok" as const, texto: `${p.status === "erro" ? "Não consultado" : "Consultado"}: ${nomeDe(p)}` })),
    ...(msgs ?? []).filter(m => m.de !== "eu" && m.status !== "pendente").map(m => ({ t: quando(m.criada_em), tipo: m.de === "robo" ? "robo" as const : "cliente" as const,
      texto: m.de === "robo" ? `Robô escreveu para ${m.whatsapp_conversas?.nome || "um cliente"}` : `Mensagem de ${m.whatsapp_conversas?.nome || "um cliente"}` })),
    ...(mudancas ?? []).map(m => ({ t: quando(m.status_mudou_em), tipo: "mudou" as const, texto: `${nomeDe(m)}: ${m.status}` })),
    ...(geral?.docs ?? []).map(d => ({ t: quando(d.created_at), tipo: "doc" as const, texto: `Documento guardado: ${d.carteira_clientes?.nome || "cliente"}` })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], minuto * 60000 + 59999), [pedidos, msgs, mudancas, geral, minuto]);

  const lendo = rodando.length ? lendoAgora(rodando[0].mensagem) : null;
  const pfFora = /fora do ar/i.test(terminados[0]?.mensagem || "") && terminados[0]?.status === "erro";
  const ultimaLeitura = (origem: string) => Math.max(0, ...(geral?.processos ?? []).filter(p => (p.origem === "sinarm") === (origem === "sinarm")).map(p => quando(p.consultado_em)));
  const lido = (o: string) => { const u = ultimaLeitura(o); return u ? `Lido ${haQuanto(agora - u)}` : "Sem leitura"; };
  const ms = resposta[resposta.length - 1];
  const pontos: Record<Lado, Ponto> = {
    carteira: { nome: "CAC em Dia", info: `${todos.filter(p => !p.automatico && quando(p.pedido_em) >= inicioHoje).length} pedidos hoje`, estado: rodando.some(p => !p.automatico) ? "ativo" : "ok" },
    whats: { nome: "WhatsApp", info: zap.ultima ? `Mensagem ${haQuanto(agora - zap.ultima)}` : "Sem mensagens", estado: zap.ultima && agora - zap.ultima < 2 * 60000 ? "ativo" : zap.ultima ? "ok" : "neutro" },
    portal: { nome: "Portal PF", info: lendo === "portal" ? "Consultando" : pfFora ? "Fora do ar" : lido("portal"), estado: lendo === "portal" ? "ativo" : pfFora ? "fora" : ultimaLeitura("portal") ? "ok" : "neutro" },
    sinarm: { nome: "Sinarm CAC", info: lendo === "sinarm" ? "Consultando" : lido("sinarm"), estado: lendo === "sinarm" ? "ativo" : ultimaLeitura("sinarm") ? "ok" : "neutro" },
    banco: { nome: "Banco de dados", info: semLer ? "Sem resposta" : ms ? `Responde em ${ms} ms` : "Conectando", estado: semLer ? "fora" : ms ? "ok" : "neutro" },
  };
  const s = rodando.length ? Math.max(0, Math.round((agora - quando(rodando[0].atualizado_em || rodando[0].pedido_em)) / 1000)) : 0;
  const nomePc = atendendo[0]?.nome || "Computador";
  const servidor: Parameters<typeof Mapa>[0]["servidor"] = semLer ? { nome: "Internet", grande: "Caiu", frase: "Sem conexão, tentando de novo", estado: "fora" }
    : carregando ? { nome: "Central", grande: "...", frase: "Conectando", estado: "neutro" }
    : !atendendo.length ? { nome: "Servidor", grande: "Parado", frase: "Nenhum computador atendendo", estado: "fora" }
    : rodando.length ? { nome: nomePc, grande: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, frase: nomeDe(rodando[0]), estado: "ativo" }
    : { nome: nomePc, grande: "Livre", frase: "Esperando pedidos", estado: "ok" };
  const bom = !semLer && atendendo.length > 0;
  const linhaConsulta = (p: Pedido) => {
    const aviso = avisoDaConsulta(p.status, p.mensagem), procs = situacoes[p.cliente_id], erro = p.status === "erro";
    const contagem = new Map<string, number>();
    for (const x of ordenarProcessos(procs ?? [])) contagem.set(x.status, (contagem.get(x.status) || 0) + 1);
    const t = quando(p.atualizado_em);
    return (
      <li key={p.id} className="flex items-start gap-2.5 py-2 animate-in fade-in slide-in-from-top-2 duration-500">
        <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${erro ? "bg-[#eb6263]/20 text-[#ff9c9c]" : "bg-[#0aac23]/20 text-[#6fdc80]"}`}>
          {erro ? <X className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{nomeDe(p)}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
            {!erro && [...contagem].slice(0, 4).map(([st, n]) => <Selo key={st} status={st} n={n} />)}
            {!erro && procs && !procs.length && <span className="text-[#94a1ab]">Nenhum processo</span>}
            {aviso && <span className={`flex items-center gap-1 ${erro ? "text-[#ffb3b3]" : "text-[#f5cd74]"}`}>{!erro && <AlertTriangle className="h-3 w-3" />}{aviso}</span>}
          </div>
        </div>
        <span className="shrink-0 pt-0.5 text-xs tabular-nums text-[#94a1ab]">{t < inicioHoje && `${dia(t)} `}{hora(t)}</span>
      </li>
    );
  };
  const v = (n: number | null | undefined) => pedidos === null || n == null ? "–" : n.toLocaleString("pt-BR");

  return (
    <div data-ocupado={rodando.length ? "" : undefined}
      className={`dark srv ${cheia ? "fixed inset-0 z-[60]" : "min-h-[calc(100vh-3rem)]"} flex flex-col gap-2.5 overflow-y-auto bg-[#090d10] p-3 font-display text-[#eef2f4]`}>
      <style>{CSS}</style>

      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-lg font-bold">Central Passarinho</h1>
        <span className={`flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold ${bom ? "border-[#0aac23]/50 bg-[#0aac23]/15 text-[#8fe39b]" : carregando ? "border-[#26303a] text-[#94a1ab]" : "border-[#eb6263]/60 bg-[#eb6263]/20 text-[#ffb3b3]"}`}>
          <i className={`h-2 w-2 rounded-full ${bom ? "srv-pisca bg-[#3ecf6a]" : carregando ? "bg-[#56616b]" : "srv-pisca bg-[#eb6263]"}`} />
          {semLer ? "Sem conexão" : carregando ? "Conectando" : bom ? "No ar" : "Servidor parado"}
        </span>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94a1ab]">
          {pcs.slice(0, 3).map(p => (
            <span key={p.maquina} className="flex items-center gap-1.5">
              <Laptop className="h-4 w-4" style={{ color: !ligado(p) ? "#56616b" : p.atende ? "#3ecf6a" : "#d28e05" }} />
              <b className="font-medium text-[#cfd7dc]">{p.nome || "Computador"}</b>{!ligado(p) ? "desligado" : p.atende ? "atendendo" : "ligado, não atende"} · versão {p.versao}
            </span>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-4">
          {cheia && <PassarinhoChaveFila />}
          <span className="hidden text-right text-xs leading-tight text-[#94a1ab] sm:block">{new Date(agora).toLocaleDateString("pt-BR", { timeZone: FUSO, weekday: "long" })}<br />{new Date(agora).toLocaleDateString("pt-BR", { timeZone: FUSO, day: "numeric", month: "long" })}</span>
          <span className="font-mono text-3xl font-semibold tabular-nums">{hora(agora, true)}</span>
          <button type="button" onClick={trocarTela} className="flex items-center gap-1.5 rounded-lg border border-[#26303a] px-2.5 py-1.5 text-xs font-medium text-[#cfd7dc] hover:bg-white/5">
            {cheia ? <><Minimize2 className="h-4 w-4" />Mostrar menu</> : <><Maximize2 className="h-4 w-4" />Tela cheia</>}
          </button>
        </div>
      </header>

      <section className="grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#1d262d] bg-[#1d262d] sm:grid-cols-3 lg:grid-cols-9">
        <Numero destaque aoClicar={() => setAberto("clientes")} rotulo="Pedidos dos clientes" valor={v(doCelular.length)} />
        <Numero aoClicar={() => setAberto("consultas")} rotulo="Consultas hoje" valor={v(feitas.length)} />
        <Numero aoClicar={() => setAberto("fila")} rotulo="Na fila" valor={v(fila.length)} />
        <Numero aoClicar={() => setAberto("problemas")} rotulo="Não consultados" valor={v(erros.length)} alerta={erros.length > 0} />
        <Numero aoClicar={() => setAberto("documentos")} rotulo="Documentos hoje" valor={v(geral && docsHoje.length)} />
        <Numero aoClicar={() => setAberto("recebidas")} rotulo="Mensagens recebidas" valor={v(msgs && zap.recebidas)} />
        <Numero aoClicar={() => setAberto("robo")} rotulo="Respostas do robô" valor={v(msgs && zap.robo)} />
        <Numero aoClicar={() => setAberto("esperando")} rotulo="Esperando você" valor={v(esperandoVer?.length)} alerta={!!esperandoVer?.length} />
        <Numero aoClicar={() => setAberto("carteiras")} rotulo="Carteiras pagas" valor={geral ? `${v(geral.pagas)} de ${v(geral.carteiras)}` : "–"} />
      </section>

      <div className="grid flex-[3] grid-cols-1 gap-2.5 lg:min-h-[330px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)_minmax(0,1.15fr)]">
        <Quadro titulo="WhatsApp em 24 horas" lado={msgs && `Você respondeu ${zap.voce} hoje`}>
          <Colunas dados={zap.horas} nomes={["Recebidas", "Enviadas"]} cores={["#338ced", "#e76624"]} rotulo={t => `${hora(t).slice(0, 2)}h`} marcas={[0, 6, 12, 18, 23]} altura="min-h-20" />
          <h3 className="mb-1 mt-2 text-xs font-semibold text-[#94a1ab]">Esperando sua resposta</h3>
          <Lista vazio={esperando === null ? "Aguardando os dados." : "Ninguém esperando."} tem={!!esperandoVer?.length} altura="lg:h-[104px] lg:flex-none">
            {(esperandoVer ?? []).map(e => {
              const t = agora - quando(e.desde);
              return (
                <li key={e.id} className="flex items-center gap-2 py-1 text-sm">
                  <span className="min-w-0 flex-1 truncate">{e.cliente || e.nome || e.telefone}</span>
                  <span className={`shrink-0 text-xs tabular-nums ${t > 3 * 3600000 ? "text-[#ffb3b3]" : "text-[#94a1ab]"}`}>{haQuanto(t)}</span>
                </li>
              );
            })}
          </Lista>
        </Quadro>

        <Quadro titulo="Ao vivo" lado={rodando.length > 1 ? `${rodando.length} consultas ao mesmo tempo` : null}>
          <div className="min-h-[220px] flex-1 lg:min-h-0 lg:basis-0"><Mapa pontos={pontos} servidor={servidor} batida={lidoEm} /></div>
          <div className="mt-1 flex items-center gap-2 overflow-hidden border-t border-[#1d262d] pt-2 text-xs">
            <span className="shrink-0 font-semibold text-[#94a1ab]">Próximos</span>
            {fila.length ? <>
              {fila.slice(0, 3).map(p => <span key={p.id} className="min-w-0 truncate rounded-md bg-[#1a2329] px-2 py-1" title={nomeDe(p)}>{nomeCurto(nomeDe(p))}</span>)}
              {fila.length > 3 && <span className="shrink-0 text-[#94a1ab]">e mais {fila.length - 3}</span>}
            </> : <span className="py-1 text-[#94a1ab]">Fila vazia</span>}
          </div>
        </Quadro>

        <Quadro titulo="Últimas consultas">
          <Lista vazio={pedidos === null ? "Aguardando os dados." : "Nenhuma consulta nos últimos 3 dias."} tem={terminados.length > 0}>
            {terminados.slice(0, 14).map(linhaConsulta)}
          </Lista>
        </Quadro>
      </div>

      <div className="grid flex-[2] grid-cols-1 gap-2.5 sm:grid-cols-2 lg:min-h-[225px] lg:grid-cols-[minmax(0,1fr)_minmax(0,.8fr)_minmax(0,1.3fr)_minmax(0,1.15fr)]">
        <Quadro titulo="Consultas por dia">
          <Colunas dados={dias} nomes={["Consultados", "Não consultados"]} cores={["#00a888", "#eb6263"]} rotulo={dia} marcas={[0, 6, 13]} altura="min-h-24" />
        </Quadro>
        <Quadro titulo="Clientes por situação" lado={geral && frase(geral.clientes.length, "cliente")}>
          <ul className="flex flex-1 flex-col justify-around gap-1">
            {ETAPAS.filter(e => (e.id !== "negado" && e.id !== "pagar") || etapas[e.id].length > 0).map(e => (
              <li key={e.id}>
                <button type="button" onClick={() => setVerGrupo(e.id)} title="Clique para ver os clientes" className="-mx-1.5 block w-[calc(100%+0.75rem)] rounded-md px-1.5 py-0.5 text-left hover:bg-white/5">
                  <span className="flex justify-between text-sm"><span className="text-[#cfd7dc]">{e.nome}</span><b className="tabular-nums">{geral ? etapas[e.id].length : "–"}</b></span>
                  <span className="mt-1 block h-1.5 rounded-full bg-[#1a2329]"><span className="block h-full rounded-full transition-all duration-700" style={{ width: `${(etapas[e.id].length / Math.max(1, ...Object.values(etapas).map(l => l.length))) * 100}%`, background: e.cor }} /></span>
                </button>
              </li>
            ))}
          </ul>
        </Quadro>
        <Quadro titulo="Processos que mudaram de situação" lado="7 dias">
          <Lista vazio={mudancas === null ? "Aguardando os dados." : "Nenhuma mudança nesta semana."} tem={!!mudancas?.length}>
            {(mudancas ?? []).map(m => (
              <li key={m.id} className="relative flex items-center gap-3 py-1.5 pl-3">
                <i className="absolute inset-y-2 left-0 w-[3px] rounded-full" style={{ background: SELO[grupoDaSituacao(m.status)].cor }} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{nomeDe(m)}</div>
                  <div className="truncate text-xs text-[#94a1ab]">{m.servico}</div>
                </div>
                <div className="shrink-0 text-right">
                  <Selo status={m.status} />
                  <div className="mt-0.5 text-[11px] tabular-nums text-[#94a1ab]">{dia(quando(m.status_mudou_em))} {hora(quando(m.status_mudou_em))}</div>
                </div>
              </li>
            ))}
          </Lista>
        </Quadro>
        <Quadro titulo="Registro">
          <Lista vazio="Aguardando movimento." tem={registro.length > 0} linhas={false}>
            {registro.map(e => {
              const { icone: Icone, cor } = EVENTO[e.tipo];
              return (
                <li key={e.tipo + e.texto + e.t} className="flex items-center gap-2 py-[3px] font-mono text-[11.5px]">
                  <span className="shrink-0 tabular-nums text-[#7d8a94]">{hora(e.t)}</span>
                  <Icone className="h-3.5 w-3.5 shrink-0" style={{ color: cor }} />
                  <span className="min-w-0 flex-1 truncate text-[#cfd7dc]" title={e.texto}>{e.texto}</span>
                  {e.vezes > 1 && <span className="shrink-0 text-[#94a1ab]">×{e.vezes}</span>}
                </li>
              );
            })}
          </Lista>
        </Quadro>
      </div>

      {verGrupo && (() => {
        const e = ETAPAS.find(x => x.id === verGrupo)!;
        const mostra = (p: Geral["processos"][number]) => verGrupo === "pagar" ? /^\s*aguardando pag/i.test(p.status) : verGrupo === "analise" ? emAndamentoPf(p) && !/^\s*aguardando pag/i.test(p.status) : verGrupo === "negado" ? /^\s*(indeferid|arquivad|cancelad)/i.test(p.status) : verGrupo === "ok" ? /^\s*(deferid|conclu)/i.test(p.status) : false;
        const linhas = etapas[verGrupo].map(c => { const procs = (geral?.processos ?? []).filter(p => p.cliente_id === c.id && mostra(p)); return { c, procs, antiga: procs.some(leituraAntiga) }; })
          .sort((a, b) => Number(b.antiga) - Number(a.antiga));
        return (
          <Gaveta titulo={`${e.nome}: ${frase(linhas.length, "cliente")}`} resumo={e.resumo} onFechar={() => setVerGrupo(null)}>
            {linhas.length ? <Linhas>{linhas.map(({ c, procs, antiga }) => (
              <li key={c.id} className="py-2.5">
                <div className="truncate text-sm font-semibold">{c.nome}</div>
                {procs.slice(0, 4).map(p => (
                  <div key={p.id} className="mt-1 flex items-start gap-2 text-xs text-[#94a1ab]">
                    <span className="min-w-0 flex-1">{p.servico}</span><Selo status={p.status} />
                    <span className="w-20 shrink-0 text-right tabular-nums">{p.consultado_em && `${dia(quando(p.consultado_em))} ${hora(quando(p.consultado_em))}`}</span>
                  </div>
                ))}
                {procs.length > 4 && <div className="mt-1 text-xs text-[#94a1ab]">e mais {procs.length - 4}</div>}
                {antiga && <div className="mt-1 flex items-center gap-1 text-xs text-[#f5cd74]"><AlertTriangle className="h-3 w-3" />Sem leitura há mais de 1 dia: a situação pode ter mudado</div>}
                {verGrupo === "analise" && !procs.length && <div className="mt-1 text-xs text-[#94a1ab]">Marcado em Clientes Armas; a Passarinho ainda não leu processo dele</div>}
              </li>))}</Linhas> : <Nada>Nenhum cliente nesta situação.</Nada>}
          </Gaveta>
        );
      })()}

      {aberto && user && (() => {
        const d: Record<Detalhe, [string, string, React.ReactNode]> = {
          clientes: ["Pedidos dos clientes hoje", `Pediram consulta pelo celular: ${new Set(doCelular.map(p => p.cliente_id)).size === 1 ? "1 cliente" : `${new Set(doCelular.map(p => p.cliente_id)).size} clientes`}`,
            doCelular.length ? <Linhas>{doCelular.map(p => emAndamento(p) ? (
              <li key={p.id} className="flex items-start gap-2.5 py-2">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#338ced]/20 text-[#7db8f5]"><Clock className="h-3.5 w-3.5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{nomeDe(p)}</div>
                  <div className="mt-1 text-xs text-[#7db8f5]">{p.status === "rodando" ? "Consultando" : `Na fila ${haQuanto(agora - quando(p.pedido_em))}`}</div>
                </div>
                <span className="shrink-0 pt-0.5 text-xs tabular-nums text-[#94a1ab]">{quando(p.pedido_em) < inicioHoje && `${dia(quando(p.pedido_em))} `}{hora(quando(p.pedido_em))}</span>
              </li>) : linhaConsulta(p))}</Linhas> : <Nada>Nenhum cliente pediu consulta hoje.</Nada>],
          consultas: ["Consultas hoje", feitas.length === 1 ? "1 cliente consultado" : `${feitas.length} clientes consultados`, feitas.length ? <Linhas>{feitas.map(linhaConsulta)}</Linhas> : <Nada>Nenhuma consulta para mostrar.</Nada>],
          problemas: ["Não consultados hoje", "Clientes que a Passarinho não conseguiu ler, e o motivo", erros.length ? <Linhas>{erros.map(linhaConsulta)}</Linhas> : <Nada>Nenhum cliente sem consulta.</Nada>],
          fila: ["Na fila", "Na ordem em que serão consultados", fila.length ? <Linhas>{fila.map((p, i) => (
            <li key={p.id} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="w-5 text-right tabular-nums text-[#94a1ab]">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{nomeDe(p)}</span>
              <span className="shrink-0 text-xs tabular-nums text-[#94a1ab]">{p.automatico ? "Consulta geral" : "Pedido do cliente"} · {hora(quando(p.pedido_em))}</span>
            </li>))}</Linhas> : <Nada>Fila vazia.</Nada>],
          documentos: ["Documentos hoje", "Entraram nas carteiras. Clique para abrir", <ListaDocumentos docs={docsHoje} />],
          recebidas: ["Mensagens recebidas hoje", "O que os clientes escreveram", <Mensagens key={voltas} uid={user.id} de="cliente" desde={desde("recebidas")} lidas={limpo.lidas ?? {}} onLer={lerConversa} />],
          robo: ["Respostas do robô hoje", "O que o robô escreveu, e para quem", <Mensagens uid={user.id} de="robo" desde={desde("robo")} />],
          esperando: ["Esperando você", "Só receberam resposta automática. Quem espera há mais tempo em cima", <ListaEsperando lista={esperandoVer ?? []} haQuanto={iso => haQuanto(agora - quando(iso))} />],
          carteiras: ["Carteiras pagas", "Quem vence primeiro em cima", <ListaCarteiras uid={user.id} />],
        };
        const [titulo, resumo, corpo] = d[aberto];
        const quantos: Partial<Record<Detalhe, number>> = { clientes: doCelular.filter(p => !emAndamento(p)).length, consultas: feitas.length, problemas: erros.length, documentos: docsHoje.length, recebidas: zap.recebidas, robo: zap.robo, esperando: esperandoVer?.length };
        const podeLimpar = (LIMPAVEIS as readonly string[]).includes(aberto);
        const limpouEm = limpo[aberto] ?? 0;
        const jaLidas = Object.values(limpo.lidas ?? {}).filter(t => t >= desde("recebidas")).length;
        // "Mostrar de novo" só enquanto há algo escondido para mostrar
        const escondido = aberto === "esperando" ? (esperando?.length ?? 0) > (esperandoVer?.length ?? 0) : limpouEm >= inicioHoje || (aberto === "recebidas" && jaLidas > 0);
        const limpar = () => guardarLimpo({ ...limpo, [aberto]: agora, ...(aberto === "esperando" && { vistos: (esperando ?? []).map(marcaEsperando) }) });
        const voltar = () => { setVoltas(n => n + 1); guardarLimpo({ ...limpo, [aberto]: 0, ...(aberto === "esperando" && { vistos: [] }), ...(aberto === "recebidas" && { lidas: {} }) }); };
        return (
          <Gaveta key={aberto} titulo={titulo} resumo={resumo} onFechar={() => setAberto(null)} onLimpar={podeLimpar && quantos[aberto] ? limpar : undefined}>
            {podeLimpar && escondido && (
              <div className="mb-3 flex items-center gap-3 rounded-lg bg-[#172027] px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 text-[#cfd7dc]">{aberto === "recebidas" && jaLidas > 0 ? `Você já leu ${jaLidas === 1 ? "1 pessoa" : `${jaLidas} pessoas`}.` : `Você limpou esta lista${limpouEm ? ` às ${hora(limpouEm)}` : ""}.`}</span>
                <button type="button" onClick={voltar} className="shrink-0 font-semibold text-[#7db8f5] hover:underline">Mostrar de novo</button>
              </div>
            )}
            {corpo}
          </Gaveta>
        );
      })()}
    </div>
  );
}

const CSS = `
.srv ::-webkit-scrollbar{width:6px}.srv ::-webkit-scrollbar-thumb{background:#26303a;border-radius:9px}.srv ::-webkit-scrollbar-track{background:transparent}
@keyframes srv-anda{from{offset-distance:0%;opacity:0}15%{opacity:1}85%{opacity:1}to{offset-distance:100%;opacity:0}}
@keyframes srv-gira{to{transform:rotate(360deg)}}
@keyframes srv-pisca{50%{opacity:.35}}
.srv-ponto{animation:srv-anda 1.6s linear infinite both}
.srv-batida{animation:srv-anda 1.2s ease-out 1 both}
.srv-gira{transform-origin:320px 141px;animation:srv-gira 1.8s linear infinite}
.srv-pisca{animation:srv-pisca 2s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){.srv-ponto,.srv-batida{display:none}.srv-gira,.srv-pisca{animation:none}}`;

function Numero({ rotulo, valor, alerta, destaque, aoClicar }: { rotulo: string; valor: string; alerta?: boolean; destaque?: boolean; aoClicar: () => void }) {
  return (
    <button type="button" onClick={aoClicar} title="Clique para ver a lista" className={`group min-w-0 bg-[#0e1418] px-3 py-2 lg:px-2 2xl:px-3 text-left hover:bg-[#18222a] focus-visible:bg-[#18222a] focus-visible:outline-none ${destaque ? "col-span-2 sm:col-span-1" : ""}`}>
      <div className={`text-[26px] font-bold leading-tight tabular-nums ${alerta ? "text-[#ff9c9c]" : ""}`}>{valor}</div>
      <div className="flex items-center gap-1 text-xs text-[#94a1ab] group-hover:text-[#eef2f4]"><span className="truncate">{rotulo}</span><ChevronRight className="h-3 w-3 shrink-0 lg:hidden 2xl:block" /></div>
    </button>
  );
}

function Quadro({ titulo, lado, children }: { titulo: string; lado?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex min-h-0 flex-col rounded-xl border border-[#1d262d] bg-[#0e1418] p-3">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h2 className="truncate text-sm font-semibold">{titulo}</h2>
        {lado && <span className="shrink-0 text-xs text-[#94a1ab]">{lado}</span>}
      </div>
      {children}
    </section>
  );
}

// no computador a lista ocupa só o espaço do quadro (rola por dentro); no celular fica inteira até um limite
function Lista({ tem, vazio, altura = "lg:min-h-0 lg:flex-1 lg:basis-0", linhas = true, children }: { tem: boolean; vazio: string; altura?: string; linhas?: boolean; children: React.ReactNode }) {
  if (!tem) return <p className={`py-1 text-sm text-[#94a1ab] ${altura}`}>{vazio}</p>;
  return <ul className={`max-h-80 overflow-y-auto pr-1 lg:max-h-none ${linhas ? "divide-y divide-[#1a2329]" : ""} ${altura}`}>{children}</ul>;
}
