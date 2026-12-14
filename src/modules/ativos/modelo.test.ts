import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { montarModeloInventario } from "./modelo";
import { lerPlanilhaAtivos, PlanilhaInvalida } from "./planilha";

describe("A6: planilha modelo de inventário", () => {
  it("o próprio leitor reconhece o modelo em branco (sem linha de exemplo)", async () => {
    const bytes = new Uint8Array(await montarModeloInventario(["Notebook", "PDA", ...Array.from({ length: 30 }, (_, i) => `TIPO DE ATIVO COMPRIDO ${i}`)]));
    const p = lerPlanilhaAtivos(bytes);
    expect(p.linhas).toEqual([]);
    expect(p.base).toBe("");
  });
  it("preenchido, a base e o responsável são lidos", async () => {
    const { unzipSync, zipSync, strFromU8, strToU8 } = await import("fflate");
    const zip = unzipSync(new Uint8Array(await montarModeloInventario(["Notebook"])));
    const nome = Object.keys(zip).find((n) => /xl\/worksheets\/sheet1\.xml$/.test(n))!;
    // Preenche B1 (base) e B2 (responsável) como texto direto, como o Excel faria.
    let x = strFromU8(zip[nome]);
    for (const [ref, v] of [["B1", "BHZ01"], ["B2", "Maria"]]) x = x.replace(new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`), `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`);
    zip[nome] = strToU8(x);
    const p = lerPlanilhaAtivos(zipSync(zip));
    expect([p.base, p.responsavel]).toEqual(["BHZ01", "Maria"]);
  });
  it("arquivo qualquer continua recusado", () => {
    expect(() => lerPlanilhaAtivos(new Uint8Array([1, 2, 3]))).toThrow(PlanilhaInvalida);
  });
});
