/** Modo suporte (E31) contra um PostgreSQL real: pedir, liberar, recusar, encerrar e quem pode ver quem. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { encerrarSuporte, pedirSuporte, podeEntrar, responderSuporte, suporteDoAlvo } from "./suporte.service";

const tag = `sp${Date.now().toString(36)}`;
const ator = (u: { id: string; name: string; login: string }, permissions: string[], scope = "GLOBAL") =>
  ({ id: u.id, name: u.name, login: u.login, email: null, mustChangePassword: false, profile: { id: "p", key: "k", name: "n" }, permissions, scope, bases: [], baseIds: [], regionalIds: [] }) as never;
let adm: never, pessoa: never, outroAdm: never, devAlvoId: string, pessoaId: string;

beforeAll(async () => {
  const pAdm = await db.accessProfile.create({ data: { key: `${tag}-adm`, name: "Adm", scope: "GLOBAL", permissions: ["suporte.ver_como", "usuarios.ver", "solicitacoes.ver"] } });
  const pBase = await db.accessProfile.create({ data: { key: `${tag}-b`, name: "Base", scope: "BASE", permissions: ["solicitacoes.ver"] } });
  const pDev = await db.accessProfile.create({ data: { key: `${tag}-dev`, name: "Dev", scope: "GLOBAL", permissions: ["*"] } });
  const a = await db.user.create({ data: { name: "Suporte", login: `${tag}a`, profileId: pAdm.id } });
  const a2 = await db.user.create({ data: { name: "Suporte 2", login: `${tag}a2`, profileId: pAdm.id } });
  const p = await db.user.create({ data: { name: "Pessoa", login: `${tag}p`, profileId: pBase.id } });
  devAlvoId = (await db.user.create({ data: { name: "Dev", login: `${tag}d`, profileId: pDev.id } })).id;
  adm = ator(a, pAdm.permissions);
  outroAdm = ator(a2, pAdm.permissions);
  pessoa = ator(p, pBase.permissions, "BASE");
  pessoaId = p.id;
});

afterAll(async () => {
  const ids = (await db.user.findMany({ where: { login: { startsWith: tag } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag } } });
  await db.$disconnect();
});

describe("modo suporte", () => {
  it("pede, a pessoa vê o pedido e libera; só quem pediu consegue entrar", async () => {
    const a = await pedirSuporte(adm, pessoaId);
    expect((await suporteDoAlvo(pessoaId)).pedido?.id).toBe(a.id);
    expect(await db.notification.count({ where: { userId: pessoaId, refType: "suporte" } })).toBe(1);
    await expect(podeEntrar(adm, a.id)).rejects.toThrow("O acesso não está liberado.");
    await responderSuporte(pessoa, a.id, true);
    const estado = await suporteDoAlvo(pessoaId);
    expect(estado.pedido).toBeNull();
    expect(estado.ativo?.id).toBe(a.id);
    expect((await podeEntrar(adm, a.id)).alvoId).toBe(pessoaId);
    await expect(podeEntrar(outroAdm, a.id)).rejects.toThrow("O acesso não está liberado.");
  });

  it("a pessoa encerra quando quiser e o acesso deixa de valer", async () => {
    const { ativo } = await suporteDoAlvo(pessoaId);
    await encerrarSuporte(pessoaId, ativo!.id);
    expect((await suporteDoAlvo(pessoaId)).ativo).toBeNull();
    await expect(podeEntrar(adm, ativo!.id)).rejects.toThrow("O acesso não está liberado.");
  });

  it("recusar: não dá para entrar e não dá para responder de novo", async () => {
    const a = await pedirSuporte(adm, pessoaId);
    await responderSuporte(pessoa, a.id, false);
    await expect(podeEntrar(adm, a.id)).rejects.toThrow("O acesso não está liberado.");
    await expect(responderSuporte(pessoa, a.id, true)).rejects.toThrow("Este pedido não está mais valendo.");
  });

  it("só a própria pessoa responde o pedido", async () => {
    const a = await pedirSuporte(adm, pessoaId);
    await expect(responderSuporte(outroAdm, a.id, true)).rejects.toThrow("Este pedido não está mais valendo.");
  });

  it("não pede para ver um Dev, nem a si mesmo, nem sem a permissão", async () => {
    await expect(pedirSuporte(adm, devAlvoId)).rejects.toThrow("Não é possível");
    await expect(pedirSuporte(adm, (adm as { id: string }).id)).rejects.toThrow("Não é possível");
    await expect(pedirSuporte(pessoa, devAlvoId)).rejects.toThrow("Não é possível");
  });
});
