/**
 * Integração do fluxo completo contra um PostgreSQL real (npm run test:integration):
 * base pede → gestor aprova (reserva) → almoxarifado separa (parcial) → expedição envia (baixa) → base recebe.
 * Também confere a divisão de acesso da E9 (cada perfil só faz a sua parte).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { lancarEntrada } from "@/modules/estoque/service";
import { getPedidoSettings, savePedidoSettings } from "@/lib/settings";
import { adicionarItem, aprovar, cancelar, cancelarItem, criar, editarQuantidade, excluirItem, enviarLote, iniciarSeparacao, lookupParaEnvio, receber, recusar, separar } from "./service";

const tag = `S${Date.now().toString(36).toUpperCase()}`;
let regionalId: string;
let outraRegionalId: string;
let almox: string;
let base: string;
let outraBase: string;
let p1: string;
let p2: string;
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
// Perfis padrão (default-profiles.ts), com alcance da regional/base de teste.
const basePerfil = () => actor({ scope: "BASE", baseIds: [base], permissions: ["produtos.ver", "solicitacoes.criar", "solicitacoes.ver"] });
// E30: só alcance GLOBAL (Admin) aprova.
const gestor = () => actor({ scope: "GLOBAL", regionalIds: [regionalId], permissions: ["solicitacoes.ver", "solicitacoes.aprovar"] });
const almoxPerfil = () =>
  actor({ scope: "REGIONAL", regionalIds: [regionalId], permissions: ["solicitacoes.ver", "expedicao.separar", "expedicao.enviar", "estoque.ver", "estoque.movimentar"] });
const expedicao = () => actor({ scope: "REGIONAL", regionalIds: [regionalId], permissions: ["expedicao.enviar"] });
const expedicaoOutra = () => actor({ scope: "REGIONAL", regionalIds: [outraRegionalId], permissions: ["expedicao.enviar"] });

const bal = async (produtoId: string) =>
  (await db.stockBalance.findUnique({ where: { baseId_produtoId: { baseId: almox, produtoId } } })) ?? { quantity: 0, reserved: 0 };
const status = async (id: string) => (await db.solicitacao.findUniqueOrThrow({ where: { id } })).status;
const json = (o: unknown) => o as Record<string, number>;

beforeAll(async () => {
  regionalId = (await db.regional.create({ data: { code: `${tag}R1`, name: "Regional teste" } })).id;
  outraRegionalId = (await db.regional.create({ data: { code: `${tag}R2`, name: "Outra regional" } })).id;
  almox = (await db.base.create({ data: { code: `${tag}-ALM`, name: "Almox", type: "ALMOXARIFADO", regionalId } })).id;
  base = (await db.base.create({ data: { code: `${tag}-B1`, name: "Base 1", regionalId } })).id;
  outraBase = (await db.base.create({ data: { code: `${tag}-B2`, name: "Base 2", regionalId: outraRegionalId } })).id;
  p1 = (await db.produto.create({ data: { code: `${tag}-P1`, name: "Produto 1" } })).id;
  p2 = (await db.produto.create({ data: { code: `${tag}-P2`, name: "Produto 2" } })).id;
  const profile = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "Teste", scope: "GLOBAL", permissions: ["*"] } });
  userId = (await db.user.create({ data: { name: "Teste", login: tag.toLowerCase(), profileId: profile.id } })).id;
  await lancarEntrada(actor({}), { baseId: almox, document: "NF", reason: null, itens: [{ produtoId: p1, quantity: 100 }, { produtoId: p2, quantity: 10 }] });
});

// O ciclo de 3 meses (S1) barraria o segundo pedido da mesma base: cada teste começa sem ciclo.
beforeEach(async () => {
  await db.cicloBase.deleteMany({ where: { base: { code: { startsWith: tag } } } });
});

afterAll(async () => {
  const baseIds = [almox, base, outraBase];
  // Avisos dos pedidos de teste também chegam a usuários de verdade do banco (ex.: um admin global).
  const solicitacoes = await db.solicitacao.findMany({ where: { baseId: { in: baseIds } }, select: { id: true } });
  await db.notification.deleteMany({ where: { refType: "solicitacao", refId: { in: solicitacoes.map((x) => x.id) } } });
  await db.solicitacao.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.shipmentPhoto.deleteMany({ where: { solicitacoes: { none: {} } } });
  await db.stockMovement.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.stockReservation.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.stockBalance.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.auditLog.deleteMany({ where: { actorId: userId } });
  await db.auditLog.deleteMany({ where: { actor: { login: { startsWith: tag.toLowerCase() } } } });
  await db.user.deleteMany({ where: { login: { startsWith: tag.toLowerCase() } } });
  await db.accessProfile.deleteMany({ where: { key: tag.toLowerCase() } });
  await db.produto.deleteMany({ where: { code: { startsWith: tag } } });
  await db.base.deleteMany({ where: { id: { in: baseIds } } });
  await db.regional.deleteMany({ where: { code: { startsWith: tag } } });
  await db.$disconnect();
});

describe("itens fora do cadastro", () => {
  it("pedido só com texto livre é criado, não mexe em estoque e pode ser aprovado", async () => {
    const antes = await bal(p1);
    const s = await criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [], outros: [{ nome: "Lacre azul 30cm", quantity: 40 }] });
    const salvo = await db.solicitacao.findUniqueOrThrow({ where: { id: s.id }, include: { itens: true } });
    expect(salvo.itens).toHaveLength(0);
    expect(salvo.outrosItens).toEqual([{ nome: "Lacre azul 30cm", quantity: 40 }]);
    expect(await bal(p1)).toMatchObject({ quantity: antes?.quantity, reserved: antes?.reserved });
    await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
    expect((await db.solicitacao.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("APROVADA");
    expect(await bal(p1)).toMatchObject({ quantity: antes?.quantity, reserved: antes?.reserved });
    // O resto do fluxo também anda sem item de estoque.
    await iniciarSeparacao(almoxPerfil(), s.id);
    await separar(almoxPerfil(), { id: s.id, quantidades: {} });
    const r = await enviarLote(expedicao(), { ids: [s.id], tripId: "VIAGEM-LIVRE", volumes: 1, shippingNotes: null }, photo);
    expect(r.failed).toHaveLength(0);
    await receber(basePerfil(), s.id, null);
    expect(await status(s.id)).toBe("RECEBIDA");
    expect(await bal(p1)).toMatchObject({ quantity: antes?.quantity, reserved: antes?.reserved });
  });

  it("exige ao menos um item, do cadastro ou digitado", async () => {
    const { criarSchema } = await import("./schemas");
    expect(criarSchema.safeParse({ baseId: base, itens: "[]", outros: "[]" }).success).toBe(false);
    expect(criarSchema.safeParse({ baseId: base, itens: "[]", outros: JSON.stringify([{ nome: "Fita", quantity: 2 }]) }).success).toBe(true);
  });
});

describe("fluxo completo", () => {
  it("pede → aprova → separa parcial → envia → recebe, com o estoque certo em cada etapa", async () => {
    const s = await criar(basePerfil(), { baseId: base, priority: "URGENTE", peopleCount: 5, notes: null, itens: [{ produtoId: p1, quantity: 30 }, { produtoId: p2, quantity: 5 }] });
    expect(s.status).toBe("PENDENTE");

    // Base e expedição não aprovam.
    await expect(aprovar(basePerfil(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null })).rejects.toThrow(/permissão/);
    await expect(aprovar(expedicao(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null })).rejects.toThrow(/não encontrada/);

    await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: json({ [p1]: 20 }), note: null });
    expect(await bal(p1)).toMatchObject({ quantity: 100, reserved: 20 });
    expect(await bal(p2)).toMatchObject({ quantity: 10, reserved: 5 });

    // Expedição só envia o que já foi separado.
    await expect(lookupParaEnvio(expedicao(), { id: s.id })).rejects.toThrow(/não terminou de separar/);
    await expect(separar(expedicao(), { id: s.id, quantidades: {} })).rejects.toThrow(/permissão/);

    await iniciarSeparacao(almoxPerfil(), s.id);
    await expect(cancelar(basePerfil(), s.id, "desisti")).rejects.toThrow(/Em separação/);
    await separar(almoxPerfil(), { id: s.id, quantidades: json({ [p1]: 18 }) });
    const separada = await db.solicitacao.findUniqueOrThrow({ where: { id: s.id } });
    expect(separada).toMatchObject({ status: "SEPARADA", partial: true });

    // Expedição de outra regional não vê; a da regional bipa pelo número.
    await expect(lookupParaEnvio(expedicaoOutra(), { number: separada.number })).rejects.toThrow(/não encontrado/);
    expect(await lookupParaEnvio(expedicao(), { number: separada.number })).toBe(s.id);

    const r = await enviarLote(expedicao(), { ids: [s.id], tripId: "VIAGEM-1", volumes: 2, shippingNotes: null }, photo);
    expect(r.shipped).toHaveLength(1);
    expect(r.failed).toHaveLength(0);
    // Baixou o separado (18 e 5) e liberou o resto da reserva.
    expect(await bal(p1)).toMatchObject({ quantity: 82, reserved: 0 });
    expect(await bal(p2)).toMatchObject({ quantity: 5, reserved: 0 });

    // Enviar de novo falha sem travar; base confirma o recebimento.
    const de_novo = await enviarLote(expedicao(), { ids: [s.id], tripId: "VIAGEM-1", shippingNotes: null }, photo);
    expect(de_novo.failed[0].error).toMatch(/já foi enviada/);
    await receber(basePerfil(), s.id, null);
    expect(await status(s.id)).toBe("RECEBIDA");
    const eventos = await db.solicitacaoEvento.count({ where: { solicitacaoId: s.id } });
    expect(eventos).toBe(6); // criada, aprovada, em separação, separada, enviada, recebida
  });

  it("aprovação sem estoque falha inteira e o pedido continua pendente", async () => {
    // S11: a base só pede o que tem (50 > 5 é recusado já ao pedir).
    await expect(criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p2, quantity: 50 }] })).rejects.toThrow(/quantidade acima do disponível/);
    const s = await criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p2, quantity: 5 }] });
    // O saldo acabou entre o pedido e a aprovação: a aprovação falha inteira.
    await db.stockBalance.update({ where: { baseId_produtoId: { baseId: almox, produtoId: p2 } }, data: { quantity: 1 } });
    await expect(aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null })).rejects.toThrow(/insuficiente|disponível/);
    expect(await status(s.id)).toBe("PENDENTE");
    await recusar(gestor(), s.id, "sem estoque");
    expect(await status(s.id)).toBe("RECUSADA");
  });

  it("trava de estoque desligada na regional: pede e aprova acima do saldo; o envio só passa com o estoque lançado; a outra regional continua travada", async () => {
    const antes = await getPedidoSettings();
    const p5 = (await db.produto.create({ data: { code: `${tag}-P5`, name: "Produto 5" } })).id;
    await lancarEntrada(actor({}), { baseId: almox, document: "NF5", reason: null, itens: [{ produtoId: p5, quantity: 3 }] });
    try {
      await savePedidoSettings(actor({ id: userId }), { ...antes, semTrava: [outraRegionalId] });
      // Só a outra regional sem trava: esta continua recusando.
      await expect(criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p5, quantity: 20 }] })).rejects.toThrow(/quantidade acima do disponível/);
      await savePedidoSettings(actor({ id: userId }), { ...antes, semTrava: [regionalId] });
      const s = await criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p5, quantity: 20 }] });
      await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
      expect(await bal(p5)).toMatchObject({ quantity: 3, reserved: 20 }); // disponível negativo: aparece em "insumos em falta"
      await iniciarSeparacao(almoxPerfil(), s.id);
      await separar(almoxPerfil(), { id: s.id, quantidades: {} });
      // Estoque ainda não lançado: o envio é recusado (o saldo nunca fica negativo).
      const falhou = await enviarLote(expedicao(), { ids: [s.id], tripId: "VIAGEM-TRAVA", volumes: 1, shippingNotes: null }, photo);
      expect(falhou.failed).toHaveLength(1);
      expect(await status(s.id)).toBe("SEPARADA");
      // Conferiu e lançou: agora vai.
      await lancarEntrada(actor({}), { baseId: almox, document: "NF5b", reason: null, itens: [{ produtoId: p5, quantity: 17 }] });
      const r = await enviarLote(expedicao(), { ids: [s.id], tripId: "VIAGEM-TRAVA", volumes: 1, shippingNotes: null }, photo);
      expect(r.failed).toHaveLength(0);
      expect(await bal(p5)).toMatchObject({ quantity: 0, reserved: 0 });
      await receber(basePerfil(), s.id, null); // a base só tem um pedido aberto por vez (S16)
      // Ligada de novo: volta a recusar acima do saldo.
      await savePedidoSettings(actor({ id: userId }), { ...antes, semTrava: [] });
      await expect(criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p5, quantity: 1 }] })).rejects.toThrow(/sem estoque/);
    } finally {
      await savePedidoSettings(actor({ id: userId }), antes);
    }
  });

  it("cancelar aprovada devolve a reserva; base não pede para base de fora", async () => {
    const s = await criar(basePerfil(), { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p1, quantity: 10 }] });
    await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
    expect((await bal(p1)).reserved).toBe(10);
    await cancelar(basePerfil(), s.id, "pedido errado");
    expect((await bal(p1)).reserved).toBe(0);
    await expect(
      criar(basePerfil(), { baseId: outraBase, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p1, quantity: 1 }] }),
    ).rejects.toThrow(/não encontrada/);
  });
});

describe("S17: cancelar item do pedido", () => {
  it("quem aprova tira um item (do cadastro ou digitado) com motivo; quem pediu é avisado; o último não sai; depois de aprovado não", async () => {
    // Quem pediu é outra pessoa (o aviso não vai para quem fez a ação).
    const perfil = await db.accessProfile.findUniqueOrThrow({ where: { key: tag.toLowerCase() } });
    const req = await db.user.create({ data: { name: "Quem pediu", login: `${tag.toLowerCase()}req`, profileId: perfil.id } });
    const pediu = actor({ id: req.id, scope: "BASE", baseIds: [base], permissions: ["produtos.ver", "solicitacoes.criar", "solicitacoes.ver"] });
    await db.solicitacao.updateMany({ where: { baseId: base, status: { in: ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"] } }, data: { status: "RECEBIDA" } });
    // Produto próprio e com saldo: os outros testes já gastaram o estoque do p2.
    const p3 = (await db.produto.create({ data: { code: `${tag}-P3`, name: "Produto 3" } })).id;
    await lancarEntrada(actor({}), { baseId: almox, document: "NF3", reason: null, itens: [{ produtoId: p3, quantity: 50 }] });

    const s = await criar(pediu, { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p1, quantity: 10 }, { produtoId: p3, quantity: 2 }], outros: [{ nome: "caneta preta", quantity: 3 }] });

    // Item do cadastro.
    await cancelarItem(gestor(), { id: s.id, produtoId: p3, reason: "sem estoque" });
    const item = await db.solicitacaoItem.findFirstOrThrow({ where: { solicitacaoId: s.id, produtoId: p3 } });
    expect(item).toMatchObject({ cancelNote: "sem estoque", approved: 0 });
    expect(item.cancelledAt).not.toBeNull();
    // Item digitado.
    await cancelarItem(gestor(), { id: s.id, outro: 0, reason: "não compramos" });
    const outros = (await db.solicitacao.findUniqueOrThrow({ where: { id: s.id } })).outrosItens as { nome: string; cancelado?: { motivo: string } }[];
    expect(outros[0].cancelado?.motivo).toBe("não compramos");

    // Linha do tempo e aviso para quem pediu (e só para quem pediu, não para quem cancelou).
    const eventos = await db.solicitacaoEvento.findMany({ where: { solicitacaoId: s.id, type: "ITEM_CANCELADO" } });
    expect(eventos).toHaveLength(2);
    expect(eventos.map((e) => e.note).join("|")).toContain("sem estoque");
    const avisos = await db.notification.findMany({ where: { refType: "solicitacao", refId: s.id, title: { contains: "item cancelado" } } });
    expect(avisos.map((a) => a.userId)).toEqual([req.id, req.id]);
    expect(avisos.map((a) => a.body).join("|")).toContain("Motivo: sem estoque");

    // Repetir, tirar o único que sobrou, e quem não aprova.
    await expect(cancelarItem(gestor(), { id: s.id, produtoId: p3, reason: "de novo" })).rejects.toThrow(/já foi cancelado/);
    await expect(cancelarItem(gestor(), { id: s.id, produtoId: p1, reason: "último" })).rejects.toThrow(/único item/);
    await expect(cancelarItem(pediu, { id: s.id, produtoId: p1, reason: "eu mesmo" })).rejects.toThrow(/permissão/);

    // Aprovar: só o item que sobrou é aprovado e reservado; o cancelado fica com 0.
    const antes = await bal(p3);
    await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
    const itens = await db.solicitacaoItem.findMany({ where: { solicitacaoId: s.id } });
    expect(Object.fromEntries(itens.map((i) => [i.produtoId, i.approved]))).toEqual({ [p1]: 10, [p3]: 0 });
    expect((await bal(p3)).reserved).toBe(antes.reserved);
    // Depois de aprovado não dá mais para tirar item.
    await expect(cancelarItem(gestor(), { id: s.id, produtoId: p1, reason: "tarde" })).rejects.toThrow(/aguarda aprovação/);
  });
});

describe("S21: editar quantidade pedida", () => {
  it("quem aprova muda a quantidade (para mais ou menos) sem justificativa; fica no histórico; só pendente; aprovação parte da nova", async () => {
    const perfil = await db.accessProfile.findUniqueOrThrow({ where: { key: tag.toLowerCase() } });
    const req = await db.user.create({ data: { name: "Quem pediu 2", login: `${tag.toLowerCase()}req2`, profileId: perfil.id } });
    const pediu = actor({ id: req.id, scope: "BASE", baseIds: [base], permissions: ["produtos.ver", "solicitacoes.criar", "solicitacoes.ver"] });
    await db.solicitacao.updateMany({ where: { baseId: base, status: { in: ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"] } }, data: { status: "RECEBIDA" } });
    await db.cicloBase.deleteMany({ where: { baseId: base } });
    const p4 = (await db.produto.create({ data: { code: `${tag}-P4`, name: "Produto 4" } })).id;
    await lancarEntrada(actor({}), { baseId: almox, document: "NF4", reason: null, itens: [{ produtoId: p4, quantity: 50 }] });
    const s = await criar(pediu, { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p4, quantity: 4 }], outros: [{ nome: "grampeador", quantity: 2 }] });

    // Para mais, para menos e item digitado, sem motivo.
    await editarQuantidade(gestor(), { id: s.id, produtoId: p4, quantity: 7 });
    expect((await db.solicitacaoItem.findFirstOrThrow({ where: { solicitacaoId: s.id } })).requested).toBe(7);
    await editarQuantidade(gestor(), { id: s.id, outro: 0, quantity: 5 });
    expect(((await db.solicitacao.findUniqueOrThrow({ where: { id: s.id } })).outrosItens as { quantity: number }[])[0].quantity).toBe(5);

    // Fica no histórico (quem e de → para) e na auditoria.
    const eventos = await db.solicitacaoEvento.findMany({ where: { solicitacaoId: s.id, type: "QUANTIDADE_ALTERADA" }, orderBy: { createdAt: "asc" } });
    expect(eventos.map((e) => e.note)).toEqual([expect.stringContaining("4 → 7"), expect.stringContaining("grampeador: 2 → 5")]);
    expect(eventos.every((e) => e.actorId === gestor().id)).toBe(true);
    expect(await db.auditLog.count({ where: { entityId: s.id, action: "solicitacao.editarQuantidade" } })).toBe(2);

    // Mesma quantidade, zero, item inexistente, quem não aprova.
    await expect(editarQuantidade(gestor(), { id: s.id, produtoId: p4, quantity: 7 })).rejects.toThrow(/mesma/);
    await expect(editarQuantidade(gestor(), { id: s.id, produtoId: p4, quantity: 0 })).rejects.toThrow(/maior que zero/);
    await expect(editarQuantidade(pediu, { id: s.id, produtoId: p4, quantity: 3 })).rejects.toThrow(/permissão/);

    // A aprovação já parte da quantidade nova (máximo = 7) e reserva o estoque dela.
    await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
    expect((await db.solicitacaoItem.findFirstOrThrow({ where: { solicitacaoId: s.id } })).approved).toBe(7);
    await expect(editarQuantidade(gestor(), { id: s.id, produtoId: p4, quantity: 9 })).rejects.toThrow(/aguarda aprovação/);
  });
});

describe("S33: quem pediu adiciona e exclui itens enquanto aguarda aprovação", () => {
  it("adiciona (do cadastro e digitado) e exclui sem motivo; mesmas regras do pedido novo; depois de aprovado, trava", async () => {
    const perfil = await db.accessProfile.findUniqueOrThrow({ where: { key: tag.toLowerCase() } });
    const req = await db.user.create({ data: { name: "Quem pediu S33", login: `${tag.toLowerCase()}s33`, profileId: perfil.id } });
    const colega = await db.user.create({ data: { name: "Colega S33", login: `${tag.toLowerCase()}s33b`, profileId: perfil.id } });
    const naBase = (id: string) => actor({ id, scope: "BASE", baseIds: [base], permissions: ["produtos.ver", "solicitacoes.criar", "solicitacoes.ver"] });
    const pediu = naBase(req.id);
    await db.solicitacao.updateMany({ where: { baseId: base, status: { in: ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA", "ENVIADA"] } }, data: { status: "RECEBIDA" } });
    const p6 = (await db.produto.create({ data: { code: `${tag}-P6`, name: "Produto 6" } })).id;
    const p7 = (await db.produto.create({ data: { code: `${tag}-P7`, name: "Produto 7 sem estoque" } })).id;
    const p8 = (await db.produto.create({ data: { code: `${tag}-P8`, name: "Produto 8 com limite", limitBase: 5 } })).id;
    await lancarEntrada(actor({}), { baseId: almox, document: "NF6", reason: null, itens: [{ produtoId: p6, quantity: 30 }, { produtoId: p8, quantity: 30 }] });

    const s = await criar(pediu, { baseId: base, priority: "NORMAL", peopleCount: 5, notes: null, itens: [{ produtoId: p1, quantity: 2 }] });

    // Adicionar do cadastro e digitado.
    await adicionarItem(pediu, { id: s.id, produtoId: p6, quantity: 3 });
    expect(await db.solicitacaoItem.findFirstOrThrow({ where: { solicitacaoId: s.id, produtoId: p6 } })).toMatchObject({ requested: 3, cancelledAt: null });
    await adicionarItem(pediu, { id: s.id, outro: "Fita crepe", quantity: 2 });
    expect((await db.solicitacao.findUniqueOrThrow({ where: { id: s.id } })).outrosItens).toEqual([{ nome: "Fita crepe", quantity: 2 }]);
    const adicionados = await db.solicitacaoEvento.findMany({ where: { solicitacaoId: s.id, type: "ITEM_ADICIONADO" }, orderBy: { createdAt: "asc" } });
    expect(adicionados.map((e) => e.note)).toEqual([`${tag}-P6 Produto 6 (3 un)`, "Fita crepe (2, fora do cadastro)"]);

    // Mesmas regras do pedido novo.
    await expect(adicionarItem(pediu, { id: s.id, produtoId: p6, quantity: 1 })).rejects.toThrow(/já está no pedido/);
    await expect(adicionarItem(pediu, { id: s.id, outro: "fita CREPE", quantity: 1 })).rejects.toThrow(/já está no pedido/);
    await expect(adicionarItem(pediu, { id: s.id, produtoId: p7, quantity: 1 })).rejects.toThrow(/sem estoque/);
    const cfg = await getPedidoSettings();
    try {
      await savePedidoSettings(actor({ id: userId }), { ...cfg, limitesAtivos: true });
      await expect(adicionarItem(pediu, { id: s.id, produtoId: p8, quantity: 6 })).rejects.toThrow(/Limite de insumos excedido/);
      // Atingiu o limite com o item adicionado: o produto fica bloqueado, como no pedido novo.
      await adicionarItem(pediu, { id: s.id, produtoId: p8, quantity: 5 });
      expect(await db.bloqueioProduto.findUnique({ where: { baseId_produtoId: { baseId: base, produtoId: p8 } } })).toMatchObject({ sourceSolicitacaoId: s.id, revokedAt: null });
    } finally {
      await savePedidoSettings(actor({ id: userId }), cfg);
    }

    // Só quem fez o pedido: nem o colega da base, nem quem aprova.
    await expect(adicionarItem(naBase(colega.id), { id: s.id, produtoId: p6, quantity: 1 })).rejects.toThrow(/permissão/);
    await expect(excluirItem(naBase(colega.id), { id: s.id, produtoId: p6 })).rejects.toThrow(/permissão/);
    await expect(adicionarItem(gestor(), { id: s.id, outro: "Grampo", quantity: 1 })).rejects.toThrow(/permissão/);

    // Excluir: sem motivo, fica riscado; ninguém é avisado; volta se for adicionado de novo.
    await excluirItem(pediu, { id: s.id, produtoId: p6 });
    expect(await db.solicitacaoItem.findFirstOrThrow({ where: { solicitacaoId: s.id, produtoId: p6 } })).toMatchObject({ cancelNote: "Excluído pelo solicitante", approved: 0 });
    expect(await db.notification.count({ where: { refType: "solicitacao", refId: s.id, title: { contains: "item cancelado" } } })).toBe(0);
    await adicionarItem(pediu, { id: s.id, produtoId: p6, quantity: 4 });
    expect(await db.solicitacaoItem.findFirstOrThrow({ where: { solicitacaoId: s.id, produtoId: p6 } })).toMatchObject({ requested: 4, cancelledAt: null, cancelNote: null, approved: null });
    await excluirItem(pediu, { id: s.id, outro: 0 });
    await excluirItem(pediu, { id: s.id, produtoId: p8 });
    // Excluir o p8 tira o bloqueio automático que ele tinha causado.
    expect((await db.bloqueioProduto.findUniqueOrThrow({ where: { baseId_produtoId: { baseId: base, produtoId: p8 } } })).revokedAt).not.toBeNull();
    await excluirItem(pediu, { id: s.id, produtoId: p6 });
    await expect(excluirItem(pediu, { id: s.id, produtoId: p1 })).rejects.toThrow(/único item/);

    // Depois da aprovação, não dá mais.
    await adicionarItem(pediu, { id: s.id, produtoId: p6, quantity: 1 });
    await aprovar(gestor(), { id: s.id, almoxarifadoId: almox, quantidades: {}, note: null });
    await expect(adicionarItem(pediu, { id: s.id, produtoId: p2, quantity: 1 })).rejects.toThrow("aguarda aprovação");
    await expect(excluirItem(pediu, { id: s.id, produtoId: p6 })).rejects.toThrow("aguarda aprovação");
    await expect(excluirItem(pediu, { id: s.id, produtoId: p1 })).rejects.toThrow("aguarda aprovação");

    await cancelar(gestor(), s.id, "fim do teste");
    await db.bloqueioProduto.deleteMany({ where: { produtoId: { in: [p6, p7, p8] } } });
    await db.notification.deleteMany({ where: { userId: { in: [req.id, colega.id] } } });
  });
});
