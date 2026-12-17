import "server-only";
import writeXlsxFile from "write-excel-file/node";

type Resumo = { franquia: string; nome: string; pedidos: number; unidades: number; total: number; situacao: string };
type Item = { franquia: string; pedido: string; data: string; codigo: string; insumo: string; quantidade: number; preco: number; total: number };

const DINHEIRO = '"R$" #,##0.00';
const cab = (nomes: string[]) => nomes.map((value) => ({ value, type: String, fontWeight: "bold", textColor: "#ffffff", backgroundColor: "#3f3f46", height: 24, alignVertical: "center" }));
const txt = (value: string, e: object = {}) => ({ value, type: String, ...e });
const num = (value: number, e: object = {}) => ({ value, type: Number, ...e });
const aviso = (colunas: number) => [txt("DADOS DE TESTE: não são uma cobrança.", { fontWeight: "bold", textColor: "#b3000f", columnSpan: colunas }), ...Array(colunas - 1).fill(null)];

/** Relatório mensal das franquias: uma aba com o total de cada uma e outra com cada item cobrado. */
export async function montarRelatorioFin(mes: string, resumo: Resumo[], itens: Item[], total: number): Promise<Buffer> {
  const negrito = { fontWeight: "bold" };
  const abas = [
    {
      sheet: "Resumo",
      data: [
        [txt(`Insumos das franquias · ${mes}`, { fontWeight: "bold", fontSize: 15 })],
        aviso(6),
        [],
        cab(["Franquia", "Nome", "Pedidos", "Unidades", "Gasto", "Situação"]),
        ...resumo.map((r) => [txt(r.franquia, negrito), txt(r.nome), num(r.pedidos), num(r.unidades), num(r.total, { format: DINHEIRO }), txt(r.situacao)]),
        [txt("Total a descontar", negrito), null, num(resumo.reduce((s, r) => s + r.pedidos, 0), negrito), num(resumo.reduce((s, r) => s + r.unidades, 0), negrito), num(total, { format: DINHEIRO, ...negrito }), null],
      ],
      columns: [{ width: 20 }, { width: 34 }, { width: 11 }, { width: 11 }, { width: 16 }, { width: 16 }],
    },
    {
      sheet: "Itens",
      data: [
        aviso(8),
        cab(["Franquia", "Pedido", "Envio", "Código", "Insumo", "Quantidade", "Preço", "Valor"]),
        ...itens.map((i) => [txt(i.franquia, negrito), txt(i.pedido), txt(i.data), txt(i.codigo), txt(i.insumo), num(i.quantidade), num(i.preco, { format: DINHEIRO }), num(i.total, { format: DINHEIRO })]),
      ],
      columns: [{ width: 20 }, { width: 12 }, { width: 13 }, { width: 14 }, { width: 42 }, { width: 13 }, { width: 14 }, { width: 14 }],
    },
  ];
  return writeXlsxFile(abas as never, { fontFamily: "Calibri", fontSize: 11 } as never).toBuffer();
}
