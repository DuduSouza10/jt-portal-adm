/**
 * Avisos (sino + fila do Feishu) contra o banco (npm run test:integration).
 * Usuários com os perfis padrão, cada um com o seu alcance: confere quem recebe cada aviso e quem NÃO recebe.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { lancarEntrada } from "@/modules/estoque/service";
import { aprovar, comentar, criar, iniciarSeparacao, separar } from "./service";

const tag = `N${Date.now().toString(36).toUpperCase()}`;
const t = tag.toLowerCase();
const started = new Date();
let regional: string;
let outraRegional: string;
let almox: string;
let base: string;
let produto: string;
const u: Record<string, CurrentUser> = {};

async function usuario(nome: string, scope: "GLOBAL" | "REGIONAL" | "BASE", permissions: string[], links: { base?: string; regional?: string }) {
  const profile = await db.accessProfile.create({ data: { key: `${t}-${nome}`, name: `${nome} ${tag}`, scope, permissions } });
  const row = await db.user.create({
    data: {
      name: nome,
      login: `${t}.${nome}`,
      profileId: profile.id,
      feishuOpenId: `ou_${t}${nome}`,
      ...(links.base && { bases: { create: { baseId: links.base } } }),
      ...(links.regional && { regionals: { create: { regionalId: links.regional } } }),
    },
  });
  u[nome] = {
    id: row.id,
    name: nome,
    login: row.login,
    email: null,
    mustChangePassword: false,
    profile: { id: profile.id, key: profile.key, name: profile.name },
    permissions,
    scope,
    bases: [],
    baseIds: links.base ? [links.base] : [],
    regionalIds: links.regional ? [links.regional] : [],
  };
}

const notifs = async (nome: string) =>
  (await db.notification.findMany({ where: { userId: u[nome].id }, orderBy: { createdAt: "asc" } })).map((n) => n.title);

beforeAll(async () => {
  process.env.FEISHU_BOT_APP_ID = "cli_bot_teste";
  process.env.FEISHU_BOT_APP_SECRET = "segredo";
  process.env.FEISHU_STAFF_CHAT_ID = "oc_geral_teste";
  regional = (await db.regional.create({ data: { code: `${tag}R1`, name: "R1" } })).id;
  outraRegional = (await db.regional.create({ data: { code: `${tag}R2`, name: "R2" } })).id;
  almox = (await db.base.create({ data: { code: `${tag}-ALM`, name: "Almox", type: "ALMOXARIFADO", regionalId: regional } })).id;
  base = (await db.base.create({ data: { code: `${tag}-B1`, name: "Base 1", regionalId: regional } })).id;
  produto = (await db.produto.create({ data: { code: `${tag}-P`, name: "Produto" } })).id;

  await usuario("base", "BASE", ["produtos.ver", "solicitacoes.criar", "solicitacoes.ver"], { base });
  await usuario("colega", "BASE", ["produtos.ver", "solicitacoes.criar", "solicitacoes.ver"], { base });
  await usuario("gestor", "REGIONAL", ["solicitacoes.ver", "solicitacoes.aprovar"], { regional });
  await usuario("gestorfora", "REGIONAL", ["solicitacoes.ver", "solicitacoes.aprovar"], { regional: outraRegional });
  await usuario("almox", "REGIONAL", ["solicitacoes.ver", "expedicao.separar", "estoque.ver", "estoque.movimentar"], { regional });
  await usuario("expedicao", "REGIONAL", ["expedicao.enviar"], { regional });
  await usuario("dev", "GLOBAL", ["*"], {});

  await lancarEntrada(u.dev, { baseId: almox, document: "NF", reason: null, itens: [{ produtoId: produto, quantity: 50 }] });
});

// O ciclo de 3 meses (S1) barraria o segundo pedido da mesma base: cada teste começa sem ciclo.
beforeEach(async () => {
  await db.cicloBase.deleteMany({ where: { base: { code: { startsWith: tag } } } });
});

afterAll(async () => {
  delete process.env.FEISHU_BOT_APP_ID;
  delete process.env.FEISHU_BOT_APP_SECRET;
  delete process.env.FEISHU_STAFF_CHAT_ID;
  const ids = Object.values(u).map((x) => x.id);
  await db.feishuOutbox.deleteMany({ where: { createdAt: { gte: started } } });
  // Avisos dos pedidos de teste também chegam a usuários de verdade do banco (ex.: um admin global).
  const solicitacoes = await db.solicitacao.findMany({ where: { baseId: base }, select: { id: true } });
  await db.notification.deleteMany({ where: { refType: "solicitacao", refId: { in: solicitacoes.map((x) => x.id) } } });
  await db.solicitacao.deleteMany({ where: { baseId: base } });
  await db.stockMovement.deleteMany({ where: { baseId: almox } });
  await db.stockReservation.deleteMany({ where: { baseId: almox } });
  await db.stockBalance.deleteMany({ where: { baseId: almox } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: t } } });
  await db.produto.deleteMany({ where: { code: { startsWith: tag } } });
  await db.base.deleteMany({ where: { id: { in: [almox, base] } } });
  await db.regional.deleteMany({ where: { code: { startsWith: tag } } });
  await db.$disconnect();
});

describe("avisos das solicitações", () => {
  let id = "";

  it("nova: só quem aprova aquela base (não o de outra regional, nem o Dev, nem quem pediu)", async () => {
    id = (await criar(u.base, { baseId: base, priority: "URGENTE", peopleCount: 5, notes: null, itens: [{ produtoId: produto, quantity: 5 }] })).id;
    expect(await notifs("gestor")).toEqual([expect.stringMatching(/URGENTE · Nova solicitação SOL-/)]);
    for (const nome of ["gestorfora", "dev", "base", "almox", "expedicao"]) expect(await notifs(nome), nome).toEqual([]);
    const fila = await db.feishuOutbox.findMany({ where: { createdAt: { gte: started }, event: { startsWith: "solicitacao.criada" } } });
    expect(fila.map((f) => [f.channel, f.target])).toEqual([["chat", "oc_geral_teste"]]); // grupo da equipe
    expect(fila[0].refId).toBe(id); // o cartão é da solicitação: as próximas mudanças editam este mesmo cartão
  });

  it("aprovada: a base (quem pediu e o colega) e o almoxarifado", async () => {
    await aprovar(u.dev, /* E30: só Admin/Dev aprovam */ { id, almoxarifadoId: almox, quantidades: {}, note: null });
    expect(await notifs("base")).toEqual([expect.stringMatching(/: Aprovada$/)]);
    expect(await notifs("colega")).toEqual([expect.stringMatching(/: Aprovada$/)]);
    expect(await notifs("almox")).toEqual([expect.stringMatching(/^Nova para separar/)]);
    expect(await notifs("expedicao")).toEqual([]);
  });

  it("separada: a base e a expedição (pelo grupo)", async () => {
    await iniciarSeparacao(u.almox, id);
    await separar(u.almox, { id, quantidades: {} });
    expect(await notifs("expedicao")).toEqual([expect.stringMatching(/^Pronto para envio/)]);
    expect((await notifs("base")).at(-1)).toMatch(/Separada/);
    const fila = await db.feishuOutbox.findFirstOrThrow({ where: { createdAt: { gte: started }, event: { startsWith: "solicitacao.separada.expedicao" } } });
    expect([fila.channel, fila.target]).toEqual(["chat", "oc_geral_teste"]);
  });

  it("S36: na expedição, a mensagem da base vai só para ela, no privado, e a resposta volta para a base", async () => {
    const equipe = async () => (await Promise.all(["gestor", "almox", "dev"].map(notifs))).map((n) => n.length);
    const antes = await equipe();
    await comentar(u.base, id, "Quando sai o caminhão?");
    expect((await notifs("expedicao")).at(-1)).toMatch(/mandou mensagem/);
    expect(await equipe()).toEqual(antes);
    const fila = await db.feishuOutbox.findMany({ where: { createdAt: { gte: started }, event: { startsWith: "solicitacao.comentario" } } });
    expect(fila.map((f) => [f.channel, f.target])).toEqual([["user", `ou_${t}expedicao`]]);
    expect(JSON.stringify(fila[0].payload)).toContain(`/solicitacoes/${id}#mensagens`);
    await comentar(u.expedicao, id, "Hoje às 18h.");
    expect((await notifs("base")).at(-1)).toMatch(/Nova mensagem/);
    expect(await equipe()).toEqual(antes);
    // Com o grupo da expedição cadastrado na regional, vai no privado e também nele.
    const desde = new Date();
    await db.regional.update({ where: { id: regional }, data: { feishuShippingChatId: `oc_${t}exp` } });
    await comentar(u.base, id, "Já saiu?");
    const novas = await db.feishuOutbox.findMany({ where: { createdAt: { gte: desde }, event: "solicitacao.comentario.soExpedicao" } });
    expect(novas.map((f) => `${f.channel}:${f.target}`).sort()).toEqual([`chat:oc_${t}exp`, `user:ou_${t}expedicao`]);
    expect(await equipe()).toEqual(antes);
    // Só o grupo já basta para não voltar para a equipe.
    await db.user.update({ where: { id: u.expedicao.id }, data: { feishuOpenId: null } });
    await comentar(u.base, id, "E agora?");
    expect(await equipe()).toEqual(antes);
    await db.regional.update({ where: { id: regional }, data: { feishuShippingChatId: null } });
    await db.feishuOutbox.deleteMany({ where: { createdAt: { gte: started }, event: { startsWith: "solicitacao.comentario" } } });
  });

  it("sem grupo nem ninguém da expedição com Feishu: comentário da base vai para o suporte (no privado), quem aprova e o almoxarifado", async () => {
    await db.user.update({ where: { id: u.expedicao.id }, data: { feishuOpenId: null } });
    const antes = (await notifs("gestor")).length;
    await comentar(u.base, id, "Pode mandar hoje?");
    expect((await notifs("gestor")).length).toBe(antes + 1);
    expect((await notifs("almox")).at(-1)).toMatch(/mandou mensagem/);
    // O Dev fica fora dos outros avisos, mas recebe as mensagens: no sino e no privado do Feishu.
    expect((await notifs("dev")).at(-1)).toMatch(/mandou mensagem/);
    const doDev = await db.feishuOutbox.findMany({ where: { createdAt: { gte: started }, event: "solicitacao.comentario.suporte", target: `ou_${t}dev` } });
    expect(doDev.map((x) => x.channel)).toEqual(["user"]);
    // Neste teste só há o grupo geral: aprovação, separação e expedição caem no mesmo grupo e recebem um cartão só.
    expect(await db.feishuOutbox.count({ where: { createdAt: { gte: started }, event: { startsWith: "solicitacao.comentario" }, channel: "chat" } })).toBe(1);
  });

  it("resposta da equipe vai para a base, não volta para o suporte", async () => {
    const antes = (await notifs("gestor")).length;
    await comentar(u.dev, id, "Sai amanhã.");
    expect((await notifs("base")).at(-1)).toMatch(/Nova mensagem/);
    expect((await notifs("gestor")).length).toBe(antes);
  });

  it("a página da notificação aponta para a solicitação", async () => {
    const n = await db.notification.findFirstOrThrow({ where: { userId: u.gestor.id } });
    expect(n.link).toBe(`/solicitacoes/${id}`);
  });
});
