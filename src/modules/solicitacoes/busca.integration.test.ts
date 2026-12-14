/** Busca da lista de pedidos: número, código ou nome da base, e o nome de quem pediu. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { listSolicitacoes } from "./queries";

const tag = `BQ${Date.now().toString(36).toUpperCase()}`;
let regionalId: string;
let baseId: string;
let pedidoId: string;
let userIds: string[] = [];

const todos = (): CurrentUser => ({
  id: userIds[0],
  name: "Teste",
  login: "teste",
  email: null,
  mustChangePassword: false,
  profile: { id: "", key: "teste", name: "Teste" },
  permissions: ["*"],
  scope: "GLOBAL",
  bases: [],
  baseIds: [],
  regionalIds: [],
});
const buscar = async (texto: string) => (await listSolicitacoes(todos(), { texto, page: 1 })).rows.map((r) => r.id);

beforeAll(async () => {
  regionalId = (await db.regional.create({ data: { code: `${tag}R`, name: "Regional" } })).id;
  baseId = (await db.base.create({ data: { code: `${tag}-B`, name: "Base Buscada", regionalId } })).id;
  const perfil = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "Teste", scope: "GLOBAL", permissions: [] } });
  const maria = await db.user.create({ data: { name: `Maria ${tag} Souza`, login: `${tag.toLowerCase()}m`, profileId: perfil.id } });
  const outro = await db.user.create({ data: { name: `Outro ${tag}`, login: `${tag.toLowerCase()}o`, profileId: perfil.id } });
  userIds = [maria.id, outro.id];
  pedidoId = (await db.solicitacao.create({ data: { baseId, createdById: maria.id } })).id;
});

afterAll(async () => {
  await db.solicitacao.deleteMany({ where: { baseId } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.accessProfile.deleteMany({ where: { key: tag.toLowerCase() } });
  await db.base.deleteMany({ where: { id: baseId } });
  await db.regional.deleteMany({ where: { id: regionalId } });
  await db.$disconnect();
});

describe("busca de pedidos", () => {
  it("acha pelo nome de quem pediu, sem diferenciar maiúscula, e mostra o nome na linha", async () => {
    expect(await buscar(`maria ${tag.toLowerCase()}`)).toEqual([pedidoId]);
    const [linha] = (await listSolicitacoes(todos(), { texto: `${tag} Souza`, page: 1 })).rows;
    expect(linha.createdBy.name).toBe(`Maria ${tag} Souza`);
  });

  it("continua achando pela base, e não confunde com outra pessoa", async () => {
    expect(await buscar(`${tag}-B`)).toEqual([pedidoId]);
    expect(await buscar(`Outro ${tag}`)).toEqual([]);
  });
});
