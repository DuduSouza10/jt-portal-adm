/** Comunicados (E33): quem recebe, por regional, contra um PostgreSQL real. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/feishu/send", async (orig) => ({ ...(await orig<typeof import("@/lib/feishu/send")>()), messagingConfig: () => ({ app: true, staffChatId: "" }) }));

import { db } from "@/lib/db";
import { destinatarios, enviarComunicado, historico } from "./service";

const tag = `cm${Date.now().toString(36)}`;
const T = tag.toUpperCase();
let r1: string, r2: string, ator: never, atorId: string;

beforeAll(async () => {
  r1 = (await db.regional.create({ data: { code: `${T}A`, name: "A" } })).id;
  r2 = (await db.regional.create({ data: { code: `${T}B`, name: "B" } })).id;
  const b1 = await db.base.create({ data: { code: `${T}-B1`, name: "B1", regionalId: r1, feishuChatId: `oc_${tag}1` } });
  await db.base.create({ data: { code: `${T}-B2`, name: "B2", regionalId: r1 } }); // sem grupo
  await db.base.create({ data: { code: `${T}-B3`, name: "B3", regionalId: r1, feishuChatId: `oc_${tag}3`, active: false } }); // inativa
  const b4 = await db.base.create({ data: { code: `${T}-B4`, name: "B4", regionalId: r2, feishuChatId: `oc_${tag}4` } });
  const pr = await db.accessProfile.create({ data: { key: `${tag}-p`, name: "P", scope: "BASE", permissions: [] } });
  const u = (n: string, openId: string | null, baseId: string, active = true) =>
    db.user.create({ data: { name: n, login: `${tag}${n}`, profileId: pr.id, feishuOpenId: openId, active, bases: { create: { baseId } } } });
  await u("a", `ou_${tag}a`, b1.id);
  await u("b", null, b1.id); // nunca entrou pelo Feishu
  await u("c", `ou_${tag}c`, b1.id, false); // inativo
  await u("d", `ou_${tag}d`, b4.id);
  const adm = await db.user.create({ data: { name: "Adm", login: `${tag}adm`, profileId: pr.id } });
  atorId = adm.id;
  ator = { id: adm.id, name: "Adm", login: adm.login, email: null, mustChangePassword: false, profile: { id: "p", key: "k", name: "n" }, permissions: ["comunicados.enviar"], scope: "GLOBAL", bases: [], baseIds: [], regionalIds: [] } as never;
});

afterAll(async () => {
  await db.feishuOutbox.deleteMany({ where: { event: { startsWith: "comunicado" }, target: { contains: tag } } });
  await db.auditLog.deleteMany({ where: { actorId: atorId } });
  const ids = (await db.user.findMany({ where: { login: { startsWith: tag } }, select: { id: true } })).map((u) => u.id);
  await db.userBase.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag } } });
  await db.base.deleteMany({ where: { code: { startsWith: T } } });
  await db.regional.deleteMany({ where: { code: { startsWith: T } } });
  await db.$disconnect();
});

describe("destinatários do comunicado", () => {
  it("da regional: só grupos de bases ativas e pessoas ativas que entraram pelo Feishu", async () => {
    const d = await destinatarios(db, r1);
    expect(d.grupos).toEqual([`oc_${tag}1`]);
    expect(d.pessoas).toEqual([`ou_${tag}a`]);
  });
  it("todas as regionais juntam as duas", async () => {
    const d = await destinatarios(db, null);
    expect(d.grupos.filter((g) => g.includes(tag)).sort()).toEqual([`oc_${tag}1`, `oc_${tag}4`]);
    expect(d.pessoas.filter((p) => p.includes(tag)).sort()).toEqual([`ou_${tag}a`, `ou_${tag}d`]);
  });
  it("enviar põe na fila só o alvo escolhido e grava auditoria", async () => {
    const r = await enviarComunicado(ator, { regionalId: r2, alvo: "grupos", titulo: "Janela aberta", texto: "Peçam hoje.", anexoId: null });
    expect(r).toEqual({ grupos: 1, pessoas: 0 });
    const fila = await db.feishuOutbox.findMany({ where: { event: { startsWith: "comunicado" }, target: { contains: tag } } });
    expect(fila.map((f) => [f.channel, f.target])).toEqual([["chat", `oc_${tag}4`]]);
    expect(await db.auditLog.count({ where: { actorId: atorId, action: "comunicado.enviar" } })).toBe(1);
  });
  it("o histórico mostra para quem foi e a situação", async () => {
    const [ultimo] = await historico(1);
    expect(ultimo.titulo).toBe("Janela aberta");
    expect(ultimo.naFila).toBe(1);
    expect(ultimo.destinatarios).toEqual([{ nome: `${T}-B4 · B4`, detalhe: "", tipo: "grupo", status: "PENDING", erro: null }]);
  });
});

describe("teste do comunicado", () => {
  it("sem Feishu ligado, avisa; com Feishu, vai só para quem enviou", async () => {
    const { testarComunicado } = await import("./service");
    await expect(testarComunicado(ator, { titulo: "T", texto: "x", anexoId: null })).rejects.toThrow("Seu usuário não está ligado ao Feishu");
    await db.user.update({ where: { id: atorId }, data: { feishuOpenId: `ou_${tag}adm` } });
    await testarComunicado(ator, { titulo: "T", texto: "x", anexoId: null });
    const fila = await db.feishuOutbox.findMany({ where: { event: "comunicado.teste", target: `ou_${tag}adm` } });
    expect(fila).toHaveLength(1);
    await db.feishuOutbox.deleteMany({ where: { id: fila[0].id } });
  });
});
