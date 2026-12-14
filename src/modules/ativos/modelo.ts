import "server-only";
import writeXlsxFile, { type Sheet } from "write-excel-file/node";
import dataValidation, { type DataValidationSheetOptions } from "@onparallel/write-excel-file-data-validation";

/**
 * A6: planilha modelo de inventário. Os rótulos e cabeçalhos são exatamente os que `lerPlanilhaAtivos` (planilha.ts)
 * procura: BASE e RESPONSÁVEL no topo, e a linha com ATIVO e PATRIMÔNIO. Não traga linha de exemplo para a aba
 * "Preencher": ela seria importada como ativo.
 */
type Aba = Sheet<Buffer> & DataValidationSheetOptions;
const VERMELHO = "#e60012";
const GRAFITE = "#3f3f46";
const LINHA = "#d4d4d8";
const CINZA = "#6b6b75";
export const ESTADOS_MODELO = ["Novo", "Bom", "Regular", "Em manutenção", "Sucata"];
const LINHAS = 150;
const COLUNAS = [
  { titulo: "ATIVO / 资产", largura: 24, obrigatoria: true },
  { titulo: "PATRIMÔNIO (PLAQUETA) / 资产编号", largura: 24, obrigatoria: true },
  { titulo: "Nº DE SÉRIE / 序列号", largura: 22, obrigatoria: false },
  { titulo: "LOCAL / 位置", largura: 20, obrigatoria: false },
  { titulo: "ESTADO / 状态", largura: 16, obrigatoria: false },
  { titulo: "OBSERVAÇÃO / 备注", largura: 30, obrigatoria: false },
  { titulo: "FOTO 1 / 照片1", largura: 18, obrigatoria: false },
  { titulo: "FOTO 2 / 照片2", largura: 18, obrigatoria: false },
];
const celula = (value: string, e: Record<string, unknown> = {}) => ({ value, type: String, format: "@", alignVertical: "center", ...e });
const borda = { bottomBorderColor: LINHA, bottomBorderStyle: "thin", rightBorderColor: LINHA, rightBorderStyle: "thin" };

function abaPreencher(tipos: string[]): Aba {
  const rotulo = (r: string) => [celula(r, { fontWeight: "bold" }), celula("", { backgroundColor: "#fff7d6", ...borda }), null];
  const cab = COLUNAS.map((c) => celula(c.titulo, { fontWeight: "bold", textColor: "#ffffff", backgroundColor: c.obrigatoria ? VERMELHO : GRAFITE, height: 30, wrap: true, indent: 1 }));
  const vazia = () => COLUNAS.map(() => celula("", { height: 60, ...borda }));
  const faixa = (col: number) => ({ from: { row: 6, column: col }, to: { row: 5 + LINHAS, column: col } });
  return {
    sheet: "Preencher 填写",
    data: [
      // Nada à direita do campo: o leitor pega o primeiro texto depois do rótulo como a base.
      rotulo("BASE / 站点 (sigla, ex.: BHZ01)"),
      rotulo("RESPONSÁVEL / 负责人"),
      [...rotulo("DATA / 日期"), null],
      [],
      cab,
      ...Array.from({ length: LINHAS }, vazia),
    ] as never,
    columns: COLUNAS.map((c) => ({ width: c.largura })),
    stickyRowsCount: 5,
    dataValidation: [
      // Lista longa demais para caber na regra (limite de 255 letras): aponta para a aba "Listas".
      ...(tipos.length ? [{ cellRange: faixa(1), validation: { type: "list", valuesRange: "'Listas'!$A$2:$A$" + (tipos.length + 1), error: "Escolha o tipo de ativo da lista." } }] : []),
      { cellRange: faixa(5), validation: { type: "list", values: ESTADOS_MODELO, error: "Escolha: " + ESTADOS_MODELO.join(", ") + "." } },
    ],
  } as Aba;
}

function abaInstrucoes(tipos: string[]): Aba {
  const t = (v: string, e: Record<string, unknown> = {}) => [celula(v, { wrap: true, alignVertical: "top", ...e })];
  const passos = [
    "1. Preencha BASE (sigla, ex.: BHZ01) e RESPONSÁVEL no topo da aba \"Preencher 填写\".",
    "2. Uma linha por ativo. ATIVO: escolha na lista (Notebook, PDA, Monitor...).",
    "3. PATRIMÔNIO: o número da etiqueta (plaqueta), igual ao que está escrito. Ex.: SP04000001. Sem etiqueta? Deixe em branco: vira pendência para resolver depois.",
    "4. ESTADO: escolha na lista. Nº de série, local e observação são opcionais.",
    "5. FOTO: coloque a foto DENTRO da célula (Excel: Inserir › Imagem › Colocar na Célula; WPS: Inserir › Imagem › Incorporar na célula). Tire a foto mostrando a etiqueta: o sistema lê o QR e confere o número.",
    "6. Não mude os nomes das colunas nem a ordem do topo. Pode apagar as linhas vazias que sobrarem.",
    "7. Devolva o arquivo .xlsx. No Supply Dock: Ativos › Importar planilha de ativos. Nada é gravado antes de conferir.",
  ];
  return {
    sheet: "Instruções 说明",
    data: [
      t("Como preencher o inventário de ativos", { fontWeight: "bold", fontSize: 16, textColor: VERMELHO, height: 30 }),
      [],
      ...passos.map((p) => t(p, { height: 36 })),
      [],
      t("Tipos de ativo aceitos: " + (tipos.join(", ") || "—"), { textColor: CINZA }),
      t("Estados aceitos: " + ESTADOS_MODELO.join(", "), { textColor: CINZA }),
    ] as never,
    columns: [{ width: 110 }],
    showGridLines: false,
  } as Aba;
}

function abaListas(tipos: string[]): Aba {
  return { sheet: "Listas", data: [[celula("Tipos de ativo", { fontWeight: "bold" })], ...tipos.map((t) => [celula(t)])] as never, columns: [{ width: 30 }] } as Aba;
}

export async function montarModeloInventario(tipos: string[]): Promise<Buffer> {
  return writeXlsxFile([abaPreencher(tipos), abaInstrucoes(tipos), abaListas(tipos)] as never, { features: [dataValidation], fontFamily: "Calibri", fontSize: 11 } as never).toBuffer();
}
