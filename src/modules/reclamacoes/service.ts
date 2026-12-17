import "server-only";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { card, escapeMd } from "@/lib/feishu/cards";
import { feishuConfig } from "@/lib/feishu/config";
import { destinations, enqueue } from "@/lib/feishu/outbox";
import { can } from "@/lib/permissions/check";
import { precisaConfirmarBase } from "@/modules/acessos/informar-base.service";
import { formatNumber } from "@/modules/solicitacoes/rules";
import { ASSUNTOS, MAX_POR_DIA, mediaNotas, type Assunto, type ReclamacaoInput, type ReclamacaoStatus } from "./rules";

const soLeitura = (user: CurrentUser) => {
  if (user.suporte) throw new DomainError("Modo suporte: só visualização. Nada foi alterado.");
};

export async function criarReclamacao(user: CurrentUser, input: ReclamacaoInput) {
  soLeitura(user);
  // A base é sempre uma das da pessoa: com uma só, vai sozinha; com várias, ela escolhe.
  const baseId = user.baseIds.length === 1 ? user.baseIds[0] : input.baseId;
  if (baseId && !user.baseIds.includes(baseId)) throw new DomainError("Escolha uma das suas bases.");
  if (user.baseIds.length > 1 && !baseId) throw new DomainError("Escolha a base.");
  if (input.pedido) {
    // Só pedido da pessoa ou das bases dela, sem revelar se o número existe em outra.
    const p = await db.solicitacao.findFirst({ where: { number: input.pedido, OR: [{ createdById: user.id }, { baseId: { in: [...user.baseIds] } }] }, select: { id: true } });
    if (!p) throw new DomainError(`Não achei o pedido ${formatNumber(input.pedido)} nas suas bases. Confira o número ou deixe em branco.`);
  }
  return db.$transaction(async (tx) => {
    const hoje = await tx.reclamacao.count({ where: { autorId: user.id, createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
    if (hoje >= MAX_POR_DIA) throw new DomainError("Você já mandou muitas reclamações hoje. Tente de novo amanhã.");
    const r = await tx.reclamacao.create({ data: { autorId: user.id, baseId: baseId ?? null, nota: input.nota, assunto: input.assunto, pedidoNumero: input.pedido, texto: input.texto, sugestao: input.sugestao } });
    await tx.user.updateMany({ where: { id: user.id, conviteReclamacaoEm: null }, data: { conviteReclamacaoEm: new Date() } });
    // Só no sino: com muita gente respondendo, o Feishu da equipe ficaria lotado.
    const equipe = await tx.user.findMany({ where: { active: true, id: { not: user.id }, profile: { OR: [{ permissions: { has: "duvidas.responder" } }, { permissions: { has: "*" } }] } }, select: { id: true } });
    if (equipe.length)
      await tx.notification.createMany({ data: equipe.map((e) => ({ userId: e.id, title: `Nova reclamação de ${user.name}`.slice(0, 120), body: input.texto.slice(0, 200), link: "/admin/reclamacoes", refType: "reclamacao", refId: r.id })) });
    return r;
  });
}

/** O convite aparece uma vez, depois da pergunta da base (E29). Dispensou ou reclamou: não volta. */
export async function mostrarConvite(user: CurrentUser) {
  if (user.suporte || user.mustChangePassword) return false;
  const u = await db.user.findUnique({ where: { id: user.id }, select: { conviteReclamacaoEm: true } });
  return !!u && !u.conviteReclamacaoEm && !(await precisaConfirmarBase(user));
}

export async function dispensarConvite(user: CurrentUser) {
  soLeitura(user);
  await db.user.updateMany({ where: { id: user.id, conviteReclamacaoEm: null }, data: { conviteReclamacaoEm: new Date() } });
}

export const minhasReclamacoes = (user: CurrentUser) => db.reclamacao.findMany({ where: { autorId: user.id }, orderBy: { createdAt: "desc" }, take: 20, include: { base: { select: { code: true } } } });

// ------------------------------------------------------------------ Equipe

const podeVer = (user: CurrentUser) => can(user, "duvidas.responder");
export const contarNovas = (user: CurrentUser) => (podeVer(user) ? db.reclamacao.count({ where: { status: "NOVA" } }) : Promise.resolve(0));

export type Filtro = { status?: ReclamacaoStatus; assunto?: Assunto; regionalId?: string };

export async function listarReclamacoes(user: CurrentUser, f: Filtro) {
  if (!podeVer(user)) throw new DomainError("Você não tem permissão para isso.");
  const daRegional = f.regionalId ? { base: { regionalId: f.regionalId } } : {};
  const [lista, resumo] = await Promise.all([
    db.reclamacao.findMany({
      where: { ...daRegional, ...(f.status && { status: f.status }), ...(f.assunto && { assunto: f.assunto }) },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { autor: { select: { name: true, profile: { select: { name: true } } } }, base: { select: { code: true, name: true, regional: { select: { code: true } } } } },
    }),
    // O resumo não segue os filtros de assunto e situação: é o retrato da regional (ou de todas).
    db.reclamacao.findMany({ where: daRegional, select: { nota: true, assunto: true, status: true } }),
  ]);
  const numeros = [...new Set(lista.flatMap((r) => (r.pedidoNumero ? [r.pedidoNumero] : [])))];
  const pedidos = new Map((await db.solicitacao.findMany({ where: { number: { in: numeros } }, select: { id: true, number: true } })).map((p) => [p.number, p.id]));
  return {
    lista: lista.map((r) => ({ ...r, pedidoId: r.pedidoNumero ? (pedidos.get(r.pedidoNumero) ?? null) : null })),
    total: resumo.length,
    media: mediaNotas(resumo.map((r) => r.nota)),
    porStatus: (s: ReclamacaoStatus) => resumo.filter((r) => r.status === s).length,
    assuntos: ASSUNTOS.map((a) => ({ assunto: a, n: resumo.filter((r) => r.assunto === a).length })).filter((x) => x.n).sort((a, b) => b.n - a.n),
  };
}

/** Muda a situação e responde. A pessoa é avisada (sino e privado do Feishu) só quando a resposta é nova. */
export async function responderReclamacao(user: CurrentUser, input: { id: string; status: ReclamacaoStatus; resposta: string | null }) {
  soLeitura(user);
  if (!podeVer(user)) throw new DomainError("Você não tem permissão para isso.");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Reclamacao" WHERE id = ${input.id} FOR UPDATE`;
    const r = await tx.reclamacao.findUnique({ where: { id: input.id } });
    if (!r) throw new DomainError("Reclamação não encontrada.");
    const nova = !!input.resposta && input.resposta !== r.resposta;
    // Respondida não é mais "nova": sai do contador do menu mesmo que a pessoa esqueça de mudar a situação.
    const status = input.status === "NOVA" && input.resposta ? "EM_ANALISE" : input.status;
    await tx.reclamacao.update({ where: { id: r.id }, data: { status, resposta: input.resposta, ...(nova && { respondidaPor: user.name, respondidaEm: new Date() }) } });
    await audit({ actorId: user.id, action: "reclamacao.responder", entity: "Reclamacao", entityId: r.id, summary: `Reclamação: ${r.status} → ${status}${nova ? " · respondeu" : ""}` }, tx);
    if (!nova || r.autorId === user.id) return;
    const titulo = "Responderam a sua reclamação";
    await tx.notification.create({ data: { userId: r.autorId, title: titulo, body: input.resposta!.slice(0, 200), link: "/reclamacoes", refType: "reclamacao", refId: r.id } });
    await enqueue(tx, "reclamacao.resposta", await destinations(tx, "base", [r.autorId]), card(titulo, "green", [escapeMd(input.resposta!)], `${feishuConfig().appUrl}/reclamacoes`, "Ver no Supply Dock"));
  });
}
