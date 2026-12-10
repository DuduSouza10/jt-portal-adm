import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS_HOURS as bh } from "@/lib/sla";
import { nomeProduto, paginas, pontosDeAtencao, resumoConsumo, resumoEstoque, resumoPedidos, semanasDoMes, type ItemConsumo, type PedidoResumo } from "./resumo-rules";

const now = new Date("2026-12-10T15:00:00Z");
const targets = { aprovacao: { normal: 8, urgente: 2 }, separacao: { normal: 24, urgente: 4 }, expedicao: { normal: 8, urgente: 2 } };
const d = (s: string) => new Date(s);
const pedido = (over: Partial<PedidoResumo> & { b?: string } = {}): PedidoResumo => ({
  id: "x", number: 1, status: "SEPARADA", priority: "NORMAL", createdAt: d("2026-12-01T12:00:00Z"), approvedAt: d("2026-12-01T14:00:00Z"), separatedAt: d("2026-12-01T16:00:00Z"),
  shippedAt: null, receivedAt: null, base: { id: over.b ?? "A", code: over.b ?? "A", name: "" }, almoxarifado: null, franquia: false, ...over,
});
const prod = (code: string) => ({ code, name: code, unit: "un" });
const item = (base: string, p: string, separado: number, custo: number | null, over: Partial<ItemConsumo> = {}): ItemConsumo => ({
  base, franquia: false, produto: prod(p), pedido: separado, separado, custo, separadoEm: d("2026-12-02T12:00:00Z"), ...over,
});

describe("semanasDoMes", () => {
  it("cobre o mês inteiro, de segunda a domingo, cortado nas pontas", () => {
    expect(semanasDoMes("2026-12")).toEqual([
      { de: "2026-12-01", ate: "2026-12-06" }, { de: "2026-12-07", ate: "2026-12-13" }, { de: "2026-12-14", ate: "2026-12-20" },
      { de: "2026-12-21", ate: "2026-12-27" }, { de: "2026-12-28", ate: "2026-12-31" },
    ]);
  });
});

describe("resumoPedidos", () => {
  it("cancelado e recusado não contam como válido; a semana segue o fuso de São Paulo", () => {
    const r = resumoPedidos(
      [pedido(), pedido({ b: "B", createdAt: d("2026-12-07T02:30:00Z"), franquia: true }), pedido({ status: "CANCELADA" }), pedido({ status: "RECUSADA", approvedAt: null, separatedAt: null })],
      "2026-12", now, bh, targets,
    );
    expect(r).toMatchObject({ criados: 4, validos: 2, cancelados: 1, recusados: 1, bases: 2, separados: 2, deFranquia: 1 });
    expect(r.porSemana.map((s) => s.n)).toEqual([2, 0, 0, 0, 0]); // 07/12 02h30 UTC ainda é domingo 06/12 aqui
    expect(r.porSemana.map((s) => s.futura)).toEqual([false, false, true, true, true]);
  });
});

describe("resumoConsumo", () => {
  const r = resumoConsumo(
    [
      item("A", "cafe", 2, 10), item("B", "cafe", 1, 10), item("A", "fita", 5, null), item("F-1", "lacre", 100, 0.1, { franquia: true }), item("F-2", "lacre", 50, 0.1, { franquia: true }),
      item("A", "cafe", 3, 10, { separadoEm: d("2026-11-20T12:00:00Z") }),
    ],
    "2026-12", ["2026-11", "2026-12"], 2,
  );
  it("soma só o mês, e o mês a mês separado", () => {
    expect(r.total).toBeCloseTo(45);
    expect(r.porMes).toEqual([{ mes: "2026-11", valor: 30 }, { mes: "2026-12", valor: 45 }]);
  });
  it("produto sem custo não soma, mas é contado", () => {
    expect(r.semCusto).toBe(1);
    expect(r.bases.find((b) => b.base === "A")).toMatchObject({ valor: 20, semCusto: 1 });
  });
  it("tabela: franquias numa linha só, e o total bate com as linhas", () => {
    expect(r.tabela.colunas.map((c) => c.code)).toEqual(["lacre", "cafe"]);
    expect(r.tabela.linhas.map((l) => [l.base, ...l.qtds, l.outros])).toEqual([["A", 0, 2, 1], ["B", 0, 1, 0]]);
    expect(r.tabela.franquias).toMatchObject({ n: 2, qtds: [150, 0] });
    expect(r.tabela.total.qtds).toEqual([150, 3]);
    expect(r.tabela.total.valor).toBeCloseTo(r.total);
  });
});

describe("estoque e pontos de atenção", () => {
  const estoque = resumoEstoque([
    { almox: "ALM", produto: prod("a"), fisico: 10, reservado: 4, custo: 2 },
    { almox: "ALM", produto: prod("b"), fisico: 7000, reservado: 25217, custo: 0 },
    { almox: "ALM", produto: prod("c"), fisico: 0, reservado: 18, custo: 1 },
  ]);
  it("em falta = reservado maior que o físico, o pior primeiro", () => {
    expect(estoque).toMatchObject({ valor: 20, produtos: 2, semCusto: 1 });
    expect(estoque.emFalta.map((e) => [e.code, e.falta])).toEqual([["c", 18], ["b", 18217]]);
  });
  it("só entra o que merece conversa", () => {
    const pedidos = resumoPedidos([pedido()], "2026-12", now, bh, targets);
    const limpo = { fila: { n: 0, diasMaisAntigo: 0 }, aConfirmar: 0, pedidos, consumo: null, estoque: resumoEstoque([]), foraDoPadrao: 0, basesSemUso: 0 };
    expect(pontosDeAtencao(limpo)).toEqual([]);
    const consumo = resumoConsumo([item("A", "x", 8, 10), item("B", "x", 1, 10), item("C", "x", 1, 10)], "2026-12", ["2026-12"]);
    expect(pontosDeAtencao({ ...limpo, consumo, fila: { n: 3, diasMaisAntigo: 9 } })).toEqual([{ tipo: "fila", n: 3, extra: "9" }, { tipo: "concentracao", n: 80, extra: "A" }]);
  });
});

describe("nomeProduto e paginas", () => {
  it("tira o chinês e a medida repetida; em chinês fica o chinês", () => {
    expect(nomeProduto("Copo descartável 180 ML 一次性杯子 180 ML", "pt-BR")).toBe("Copo descartável 180 ML");
    expect(nomeProduto("Lacres personalizados Door-to-Door 定制门到门封条", "pt-BR")).toBe("Lacres Door-to-Door");
    expect(nomeProduto("Café 咖啡", "zh-CN")).toBe("咖啡");
    expect(nomeProduto("RODO", "zh-CN")).toBe("RODO");
  });
  it("divide sem sobrar página quase vazia", () => {
    expect(paginas([...Array(13).keys()], 12).map((p) => p.length)).toEqual([7, 6]);
    expect(paginas([], 12)).toEqual([]);
  });
});
