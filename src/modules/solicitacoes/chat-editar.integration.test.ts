/** Chats: editar e apagar mensagem, no pedido e nas dúvidas, contra um PostgreSQL real. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { editarDuvida } from "@/modules/duvidas/service";
import { apagarComentario, comentar, editarComentario } from "./service";

const tag = `ce${Date.now().toString(36)}`;
const ator = (u: { id: string; name: string; login: string }, permissions: string[], extra = {}) =>
  ({ id: u.id, name: u.name, login: u.login, email: null, mustChangePassword: false, profile: { id: "p", key: "k", name: "n" }, permissions, scope: "GLOBAL", bases: [], baseIds: [], regionalIds: [], ...extra }) as never;
let autor: never, outro: never, admin: never, autorId: string, outroId: string, pedidoId: string, regionalId: string, baseId: string;

beforeAll(async () => {
  const pr = await db.accessProfile.create({ data: { key: `${tag}-p`, name: "P", scope: "GLOBAL", permissions: [] } });
  const a = await db.user.create({ data: { name: "Autor", login: `${tag}a`, profileId: pr.id } });
  const o = await db.user.create({ data: { name: "Outro", login: `${tag}o`, profileId: pr.id } });
  const d = await db.user.create({ data: { name: "Admin", login: `${tag}d`, profileId: pr.id } });
  autor = ator(a, ["solicitacoes.ver"]);
  outro = ator(o, ["solicitacoes.ver"]);
  admin = ator(d, ["solicitacoes.ver", "solicitacoes.liberar"]);
  autorId = a.id;
  outroId = o.id;
  regionalId = (await db.regional.create({ data: { code: `${tag}R`, name: "R" } })).id;
  baseId = (await db.base.create({ data: { code: `${tag}-B`, name: "B", regionalId } })).id;
  pedidoId = (await db.solicitacao.create({ data: { baseId, createdById: a.id } })).id;
});

afterAll(async () => {
  const ids = (await db.user.findMany({ where: { login: { startsWith: tag } }, select: { id: true } })).map((u) => u.id);
  await db.notification.deleteMany({ where: { refId: pedidoId } });
  await db.feishuOutbox.deleteMany({ where: { refId: pedidoId } });
  await db.solicitacao.deleteMany({ where: { id: pedidoId } });
  await db.duvidaMensagem.deleteMany({ where: { solicitanteId: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag } } });
  await db.base.deleteMany({ where: { id: baseId } });
  await db.regional.deleteMany({ where: { id: regionalId } });
  await db.$disconnect();
});

const ultima = () => db.solicitacaoEvento.findFirstOrThrow({ where: { solicitacaoId: pedidoId, type: "COMENTARIO" }, orderBy: { createdAt: "desc" } });

describe("chat do pedido", () => {
  it("quem escreveu corrige o texto e fica marcada como editada", async () => {
    await comentar(autor, pedidoId, "Sao 10 un");
    const m = await ultima();
    await editarComentario(autor, m.id, "  São 12 un  ");
    expect(await ultima()).toMatchObject({ note: "São 12 un", apagadaEm: null });
    expect((await ultima()).editadaEm).not.toBeNull();
  });

  it("outra pessoa não edita nem apaga; texto vazio sem anexo é recusado", async () => {
    await comentar(autor, pedidoId, "minha");
    const m = await ultima();
    await expect(editarComentario(outro, m.id, "mudei")).rejects.toThrow("Só quem escreveu pode editar");
    await expect(apagarComentario(outro, m.id)).rejects.toThrow("Só quem escreveu pode apagar");
    await expect(editarComentario(autor, m.id, "   ")).rejects.toThrow("Escreva a mensagem ou apague-a.");
    expect((await ultima()).note).toBe("minha");
  });

  it("quem escreveu apaga; o Admin também (moderação); apagada não é editada", async () => {
    await comentar(autor, pedidoId, "apagar");
    const m = await ultima();
    await apagarComentario(autor, m.id);
    expect(await ultima()).toMatchObject({ note: null, anexoId: null });
    expect((await ultima()).apagadaEm).not.toBeNull();
    await expect(editarComentario(autor, m.id, "volta")).rejects.toThrow("Só quem escreveu pode editar");

    await comentar(outro, pedidoId, "do outro");
    await apagarComentario(admin, (await ultima()).id);
    expect((await ultima()).apagadaEm).not.toBeNull();
  });

  it("no modo suporte não mexe", async () => {
    await comentar(autor, pedidoId, "x");
    const m = await ultima();
    await expect(editarComentario(ator({ id: autorId, name: "A", login: "a" }, ["solicitacoes.ver"], { suporte: { acessoId: "s" } }), m.id, "y")).rejects.toThrow("Modo suporte");
  });
});

describe("chat de dúvidas", () => {
  it("cada um corrige só o que escreveu; o assistente não é editado", async () => {
    const minha = await db.duvidaMensagem.create({ data: { solicitanteId: autorId, autorId, texto: "duvida" } });
    await editarDuvida(autor, minha.id, "dúvida corrigida");
    const d = await db.duvidaMensagem.findUniqueOrThrow({ where: { id: minha.id } });
    expect(d.texto).toBe("dúvida corrigida");
    expect(d.editadaEm).not.toBeNull();
    await expect(editarDuvida(outro, minha.id, "não")).rejects.toThrow("Só quem escreveu");
    const bot = await db.duvidaMensagem.create({ data: { solicitanteId: autorId, texto: "resposta", daEquipe: true, bot: "resposta" } });
    await expect(editarDuvida(autor, bot.id, "x")).rejects.toThrow("Só quem escreveu");
    const daEquipe = await db.duvidaMensagem.create({ data: { solicitanteId: autorId, autorId: outroId, texto: "resp", daEquipe: true } });
    await editarDuvida(outro, daEquipe.id, "resposta corrigida");
    expect((await db.duvidaMensagem.findUniqueOrThrow({ where: { id: daEquipe.id } })).texto).toBe("resposta corrigida");
  });
});
