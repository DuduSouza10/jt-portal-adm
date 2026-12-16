/** A9 contra um PostgreSQL real: editar a ficha do ativo. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { apagarAtivo, editarAtivo } from "./service";

const tag = `ED${Date.now().toString(36).toUpperCase()}`;
let userId = "", base = "", outra = "", tipo = "", id = "";
const actor = (over: Partial<CurrentUser> = {}): CurrentUser => ({
  id: userId, name: "T", login: "t", email: null, mustChangePassword: false, profile: { id: "", key: "t", name: "T" },
  permissions: ["*"], scope: "GLOBAL", bases: [], baseIds: [], regionalIds: [], ...over,
});
const dados = { estado: "BOM" as const, local: null, marca: "Urovo", modelo: null, serie: null, imei: null, notaFiscal: null, observacao: null };

beforeAll(async () => {
  const r = await db.regional.create({ data: { code: tag, name: "R" } });
  base = (await db.base.create({ data: { code: `${tag}-A`, name: "A", regionalId: r.id } })).id;
  outra = (await db.base.create({ data: { code: `${tag}-B`, name: "B", regionalId: r.id } })).id;
  const p = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "T", scope: "GLOBAL", permissions: [] } });
  userId = (await db.user.create({ data: { name: "T", login: tag.toLowerCase(), profileId: p.id } })).id;
  tipo = (await db.ativoTipo.create({ data: { nome: tag } })).id;
  id = (await db.ativo.create({ data: { plaqueta: `${tag}1`, tipoId: tipo, baseId: base, marca: "Urovo" } })).id;
});
afterAll(async () => {
  await db.ativoMovimentacao.deleteMany({ where: { ativo: { tipoId: tipo } } });
  await db.ativo.deleteMany({ where: { tipoId: tipo } });
  await db.ativoTipo.deleteMany({ where: { id: tipo } });
  await db.auditLog.deleteMany({ where: { actorId: userId } });
  await db.user.deleteMany({ where: { id: userId } });
  await db.accessProfile.deleteMany({ where: { key: tag.toLowerCase() } });
  await db.base.deleteMany({ where: { id: { in: [base, outra] } } });
  await db.regional.deleteMany({ where: { code: tag } });
  await db.$disconnect();
});
const movs = () => db.ativoMovimentacao.findMany({ where: { ativoId: id } });

describe("A9: editar o ativo", () => {
  it("salvar sem mudar nada não suja o histórico", async () => {
    await editarAtivo(actor(), { id, ...dados });
    expect(await movs()).toHaveLength(0);
  });
  it("em pedido: completa os dados, guarda o que mudou e mantém base e status", async () => {
    await db.ativo.update({ where: { id }, data: { status: "RESERVADO" } });
    await editarAtivo(actor(), { id, ...dados, serie: "018126", marca: null });
    expect(await db.ativo.findUnique({ where: { id } })).toMatchObject({ serie: "018126", marca: null, status: "RESERVADO", baseId: base });
    const [m] = await movs();
    expect(m).toMatchObject({ tipo: "EDICAO" });
    expect(m.nota).toContain("Nº de série: — → 018126");
    expect(m.nota).toContain("Marca: Urovo → —");
    await expect(editarAtivo(actor(), { id, ...dados, estado: "SUCATA" })).rejects.toThrow("está em um pedido");
  });
  it("sem permissão ou de outra base: não edita", async () => {
    await expect(editarAtivo(actor({ permissions: ["ativos.ver"] }), { id, ...dados, local: "x" })).rejects.toThrow("permissão");
    await expect(editarAtivo(actor({ scope: "BASE", baseIds: [outra], permissions: ["ativos.operar"] }), { id, ...dados, local: "x" })).rejects.toThrow("não encontrado");
  });
  it("cadastro errado continua podendo ser apagado depois de editado", async () => {
    await db.ativo.update({ where: { id }, data: { status: "ESTOQUE" } });
    await apagarAtivo(actor(), id);
    expect(await db.ativo.count({ where: { id } })).toBe(0);
  });
});
