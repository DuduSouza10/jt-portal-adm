import { describe, expect, it } from "vitest";
import { detectarIntencao, normalizar, responder, type Contexto, type Pedido } from "./bot";

// Quarta-feira, 02/12/2026 10:00 em Brasília.
const QUARTA = new Date("2026-12-02T13:00:00Z");

const ctxBase = (over: Partial<Contexto> = {}): Contexto => ({
  nome: "GABRIEL SOARES",
  tipo: "BASE",
  bases: [{ code: "AMC-SP", tipo: "BASE", emAndamento: null, cicloAte: null, foraDoDia: false, jaFez: false }],
  isento: false,
  podeEscolherBases: false,
  ultimoPedido: null,
  agora: QUARTA,
  ...over,
});
const ctxFranquia = (over: Partial<Contexto> = {}) =>
  ctxBase({ tipo: "FRANQUIA", bases: [{ code: "F-PDP-SP", tipo: "FRANQUIA", emAndamento: null, cicloAte: null, foraDoDia: false, jaFez: false }], ...over });
const pedido = (status: Pedido["status"], over: Partial<Pedido> = {}): Pedido => ({
  id: "abc",
  numero: "SOL-000042",
  status,
  baseCode: "AMC-SP",
  desde: new Date("2026-11-30T12:00:00Z"),
  motivo: null,
  ...over,
});

describe("normalizar", () => {
  it("tira acento, caixa e espaço sobrando", () => {
    expect(normalizar("  Não  CONSIGO   solicitação ")).toBe("nao consigo solicitacao");
  });
});

describe("detectarIntencao: mensagens reais que chegaram em Dúvidas", () => {
  it.each([
    ["cancelar solicitação", "cancelar"],
    ["Bom dia, como faço para pedir lacre?", "comoPedir"],
    ["não consigo abrir outra solicitação", "naoConsigoPedir"],
    ["em quanto tempo posso solicitar novamente", "naoConsigoPedir"],
    ["Não consigo enviar", "naoConsigoPedir"],
    ["Boa noite, nesse portal só posso pedir lacres? Não tem outros produtos?", "franquiaProdutos"],
    ["estou como DC RAO-SP e não sou supervisor de DC minhas bases sao CPE-SP/RAO 03-SP", "basesErradas"],
    ["okayy", "agradecimento"],
    // dez/2026
    ["A opção \" Enviar pedido\", não está ficando selecionável.", "naoConsigoPedir"],
    ["Apos digitado opção de envio não é registrada", "naoConsigoPedir"],
    ["nao tem a opção de enviar pedido", "naoConsigoPedir"],
    ["boa tarde tudo bem problema que nenhum desses são os lacres para a operação Last Mille cmo faço?", "outrosLacres"],
    ["gostaria de solicitar lacres de Last Mile para a minha franquia, como faço ?", "outrosLacres"],
    ["Minha base está errada no portal. Está cadastrada: DC-BHZ-002 · DC BHZ 002. A minha base é: GRN-MG.", "basesErradas"],
    ["preciso solicitar notbook, gostaria de saber como solicitar, por favor?", "equipamento"],
    ["não tenho dúvida", "agradecimento"],
    ["não tem como mandar mais ?", "quantidade"],
  ])("%s → %s", (texto, esperado) => {
    expect(detectarIntencao(texto)).toBe(esperado);
  });
});

describe("detectarIntencao: outros assuntos", () => {
  it.each([
    ["quero falar com alguém", "humano"],
    ["não resolveu", "humano"],
    ["esqueci minha senha", "senha"],
    ["como mando uma foto?", "anexo"],
    ["preciso de lacre urgente", "urgente"],
    ["por que meu pedido foi recusado?", "recusado"],
    ["como confirmo o recebimento?", "recebimento"],
    ["meu pedido ainda não chegou", "statusPedido"],
    ["quando chega a minha solicitação?", "statusPedido"],
    ["o produto não aparece na lista", "produtoNaoAparece"],
    ["deu quantidade acima do disponível", "quantidade"],
    ["quais dias posso pedir?", "dias"],
    ["bom dia", "saudacao"],
    ["Boa tarde, tudo bem?", "saudacao"],
    ["obrigado!", "agradecimento"],
  ])("%s → %s", (texto, esperado) => {
    expect(detectarIntencao(texto)).toBe(esperado);
  });

  it("não reconhece o que não sabe", () => {
    expect(detectarIntencao("o caminhão da transportadora quebrou na estrada")).toBeNull();
    expect(detectarIntencao("")).toBeNull();
  });
});

describe("responder", () => {
  it("sem saber o assunto, chama a equipe", () => {
    const r = responder(null, ctxBase());
    expect(r.chamarEquipe).toBe(true);
    expect(r.texto).toContain("Chamei a equipe");
  });

  it("não consigo pedir: explica o pedido em andamento, o dia e o ciclo da base", () => {
    const r = responder(
      "naoConsigoPedir",
      ctxBase({ bases: [{ code: "AMC-SP", tipo: "BASE", emAndamento: "SOL-000042", cicloAte: new Date("2026-12-30T12:00:00Z"), foraDoDia: true, jaFez: false }] }),
    );
    expect(r.chamarEquipe).toBe(false);
    expect(r.texto).toContain("AMC-SP: a solicitação SOL-000042 ainda está em andamento");
    expect(r.texto).toContain("segundas e terças");
    expect(r.texto).toContain("07/12/2026"); // próxima segunda depois de quarta 02/12
    expect(r.texto).toContain("30/12/2026");
  });

  it("várias bases: uma linha por base e os avisos gerais uma vez só (caso real BAU-SP / BAU-04)", () => {
    const r = responder(
      "naoConsigoPedir",
      ctxBase({
        bases: [
          { code: "BAU-04", tipo: "BASE", emAndamento: "SOL-000012", cicloAte: new Date("2027-02-25T16:02:00Z"), foraDoDia: true, jaFez: false },
          { code: "BAU-SP", tipo: "BASE", emAndamento: "SOL-000037", cicloAte: new Date("2026-12-27T09:44:00Z"), foraDoDia: true, jaFez: false },
        ],
      }),
    );
    const vezes = (s: string) => r.texto.split(s).length - 1;
    expect(r.texto).toContain("• BAU-04: a solicitação SOL-000012 ainda está em andamento");
    expect(r.texto).toContain("• BAU-SP: a solicitação SOL-000037 ainda está em andamento");
    expect(vezes("segundas e terças")).toBe(1);
    expect(vezes("recebida, recusada ou cancelada")).toBe(1);
  });

  it("só fora do dia, sem pedido nem ciclo: explica o dia", () => {
    const r = responder("naoConsigoPedir", ctxBase({ bases: [{ code: "AMC-SP", tipo: "BASE", emAndamento: null, cicloAte: null, foraDoDia: true, jaFez: false }] }));
    expect(r.chamarEquipe).toBe(false);
    expect(r.texto).toContain("segundas e terças");
    expect(r.texto).not.toContain("recebida, recusada ou cancelada");
  });

  it("não consigo pedir sem nenhum bloqueio: chama a equipe para ver o erro", () => {
    const r = responder("naoConsigoPedir", ctxBase());
    expect(r.chamarEquipe).toBe(true);
    expect(r.texto).toContain("pode fazer uma solicitação agora");
  });

  it("não consigo pedir sem base no cadastro: chama a equipe", () => {
    expect(responder("naoConsigoPedir", ctxBase({ tipo: null, bases: [] })).chamarEquipe).toBe(true);
  });

  it("franquia no ciclo: fala do pedido de lacres do ciclo", () => {
    const r = responder("naoConsigoPedir", ctxFranquia({ bases: [{ code: "F-PDP-SP", tipo: "FRANQUIA", emAndamento: null, cicloAte: new Date("2026-12-28T12:00:00Z"), foraDoDia: false, jaFez: true }] }));
    expect(r.texto).toContain("F-PDP-SP: já fez o pedido de lacres deste ciclo");
    expect(r.texto).not.toContain("segundas e terças");
  });

  it("onde está meu pedido: mostra a etapa, o próximo passo e o link", () => {
    const r = responder("statusPedido", ctxBase({ ultimoPedido: pedido("SEPARADA") }));
    expect(r.texto).toContain("SOL-000042 (AMC-SP)");
    expect(r.texto).toContain("aguarda a expedição");
    expect(r.texto).toContain("/solicitacoes/abc");
    expect(r.chamarEquipe).toBe(false);
  });

  it("recusado: mostra o motivo", () => {
    const r = responder("recusado", ctxBase({ ultimoPedido: pedido("RECUSADA", { motivo: "Sem estoque de lacre" }) }));
    expect(r.texto).toContain("Motivo informado: Sem estoque de lacre");
  });

  it("cancelar: com o pedido já em separação, chama a equipe", () => {
    expect(responder("cancelar", ctxBase({ ultimoPedido: pedido("EM_SEPARACAO") })).chamarEquipe).toBe(true);
    const r = responder("cancelar", ctxBase({ ultimoPedido: pedido("PENDENTE") }));
    expect(r.chamarEquipe).toBe(false);
    expect(r.texto).toContain("ainda pode ser cancelada");
  });

  it("bases erradas: supervisor vai para Minhas bases; os outros chamam a equipe", () => {
    expect(responder("basesErradas", ctxBase({ podeEscolherBases: true })).texto).toContain("/minhas-bases");
    expect(responder("basesErradas", ctxBase()).chamarEquipe).toBe(true);
  });

  it("como pedir e dias mudam para a franquia", () => {
    expect(responder("comoPedir", ctxFranquia()).texto).toContain("Solicitar lacres");
    expect(responder("dias", ctxFranquia()).texto).toContain("qualquer dia");
    expect(responder("dias", ctxBase()).texto).toContain("Hoje é Quarta-feira");
  });

  it("saudação usa o primeiro nome e não chama a equipe", () => {
    const r = responder("saudacao", ctxBase());
    expect(r.texto).toContain("Olá, GABRIEL!");
    expect(r.chamarEquipe).toBe(false);
  });

  it("toda resposta resolvida ensina como chamar a equipe", () => {
    expect(responder("comoPedir", ctxBase()).texto).toContain("falar com a equipe");
  });
});

describe("respostas novas (dez/2026)", () => {
  it("outros lacres: só DZ e FB", () => expect(responder("outrosLacres", ctxFranquia()).texto).toContain("Door-to-Door (DZ)"));
  it("equipamento: não é pelo portal", () => expect(responder("equipamento", ctxBase()).texto).toContain("Feishu"));
  it("botão apagado sem bloqueio: confere quantidade e pessoas e chama a equipe", () => {
    const r = responder("naoConsigoPedir", ctxBase());
    expect(r.texto).toContain("número de pessoas");
    expect(r.chamarEquipe).toBe(true);
  });
});
