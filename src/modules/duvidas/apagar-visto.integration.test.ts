/** Dúvidas: apagar mensagem e "Visto" (só a pessoa abrir marca) contra um PostgreSQL real. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { apagarDuvida, marcarDuvidasVistas } from "./service";

const tag = `dv${Date.now().toString(36)}`;
const ator = (u: { id: string; name: string; login: string }, permissions: string[], extra = {}) =>
  ({ id: u.id, name: u.name, login: u.login, email: null, mustChangePassword: false, profile: { id: "p", key: "k", name: "n" }, permissions, scope: "GLOBAL", bases: [], baseIds: [], regionalIds: [], ...extra }) as never;
let pessoa: never, outra: never, equipe: never, pessoaId: string, equipeId: string;

beforeAll(async () => {
  const pr = await db.accessProfile.create({ data: { key: `${tag}-p`, name: "P", scope: "BASE", permissions: [] } });
  const p = await db.user.create({ data: { name: "Pessoa", login: `${tag}p`, profileId: pr.id } });
  const o = await db.user.create({ data: { name: "Outra", login: `${tag}o`, profileId: pr.id } });
  const e = await db.user.create({ data: { name: "Equipe", login: `${tag}e`, profileId: pr.id } });
  pessoa = ator(p, []);
  outra = ator(o, []);
  equipe = ator(e, ["duvidas.responder"]);
  pessoaId = p.id;
  equipeId = e.id;
});

afterAll(async () => {
  const ids = (await db.user.findMany({ where: { login: { startsWith: tag } }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag } } });
  await db.$disconnect();
});

const msg = (texto: string, daEquipe = false) =>
  db.duvidaMensagem.create({ data: { solicitanteId: pessoaId, autorId: daEquipe ? equipeId : pessoaId, texto, daEquipe } });

describe("apagar mensagem", () => {
  it("a pessoa apaga a própria: some o texto, fica marcada", async () => {
    const m = await msg("oi");
    await apagarDuvida(pessoa, m.id);
    const d = await db.duvidaMensagem.findUniqueOrThrow({ where: { id: m.id } });
    expect(d.texto).toBe("");
    expect(d.apagadaEm).not.toBeNull();
  });
  it("a pessoa não apaga a da equipe; outra pessoa não apaga a dela", async () => {
    const r = await msg("resposta", true);
    await expect(apagarDuvida(pessoa, r.id)).rejects.toThrow("Mensagem não encontrada.");
    const m = await msg("minha");
    await expect(apagarDuvida(outra, m.id)).rejects.toThrow("Mensagem não encontrada.");
  });
  it("a equipe apaga qualquer uma", async () => {
    const m = await msg("qualquer");
    await apagarDuvida(equipe, m.id);
    expect((await db.duvidaMensagem.findUniqueOrThrow({ where: { id: m.id } })).apagadaEm).not.toBeNull();
  });
  it("no modo suporte não apaga", async () => {
    const m = await msg("x");
    await expect(apagarDuvida(ator({ id: pessoaId, name: "P", login: "p" }, [], { suporte: { acessoId: "a" } }), m.id)).rejects.toThrow("Modo suporte");
  });
});

describe("visto", () => {
  it("só a pessoa abrir marca; no modo suporte não marca", async () => {
    await marcarDuvidasVistas(ator({ id: pessoaId, name: "P", login: "p" }, [], { suporte: { acessoId: "a" } }));
    expect((await db.user.findUniqueOrThrow({ where: { id: pessoaId } })).duvidasVistoEm).toBeNull();
    await marcarDuvidasVistas(pessoa);
    expect((await db.user.findUniqueOrThrow({ where: { id: pessoaId } })).duvidasVistoEm).not.toBeNull();
  });
});
