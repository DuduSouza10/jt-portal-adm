/** Fotos dos envios (S27, X5) contra um PostgreSQL real: quem vê, busca, cartão do Feishu com a foto e limpeza. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/feishu/send", async (orig) => ({ ...(await orig<typeof import("@/lib/feishu/send")>()), uploadImage: upload }));

import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { purgeOldShipmentPhotos } from "./fotos";
import { enviadosParaConfirmar, fotosDosEnvios } from "./queries";
import { enviarLote, loadPhoto, receber } from "./service";

const tag = `FT${Date.now().toString(36).toUpperCase()}`;
const photo = { mime: "image/jpeg", data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) };
let userId = "", almox = "";
const regional: Record<"A" | "B", string> = { A: "", B: "" };
const base: Record<"A" | "B", string> = { A: "", B: "" };
const actor = (over: Partial<CurrentUser> = {}): CurrentUser => ({
  id: userId, name: "Teste", login: "teste", email: null, mustChangePassword: false, profile: { id: "", key: "teste", name: "Teste" },
  permissions: ["*"], scope: "GLOBAL", bases: [], baseIds: [], regionalIds: [], ...over,
});
const separada = async (b: "A" | "B") =>
  (await db.solicitacao.create({ data: { baseId: base[b], almoxarifadoId: almox, createdById: userId, status: "SEPARADA", approvedAt: new Date(), separatedAt: new Date() }, select: { id: true, number: true } }));
const enviar = (ids: string[], tripId: string) => enviarLote(actor(), { ids, tripId, shippingNotes: null, volumes: undefined } as never, photo);

beforeAll(async () => {
  process.env.FEISHU_BOT_APP_ID = "cli_bot_teste";
  process.env.FEISHU_BOT_APP_SECRET = "segredo";
  for (const k of ["A", "B"] as const) {
    regional[k] = (await db.regional.create({ data: { code: `${tag}${k}`, name: k } })).id;
    base[k] = (await db.base.create({ data: { code: `${tag}-B${k}`, name: `Base ${k}`, regionalId: regional[k], feishuChatId: `oc_${tag}${k}` } })).id;
  }
  almox = (await db.base.create({ data: { code: `${tag}-ALM`, name: "Almox", type: "ALMOXARIFADO", regionalId: regional.A } })).id;
  const profile = await db.accessProfile.create({ data: { key: tag.toLowerCase(), name: "Teste", scope: "BASE", permissions: [] } });
  userId = (await db.user.create({ data: { name: "Teste", login: tag.toLowerCase(), profileId: profile.id } })).id;
  const adm = await db.accessProfile.create({ data: { key: `${tag.toLowerCase()}-adm`, name: "Adm", scope: "GLOBAL", permissions: ["duvidas.responder"] } });
  await db.user.create({ data: { name: "Adm", login: `${tag.toLowerCase()}-adm`, profileId: adm.id, feishuOpenId: `ou_${tag}adm` } });
});

afterAll(async () => {
  delete process.env.FEISHU_BOT_APP_ID;
  delete process.env.FEISHU_BOT_APP_SECRET;
  const baseIds = [base.A, base.B, almox];
  const sols = (await db.solicitacao.findMany({ where: { baseId: { in: baseIds } }, select: { id: true, shipmentPhotoId: true } }));
  await db.feishuOutbox.deleteMany({ where: { OR: [{ refId: { in: sols.map((s) => s.id) } }, { target: { in: [`oc_${tag}A`, `oc_${tag}B`] } }] } });
  await db.notification.deleteMany({ where: { refType: "solicitacao", refId: { in: sols.map((s) => s.id) } } });
  await db.cicloBase.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.solicitacao.deleteMany({ where: { baseId: { in: baseIds } } });
  await db.shipmentPhoto.deleteMany({ where: { id: { in: sols.map((s) => s.shipmentPhotoId).filter((x): x is string => !!x) } } });
  await db.auditLog.deleteMany({ where: { actorId: userId } });
  await db.user.deleteMany({ where: { login: { startsWith: tag.toLowerCase() } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag.toLowerCase() } } });
  await db.base.deleteMany({ where: { id: { in: baseIds } } });
  await db.regional.deleteMany({ where: { code: { startsWith: tag } } });
  await db.$disconnect();
});

const cartaoDaBase = async (id: string, b: "A" | "B") =>
  JSON.stringify((await db.feishuOutbox.findFirstOrThrow({ where: { refId: id, target: `oc_${tag}${b}` }, orderBy: { createdAt: "desc" } })).payload);

describe("fotos dos envios", () => {
  let a: { id: string; number: number }, b: { id: string; number: number };

  it("o aviso de enviada vai para a base com a foto", async () => {
    upload.mockResolvedValueOnce("img_teste_1");
    a = await separada("A");
    expect(await enviar([a.id], `${tag}-V1`)).toMatchObject({ failed: [] });
    expect(await cartaoDaBase(a.id, "A")).toContain("img_teste_1");
    // S28: mensagem nova (sem refId, então não edita o cartão), com a foto e o botão de confirmar.
    const pedido = await db.feishuOutbox.findMany({ where: { event: "solicitacao.confirmar.base", target: `oc_${tag}A` } });
    expect(pedido).toHaveLength(1);
    expect(pedido[0].refId).toBeNull();
    expect(JSON.stringify(pedido[0].payload)).toMatch(/Confirmar recebimento/);
    expect(JSON.stringify(pedido[0].payload)).toContain("img_teste_1");
  });

  it("o Feishu recusa a imagem: o envio acontece e o aviso vai sem foto", async () => {
    upload.mockRejectedValueOnce(new Error("sem permissão"));
    b = await separada("B");
    expect(await enviar([b.id], `${tag}-V2`)).toMatchObject({ failed: [] });
    expect((await db.solicitacao.findUniqueOrThrow({ where: { id: b.id } })).shipmentPhotoId).not.toBeNull();
    expect(await cartaoDaBase(b.id, "B")).not.toContain('"img"');
  });

  it("ao entrar, só quem é da base vê o pedido para confirmar; confirmou, some (S28)", async () => {
    const daBase = (b: "A" | "B") => actor({ scope: "BASE", baseIds: [base[b]], permissions: ["solicitacoes.ver", "solicitacoes.criar"] });
    const ids = async (u: CurrentUser) => (await enviadosParaConfirmar(u)).map((x) => x.id);
    expect(await ids(daBase("A"))).toEqual([a.id]);
    expect(await ids(daBase("B"))).toEqual([b.id]);
    expect(await ids(actor())).toEqual([]); // Dev/Admin não recebe a pergunta
    const supervisor = { scope: "BASE" as const, baseIds: [base.A, base.B], permissions: ["solicitacoes.ver", "solicitacoes.criar", "bases.escolher"] };
    expect(await ids(actor({ ...supervisor, id: "outra-pessoa" }))).toEqual([]);
    expect((await ids(actor(supervisor))).sort()).toEqual([a.id, b.id].sort());
    const c = await separada("A");
    upload.mockResolvedValueOnce("img_teste_2");
    await enviar([c.id], `${tag}-V3`);
    await receber(daBase("A"), c.id, null);
    expect(await ids(daBase("A"))).toEqual([a.id]);

    // Admin é avisado da confirmação: sino e privado do Feishu.
    const sino = await db.notification.findFirstOrThrow({ where: { refId: c.id, user: { login: `${tag.toLowerCase()}-adm` } } });
    expect(sino.title).toMatch(/^✅ .* confirmou o recebimento de SOL-/);
    expect(await db.feishuOutbox.count({ where: { refId: c.id, event: "solicitacao.recebida.suporte", channel: "user", target: `ou_${tag}adm` } })).toBe(1);
    const lista = async (situacao: "aguardando" | "recebido") => fotosDosEnvios(actor(), { q: tag, situacao, page: 1, pageSize: 50 });
    const rec = await lista("recebido");
    expect(rec.fotos.flatMap((f) => f.solicitacoes.map((x) => x.id))).toEqual([c.id]);
    expect(rec.fotos[0].solicitacoes[0].eventos.find((e) => e.toStatus === "RECEBIDA")?.actor?.name).toBe("Teste");
    expect([rec.recebidos, rec.aguardando]).toEqual([1, 2]);
    expect((await lista("aguardando")).fotos).toHaveLength(2);
  });

  it("a base abre a foto do pedido dela e não a da outra", async () => {
    const idDe = async (id: string) => (await db.solicitacao.findUniqueOrThrow({ where: { id } })).shipmentPhotoId!;
    const daBaseA = actor({ scope: "BASE", baseIds: [base.A], permissions: ["solicitacoes.ver", "solicitacoes.criar"] });
    expect(await loadPhoto(daBaseA, await idDe(a.id))).toMatchObject({ mime: "image/jpeg" });
    expect(await loadPhoto(daBaseA, await idDe(b.id))).toBeNull();
  });

  it("lista: filtra por regional, base, viagem e número do pedido", async () => {
    const nums = async (f: { q?: string; regionalId?: string }) =>
      (await fotosDosEnvios(actor(), { ...f, page: 1, pageSize: 50 })).fotos.flatMap((x) => x.solicitacoes.map((s) => s.id));
    expect(await nums({ regionalId: regional.A })).toContain(a.id);
    expect(await nums({ regionalId: regional.A })).not.toContain(b.id);
    expect(await nums({ q: `${tag}-bb` })).toEqual([b.id]);
    expect(await nums({ q: `${tag}-V1` })).toEqual([a.id]);
    expect(await nums({ q: `SOL-${String(b.number).padStart(6, "0")}` })).toContain(b.id);
    expect(await nums({ q: `${tag}-V1`, regionalId: regional.B })).toEqual([]);
    const [foto] = (await fotosDosEnvios(actor(), { q: `${tag}-V1`, page: 1, pageSize: 5 })).fotos;
    expect(foto.solicitacoes[0].eventos[0].actor?.name).toBe("Teste");
    expect(foto).not.toHaveProperty("data");
  });

  it("apaga com mais de 37 dias; o pedido continua enviado", async () => {
    const foto = (await db.solicitacao.findUniqueOrThrow({ where: { id: a.id } })).shipmentPhotoId!;
    await db.shipmentPhoto.update({ where: { id: foto }, data: { createdAt: new Date(Date.now() - 36 * 86_400_000) } });
    await purgeOldShipmentPhotos();
    expect(await db.shipmentPhoto.count({ where: { id: foto } })).toBe(1);
    await db.shipmentPhoto.update({ where: { id: foto }, data: { createdAt: new Date(Date.now() - 38 * 86_400_000) } });
    await purgeOldShipmentPhotos();
    expect(await db.solicitacao.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ status: "ENVIADA", shipmentPhotoId: null });
  });
});
