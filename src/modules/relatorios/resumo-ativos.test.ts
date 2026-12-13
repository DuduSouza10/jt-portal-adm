import { describe, expect, it } from "vitest";
import { resumoAtivos, type AtivosDoResumo } from "./resumo-ativos";

const bases = [{ code: "ALM", almoxarifado: true }, { code: "A", almoxarifado: false }, { code: "B", almoxarifado: false }, { code: "C", almoxarifado: false }];
const ativo = (id: string, tipo: string, base: string, novoNoMes = false) => ({ id, tipo, base, novoNoMes });
const monta = (over: Partial<AtivosDoResumo> = {}) => resumoAtivos({ bases, ativos: [], trocasDepois: [], envios: [], enviadosAntes: 0, inventario: 0, pendencias: [], ...over });

describe("resumoAtivos", () => {
  it("sem nada cadastrado, não tem o que mostrar", () => expect(monta().temDados).toBe(false));

  it("conta por base e por tipo; o almoxarifado não entra nas bases com mais ativos", () => {
    const r = monta({ ativos: [ativo("1", "PDA", "ALM", true), ativo("2", "PDA", "ALM"), ativo("3", "PDA", "A"), ativo("4", "MESA", "B"), ativo("5", "PDA", "B")] });
    expect(r).toMatchObject({ total: 5, noAlmoxarifado: 2, nasBases: 3, novos: 1, tipos: [{ nome: "PDA", n: 4 }, { nome: "MESA", n: 1 }] });
    expect(r.basesComMais).toEqual([{ nome: "B", n: 2 }, { nome: "A", n: 1 }]);
    expect(r.linhas.map((l) => [l.base, l.total])).toEqual([["ALM", 2], ["B", 2], ["A", 1]]);
  });

  it("mês fechado: vale a base em que o ativo estava no fim do mês", () => {
    const trocasDepois = [{ ativoId: "1", baseAntes: "A", baseDepois: "A" }, { ativoId: "1", baseAntes: "A", baseDepois: "B" }, { ativoId: "1", baseAntes: "B", baseDepois: "C" }];
    expect(monta({ ativos: [ativo("1", "PDA", "C")], trocasDepois }).basesComMais).toEqual([{ nome: "A", n: 1 }]);
    // Estava fora da regional escolhida: não conta nela.
    expect(monta({ ativos: [ativo("1", "PDA", "A")], trocasDepois: [{ ativoId: "1", baseAntes: "LONGE", baseDepois: "A" }] }).total).toBe(0);
  });

  it("envios por destino, com o que foi e de onde saiu", () => {
    const r = monta({ envios: [{ tipo: "PDA", de: "ALM", para: "A" }, { tipo: "MESA", de: "ALM", para: "A" }, { tipo: "PDA", de: "B", para: "A" }, { tipo: "PDA", de: null, para: "B" }] });
    expect(r.enviados).toBe(4);
    expect(r.destinos).toEqual([
      { base: "A", n: 3, tipos: [{ nome: "PDA", n: 2 }, { nome: "MESA", n: 1 }], origens: ["ALM", "B"] },
      { base: "B", n: 1, tipos: [{ nome: "PDA", n: 1 }], origens: [] },
    ]);
    expect(r.tiposEnviados[0]).toEqual({ nome: "PDA", n: 3 });
  });

  it("sem plaqueta é separado do que só falta conferir, e a base aparece mesmo sem nenhum ativo", () => {
    const r = monta({ pendencias: [{ base: "C", motivo: "SEM_PLAQUETA" }, { base: "C", motivo: "SEM_PLAQUETA" }, { base: "C", motivo: "DIVERGENTE" }] });
    expect(r).toMatchObject({ temDados: true, semPlaqueta: 2, conferir: 1, basesSemPlaqueta: [{ nome: "C", n: 2 }] });
    expect(r.linhas).toEqual([{ base: "C", qtds: [], outros: 0, total: 0, semPlaqueta: 2, conferir: 1 }]);
  });

  it("os tipos que não cabem na tabela vão para Outros", () => {
    const r = monta({ ativos: "abcdefghij".split("").map((x) => ativo(x, x, "A")) });
    expect(r.linhas[0]).toMatchObject({ total: 10, outros: 3 });
    expect(r.somas).toMatchObject({ total: 10, outros: 3 });
  });
});
