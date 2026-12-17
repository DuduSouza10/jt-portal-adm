/** F1 contra um PostgreSQL real: o caminho do pedido à cobrança, sem tocar em solicitação nem em estoque. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { aprovarFin, catalogoFin, criarPedidoFin, enviarFin, extratoFin, fecharMes, franquiasFin, limparTeste, marcarDescontado, pedidoFin, recusarFin, resumoMes, salvarFinConfig } from "./service";

const tag = `FI${Date.now().toString(36).toUpperCase()}`;
let userId = "", spn = "", criouSpn = false, outraReg = "", fr = "", frMg = "", base = "", almox = "", prod = "", semPreco = "";
const actor = (over: Partial<CurrentUser> = {}): CurrentUser => ({
  id: userId, name: "T", login: "t", email: null, mustChangePassword: false, profile: { id: "", key: "t", name: "T" },
  permissions: ["financeiro.gerenciar"], scope: "REGIONAL", bases: [], baseIds: [], regionalIds: [spn], ...over,
});
const pedir = (quantidade: number, over: { baseId?: string; preco?: number; aceite?: boolean } = {}, u = actor()) =>
  criarPedidoFin(u, { baseId: over.baseId ?? fr, aceite: over.aceite ?? true, itens: [{ produtoId: prod, quantidade, preco: over.preco ?? 11 }] }, new Date("2026-12-10T15:00:00Z"));
const itemDe = async (id: string) => (await pedidoFin(actor(), id))!.itens[0].id;

beforeAll(async () => {
  const r = await db.regional.findUnique({ where: { code: "SPN" } });
  criouSpn = !r;
  spn = (r ?? (await db.regional.create({ data: { code: "SPN", name: "SPN" } }))).id;
  outraReg = (await db.regional.create({ data: { code: tag, name: "MG" } })).id;
  const nova = async (s: string, type: "BASE" | "FRANQUIA" | "ALMOXARIFADO", regionalId: string) => (await db.base.create({ data: { code: `${tag}-${s}`, name: s, type, regionalId } })).id;
  fr = await nova("F", "FRANQUIA", spn);
  frMg = await nova("FMG", "FRANQUIA", outraReg);
  base = await nova("B", "BASE", spn);
  almox = await nova("A", "ALMOXARIFADO", spn);
  const p = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "T", scope: "REGIONAL", permissions: [] } });
  userId = (await db.user.create({ data: { name: "T", login: tag.toLowerCase(), profileId: p.id } })).id;
  prod = (await db.produto.create({ data: { code: `${tag}-P`, name: "Fita" } })).id;
  semPreco = (await db.produto.create({ data: { code: `${tag}-S`, name: "Sem preço" } })).id;
  await db.stockBalance.create({ data: { baseId: almox, produtoId: prod, quantity: 5, avgCost: 10 } });
  await salvarFinConfig(actor(), { taxa: 10, limite: 1000 });
});
afterAll(async () => {
  await db.setting.deleteMany({ where: { key: "financeiro" } });
  await db.stockBalance.deleteMany({ where: { baseId: almox } });
  await db.auditLog.deleteMany({ where: { actorId: userId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.accessProfile.deleteMany({ where: { key: tag.toLowerCase() } });
  await db.produto.deleteMany({ where: { id: { in: [prod, semPreco] } } });
  await db.base.deleteMany({ where: { id: { in: [fr, frMg, base, almox] } } });
  await db.regional.deleteMany({ where: { id: outraReg } });
  // Outro teste pode ter passado a usar SPN enquanto este rodava.
  if (criouSpn) await db.regional.deleteMany({ where: { id: spn, bases: { none: {} } } }).catch(() => {});
  await db.$disconnect();
});

describe("F1: financeiro das franquias", () => {
  it("só franquias de SPN; insumo sem preço não aparece", async () => {
    const ids = (await franquiasFin(actor())).map((b) => b.id);
    expect(ids).toContain(fr);
    expect(ids).not.toContain(frMg);
    expect(ids).not.toContain(base);
    expect(await catalogoFin(10, [prod, semPreco])).toMatchObject([{ id: prod, custo: 10, preco: 11 }]);
    await expect(pedir(1, { baseId: frMg }, actor({ scope: "GLOBAL" }))).rejects.toThrow("franquia de SPN");
  });
  it("sem permissão, sem aceite, preço diferente do visto ou acima do limite: não cria", async () => {
    await expect(pedir(1, {}, actor({ permissions: ["franquias.ver", "solicitacoes.aprovar"] }))).rejects.toThrow("permissão");
    await expect(pedir(1, { aceite: false })).rejects.toThrow("aceita o desconto");
    await expect(pedir(1, { preco: 9 })).rejects.toThrow("mudou para");
    await expect(pedir(91)).rejects.toThrow("limite do mês");
    expect(await db.finPedido.count({ where: { baseId: fr } })).toBe(0);
  });
  it("cobra só o que saiu, pelo preço do dia do pedido; não mexe em estoque nem cria solicitação", async () => {
    const p = await pedir(10);
    await db.stockBalance.updateMany({ where: { produtoId: prod }, data: { avgCost: 50 } });
    const i = await itemDe(p.id);
    await expect(aprovarFin(actor(), p.id, { [i]: 11 })).rejects.toThrow("0 a 10");
    await aprovarFin(actor(), p.id, { [i]: 8 });
    await enviarFin(actor(), p.id, { [i]: 7 }, new Date("2026-12-15T15:00:00Z"));
    await expect(enviarFin(actor(), p.id, { [i]: 7 })).rejects.toThrow("já mudou de etapa");
    const r = (await resumoMes(actor(), "2026-12")).franquias.find((x) => x.base.id === fr);
    expect(r).toMatchObject({ pedidos: 1, unidades: 7, total: 77, situacao: "ABERTO" });
    expect((await db.stockBalance.findFirstOrThrow({ where: { produtoId: prod } })).quantity).toBe(5);
    expect(await db.solicitacao.count({ where: { baseId: fr } })).toBe(0);
    await db.stockBalance.updateMany({ where: { produtoId: prod }, data: { avgCost: 10 } });
  });
  it("recusado não é cobrado nem ocupa limite", async () => {
    const p = await pedir(80);
    await expect(pedir(20)).rejects.toThrow("limite do mês");
    await recusarFin(actor(), p.id, "Teste");
    expect((await extratoFin(actor(), fr, "2026-12"))?.total).toBe(77);
  });
  it("mês fechado não muda: envio depois dele vai para o mês seguinte", async () => {
    const p = await pedir(2);
    const i = await itemDe(p.id);
    await aprovarFin(actor(), p.id, { [i]: 2 });
    await expect(marcarDescontado(actor(), fr, "2026-12")).rejects.toThrow("Feche o mês");
    const fim = new Date("2026-12-31T15:00:00Z");
    await fecharMes(actor(), fr, "2026-12", fim);
    await expect(fecharMes(actor(), fr, "2026-12", fim)).rejects.toThrow("já foi fechado");
    await enviarFin(actor(), p.id, { [i]: 2 }, fim);
    expect((await extratoFin(actor(), fr, "2026-12"))?.total).toBe(77);
    expect((await extratoFin(actor(), fr, "2027-01"))?.total).toBe(22);
    await marcarDescontado(actor(), fr, "2026-12");
    expect((await resumoMes(actor(), "2026-12")).franquias.find((x) => x.base.id === fr)?.situacao).toBe("DESCONTADO");
  });
  it("limpar apaga só o que está no alcance", async () => {
    await limparTeste(actor({ regionalIds: [outraReg] }));
    expect(await db.finPedido.count({ where: { baseId: fr } })).toBeGreaterThan(0);
    await limparTeste(actor({ scope: "BASE", baseIds: [fr], regionalIds: [] }));
    expect(await db.finPedido.count({ where: { baseId: fr } })).toBe(0);
    expect(await db.finFechamento.count({ where: { baseId: fr } })).toBe(0);
  });
});
