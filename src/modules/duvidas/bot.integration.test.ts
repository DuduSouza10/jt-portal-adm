/**
 * Assistente das Dúvidas (E26) com banco: responde o que sabe sem chamar a equipe, chama quando não sabe,
 * explica o pedido em andamento da base e fica quieto enquanto a equipe está na conversa.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { conversa, conversas, enviarDuvida, responderDuvida } from "./service";

const tag = `BOT${Date.now().toString(36).toUpperCase()}`;
let baseId: string;
let pessoa: CurrentUser;
let suporte: CurrentUser;

const usuario = (id: string, name: string, over: Partial<CurrentUser> = {}): CurrentUser => ({
  id,
  name,
  login: name.toLowerCase(),
  email: null,
  mustChangePassword: false,
  profile: { id: "", key: "t", name: "T" },
  permissions: [],
  scope: "BASE",
  bases: [],
  baseIds: [],
  regionalIds: [],
  ...over,
});

const avisosDaEquipe = () => db.notification.count({ where: { userId: suporte.id, refType: "duvida" } });
const ultima = async () => (await conversa(pessoa.id)).at(-1)!;

beforeAll(async () => {
  const r = await db.regional.create({ data: { code: `${tag}R`, name: "R" } });
  const base = await db.base.create({ data: { code: `${tag}-B`, name: "Base", regionalId: r.id } });
  baseId = base.id;
  const pBase = await db.accessProfile.create({ data: { key: `${tag.toLowerCase()}b`, name: "Base T", scope: "BASE", permissions: ["solicitacoes.criar", "solicitacoes.ver"] } });
  const pSup = await db.accessProfile.create({ data: { key: `${tag.toLowerCase()}s`, name: "Suporte T", scope: "GLOBAL", permissions: ["duvidas.responder"] } });
  const u = await db.user.create({ data: { name: "Maria Teste", login: `${tag.toLowerCase()}m`, profileId: pBase.id, bases: { create: { baseId } } } });
  const s = await db.user.create({ data: { name: "Suporte", login: `${tag.toLowerCase()}s`, profileId: pSup.id } });
  pessoa = usuario(u.id, "Maria Teste", { permissions: ["solicitacoes.criar", "solicitacoes.ver"], bases: [{ id: baseId, code: base.code, name: "Base" }], baseIds: [baseId] });
  suporte = usuario(s.id, "Suporte", { permissions: ["duvidas.responder"], scope: "GLOBAL" });
  // Outros usuários com duvidas.responder (de outros testes ou do seed) não importam: contamos só os avisos do "suporte".
  await db.solicitacao.create({ data: { baseId, createdById: u.id, status: "SEPARADA", peopleCount: 3 } });
});

afterAll(async () => {
  await db.notification.deleteMany({ where: { userId: { in: [pessoa.id, suporte.id] } } });
  await db.duvidaMensagem.deleteMany({ where: { solicitanteId: pessoa.id } });
  await db.solicitacao.deleteMany({ where: { baseId } });
  await db.userBase.deleteMany({ where: { baseId } });
  await db.user.deleteMany({ where: { login: { startsWith: tag.toLowerCase() } } });
  await db.accessProfile.deleteMany({ where: { key: { startsWith: tag.toLowerCase() } } });
  await db.base.deleteMany({ where: { code: { startsWith: tag } } });
  await db.regional.deleteMany({ where: { code: { startsWith: tag } } });
  await db.$disconnect();
});

describe("assistente das dúvidas", () => {
  it("responde o que sabe na hora e não chama a equipe", async () => {
    const antes = await avisosDaEquipe();
    await enviarDuvida(pessoa, "Não consigo abrir outra solicitação");
    const r = await ultima();
    expect(r.bot).toBe("resposta");
    expect(r.daEquipe).toBe(true);
    expect(r.texto).toContain("ainda está em andamento");
    expect(r.texto).toContain(`${tag}-B`);
    expect(await avisosDaEquipe()).toBe(antes);
    const c = (await conversas()).find((x) => x.solicitanteId === pessoa.id)!;
    expect(c.pendente).toBe(false);
  });

  it("a resposta vem logo depois da pergunta na conversa", async () => {
    const msgs = await conversa(pessoa.id);
    const i = msgs.findIndex((m) => m.texto === "Não consigo abrir outra solicitação");
    expect(msgs[i + 1].bot).toBe("resposta");
  });

  it("quando não sabe, avisa que chamou a equipe e a equipe recebe o aviso", async () => {
    const antes = await avisosDaEquipe();
    await enviarDuvida(pessoa, "o caminhão da transportadora quebrou na estrada");
    const r = await ultima();
    expect(r.bot).toBe("chamou");
    expect(r.texto).toContain("Chamei a equipe");
    expect(await avisosDaEquipe()).toBe(antes + 1);
    const c = (await conversas()).find((x) => x.solicitanteId === pessoa.id)!;
    expect(c.pendente).toBe(true);
  });

  it("depois de chamar, fica quieto até a equipe responder (cada mensagem vai para a equipe)", async () => {
    const antes = await avisosDaEquipe();
    await enviarDuvida(pessoa, "bom dia");
    expect((await ultima()).bot).toBeNull();
    expect(await avisosDaEquipe()).toBe(antes + 1);
  });

  it("com a equipe na conversa há pouco, continua quieto", async () => {
    await responderDuvida(suporte, pessoa.id, "Oi Maria, já estamos vendo.");
    const antes = await avisosDaEquipe();
    await enviarDuvida(pessoa, "como faço para pedir lacre?");
    expect((await ultima()).bot).toBeNull();
    expect(await avisosDaEquipe()).toBe(antes + 1);
  });

  it("volta a responder quando a equipe falou há mais de 4 horas", async () => {
    // Empurra a conversa inteira 5 horas para trás, mantendo a ordem.
    await db.$executeRaw`UPDATE "DuvidaMensagem" SET "createdAt" = "createdAt" - interval '5 hours' WHERE "solicitanteId" = ${pessoa.id}`;
    await enviarDuvida(pessoa, "onde está o meu pedido?");
    const r = await ultima();
    expect(r.bot).toBe("resposta");
    expect(r.texto).toContain("Separada, aguardando a expedição");
  });
});
