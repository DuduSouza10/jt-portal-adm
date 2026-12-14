import { describe, expect, it } from "vitest";
import { letraDoPapel, LETRA_MINIMA_PT, linhasNecessarias } from "./papel-envio";

describe("papel de envio", () => {
  it("quebra nas palavras", () => {
    expect(linhasNecessarias("KEZIA LUDMILLA (F CLM-SP)", 18)).toBe(2);
    expect(linhasNecessarias("PARA", 18)).toBe(1);
    expect(linhasNecessarias("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", 18)).toBe(2);
  });

  it("nomes comuns saem com letra grande, maior que os 48 pt do modelo antigo", () => {
    expect(letraDoPapel(["DE: DIOGO ALVES (SPN)", "PARA", "KEZIA LUDMILLA (F CLM-SP)"])).toBeGreaterThanOrEqual(54);
  });

  it("quanto mais longo, menor a letra, sem passar do mínimo", () => {
    const comum = letraDoPapel(["DE: DIOGO ALVES DE JESUS (ALMOXARIFADO SPN)", "PARA", "KEZIA LUDMILLA (F CLM-SP)"]);
    const longo = letraDoPapel(["DE: DIOGO ALVES DE JESUS (ALMOXARIFADO SÃO PAULO NORTE)", "PARA", "GIOVANNIA GABRIELLE FELICIO DE JESUS (CD POO 001 CENTRO DE DISTRIBUIÇÃO)"]);
    expect(longo).toBeLessThan(comum);
    expect(longo).toBeGreaterThanOrEqual(LETRA_MINIMA_PT);
    expect(letraDoPapel(["X".repeat(2000)])).toBe(LETRA_MINIMA_PT);
  });
});
