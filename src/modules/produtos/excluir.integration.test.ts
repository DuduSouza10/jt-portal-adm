/** Excluir produto (P8) contra um PostgreSQL real. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { deleteProduto } from "./service";

const tag = `xp${Date.now().toString(36)}`.toUpperCase();
let actor: CurrentUser;
let almoxId: string;

beforeAll(async () => {
  const reg = await db.regional.create({ data: { code: `${tag}R`, name: "Reg" } });
  almoxId = (await db.base.create({ data: { code: `${tag}-A`, name: "Alm", type: "ALMOXARIFADO", regionalId: reg.id } })).id;
  const profile = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "Admin", scope: "GLOBAL", permissions: ["*"] } });
  const u = await db.user.create({ data: { name: "Admin", login: tag.toLowerCase(), profileId: profile.id } });
  actor = { id: u.id, name: "Admin", login: u.login, email: null, mustChangePassword: false, profile: { id: profile.id, key: profile.key, name: "Admin" }, permissions: ["*"], scope: "GLOBAL", bases: [], baseIds: [], regionalIds: [] } as CurrentUser;
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { actorId: actor.id } });
  await db.precoHistorico.deleteMany({ where: { produto: { code: { startsWith: tag } } } });
  await db.stockBalance.deleteMany({ where: { produto: { code: { startsWith: tag } } } });
  await db.produto.deleteMany({ where: { code: { startsWith: tag } } });
  await db.base.deleteMany({ where: { code: { startsWith: tag } } });
  await db.user.deleteMany({ where: { login: { startsWith: tag.toLowerCase() } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag.toLowerCase() } } });
  await db.regional.deleteMany({ where: { code: { startsWith: tag } } });
  await db.$disconnect();
});

describe("excluir produto", () => {
  it("sem histórico: exclui, apaga o saldo zerado e audita", async () => {
    const p = await db.produto.create({ data: { code: `${tag}-A`, name: "A" } });
    await db.stockBalance.create({ data: { baseId: almoxId, produtoId: p.id, quantity: 0 } });
    await deleteProduto(actor, p.id);
    expect(await db.produto.findUnique({ where: { id: p.id } })).toBeNull();
    expect(await db.stockBalance.count({ where: { produtoId: p.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "produto.excluir", entityId: p.id } })).toBe(1);
  });

  it("com pedido: não exclui, pede para desativar", async () => {
    const p = await db.produto.create({ data: { code: `${tag}-B`, name: "B" } });
    const base = await db.base.create({ data: { code: `${tag}-BS`, name: "Base", regionalId: (await db.regional.findFirstOrThrow({ where: { code: `${tag}R` } })).id } });
    const sol = await db.solicitacao.create({ data: { baseId: base.id, createdById: actor.id } });
    await db.solicitacaoItem.create({ data: { solicitacaoId: sol.id, produtoId: p.id, requested: 1 } });
    await expect(deleteProduto(actor, p.id)).rejects.toThrow("Desative em vez de excluir");
    expect(await db.produto.findUnique({ where: { id: p.id } })).not.toBeNull();
    await db.solicitacao.deleteMany({ where: { createdById: actor.id } });
  });

  it("com saldo no estoque: não exclui", async () => {
    const p = await db.produto.create({ data: { code: `${tag}-C`, name: "C" } });
    await db.stockBalance.create({ data: { baseId: almoxId, produtoId: p.id, quantity: 5 } });
    await expect(deleteProduto(actor, p.id)).rejects.toThrow("Desative em vez de excluir");
  });

  it("produto que não existe", async () => {
    await expect(deleteProduto(actor, "nao-existe")).rejects.toThrow("Produto não encontrado.");
  });
});
