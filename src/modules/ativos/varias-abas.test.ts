import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { baseDaAba, reconhecerBase } from "./importacao-rules";
import { lerAbasAtivos } from "./planilha";

const cel = (r: string, v: string) => `<c r="${r}" t="inlineStr"><is><t>${v}</t></is></c>`;
const folha = (linhas: string[][]) =>
  `<worksheet><sheetData>${linhas.map((l, i) => `<row r="${i + 1}">${l.map((v, j) => (v ? cel(`${"ABCDEFGHIJ"[j]}${i + 1}`, v) : "")).join("")}</row>`).join("")}</sheetData></worksheet>`;

/** Arquivo como o do inventário de MG: lista geral sem foto + uma aba de inventário por base. */
function arquivo() {
  const cab = ["Plaqueta 资产标签", "Descrição do bem 资产名称", "Marca 牌子", "Responsável pelo inventário", "Usuario (Uso Proprio)"];
  return zipSync({
    "xl/workbook.xml": strToU8(`<workbook><sheets><sheet name="Cadastro de ativos" r:id="rId1"/><sheet name="Inventário CGE" r:id="rId2"/><sheet name="Inventário CHV" r:id="rId3"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(
      `<Relationships>${[1, 2, 3].map((n) => `<Relationship Id="rId${n}" Type="x/worksheet" Target="worksheets/sheet${n}.xml"/>`).join("")}</Relationships>`,
    ),
    "xl/worksheets/sheet1.xml": strToU8(folha([cab, ["CGE1200839", "MESA", "DE LABORE", "Aleffi", "BDC"]])),
    "xl/worksheets/sheet2.xml": strToU8(folha([["PLANILHA INVENTÁRIO DE ATIVOS 2026 - MG CGE"], [...cab, "Foto do bem"], ["CGE1200839", "MESA", "DE LABORE", "ALEFFI", "BDC"], ["CGE1201174", "NOTEBOOK", "DELL", "ALEFFI", "CGE"]])),
    "xl/worksheets/sheet3.xml": strToU8(folha([["INVENTÁRIO DE ATIVOS - MG CHV 2026"], [...cab, "Foto do bem"], ["HQ00002025", "PDA", "UROVO", "ALEFFI", "CHV"]])),
  });
}

describe("planilha com várias abas de inventário", () => {
  it("uma planilha por aba de inventário; a lista geral sem foto fica de fora", () => {
    const abas = lerAbasAtivos(arquivo());
    expect(abas.map((a) => [a.aba, a.linhas.length, a.responsavel])).toEqual([
      ["Inventário CGE", 2, "ALEFFI"],
      ["Inventário CHV", 1, "ALEFFI"],
    ]);
    expect(abas[0].linhas[0].observacao).toBe("Marca: DE LABORE · Usuário: BDC");
  });
  it("a base vem do nome da aba", () => {
    expect(baseDaAba("Inventário CGE")).toBe("CGE");
    expect(baseDaAba("Cadastro de ativos")).toBe("");
    expect(reconhecerBase(baseDaAba("Inventário CHV"), "x.xlsx", [{ code: "CGE-MG" }, { code: "CHV-MG" }])?.code).toBe("CHV-MG");
  });
});
