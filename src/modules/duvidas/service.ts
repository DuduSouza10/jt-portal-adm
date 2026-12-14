import "server-only";
import { usarAnexo } from "@/modules/anexos/service";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { card } from "@/lib/feishu/cards";
import { destinations, enqueue } from "@/lib/feishu/outbox";
import { respostaDoAssistente } from "./bot.service";

/**
 * Dúvidas (balão de ajuda, E15): cada usuário tem UMA conversa com a equipe do portal. Quem tem
 * `duvidas.responder` (Dev, Administrador) recebe o aviso no sino e no Feishu (mensagem direta) e responde
 * em Administração → Dúvidas; a resposta chega ao usuário no sino, no Feishu e no próprio balão.
 * Antes, o assistente (E26, bot.ts) tenta responder: se resolve, a equipe não é chamada; se não sabe, ele avisa
 * a pessoa que chamou a equipe e o aviso segue como sempre.
 */

type Tx = Prisma.TransactionClient;
const MAX = 1000;
const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const cut = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

const rotuloAnexo = (tipo?: string) => (tipo === "audio" ? "🎤 Áudio" : "📷 Foto");

function limpar(texto: string, comAnexo = false) {
  const t = texto.trim();
  if (!t && !comAnexo) throw new DomainError("Escreva a mensagem ou anexe uma foto ou áudio.");
  if (t.length > MAX) throw new DomainError("Mensagem muito longa (até 1000 caracteres).");
  return t;
}

/** Quem responde as dúvidas: usuários ativos com duvidas.responder (ou "*"). */
async function equipe(tx: Tx) {
  return tx.user.findMany({
    where: { active: true, profile: { OR: [{ permissions: { has: "duvidas.responder" } }, { permissions: { has: "*" } }] } },
    select: { id: true },
  });
}

async function avisar(tx: Tx, userIds: string[], titulo: string, corpo: string, link: string, evento: string) {
  if (!userIds.length) return;
  await tx.notification.createMany({ data: userIds.map((userId) => ({ userId, title: titulo, body: cut(corpo), link, refType: "duvida" })) });
  await enqueue(tx, evento, await destinations(tx, "base", userIds), card(titulo, "blue", [cut(corpo)], `${appUrl()}${link}`));
}

/** O usuário manda uma dúvida: o assistente responde o que sabe; o resto vai para a equipe. */
export async function enviarDuvida(user: CurrentUser, texto: string, anexoId?: string) {
  const t = limpar(texto, !!anexoId);
  await db.$transaction(async (tx) => {
    const anexo = await usarAnexo(tx, user, anexoId);
    const msg = await tx.duvidaMensagem.create({ data: { solicitanteId: user.id, autorId: user.id, texto: t, ...anexo } });
    // Só foto/áudio: o assistente não entende; chama a equipe (a não ser que ela já esteja na conversa).
    const r = await respostaDoAssistente(tx, user, t, msg.createdAt);
    if (r) {
      await tx.duvidaMensagem.create({
        // 1 ms depois da pergunta: no mesmo instante a ordem da conversa ficaria indefinida.
        data: { solicitanteId: user.id, texto: r.texto, daEquipe: true, bot: r.chamarEquipe ? "chamou" : "resposta", createdAt: new Date(msg.createdAt.getTime() + 1) },
      });
      if (!r.chamarEquipe) return;
    }
    const ids = (await equipe(tx)).map((u) => u.id).filter((id) => id !== user.id);
    await avisar(tx, ids, `Dúvida de ${user.name}`, t || rotuloAnexo(anexo?.anexoTipo), `/admin/duvidas?u=${user.id}`, "duvida.nova");
  });
}

/** A equipe responde a conversa de um usuário. */
export async function responderDuvida(actor: CurrentUser, solicitanteId: string, texto: string, anexoId?: string) {
  if (!can(actor, "duvidas.responder")) throw new DomainError("Sem permissão.");
  const t = limpar(texto, !!anexoId);
  await db.$transaction(async (tx) => {
    const quem = await tx.user.findUnique({ where: { id: solicitanteId }, select: { id: true, login: true } });
    if (!quem) throw new DomainError("Usuário não encontrado.");
    const anexo = await usarAnexo(tx, actor, anexoId);
    await tx.duvidaMensagem.create({ data: { solicitanteId, autorId: actor.id, texto: t, daEquipe: true, ...anexo } });
    await avisar(tx, [solicitanteId], "Resposta da equipe do Supply Dock", `${actor.name}: ${t || rotuloAnexo(anexo?.anexoTipo)}`, "/?duvidas=1", "duvida.resposta");
    await audit({ actorId: actor.id, action: "duvida.responder", entity: "User", entityId: solicitanteId, summary: `Respondeu a dúvida de ${quem.login}` }, tx);
  });
}

/** E27: a equipe arquiva (some da lista principal) ou desarquiva a conversa de um usuário. */
export async function arquivarDuvida(actor: CurrentUser, solicitanteId: string, arquivar: boolean) {
  if (!can(actor, "duvidas.responder")) throw new DomainError("Sem permissão.");
  await db.$transaction(async (tx) => {
    const quem = await tx.user.findUnique({ where: { id: solicitanteId }, select: { login: true } });
    if (!quem) throw new DomainError("Usuário não encontrado.");
    await tx.user.update({ where: { id: solicitanteId }, data: { duvidasArquivadasEm: arquivar ? new Date() : null } });
    await audit({ actorId: actor.id, action: arquivar ? "duvida.arquivar" : "duvida.desarquivar", entity: "User", entityId: solicitanteId, summary: `${arquivar ? "Arquivou" : "Desarquivou"} a conversa de dúvidas de ${quem.login}` }, tx);
  });
}

/**
 * Apaga uma mensagem: a pessoa apaga as que ela mesma mandou; a equipe apaga qualquer uma.
 * Fica no lugar "Mensagem apagada" (o texto e o anexo somem).
 */
export async function apagarDuvida(user: CurrentUser, mensagemId: string) {
  if (user.suporte) throw new DomainError("Modo suporte: só visualização. Nada foi alterado.");
  await db.$transaction(async (tx) => {
    const m = await tx.duvidaMensagem.findUnique({ where: { id: mensagemId }, select: { id: true, solicitanteId: true, autorId: true, daEquipe: true, apagadaEm: true, solicitante: { select: { login: true } } } });
    const equipe = can(user, "duvidas.responder");
    const minha = !!m && !m.daEquipe && m.autorId === user.id && m.solicitanteId === user.id;
    if (!m || (!equipe && !minha)) throw new DomainError("Mensagem não encontrada.");
    if (m.apagadaEm) return;
    await tx.duvidaMensagem.update({ where: { id: m.id }, data: { texto: "", anexoId: null, anexoTipo: null, apagadaEm: new Date() } });
    await audit({ actorId: user.id, action: "duvida.apagar", entity: "User", entityId: m.solicitanteId, summary: `Apagou uma mensagem da conversa de dúvidas de ${m.solicitante.login}` }, tx);
  });
}

/** Corrige o texto da própria mensagem (a pessoa, as dela; cada um da equipe, as que ele mandou). O assistente não é editado. */
export async function editarDuvida(user: CurrentUser, mensagemId: string, texto: string) {
  if (user.suporte) throw new DomainError("Modo suporte: só visualização. Nada foi alterado.");
  const novo = texto.trim().slice(0, 2000);
  await db.$transaction(async (tx) => {
    const m = await tx.duvidaMensagem.findUnique({ where: { id: mensagemId }, select: { id: true, texto: true, autorId: true, bot: true, anexoId: true, apagadaEm: true, solicitanteId: true, solicitante: { select: { login: true } } } });
    if (!m || m.bot || m.apagadaEm || m.autorId !== user.id) throw new DomainError("Só quem escreveu pode editar a mensagem.");
    if (!novo && !m.anexoId) throw new DomainError("Escreva a mensagem ou apague-a.");
    if (novo === m.texto) return;
    await tx.duvidaMensagem.update({ where: { id: m.id }, data: { texto: novo, editadaEm: new Date() } });
    await audit({ actorId: user.id, action: "duvida.editar", entity: "User", entityId: m.solicitanteId, summary: `Editou uma mensagem da conversa de dúvidas de ${m.solicitante.login}` }, tx);
  });
}

/** A pessoa abriu a conversa no balão: grava a hora (a equipe vê "Visto" nas respostas até essa hora). */
export async function marcarDuvidasVistas(user: CurrentUser) {
  if (user.suporte) return; // modo suporte não marca nada no nome da pessoa
  await db.user.update({ where: { id: user.id }, data: { duvidasVistoEm: new Date() } });
}

/** Conversa de um usuário (para o balão e para a tela da equipe). */
export function conversa(solicitanteId: string) {
  return db.duvidaMensagem.findMany({
    where: { solicitanteId },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, texto: true, daEquipe: true, bot: true, anexoId: true, anexoTipo: true, createdAt: true, apagadaEm: true, editadaEm: true, autorId: true, autor: { select: { name: true } } },
  });
}

/**
 * Conversas para a equipe: uma linha por usuário, pendentes primeiro e depois a mais recente. "Pendente" = a última
 * mensagem é do usuário ou o assistente chamou a equipe; o que o assistente resolveu conta como respondida.
 */
export async function conversas() {
  const ultimas = await db.duvidaMensagem.findMany({
    distinct: ["solicitanteId"],
    orderBy: [{ solicitanteId: "asc" }, { createdAt: "desc" }],
    select: { solicitanteId: true, texto: true, daEquipe: true, bot: true, createdAt: true, solicitante: { select: { name: true, login: true, duvidasArquivadasEm: true } } },
  });
  // E27: arquivada = a equipe arquivou depois da última mensagem (mensagem nova desarquiva sozinha).
  const lista = ultimas.map((c) => {
    const arquivada = !!c.solicitante.duvidasArquivadasEm && c.solicitante.duvidasArquivadasEm >= c.createdAt;
    return { ...c, arquivada, pendente: !arquivada && (!c.daEquipe || c.bot === "chamou") };
  });
  return lista.sort((a, b) => Number(b.pendente) - Number(a.pendente) || b.createdAt.getTime() - a.createdAt.getTime());
}

/** Janela em que o navegador ainda avisa o que chegou enquanto estava parado (aba dormindo, notebook fechado). */
export const AVISO_JANELA_MIN = 10;
/** Folga na "última checagem": uma mensagem gravada por uma transação lenta pode aparecer um pouco depois da hora dela. */
export const AVISO_FOLGA_S = 20;

/**
 * Avisos de dúvida (E21) ainda não lidos e mais novos que `desde`, para o navegador mostrar como notificação do sistema.
 * Só a aba de suporte: nada de outros avisos do sino. `desde` vazio = só devolve a hora do servidor (primeira checagem).
 */
export async function novosAvisosDuvida(userId: string, desde: Date | null) {
  const agora = new Date();
  if (!desde) return { agora, itens: [] };
  const limite = new Date(agora.getTime() - AVISO_JANELA_MIN * 60_000);
  const itens = await db.notification.findMany({
    where: { userId, refType: "duvida", readAt: null, createdAt: { gt: desde > limite ? desde : limite } },
    orderBy: { createdAt: "asc" },
    take: 5,
    select: { id: true, title: true, body: true, link: true },
  });
  return { agora, itens };
}
