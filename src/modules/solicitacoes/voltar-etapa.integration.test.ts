/**
 * S25 (voltar etapa) contra um PostgreSQL real: Admin/Dev volta o pedido para uma etapa anterior e o que as etapas
 * seguintes deixaram (estoque, quantidades, viagem, recebimento) é desfeito. Rode com npm run test:integration.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { lancarEntrada } from "@/modules/estoque/service";
import { aprovar, criar, enviarLote, iniciarSeparacao, receber, separar, voltarEtapa } from "./service";

const tag = `V${Date.now().toString(36).toUpperCase()}`;
let regionalId: string;
let almox: string;
let base: string;
let franquia: string;
let p1: string;
let userId: string;
const photo = { mime: "image/jpeg", data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) };

const actor = (over: Partial<CurrentUser>): CurrentUser => ({
  id: userId,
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
  ...over,
});
const basePerfil = () => actor({ scope: "BASE", baseIds: [base], permissions: ["produtos.ver", "solicitacoes.criar", "solicitacoes.ver"] });
// E30: só alcance GLOBAL (Admin) aprova.
const gestor = () => actor({ scope: "GLOBAL", regionalIds: [regionalId], permissions: ["solicitacoes.ver", "solicitacoes.aprovar"] });
const almoxPerfil = () => actor({ scope: "REGIONAL", regionalIds: [regionalId], permissions: ["solicitacoes.ver", "expedicao.separar", "expedicao.enviar", "estoque.ver", "estoque.movimentar"] });
const admin = () => actor({ scope: "GLOBAL", permissions: ["solicitacoes.ver", "solicitacoes.liberar"] });

const bal = async (baseId: string) => (await db.stockBalance.findUnique({ where: { baseId_produtoId: { baseId, produtoId: p1 } } })) ?? { quantity: 0, reserved: 0 };
const sol = (id: string) => db.solicitacao.findUniqueOrThrow({ where: { id }, include: { itens: true } });
const reserva = (id: string) => db.stockReservation.findFirstOrThrow({ where: { refType: "solicitacao", refId: id } });

let n = 0;
beforeAll(async () => {
  regionalId = (await db.regional.create({ data: { code: `${tag}R`, name: "Regional teste" } })).id;
  p1 = (await db.produto.create({ data: { code: `${tag}-P1`, name: "Produto 1" } })).id;
  const profile = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "Teste", scope: "GLOBAL", permissions: ["*"] } });
  userId = (await db.user.create({ data: { name: "Teste", login: tag.toLowerCase(), profileId: profile.id } })).id;
});

// Cada teste tem almoxarifado, base e franquia novos (S16 só deixa um pedido aberto por base) e 100 unidades a R$ 4.
beforeEach(async () => {
  n += 1;
  almox = (await db.base.create({ data: { code: `${tag}-ALM${n}`, name: "Almox", type: "ALMOXARIFADO", regionalId } })).id;
  base = (await db.base.create({ data: { code: `${tag}-B${n}`, name: "Base", regionalId } })).id;
  franquia = (await db.base.create({ data: { code: `${tag}-F${n}`, name: "Franquia", type: "FRANQUIA", regionalId } })).id;
  await lancarEntrada(actor({}), { baseId: almox, document: "NF", reason: null, itens: [{ produtoId: p1, quantity: 100, unitCost: 4 }] });
});

afterAll(async () => {
  const baseIds = (await db.base.findMany({ where: { code: { startsWith: tag } }, select: { id: true } })).map((b) => b.id);
  const solicitacoes = await db.solicitacao.findMany({ where: { baseId: { in: baseIds } }, select: { id: true } });
  await db.notification.deleteMany({ where: { refType: "solicitacao", refId: { in: solicitacoes.map((x) => x.id) } } });
  await db.solicitacao.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.shipmentPhoto.deleteMany({ where: { solicitacoes: { none: {} } } });
  await db.stockMovement.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.stockReservation.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.stockBalance.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.auditLog.deleteMany({ where: { actorId: userId } });
  await db.user.deleteMany({ where: { login: { startsWith: tag.toLowerCase() } } });
  await db.accessProfile.deleteMany({ where: { key: tag.toLowerCase() } });
  await db.produto.deleteMany({ where: { code: { startsWith: tag } } });
  await db.base.deleteMany({ where: { id: { in: baseIds } } });
  await db.regional.deleteMany({ where: { code: { startsWith: tag } } });
  await db.$disconnect();
});

/** Pedido da base até SEPARADA (aprovado 20, separado 18). */
async function ateSeparada() {
  const s = await criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p1, quantity: 20 }] });
  await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
  await iniciarSeparacao(almoxPerfil(), s.id);
  await separar(almoxPerfil(), { id: s.id, quantidades: { [p1]: 18 } });
  return s.id;
}
const enviar = (id: string) => enviarLote(almoxPerfil(), { ids: [id], tripId: "VIAGEM-V", volumes: 1, shippingNotes: null }, photo);

describe("voltar etapa (S25)", () => {
  it("só quem tem solicitacoes.liberar volta, e só para uma etapa anterior", async () => {
    const id = await ateSeparada();
    await expect(voltarEtapa(gestor(), { id, para: "EM_SEPARACAO", note: null })).rejects.toThrow(/permissão/);
    await expect(voltarEtapa(admin(), { id, para: "ENVIADA", note: null })).rejects.toThrow(/etapa anterior/);
    await expect(voltarEtapa(admin(), { id, para: "SEPARADA", note: null })).rejects.toThrow(/etapa anterior/);
    // Admin com alcance só de outra base não enxerga o pedido.
    await expect(voltarEtapa(actor({ scope: "BASE", baseIds: [franquia], permissions: ["solicitacoes.liberar"] }), { id, para: "APROVADA", note: null })).rejects.toThrow(/não encontrada/);
    expect((await sol(id)).status).toBe("SEPARADA");
  });

  it("separada → em separação: apaga o separado e a pessoa separa de novo", async () => {
    const id = await ateSeparada();
    await voltarEtapa(admin(), { id, para: "EM_SEPARACAO", note: "separou o item errado" });
    const s = await sol(id);
    expect(s).toMatchObject({ status: "EM_SEPARACAO", separatedAt: null, partial: false });
    expect(s.separationAt).not.toBeNull();
    expect(s.itens[0].separated).toBeNull();
    expect(await bal(almox)).toMatchObject({ quantity: 100, reserved: 20 }); // a reserva não mudou
    const ev = await db.solicitacaoEvento.findFirstOrThrow({ where: { solicitacaoId: id, toStatus: "EM_SEPARACAO" }, orderBy: { createdAt: "desc" } });
    expect(ev.note).toMatch(/Voltou de "Separada · na expedição" para "Em separação" · separou o item errado/);
    await separar(almoxPerfil(), { id, quantidades: { [p1]: 20 } });
    expect((await sol(id)).status).toBe("SEPARADA");
  });

  it("enviada → separada: estorna a baixa, reserva de novo e dá para enviar outra vez sem baixar em dobro", async () => {
    const id = await ateSeparada();
    await enviar(id);
    expect(await bal(almox)).toMatchObject({ quantity: 82, reserved: 0 });
    expect((await sol(id)).itens[0].unitCost).not.toBeNull();
    // K8: o envio fica no livro-razão como Saída (não mais "Baixa"), tirando do físico e do reservado.
    const envio = await db.stockMovement.findMany({ where: { refType: "solicitacao", refId: id, quantity: { lt: 0 } } });
    expect(envio.map((m) => m.type)).toEqual(["SAIDA"]);
    expect(envio[0].quantity).toBe(-18);
    expect(envio[0].reservedDelta).toBeLessThan(0);

    await voltarEtapa(admin(), { id, para: "SEPARADA", note: null });
    const s = await sol(id);
    expect(s).toMatchObject({ status: "SEPARADA", shippedAt: null, tripId: null, shipmentPhotoId: null, volumes: null });
    expect(s.itens[0]).toMatchObject({ separated: 18, unitCost: null });
    // O que saiu voltou ao físico e a reserva voltou inteira (20): o disponível é o mesmo de antes do envio.
    expect(await bal(almox)).toMatchObject({ quantity: 100, reserved: 20 });
    expect(await reserva(id)).toMatchObject({ status: "ATIVA", shipped: 0, quantity: 20 });
    // O custo médio não mudou com o estorno.
    expect(Number((await db.stockBalance.findUniqueOrThrow({ where: { baseId_produtoId: { baseId: almox, produtoId: p1 } } })).avgCost)).toBe(4);

    const r = await enviar(id);
    expect(r.failed).toHaveLength(0);
    expect(await bal(almox)).toMatchObject({ quantity: 82, reserved: 0 });
    expect(await reserva(id)).toMatchObject({ status: "BAIXADA", shipped: 18 });
  });

  it("enviada → aguardando aprovação: estoque volta inteiro, sem reserva, e dá para aprovar de novo", async () => {
    const id = await ateSeparada();
    await enviar(id);
    await voltarEtapa(admin(), { id, para: "PENDENTE", note: null });
    const s = await sol(id);
    expect(s).toMatchObject({ status: "PENDENTE", almoxarifadoId: null, approvedAt: null, separationAt: null, separatedAt: null, shippedAt: null, partial: false });
    expect(s.itens[0]).toMatchObject({ approved: null, separated: null });
    expect(await bal(almox)).toMatchObject({ quantity: 100, reserved: 0 });
    expect(await reserva(id)).toMatchObject({ status: "LIBERADA", shipped: 0 });
    await aprovar(gestor(), { id, almoxarifadoId: almox, quantidades: {}, note: null });
    expect(await bal(almox)).toMatchObject({ quantity: 100, reserved: 20 });
    expect((await sol(id)).status).toBe("APROVADA");
  });

  it("aprovada/em separação → aguardando aprovação: devolve a reserva", async () => {
    const id = await ateSeparada();
    await voltarEtapa(admin(), { id, para: "PENDENTE", note: null });
    expect(await bal(almox)).toMatchObject({ quantity: 100, reserved: 0 });
    expect((await sol(id)).itens[0]).toMatchObject({ approved: null, separated: null });
  });

  it("não volta pedido recusado nem cancelado", async () => {
    const s = await criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p1, quantity: 5 }] });
    await db.solicitacao.update({ where: { id: s.id }, data: { status: "CANCELADA" } });
    await expect(voltarEtapa(admin(), { id: s.id, para: "PENDENTE", note: null })).rejects.toThrow(/cancelada/);
  });

  it("franquia: recebida → enviada tira o que entrou no estoque dela; se já usou, recusa e nada muda", async () => {
    const s = await db.solicitacao.create({
      data: { baseId: franquia, createdById: userId, status: "PENDENTE", itens: { create: [{ produtoId: p1, requested: 10 }] } },
    });
    const fr = () => actor({ scope: "FRANQUIA", baseIds: [franquia], permissions: ["solicitacoes.criar", "solicitacoes.ver"] });
    await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
    await iniciarSeparacao(almoxPerfil(), s.id);
    await separar(almoxPerfil(), { id: s.id, quantidades: {} });
    await enviar(s.id);
    await receber(fr(), s.id, null);
    expect(await bal(franquia)).toMatchObject({ quantity: 10 });

    // A franquia usou 4 do que recebeu: não dá para desfazer o recebimento.
    await db.stockBalance.update({ where: { baseId_produtoId: { baseId: franquia, produtoId: p1 } }, data: { quantity: 6 } });
    await expect(voltarEtapa(admin(), { id: s.id, para: "ENVIADA", note: null })).rejects.toThrow(/franquia já usou/);
    expect((await sol(s.id)).status).toBe("RECEBIDA");
    expect(await bal(franquia)).toMatchObject({ quantity: 6 });

    // Sem uso, desfaz: sai do estoque da franquia, e receber de novo faz entrar outra vez (uma vez só).
    await db.stockBalance.update({ where: { baseId_produtoId: { baseId: franquia, produtoId: p1 } }, data: { quantity: 10 } });
    await voltarEtapa(admin(), { id: s.id, para: "ENVIADA", note: null });
    expect((await sol(s.id)).status).toBe("ENVIADA");
    expect((await sol(s.id)).receivedAt).toBeNull();
    expect(await bal(franquia)).toMatchObject({ quantity: 0 });
    await receber(fr(), s.id, null);
    expect(await bal(franquia)).toMatchObject({ quantity: 10 });
  });
});
