// Profissão escrita no comprovante de ocupação (item 5 dos Docs CR): contracheque, holerite, CTPS, pró-labore, DECORE...
// (2026-12-23, o usuário pediu: "caso eu esqueça de preencher, você já preenche"). Na dúvida devolve vazio.
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

// começo dos cargos mais comuns: usado quando o documento não separa o cargo com "Cargo:"
const CARGO = /\b(?:ACOUGUEIR|ADMINISTRADOR|ADVOGAD|AGENTE|AGRICULTOR|AJUDANTE|ALMOXARIF|ANALISTA|APRENDIZ|ARQUITET|ARTIFICE|ASSESSOR|ASSISTENTE|ATENDENTE|AUDITOR|AUXILIAR|BALCONISTA|BIOMEDIC|BOMBEIR|CABO|CAIXA|CARPINTEIR|CARTEIR|CHEFE|COMPRADOR|CONFERENTE|CONSULTOR|CONTADOR|CONTROLADOR|COORDENADOR|CORRETOR|COZINHEIR|DELEGAD|DENTISTA|DESENHISTA|DIRETOR|ELETRICISTA|ELETROTECNIC|EMPILHADEIRISTA|ENCANADOR|ENCARREGAD|ENFERMEIR|ENGENHEIR|ESCRITURARI|ESCRIVA|ESTAGIARI|ESTOQUISTA|FARMACEUTIC|FATURISTA|FERRAMENTEIR|FISCAL|FISIOTERAPEUTA|FRENTISTA|GARCOM|GARCONETE|GERENTE|GESTOR|GUARDA|INSPETOR|INSTALADOR|INSTRUTOR|INVESTIGADOR|JARDINEIR|LIDER|MAQUINISTA|MARCENEIR|MARINHEIR|MECANIC|MEDIC|MESTRE|MONTADOR|MOTOBOY|MOTOCICLISTA|MOTORISTA|NUTRICIONISTA|OFICIAL|OPERADOR|PADEIR|PASTOR|PEDREIR|PERITO|PILOTO|PINTOR|POLICIAL|PORTEIR|PRESIDENTE|PROCURADOR|PROFESSOR|PROGRAMADOR|PROMOTOR|PSICOLOG|RECEPCIONISTA|REPOSITOR|REPRESENTANTE|SARGENTO|SECRETARI|SEGURANCA|SERRALHEIR|SERVENTE|SERVIDOR|SOLDADO|SOLDADOR|SUBTENENTE|SUPERINTENDENTE|SUPERVISOR|TECNIC|TECNOLOG|TENENTE|TESOUREIR|TORNEIRO|TOPOGRAF|VENDEDOR|VETERINARI|VIGIA|VIGILANTE|ZELADOR)[A-Z]*(?:\([AO]\))?\b/;

// o que vem depois do cargo na mesma linha
const FIM = /\b(?:DATA|DT|ADMISSAO|ADM|CBO|C\.B\.O|DEPARTAMENTO|DEPTO|DEP|SETOR|SECAO|CPF|MATRICULA|MAT|FILIAL|LOTACAO|SALARIO|VINCULO|PIS|PASEP|BANCO|AGENCIA|CONTA|LOCAL|REGIME|EMPRESA|EMPREGADOR|CENTRO DE CUSTO|C\.? ?CUSTO|REFERENCIA|COMPETENCIA|MES|CLASSE|PADRAO|NIVEL|FAIXA|CARGA|HORAS|SITUACAO|NOME|FUNCAO|CARGO|RG|TIPO|REMUNERACAO|CATEGORIA|SINDICATO|ENDERECO|UNIDADE|ORGAO|DEPENDENTES|DEP\. ?(?:IR|SF)|ESTADO CIVIL|NACIONALIDADE)\b|\d{2}\/\d{2}\/\d{2,4}|R\$|\d{1,3}(?:\.\d{3})*,\d{2}/;
const ROTULO = /\b(?:CARGO ?(?:\/|E|OU) ?FUNCAO|FUNCAO ?(?:\/|E|OU) ?CARGO|CARGO(?: EFETIVO| ATUAL)?|FUNCAO(?: ATUAL)?|OCUPACAO(?: PRINCIPAL)?|PROFISSAO|DESCRICAO D[OA] (?:CARGO|FUNCAO|CBO))\b/g;
const NAO_E_CARGO = /\b(?:LTDA|EIRELI|CNPJ|S\/A|TOTAL|DESCONTO|VENCIMENTO|RECIBO|PAGAMENTO|FOLHA|MENSAL|LIQUIDO|BRUTO|GRATIFICAD|COMISSAO|COMISSIONAD|CONFIANCA|EXERCICIO|ASSINATURA|DECLARO|CRC|CODIGO|NAO INFORMAD)/;

const palavras = (s: string) => plano(s).replace(/[^A-Z ]+/g, " ").split(/\s+/).filter(p => p.length > 2);

// tira código, CBO, hífens e o que passa do cargo; "" quando o que sobra não parece cargo
function limpar(trecho: string, nome: string, exigeCargo: boolean): string {
  // plano() só tira acentos: a posição das letras é a mesma no texto original (forma composta)
  let t = trecho.normalize("NFC");
  const fim = plano(t).search(FIM);
  if (fim >= 0) t = t.slice(0, fim);
  t = t.replace(/^[\s:.\-–—|/]*(?:\d[\d.\-/]*\s*[-–—:|]*\s*)*/, "").replace(/[\s:.,;\-–—|/\d]+$/, "").replace(/\s+/g, " ").trim();
  let p = plano(t);
  if (exigeCargo) {
    const i = p.search(CARGO);
    if (i < 0) return "";
    t = t.slice(i); p = p.slice(i);
  }
  if (t.length < 3 || t.length > 60 || p.split(" ").length > 8 || !/[A-Z]{3}/.test(p) || NAO_E_CARGO.test(p) || /\d{3}/.test(p)) return "";
  const doNome = new Set(palavras(nome)), cargo = palavras(t);
  if (cargo.length && cargo.every(x => doNome.has(x))) return "";
  return t.toUpperCase();
}

export function profissaoDoTexto(texto: string, op: { nome?: string; subTipo?: string; feminino?: boolean } = {}): string {
  const nome = op.nome ?? "", sub = plano(op.subTipo ?? "");
  const L = texto.normalize("NFC").split("\n").map(l => l.replace(/[|_]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const P = L.map(plano), tudo = P.join("\n");
  const empresario = op.feminino ? "EMPRESÁRIA" : "EMPRESÁRIO";
  // sócio que recebe pró-labore é empresário, como o escritório escreve no cadastro
  const ajustar = (c: string) => /^SOCI[OA]\b|^TITULAR\b|^EMPRESARI[OA]\b/.test(plano(c)) ? empresario : c;

  if (/OAB E CERTIDAO/.test(sub)) return op.feminino ? "ADVOGADA" : "ADVOGADO";
  if (/JUNTA COMERCIAL|CCMEI/.test(sub)) return empresario;

  // 1) "Cargo: MOTORISTA", "Função 0012 - AUXILIAR ADMINISTRATIVO"
  for (const comDoisPontos of [true, false]) {
    for (let i = 0; i < L.length; i++) {
      for (const m of P[i].matchAll(ROTULO)) {
        const depois = L[i].slice(m.index! + m[0].length);
        if (comDoisPontos !== /^\s*[:\-–]/.test(depois)) continue;
        const c = limpar(depois, nome, !comDoisPontos);
        if (c) return ajustar(c);
      }
    }
  }
  // 2) "MOTORISTA CARRETEIRO Admissão: 01/02/2020" (embaixo do nome, sem rótulo)
  for (let i = 0; i < L.length; i++) {
    const k = P[i].search(/\b(?:DATA DE |DT\.? ?)?ADMISSAO\b.{0,4}\d{2}\/\d{2}/);
    if (k > 3) { const c = limpar(L[i].slice(0, k), nome, true); if (c) return ajustar(c); }
  }
  // 3) tabela: o rótulo está no cabeçalho e o cargo na linha de baixo (ou na seguinte)
  for (let i = 0; i < L.length; i++) {
    if (!P[i].match(ROTULO) && !/\bCBO\b/.test(P[i])) continue;
    for (const j of [i + 1, i + 2]) {
      if (!L[j]) continue;
      const aposCbo = L[j].match(/\b\d{4}[-.]?\d{2}\b(.*)$/)?.[1] ?? "";
      const c = limpar(aposCbo, nome, true) || limpar(L[j], nome, true);
      if (c) return ajustar(c);
    }
  }
  if (/PRO[ -]?LABORE/.test(tudo)) return empresario;
  if (/INSS/.test(sub) && /APOSENTADORIA/.test(tudo)) return op.feminino ? "APOSENTADA" : "APOSENTADO";
  return "";
}
