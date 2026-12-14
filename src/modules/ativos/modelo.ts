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
  { titulo: "ATIVO / 资产", largura: 34, obrigatoria: true },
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

export type PendenciaPlanilha = { nome: string; tipo: string | null; motivo: string; lida: string | null; serie: string | null; local: string | null; estado: string | null; observacao: string | null; arquivo: string; linha: number; fotos: string[] };

/**
 * A7: o que ficou sem plaqueta numa base, para mandar a ela. Mesmas colunas do modelo (a base anota o número da etiqueta
 * em PATRIMÔNIO), mais o motivo, a linha da planilha original e o link das fotos.
 */
export async function montarPendencias(d: { base: string; responsavel: string; data: string; itens: PendenciaPlanilha[] }): Promise<Buffer> {
  const cols = [
    { titulo: "ATIVO / 资产", largura: 30, vermelho: false },
    { titulo: "PATRIMÔNIO (PLAQUETA) / 资产编号 — PREENCHER", largura: 26, vermelho: true },
    { titulo: "MOTIVO / 原因", largura: 44, vermelho: false },
    { titulo: "Nº DE SÉRIE / 序列号", largura: 22, vermelho: false },
    { titulo: "LOCAL / 位置", largura: 20, vermelho: false },
    { titulo: "ESTADO / 状态", largura: 14, vermelho: false },
    { titulo: "OBSERVAÇÃO / 备注", largura: 28, vermelho: false },
    { titulo: "LINHA NA PLANILHA / 原表行", largura: 30, vermelho: false },
    { titulo: "FOTO / 照片", largura: 16, vermelho: false },
  ];
  const linhas = d.itens.map((i) => [
    celula(i.tipo ?? i.nome, { fontWeight: "bold", ...borda }),
    celula("", { backgroundColor: "#fff7d6", ...borda }),
    celula(i.lida && i.motivo !== "Sem plaqueta" ? `${i.motivo} (${i.lida})` : i.motivo, { textColor: "#b45309", ...borda }),
    celula(i.serie ?? "", borda),
    celula(i.local ?? "", borda),
    celula(i.estado ?? "", borda),
    celula(i.observacao ?? "", { wrap: true, ...borda }),
    celula(`${i.arquivo}, linha ${i.linha}`, { textColor: CINZA, ...borda }),
    i.fotos[0] ? { value: `HYPERLINK("${i.fotos[0]}","Ver foto")`, type: "Formula", textColor: "#2563eb", ...borda } : celula("", borda),
  ]);
  const aba: Aba = {
    sheet: "Pendências 待处理",
    data: [
      [celula(`Ativos sem plaqueta — ${d.base}`, { fontWeight: "bold", fontSize: 16, textColor: VERMELHO, height: 28 })],
      [celula(`Estes ${d.itens.length} ativo(s) ficaram sem a etiqueta de patrimônio no inventário. Coloque a etiqueta em cada um, anote o número na coluna PATRIMÔNIO e devolva esta planilha.`, { columnSpan: 9, wrap: true, height: 34 }), ...Array(8).fill(null)],
      [celula("以下资产在盘点中缺少资产标签。请为每项贴上标签，在“资产编号”列填写编号，并交回此表。", { textColor: CINZA, columnSpan: 9 }), ...Array(8).fill(null)],
      [],
      [celula("BASE / 站点", { fontWeight: "bold" }), celula(d.base, borda)],
      [celula("RESPONSÁVEL / 负责人", { fontWeight: "bold" }), celula(d.responsavel, borda)],
      [celula("DATA / 日期", { fontWeight: "bold" }), celula(d.data, borda)],
      [celula("TOTAL", { fontWeight: "bold" }), celula(String(d.itens.length), borda)],
      [],
      cols.map((c) => celula(c.titulo, { fontWeight: "bold", textColor: "#ffffff", backgroundColor: c.vermelho ? VERMELHO : GRAFITE, height: 30, wrap: true, indent: 1 })),
      ...linhas,
    ] as never,
    columns: cols.map((c) => ({ width: c.largura })),
    stickyRowsCount: 10,
  } as Aba;
  return writeXlsxFile([aba] as never, { fontFamily: "Calibri", fontSize: 11 } as never).toBuffer();
}

export async function montarModeloInventario(tipos: string[]): Promise<Buffer> {
  return writeXlsxFile([abaPreencher(tipos), abaInstrucoes(tipos), abaListas(tipos)] as never, { features: [dataValidation], fontFamily: "Calibri", fontSize: 11 } as never).toBuffer();
}
