import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { conciliarPlaqueta, plaquetaPadrao, reconhecerBase, reconhecerEstado, reconhecerTipo } from "./importacao-rules";
import { lerPlanilhaAtivos } from "./planilha";

describe("plaqueta digitada × QR da foto", () => {
  it.each([
    ["HQ00001234", ["HQ00001234"], { plaqueta: "HQ00001234", motivo: null, foto: "CONFIRMADA" }],
    ["Sem identificação", ["SP04000001"], { plaqueta: "SP04000001", motivo: null, foto: "LIDA" }],
    ["HQ0001234", ["HQ00001234"], { plaqueta: "HQ00001234", motivo: null, foto: "LIDA" }],
    ["HQ0001234", [], { plaqueta: "HQ0001234", motivo: "SUSPEITA", sugestao: "HQ00001234" }],
    ["SP04000001", ["SP04000002"], { plaqueta: "SP04000001", motivo: "DIVERGENTE", sugestao: "SP04000002" }],
    ["", ["SP04000001", "SP04000002"], { plaqueta: "", motivo: "SEM_PLAQUETA", sugestao: "SP04000001" }],
    ["Sem identificação", [], { plaqueta: "", motivo: "SEM_PLAQUETA", sugestao: null }],
    ["hq 0000 1234", [], { plaqueta: "HQ00001234", motivo: null, foto: null }],
    ["RA01000001ABCE1100001", [], { motivo: "SUSPEITA" }],
    ["HQ00001234", ["https://propaganda.com"], { plaqueta: "HQ00001234", motivo: null, foto: null }],
  ])("%s + %j", (digitada, qrs, esperado) => expect(conciliarPlaqueta(digitada, qrs)).toMatchObject(esperado));
  it("a etiqueta tem 10 caracteres", () => {
    expect(plaquetaPadrao("ABC1100001")).toBe(true);
    expect(plaquetaPadrao("HQ0001234")).toBe(false);
  });
});

describe("como o pessoal escreve", () => {
  const tipos = ["CPU", "MONITOR DE VIDEO", "REFRIGERADOR", "MICROONDAS", "PDA", "CONTROLADOR DE ACESSO", "ARMÁRIO"].map((nome) => ({ nome }));
  it.each([["DESKTOP", "CPU"], ["Tela PC", "MONITOR DE VIDEO"], ["Munitor", "MONITOR DE VIDEO"], ["GELADEIRA 冰箱", "REFRIGERADOR"], ["Micro-ondas", "MICROONDAS"], ["PDA 1", "PDA"], ["armario", "ARMÁRIO"], ["Controlador de acesso", "CONTROLADOR DE ACESSO"], ["LIXEIRA", undefined]])("%s", (n, t) =>
    expect(reconhecerTipo(n, tipos)?.nome).toBe(t),
  );
  it("estado", () => expect(["Bom / 良好", "Novo", "Ruim", ""].map(reconhecerEstado)).toEqual(["BOM", "NOVO", "REGULAR", null]));
  it("base pelo campo, sem a UF, pelo nome do arquivo, ou nenhuma na dúvida", () => {
    const bases = ["AAA-SP", "BBB-03-SP", "CCC-FERN-SP", "BBB-04-SP"].map((code) => ({ code }));
    expect(reconhecerBase("AAA -SP", "x.xlsx", bases)?.code).toBe("AAA-SP");
    expect(reconhecerBase("BBB - 03", "x.xlsx", bases)?.code).toBe("BBB-03-SP");
    expect(reconhecerBase("", "ATIVOS AAA-SP.xlsx", bases)?.code).toBe("AAA-SP");
    expect(reconhecerBase("BBB", "x.xlsx", bases)).toBeNull();
  });
});

describe("lerPlanilhaAtivos", () => {
  const cel = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const planilha = (cabecalho: string) =>
    zipSync({
      "xl/worksheets/sheet1.xml": strToU8(
        `<worksheet><sheetData><row r="1">${cel("A1", "BASE / 站点")}${cel("B1", "AAA-SP")}</row><row r="3">${cabecalho}</row>` +
          `<row r="4">${cel("A4", "NOTEBOOK &amp; FONTE")}${cel("B4", "HQ00001234")}${cel("C4", "Bom")}</row><row r="5">${cel("A5", "")}${cel("B5", "HQ00009999")}</row></sheetData></worksheet>`,
      ),
      "xl/worksheets/_rels/sheet1.xml.rels": strToU8(`<Relationships><Relationship Id="r1" Type="http://x/drawing" Target="../drawings/drawing1.xml"/></Relationships>`),
      "xl/drawings/drawing1.xml": strToU8(`<xdr:wsDr><xdr:twoCellAnchor><xdr:from><xdr:row>3</xdr:row></xdr:from><xdr:to><xdr:row>3</xdr:row></xdr:to><a:blip r:embed="i1"/></xdr:twoCellAnchor></xdr:wsDr>`),
      "xl/drawings/_rels/drawing1.xml.rels": strToU8(`<Relationships><Relationship Id="i1" Type="http://x/image" Target="../media/a.jpg"/></Relationships>`),
      "xl/media/a.jpg": new Uint8Array([1, 2, 3]),
    });
  it("lê base, linha e foto; pula linha sem nome", () => {
    const p = lerPlanilhaAtivos(planilha(cel("A3", "ATIVO / 资产") + cel("B3", "Nº PATRIMÔNIO") + cel("C3", "ESTADO")));
    expect(p.base).toBe("AAA-SP");
    expect(p.linhas).toEqual([{ linha: 4, nome: "NOTEBOOK & FONTE", plaqueta: "HQ00001234", serie: "", local: "", estado: "Bom", observacao: "", fotos: ["xl/media/a.jpg"] }]);
    expect(p.foto("xl/media/a.jpg")).toEqual(new Uint8Array([1, 2, 3]));
  });
  it("recusa outro modelo e arquivo que não é planilha", () => {
    expect(() => lerPlanilhaAtivos(planilha(cel("A3", "PRODUTO")))).toThrow("modelo");
    expect(() => lerPlanilhaAtivos(new Uint8Array([1, 2, 3]))).toThrow("arquivo");
  });
});
