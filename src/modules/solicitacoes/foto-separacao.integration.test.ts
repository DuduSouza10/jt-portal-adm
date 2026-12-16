/** S34 e S35 contra um PostgreSQL real: pedidos anteriores da base; foto da separação (quem salva, quem vê, limpeza). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { purgeOldFotosSeparacao } from "./fotos";
import { pedidosAnteriores } from "./queries";
import { loadFotoSeparacao, removerFotoSeparacao, salvarFotoSeparacao } from "./service";

const tag = `FS${Date.now().toString(36).toUpperCase()}`;
const foto = { mime: "image/jpeg", data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) };
let userId = "", almox = "", a = "", b = "", prod = "", pedido = "";
const actor = (over: Partial<CurrentUser> = {}): CurrentUser => ({
  id: userId, name: "T", login: "t", email: null, mustChangePassword: false, profile: { id: "", key: "t", name: "T" },
  permissions: ["*"], scope: "GLOBAL", bases: [], baseIds: [], regionalIds: [], ...over,
});
const daBase = (id: string) => actor({ scope: "BASE", baseIds: [id], permissions: ["solicitacoes.ver", "solicitacoes.criar"] });

beforeAll(async () => {
  const r = await db.regional.create({ data: { code: tag, name: "R" } });
  const nova = async (s: string, type: "BASE" | "ALMOXARIFADO" = "BASE") => (await db.base.create({ data: { code: `${tag}-${s}`, name: s, type, regionalId: r.id } })).id;
  [a, b, almox] = [await nova("A"), await nova("B"), await nova("ALM", "ALMOXARIFADO")];
  const p = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "T", scope: "GLOBAL", permissions: [] } });
  userId = (await db.user.create({ data: { name: "T", login: tag.toLowerCase(), profileId: p.id } })).id;
  prod = (await db.produto.create({ data: { code: `${tag}-P`, name: "P" } })).id;
  pedido = (await db.solicitacao.create({ data: { baseId: a, almoxarifadoId: almox, createdById: userId, status: "EM_SEPARACAO", itens: { create: { produtoId: prod, requested: 1, approved: 1 } } } })).id;
});
afterAll(async () => {
  await db.solicitacao.deleteMany({ where: { baseId: { in: [a, b] } } });
  await db.auditLog.deleteMany({ where: { actorId: userId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.accessProfile.deleteMany({ where: { key: tag.toLowerCase() } });
  await db.produto.deleteMany({ where: { id: prod } });
  await db.base.deleteMany({ where: { id: { in: [a, b, almox] } } });
  await db.regional.deleteMany({ where: { code: tag } });
  await db.$disconnect();
});

describe("S35: foto da separação", () => {
  it("salva, troca e só abre para quem vê o pedido", async () => {
    const f1 = await salvarFotoSeparacao(actor(), pedido, "INSUMOS", foto);
    const f2 = await salvarFotoSeparacao(actor(), pedido, "INSUMOS", foto);
    expect(await db.fotoSeparacao.count({ where: { solicitacaoId: pedido } })).toBe(1);
    expect(await loadFotoSeparacao(actor(), f1.id)).toBeNull();
    expect(await loadFotoSeparacao(daBase(a), f2.id)).toMatchObject({ mime: "image/jpeg" });
    expect(await loadFotoSeparacao(daBase(b), f2.id)).toBeNull();
  });
  it("insumos e caixa fechada ficam juntas; remover uma mantém a outra", async () => {
    const tipos = async () => (await db.fotoSeparacao.findMany({ where: { solicitacaoId: pedido }, orderBy: { tipo: "asc" } })).map((f) => f.tipo);
    await salvarFotoSeparacao(actor(), pedido, "FECHADA", foto);
    expect(await tipos()).toEqual(["FECHADA", "INSUMOS"]);
    await removerFotoSeparacao(actor(), pedido, "FECHADA");
    expect(await tipos()).toEqual(["INSUMOS"]);
  });
  it("a base não salva nem remove; formato errado é recusado", async () => {
    await expect(salvarFotoSeparacao(daBase(a), pedido, "INSUMOS", foto)).rejects.toThrow("permissão");
    await expect(removerFotoSeparacao(daBase(a), pedido, "INSUMOS")).rejects.toThrow("permissão");
    await expect(salvarFotoSeparacao(actor(), pedido, "INSUMOS", { ...foto, mime: "text/html" })).rejects.toThrow("JPG");
  });
  it("depois de separado não troca mais", async () => {
    await db.solicitacao.update({ where: { id: pedido }, data: { status: "SEPARADA" } });
    await expect(salvarFotoSeparacao(actor(), pedido, "INSUMOS", foto)).rejects.toThrow();
    await expect(removerFotoSeparacao(actor(), pedido, "INSUMOS")).rejects.toThrow();
  });
  it("apaga depois de 20 dias; o pedido continua", async () => {
    const idade = (d: number) => db.fotoSeparacao.updateMany({ where: { solicitacaoId: pedido }, data: { createdAt: new Date(Date.now() - d * 86_400_000) } });
    await idade(19);
    await purgeOldFotosSeparacao();
    expect(await db.fotoSeparacao.count({ where: { solicitacaoId: pedido } })).toBe(1);
    await idade(21);
    await purgeOldFotosSeparacao();
    expect(await db.fotoSeparacao.count({ where: { solicitacaoId: pedido } })).toBe(0);
    expect(await db.solicitacao.count({ where: { id: pedido } })).toBe(1);
  });
});

describe("S34: pedidos anteriores da base", () => {
  it("só da mesma base, antes deste, sem recusado nem cancelado", async () => {
    const criar = (baseId: string, dias: number, status: "RECEBIDA" | "RECUSADA" | "CANCELADA" | "PENDENTE", requested: number) =>
      db.solicitacao.create({ data: { baseId, createdById: userId, status, createdAt: new Date(Date.now() - dias * 86_400_000), itens: { create: { produtoId: prod, requested } } } });
    const velho = await criar(a, 30, "RECEBIDA", 7);
    const recente = await criar(a, 10, "RECEBIDA", 4);
    await criar(a, 8, "RECUSADA", 99);
    await criar(a, 7, "CANCELADA", 98);
    const outra = await criar(b, 6, "RECEBIDA", 97);
    const atual = await criar(a, 5, "PENDENTE", 3);
    const r = await pedidosAnteriores(actor(), atual, [prod]);
    expect(r.ultimos.map((x) => x.id)).toEqual([recente.id, velho.id]);
    expect(r.porProduto.get(prod)?.requested).toBe(4);
    // A mesma pessoa pediu por outra base: aparece separado, e só para quem alcança a outra base.
    expect(r.outrasBases.map((x) => x.id)).toEqual([outra.id]);
    expect((await pedidosAnteriores(daBase(a), atual, [prod])).outrasBases).toEqual([]);
    expect((await pedidosAnteriores(actor(), velho, [prod])).ultimos).toEqual([]);
  });
});
