import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS_HOURS as bh } from "@/lib/sla";
import { consumoForaDoPadrao, ideias } from "./resumo-ideias";
import { resumoConsumo, resumoPedidos, type ItemConsumo, type PedidoResumo } from "./resumo-rules";

const targets = { aprovacao: { normal: 8, urgente: 2 }, separacao: { normal: 24, urgente: 4 }, expedicao: { normal: 8, urgente: 2 } };
const item = (base: string, separado: number, over: Partial<ItemConsumo> & { p?: string; mes?: string } = {}): ItemConsumo => ({
  base, franquia: false, pessoas: 10, produto: { code: over.p ?? "saco", name: over.p ?? "saco", unit: "pct" }, pedido: separado, separado, custo: 2,
  separadoEm: new Date(`${over.mes ?? "2026-12"}-05T12:00:00Z`), ...over,
});
const vizinhas = (n: number, qtd = 5, over = {}) => Array.from({ length: n }, (_, i) => item(`V${i}`, qtd, over));

describe("consumoForaDoPadrao", () => {
  it("compara com a própria base quando há outros meses: o triplo aparece, o dobro não", () => {
    const antes = [item("A", 10, { mes: "2026-10" }), item("A", 20, { mes: "2026-11" })];
    expect(consumoForaDoPadrao([...antes, item("A", 30)], "2026-12")).toEqual([]);
    expect(consumoForaDoPadrao([...antes, item("A", 45)], "2026-12")).toEqual([expect.objectContaining({ base: "A", normal: 15, vezes: 3, motivo: "historico", valor: 60 })]);
  });
  it("sem histórico, compara por pessoa com as outras bases", () => {
    // Normal: 0,5 por pessoa. A base com 100 pessoas que usa 50 está certa; a de 13 que usa 100, não.
    const r = consumoForaDoPadrao([...vizinhas(6), item("GRANDE", 50, { pessoas: 100 }), item("PPB", 100, { pessoas: 13 })], "2026-12");
    expect(r.map((e) => e.base)).toEqual(["PPB"]);
    expect(r[0]).toMatchObject({ motivo: "outras", normal: 6.5, pessoas: 13 });
  });
  it("sem bases suficientes, sem número de pessoas ou com diferença pequena, não acusa ninguém", () => {
    expect(consumoForaDoPadrao([...vizinhas(4), item("A", 500)], "2026-12")).toEqual([]);
    expect(consumoForaDoPadrao([...vizinhas(6), item("A", 500, { pessoas: null })], "2026-12")).toEqual([]);
    expect(consumoForaDoPadrao([...vizinhas(6, 1), item("A", 4)], "2026-12")).toEqual([]);
  });
  it("franquia só se compara com franquia, pela quantidade", () => {
    const f = { franquia: true, pessoas: null, p: "lacre" };
    const r = consumoForaDoPadrao([...vizinhas(6, 200, f), item("F-1", 700, f), item("DC", 700, { p: "lacre" })], "2026-12");
    expect(r.map((e) => [e.base, e.normal])).toEqual([["F-1", 200]]);
  });
  it("só olha o mês pedido", () => {
    expect(consumoForaDoPadrao([...vizinhas(6, 5, { mes: "2026-11" }), item("A", 500, { mes: "2026-11" })], "2026-12")).toEqual([]);
  });
});

describe("ideias", () => {
  const pedido = (over: Partial<PedidoResumo> = {}): PedidoResumo => ({
    id: "x", number: 1, status: "SEPARADA", priority: "NORMAL", createdAt: new Date("2026-12-01T12:00:00Z"), approvedAt: new Date("2026-12-01T13:00:00Z"), separatedAt: new Date("2026-12-01T14:00:00Z"),
    shippedAt: null, receivedAt: null, base: { id: "A", code: "A", name: "" }, almoxarifado: null, franquia: false, ...over,
  });
  const ped = (xs: PedidoResumo[]) => resumoPedidos(xs, "2026-12", new Date("2026-12-10T15:00:00Z"), bh, targets);
  const monta = (itens: ItemConsumo[], over: Partial<Parameters<typeof ideias>[0]> = {}) =>
    ideias({ excessos: consumoForaDoPadrao(itens, "2026-12"), consumo: resumoConsumo(itens, "2026-12", ["2026-12"]), verValores: true, pedidos: ped([pedido()]), emFalta: [], fila: 0, aConfirmar: 0, basesSemUso: 0, ...over });

  it("mês normal não gera ideia", () => expect(monta(vizinhas(6))).toEqual([]));
  it("excesso traz quem, o quê e quanto dá para economizar; muito acima vira dúvida de unidade", () => {
    expect(monta([...vizinhas(6), item("A", 25)])).toEqual([{ tipo: "excesso", n: 1, itens: [{ base: "A", produto: "saco" }], valor: 40 }]);
    expect(monta([...vizinhas(6), item("A", 5000)]).map((i) => i.tipo)).toEqual(["unidade"]);
  });
  it("sem permissão de ver valores, não fala em R$", () => {
    const r = monta([...vizinhas(6), item("A", 25)], { verValores: false });
    expect(r[0].valor).toBeUndefined();
  });
  it("o mesmo insumo em excesso em duas bases sugere limite", () => {
    expect(monta([...vizinhas(8), item("A", 25), item("B", 30)]).map((i) => i.tipo)).toEqual(["excesso", "limite"]);
  });
  it("problemas da operação viram ação", () => {
    const lentos = Array.from({ length: 10 }, () => pedido({ priority: "URGENTE", approvedAt: new Date("2026-12-03T12:00:00Z"), separatedAt: new Date("2026-12-07T12:00:00Z") }));
    expect(monta(vizinhas(6), { pedidos: ped(lentos), fila: 77, aConfirmar: 6, basesSemUso: 40 }).map((i) => [i.tipo, i.n])).toEqual([
      ["fila", 77], ["aprovacao", 0], ["separacao", 0], ["urgentes", 100], ["confirmar", 6], ["semUso", 40],
    ]);
  });
});
