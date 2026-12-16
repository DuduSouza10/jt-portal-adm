import { describe, expect, it } from "vitest";
import { abaDe, ehLacre, ABAS, cancelarItemError, editarItensSolicitanteError, editarQuantidadeError, etapasParaVoltar, formatNumber, linkDoQr, parseScan, planQuantities, tipoPedidoFranquia, totalDaAba, transitionError, voltarError } from "./rules";
import { lacreDaFranquia } from "./rules";

describe("transitionError (S4)", () => {
  it("segue o fluxo", () => {
    expect(transitionError("aprovar", "PENDENTE", "SOL-1")).toBeNull();
    expect(transitionError("separar", "APROVADA", "SOL-1")).toBeNull();
    expect(transitionError("separar", "EM_SEPARACAO", "SOL-1")).toBeNull();
    expect(transitionError("enviar", "SEPARADA", "SOL-1")).toBeNull();
    expect(transitionError("receber", "ENVIADA", "SOL-1")).toBeNull();
  });
  it("não cancela depois que a separação começou", () => {
    expect(transitionError("cancelar", "APROVADA", "SOL-1")).toBeNull();
    expect(transitionError("cancelar", "EM_SEPARACAO", "SOL-1")).toMatch(/Em separação/);
  });
  it("explica por que não pode enviar", () => {
    expect(transitionError("enviar", "ENVIADA", "SOL-1")).toMatch(/já foi enviada/);
    expect(transitionError("enviar", "CANCELADA", "SOL-1")).toMatch(/cancelada/);
    expect(transitionError("enviar", "APROVADA", "SOL-1")).toMatch(/não terminou de separar/);
  });
});

describe("parseScan", () => {
  it("lê o link do QR da guia", () => {
    expect(parseScan("https://portal/solicitacoes/cmabc1234567890")).toEqual({ id: "cmabc1234567890" });
  });
  it("lê o QR novo, que abre a Expedição", () => {
    expect(parseScan(linkDoQr("https://portal", "cmabc1234567890"))).toEqual({ id: "cmabc1234567890" });
    expect(parseScan("https://portal/expedicao?regional=SPN&pedido=cmabc1234567890")).toEqual({ id: "cmabc1234567890" });
  });
  it("lê o número em vários formatos", () => {
    expect(parseScan("SOL-000123")).toEqual({ number: 123 });
    expect(parseScan(" sol123 ")).toEqual({ number: 123 });
    expect(parseScan("123")).toEqual({ number: 123 });
    expect(formatNumber(123)).toBe("SOL-000123");
  });
  it("rejeita lixo", () => {
    expect(parseScan("")).toBeNull();
    expect(parseScan("abc")).toBeNull();
    expect(parseScan("0")).toBeNull();
  });
});

describe("planQuantities", () => {
  const linhas = [
    { produtoId: "a", label: "A", max: 10 },
    { produtoId: "b", label: "B", max: 5 },
  ];
  it("ausente = máximo, sem parcial", () => {
    const r = planQuantities(linhas, {}, { etapa: "separado" });
    expect(r.partial).toBe(false);
    expect(r.quantities.get("a")).toBe(10);
  });
  it("menos que o máximo = parcial", () => {
    expect(planQuantities(linhas, { b: 2 }, { etapa: "separado" }).partial).toBe(true);
  });
  it("não passa do máximo nem aceita tudo zero", () => {
    expect(() => planQuantities(linhas, { a: 11 }, { etapa: "separado" })).toThrow(/máximo é 10/);
    expect(() => planQuantities(linhas, { a: 0, b: 0 }, { etapa: "separado" })).toThrow(/ao menos um/);
    expect(() => planQuantities(linhas, { a: -1 }, { etapa: "separado" })).toThrow(/inválida/);
  });
});

describe("cancelarItemError (S17)", () => {
  it("só enquanto aguarda aprovação", () => {
    expect(cancelarItemError("PENDENTE", "SOL-000001", 2)).toBeNull();
    for (const st of ["APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA", "RECEBIDA", "RECUSADA", "CANCELADA"] as const)
      expect(cancelarItemError(st, "SOL-000001", 2)).toMatch(/aguarda aprovação/);
  });
  it("não deixa tirar o único item que sobrou", () => {
    expect(cancelarItemError("PENDENTE", "SOL-000001", 1)).toMatch(/único item/);
  });
});

describe("abas da lista", () => {
  it("?status vale como aba; o que não é aba cai em 'abertas'", () => {
    expect(abaDe(undefined).key).toBe("abertas");
    expect(abaDe("abertas").key).toBe("abertas");
    expect(abaDe("PENDENTE").key).toBe("PENDENTE");
    expect(abaDe("ENCERRADAS").statuses).toEqual(["RECUSADA", "CANCELADA"]);
    expect(abaDe("RECUSADA").key).toBe("abertas");
    expect(abaDe("lixo").key).toBe("abertas");
  });
  it("cada status aparece numa aba só (além de 'abertas'), e nenhum fica de fora", () => {
    const todos = ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA", "RECEBIDA", "RECUSADA", "CANCELADA"];
    const uma = ABAS.filter((a) => a.key !== "abertas").flatMap((a) => a.statuses);
    expect([...uma].sort()).toEqual([...todos].sort());
  });
  it("totalDaAba soma só os status da aba", () => {
    const n = { PENDENTE: 3, APROVADA: 2, ENVIADA: 4, RECUSADA: 1, CANCELADA: 5, RECEBIDA: 9 };
    expect(totalDaAba(abaDe("abertas"), n)).toBe(9);
    expect(totalDaAba(abaDe("ENCERRADAS"), n)).toBe(6);
    expect(totalDaAba(abaDe("EM_SEPARACAO"), n)).toBe(0);
  });
});

describe("ehLacre (S19)", () => {
  it("vale a caixinha, o nome com lacre ou 封条", () => {
    expect(ehLacre({ lacre: true, name: "Fita" })).toBe(true);
    expect(ehLacre({ lacre: false, name: "Lacre azul 30cm" })).toBe(true);
    expect(ehLacre({ lacre: false, name: "LACRE numerado" })).toBe(true);
    expect(ehLacre({ lacre: false, name: "封条" })).toBe(true);
    expect(ehLacre({ lacre: false, name: "Caneta azul" })).toBe(false);
  });
});

describe("tipoPedidoFranquia (S20)", () => {
  const lacre = { lacre: true, name: "Fita" };
  const insumo = { lacre: false, name: "Papel" };
  it("só lacres é pedido de lacres; sem lacre é de insumos; mistura é barrada", () => {
    expect(tipoPedidoFranquia([lacre, { lacre: false, name: "Lacre numerado" }])).toBe("LACRES");
    expect(tipoPedidoFranquia([insumo])).toBe("INSUMOS");
    expect(tipoPedidoFranquia([])).toBe("INSUMOS"); // só itens fora do cadastro
    expect(tipoPedidoFranquia([lacre, insumo])).toBeNull();
  });
});

describe("editarQuantidadeError (S21)", () => {
  it("só pendente, inteiro maior que zero e diferente da atual", () => {
    expect(editarQuantidadeError("PENDENTE", "SOL-000001", 4, 7)).toBeNull();
    expect(editarQuantidadeError("PENDENTE", "SOL-000001", 4, 2)).toBeNull();
    expect(editarQuantidadeError("APROVADA", "SOL-000001", 4, 7)).toMatch(/aguarda aprovação/);
    expect(editarQuantidadeError("PENDENTE", "SOL-000001", 4, 0)).toMatch(/Cancelar item/);
    expect(editarQuantidadeError("PENDENTE", "SOL-000001", 4, 1.5)).toMatch(/inteira/);
    expect(editarQuantidadeError("PENDENTE", "SOL-000001", 4, 4)).toMatch(/mesma/);
  });
});

describe("lacreDaFranquia (S24)", () => {
  it("só Door-to-Door (DZ) e First Mile (FB)", () => {
    expect(lacreDaFranquia({ name: "Lacres personalizados Door-to-Door 定制门到门封条" })).toBe("DZ");
    expect(lacreDaFranquia({ name: "Lacres personalizados First Mile First Mile 定制封条" })).toBe("FB");
    expect(lacreDaFranquia({ name: "Lacres 封条" })).toBeNull();
  });
});

describe("voltar etapa (S25)", () => {
  it("pode voltar para qualquer etapa anterior da linha de progresso", () => {
    expect(etapasParaVoltar("PENDENTE")).toEqual([]);
    expect(etapasParaVoltar("APROVADA")).toEqual(["PENDENTE"]);
    expect(etapasParaVoltar("SEPARADA")).toEqual(["PENDENTE", "APROVADA", "EM_SEPARACAO"]);
    expect(etapasParaVoltar("RECEBIDA")).toEqual(["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"]);
  });

  it("recusada e cancelada não voltam; só vale etapa anterior", () => {
    expect(etapasParaVoltar("RECUSADA")).toEqual([]);
    expect(voltarError("SEPARADA", "EM_SEPARACAO", "SOL-1")).toBeNull();
    expect(voltarError("SEPARADA", "SEPARADA", "SOL-1")).toMatch(/etapa anterior/);
    expect(voltarError("SEPARADA", "ENVIADA", "SOL-1")).toMatch(/etapa anterior/);
    expect(voltarError("CANCELADA", "PENDENTE", "SOL-1")).toMatch(/cancelada/);
    expect(voltarError("RECUSADA", "PENDENTE", "SOL-1")).toMatch(/recusada/);
    expect(voltarError("PENDENTE", "PENDENTE", "SOL-1")).toMatch(/não há etapa anterior/);
  });
});

describe("editarItensSolicitanteError (S33)", () => {
  it("quem pediu adiciona e exclui itens só enquanto aguarda aprovação", () => {
    expect(editarItensSolicitanteError("PENDENTE", "SOL-000001")).toBeNull();
    for (const st of ["APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA", "RECEBIDA", "RECUSADA", "CANCELADA"] as const)
      expect(editarItensSolicitanteError(st, "SOL-000001")).toBe("Só dá para adicionar ou excluir itens enquanto SOL-000001 aguarda aprovação.");
  });
});
