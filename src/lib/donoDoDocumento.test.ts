import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/marca", () => ({ ehAdminDeVerdade: async () => true }));
import { donoPelaPasta, escolherDono } from "./donoDoDocumento";
const cl = (nome: string, cpf = "", telefone = "") => ({ nome, cpf, telefone });
const JOAO = cl("João Pedro de Souza Lima", "111.222.333-44", "(92) 99111-2233"), ANA = cl("ANA CLARA SOUZA", "222.333.444-55", "92 98888-7777");
const PAI = cl("JOSE CARLOS SILVA", "333.444.555-66"), DOIS = cl("BRUNO COSTA", ""), EU = cl("DONO DO ESCRITORIO", "999.888.777-66");
const T = [JOAO, ANA, PAI, DOIS, EU], psi = { telefone: "5592970000000", nome: "Psicóloga Marta" }, conv = (c: { telefone: string; nome: string }) => ({ telefone: "55" + c.telefone.replace(/\D/g, ""), nome: "x" });
const dono = (t: string, c = psi) => escolherDono(t, c, T, "99988877766");
describe("dono do documento", () => {
  it("laudo mandado pelo psicólogo: vale o CPF", () => expect(dono("LAUDO Nome: Joao Pedro CPF: 111.222.333-44 Psicóloga Marta CPF 000.111.222-33")).toEqual({ nome: JOAO.nome, como: "documento" }));
  it("nome completo sem CPF, com acento e quebra de linha", () => expect(dono("Certificado de JOAO PEDRO\nDE SOUZA  LIMA")).toEqual({ nome: JOAO.nome, como: "documento" }));
  it("nada no documento: a conversa", () => expect(dono("conta de luz", conv(ANA))).toEqual({ nome: ANA.nome, como: "conversa" }));
  it("conversa sem telefone no cadastro: nome do contato", () => expect(dono("", { telefone: "", nome: "Jose Silva CR" })).toEqual({ nome: PAI.nome, como: "conversa" }));
  it("não é de cliente: não mexe", () => expect(dono("foto da praia")).toBeNull());
  it("Silva Filho não é Silva", () => expect(dono("JOSE CARLOS SILVA FILHO")).toBeNull());
  it("só o nome de outro cliente (pai) na conversa da Ana: pergunta", () => expect(dono("Filiação JOSE CARLOS SILVA", conv(ANA))).toEqual({ opcoes: [PAI.nome, ANA.nome] }));
  it("CPF de outro cliente na conversa da Ana: é dele", () => expect(dono("CPF 11122233344", conv(ANA))).toEqual({ nome: JOAO.nome, como: "documento" }));
  it("contrato com o escritório: é do cliente", () => expect(dono("CONTRATANTE Ana Clara Souza 222.333.444-55 CONTRATADO 999.888.777-66")).toEqual({ nome: ANA.nome, como: "documento" }));
  it("contrato em que só o nome do cliente foi lido", () => expect(dono("CONTRATANTE Ana Clara Souza CONTRATADO 999.888.777-66")).toEqual({ nome: ANA.nome, como: "documento" }));
  it("dois clientes: o da conversa, ou pergunta", () => {
    const t = "111.222.333-44 e 222.333.444-55";
    expect(dono(t, conv(ANA))).toEqual({ nome: ANA.nome, como: "documento" });
    expect(dono(t)).toEqual({ opcoes: [JOAO.nome, ANA.nome] });
  });
  describe("nome quase completo", () => {
    const CAIO = cl("CAIO LUAN TESTE MOURA DE PAIVA"), T2 = [...T, CAIO];
    const arq = (a: string, t = "", c = psi, l = T2) => escolherDono(t, c, l, "99988877766", a);
    it("falta um nome do meio, no arquivo", () => expect(arq("CAIO LUAN MOURA DE PAIVA - FULANO")).toEqual({ nome: CAIO.nome, como: "documento" }));
    it("mesmo na conversa de outro cliente", () => expect(arq("CAIO LUAN MOURA DE PAIVA - FULANO", "", conv(ANA))).toEqual({ nome: CAIO.nome, como: "documento" }));
    it("dois nomes no arquivo", () => expect(arq("Laudo Caio Luan")).toEqual({ nome: CAIO.nome, como: "documento" }));
    it("dentro do documento", () => expect(arq("img", "Nome: CAIO LUAN MOURA DE PAIVA")).toEqual({ nome: CAIO.nome, como: "documento" }));
    it("dois clientes combinam: pergunta", () => expect(arq("CAIO LUAN MOURA", "", psi, [...T2, cl("CAIO LUAN MOURA COSTA")])).toEqual({ opcoes: ["CAIO LUAN TESTE MOURA DE PAIVA", "CAIO LUAN MOURA COSTA"] }));
    it("só o primeiro nome não basta", () => expect(arq("Caio")).toBeNull());
    it("sobrenome igual de outra pessoa não basta", () => expect(arq("MARCOS MOURA DE PAIVA", "PEDRO MOURA DE PAIVA")).toBeNull());
  });
  describe("cliente sem cadastro, só com pasta", () => {
    const P = (nome: string, etapa = "1 ENVIAR") => ({ nome, pasta: etapa + "\\" + nome }), L = [P("CELIO PRADO"), P("MATEUS"), P("ANA LIMA"), P("RUI PAZ"), P("RUI PAZ", "2 FIM")];
    it("nome do arquivo tem mais sobrenomes que a pasta", () => expect(donoPelaPasta("CELIO PRADO DA COSTA - FULANO", "", "", L)).toEqual(L[0]));
    it("falta o sobrenome do meio na pasta", () => expect(donoPelaPasta("CELIO MOTA PRADO", "", "", L)).toEqual(L[0]));
    it("escrito no documento", () => expect(donoPelaPasta("img", "Laudo\nNome: Célio Prado da Costa", "Psicóloga", L)).toEqual(L[0]));
    it("nome do contato", () => expect(donoPelaPasta("img", "", "Célio Prado - CR", L)).toEqual(L[0]));
    it("pedaço do nome de outra pessoa: pergunta", () => expect(donoPelaPasta("img", "MARIA ANA LIMA", "", L)).toEqual({ opcoes: [L[2]] }));
    it("pasta de uma palavra só: pergunta", () => expect(donoPelaPasta("Mateus laudo", "", "", L)).toEqual({ opcoes: [L[1]] }));
    it("duas pastas iguais: pergunta", () => expect(donoPelaPasta("RUI PAZ", "", "", L)).toEqual({ opcoes: [L[3], L[4]] }));
    it("ninguém", () => expect(donoPelaPasta("cardapio", "arroz do Mateus", "Loja", L)).toBeNull());
  });
  it("nome curto sem outra prova: pergunta", () => expect(dono("BRUNO COSTA")).toEqual({ opcoes: [DOIS.nome] }));
});
