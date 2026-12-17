import { describe, expect, it } from "vitest";
import { estouro, mesDe, mesMais, mesValido, precoVenda, quantidadeVale, somar } from "./rules";

describe("F1: financeiro das franquias", () => {
  it("preço = custo + taxa, arredondado em centavos", () => {
    expect(precoVenda(10, 0)).toBe(10);
    expect(precoVenda(10, 12.5)).toBe(11.25);
    expect(precoVenda(0.1234, 0)).toBe(0.12);
    expect(precoVenda(1.005, 0)).toBe(1.01);
    expect(precoVenda(0.001, 0)).toBe(0.01);
  });
  it("soma sem erro de centavo", () => {
    expect(somar([{ preco: 0.1, quantidade: 3 }, { preco: 0.2, quantidade: 3 }])).toBe(0.9);
    expect(somar([{ preco: 19.99, quantidade: 1000 }])).toBe(19990);
  });
  it("mês no horário de Brasília e virada de ano", () => {
    expect(mesDe(new Date("2027-01-01T02:00:00Z"))).toBe("2026-12");
    expect(mesMais("2026-12", 1)).toBe("2027-01");
    expect(mesMais("2027-01", -1)).toBe("2026-12");
    expect(["2026-13", "x", undefined].some(mesValido)).toBe(false);
  });
  it("vale o enviado, depois o aprovado, depois o pedido", () => {
    expect(quantidadeVale({ pedido: 5, aprovado: 3, enviado: 0 })).toBe(0);
    expect(quantidadeVale({ pedido: 5, aprovado: 3, enviado: null })).toBe(3);
  });
  it("limite do mês: 0 é sem limite", () => {
    expect(estouro(0, 999, 999)).toBeNull();
    expect(estouro(100, 60, 40)).toBeNull();
    expect(estouro(100, 60, 40.01)).toBe(40);
    expect(estouro(100, 130, 1)).toBe(0);
  });
});
