/** E35 contra um PostgreSQL real: convite uma vez, quem manda, quem vê e a resposta. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { contarNovas, criarReclamacao, dispensarConvite, listarReclamacoes, minhasReclamacoes, mostrarConvite, responderReclamacao } from "./service";

const tag = `RC${Date.now().toString(36).toUpperCase()}`;
let reg = "", a = "", b = "", profileId = "", numero = 0;
const u: Record<"ana" | "bia" | "adm", CurrentUser> = {} as never;
const base = { nota: 2, assunto: "ATRASO" as const, baseId: null, pedido: null, texto: "O pedido não chegou", sugestao: null };

beforeAll(async () => {
  reg = (await db.regional.create({ data: { code: tag, name: "R" } })).id;
  a = (await db.base.create({ data: { code: `${tag}-A`, name: "A", regionalId: reg } })).id;
  b = (await db.base.create({ data: { code: `${tag}-B`, name: "B", regionalId: reg } })).id;
  profileId = (await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "T", scope: "BASE", permissions: ["duvidas.responder"] } })).id;
  const comum = (await db.accessProfile.create({ data: { key: `${tag.toLowerCase()}c`, name: "C", scope: "BASE", permissions: [] } })).id;
  const novo = async (n: "ana" | "bia" | "adm", bases: string[], permissions: string[]) => {
    const r = await db.user.create({ data: { name: n, login: `${tag}${n}`.toLowerCase(), profileId: permissions.length ? profileId : comum, baseConfirmadaEm: new Date(), bases: { create: bases.map((baseId) => ({ baseId })) } } });
    u[n] = { id: r.id, name: n, login: r.login, email: null, mustChangePassword: false, profile: { id: "", key: "x", name: "x" }, permissions, scope: permissions.length ? "GLOBAL" : "BASE", bases: [], baseIds: bases, regionalIds: [] };
  };
  await novo("ana", [a], []);
  await novo("bia", [a, b], []);
  await novo("adm", [], ["duvidas.responder"]);
  numero = (await db.solicitacao.create({ data: { baseId: b, createdById: u.bia.id } })).number;
});
afterAll(async () => {
  const ids = Object.values(u).map((x) => x.id);
  await db.notification.deleteMany({ where: { refType: "reclamacao", createdAt: { gt: new Date(Date.now() - 600_000) } } });
  await db.solicitacao.deleteMany({ where: { baseId: { in: [a, b] } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag.toLowerCase() } } });
  await db.base.deleteMany({ where: { id: { in: [a, b] } } });
  await db.regional.deleteMany({ where: { id: reg } });
  await db.$disconnect();
});

describe("E35: reclamações", () => {
  it("o convite aparece até a pessoa dispensar, e não volta", async () => {
    expect(await mostrarConvite(u.ana)).toBe(true);
    expect(await mostrarConvite({ ...u.ana, suporte: { acessoId: "x", quemVeId: "x", quemVeNome: "x", expiraEm: new Date() } })).toBe(false);
    await dispensarConvite(u.ana);
    expect(await mostrarConvite(u.ana)).toBe(false);
  });
  it("a base vai sozinha quando é uma só; com várias, precisa escolher uma das dela", async () => {
    expect((await criarReclamacao(u.ana, { ...base, baseId: b })).baseId).toBe(a);
    await expect(criarReclamacao(u.bia, base)).rejects.toThrow("Escolha a base");
    await expect(criarReclamacao(u.bia, { ...base, baseId: "outra" })).rejects.toThrow("uma das suas bases");
    await criarReclamacao(u.bia, { ...base, baseId: b, pedido: numero, nota: 5 });
    expect(await mostrarConvite(u.bia)).toBe(false); // já reclamou: o convite não aparece mais
  });
  it("pedido de outra base é recusado", async () => {
    await expect(criarReclamacao(u.ana, { ...base, pedido: numero })).rejects.toThrow("Não achei o pedido");
  });
  it("cada um vê só as suas; a equipe vê todas com a base e o resumo", async () => {
    expect(await minhasReclamacoes(u.ana)).toHaveLength(1);
    await expect(listarReclamacoes(u.ana, {})).rejects.toThrow("permissão");
    expect(await contarNovas(u.ana)).toBe(0);
    const r = await listarReclamacoes(u.adm, { regionalId: reg });
    expect([r.total, r.media, r.porStatus("NOVA")]).toEqual([2, 3.5, 2]);
    expect(r.lista.map((x) => x.base?.code).sort()).toEqual([`${tag}-A`, `${tag}-B`]);
    expect(r.lista.find((x) => x.pedidoNumero === numero)?.pedidoId).toBeTruthy();
    expect(await db.notification.count({ where: { userId: u.adm.id, refType: "reclamacao" } })).toBe(2);
  });
  it("a resposta avisa a pessoa uma vez; salvar de novo sem mudar não repete", async () => {
    const [r] = await minhasReclamacoes(u.ana);
    await expect(responderReclamacao(u.bia, { id: r.id, status: "RESOLVIDA", resposta: "x" })).rejects.toThrow("permissão");
    for (let i = 0; i < 2; i++) await responderReclamacao(u.adm, { id: r.id, status: "RESOLVIDA", resposta: "Já foi enviado." });
    expect(await db.notification.count({ where: { userId: u.ana.id, refType: "reclamacao" } })).toBe(1);
    expect((await minhasReclamacoes(u.ana))[0]).toMatchObject({ status: "RESOLVIDA", resposta: "Já foi enviado.", respondidaPor: "adm" });
  });
  it("responder sem mudar a situação tira de Nova", async () => {
    const [r] = await minhasReclamacoes(u.bia);
    await responderReclamacao(u.adm, { id: r.id, status: "NOVA", resposta: "Estamos vendo." });
    expect((await minhasReclamacoes(u.bia))[0].status).toBe("EM_ANALISE");
  });
});
