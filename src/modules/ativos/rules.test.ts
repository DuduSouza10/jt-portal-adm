import { describe, expect, it } from "vitest";
import { CAMPOS_FEISHU, erroParaSeparar, normalizarPlaqueta, plaquetaValida, simularFeishu } from "./rules";
import { numeroDaNota } from "./rules";

describe("plaqueta", () => {
  it.each(["HQ00001234", "ABC1100001", "SP04000001", "MG06000001", "XYZ1200001"])("%s é válida", (p) => expect(plaquetaValida(p)).toBe(true));
  it.each(["", "NÃOTEM", "SEMIDENTIFICAÇÃO", "123456789", "HQ12"])("%s é recusada", (p) => expect(plaquetaValida(p)).toBe(false));
  it("limpa espaço, minúscula e link", () => {
    expect(normalizarPlaqueta(" hq 0000 1234 ")).toBe("HQ00001234");
    expect(normalizarPlaqueta("https://x.com/a/HQ00001234/?v=1")).toBe("HQ00001234");
  });
});

describe("erroParaSeparar", () => {
  const a = { plaqueta: "HQ00001234", status: "ESTOQUE", estado: "BOM" } as const;
  it("aceita livre e recusa baixa, sucata, manutenção, reservado e em trânsito", () => {
    expect(erroParaSeparar(a)).toBeNull();
    expect(erroParaSeparar({ ...a, status: "BAIXA" })).toMatch(/baixa/);
    expect(erroParaSeparar({ ...a, estado: "SUCATA" })).toMatch(/sucata/);
    expect(erroParaSeparar({ ...a, estado: "EM_MANUTENCAO" })).toMatch(/manutenção/);
    expect(erroParaSeparar({ ...a, status: "RESERVADO" })).toMatch(/outro pedido/);
    expect(erroParaSeparar({ ...a, status: "EM_TRANSITO" })).toMatch(/trânsito/);
  });
});

describe("simularFeishu", () => {
  const antes = { centroCusto: "HQ - 1", baseCode: "HQ", status: "ESTOQUE", pessoa: null } as const;
  it("mostra só o que muda", () => {
    const r = simularFeishu(antes, { centroCusto: "SJP 01 SP - 2", baseCode: "SJP", status: "EM_TRANSITO", pessoa: { nome: "João", feishuOpenId: "ou_1" } });
    expect(r.pendencias).toEqual([]);
    expect(r.campos).toEqual({
      [CAMPOS_FEISHU.centroCusto]: { de: "HQ - 1", para: "SJP 01 SP - 2" },
      [CAMPOS_FEISHU.status]: { de: "ESTOQUE", para: "EM OPERAÇÃO" },
      [CAMPOS_FEISHU.usuario]: { de: "", para: "João" },
    });
  });
  it("aponta base sem CC e pessoa sem Feishu", () => {
    const r = simularFeishu(antes, { centroCusto: null, baseCode: "SJP", status: "EM_TRANSITO", pessoa: { nome: "João", feishuOpenId: null } });
    expect(r.pendencias).toHaveLength(2);
  });
});

describe("numeroDaNota", () => {
  it("tira o número da chave de acesso de 44 dígitos", () => {
    expect(numeroDaNota("3526 1212 3456 7800 0199 5500 1000 0123 4510 0000 1234")).toBe("12345");
  });
  it("outra leitura volta como veio", () => expect(numeroDaNota(" 98765 ")).toBe("98765"));
});
