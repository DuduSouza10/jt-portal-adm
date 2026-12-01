import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { getPedidoSettings } from "@/lib/settings";
import { avisosDoPedido, isExempt } from "@/modules/solicitacoes/limites.service";
import { formatNumber } from "@/modules/solicitacoes/rules";
import { detectarIntencao, responder, type Contexto, type Resposta } from "./bot";

/**
 * Assistente das Dúvidas (E26) com banco: monta a situação real da pessoa (bases, ciclo, pedido em andamento,
 * último pedido) e decide se o assistente responde ou fica quieto. Regras do texto em bot.ts.
 */

type Tx = Prisma.TransactionClient;

/** Conversa com a equipe há pouco (ou chamado aberto): o assistente não se mete. */
export const SILENCIO_HORAS = 4;
/** Bases olhadas para explicar o "não consigo pedir" (supervisor com muitas bases: só as primeiras). */
const MAX_BASES = 5;

/**
 * O assistente deve responder agora? Não, se a equipe já está na conversa: o último contato humano da equipe
 * foi há menos de SILENCIO_HORAS, ou o assistente já chamou a equipe e ninguém respondeu ainda.
 */
export function assistenteFicaQuieto(historico: { daEquipe: boolean; bot: string | null; createdAt: Date }[], agora: Date) {
  const ultimo = [...historico].reverse().find((m) => (m.daEquipe && !m.bot) || m.bot === "chamou");
  if (!ultimo) return false;
  if (ultimo.bot === "chamou") return true;
  return agora.getTime() - ultimo.createdAt.getTime() < SILENCIO_HORAS * 3_600_000;
}

/** Situação da pessoa para o assistente. */
export async function contexto(tx: Tx, user: CurrentUser, agora = new Date()): Promise<Contexto> {
  const bases = await tx.base.findMany({
    where: { id: { in: user.bases.map((b) => b.id) }, type: { in: ["BASE", "FRANQUIA"] }, active: true },
    orderBy: { code: "asc" },
    take: MAX_BASES,
    select: { id: true, code: true, type: true },
  });
  const cfg = await getPedidoSettings();
  const situacoes = [];
  for (const b of bases) {
    const tipoBase = b.type as "BASE" | "FRANQUIA";
    const a = await avisosDoPedido(tx, { ...b, type: tipoBase }, tipoBase === "FRANQUIA" ? "LACRES" : undefined, cfg, agora);
    situacoes.push({ code: b.code, tipo: tipoBase, emAndamento: a.emAndamento, cicloAte: a.cicloAte, foraDoDia: a.foraDoDia, jaFez: a.jaFez });
  }
  const select = { id: true, number: true, status: true, statusChangedAt: true, decisionNote: true, base: { select: { code: true } } } as const;
  const ultimo =
    (await tx.solicitacao.findFirst({ where: { createdById: user.id }, orderBy: { createdAt: "desc" }, select })) ??
    (bases.length ? await tx.solicitacao.findFirst({ where: { baseId: { in: bases.map((b) => b.id) } }, orderBy: { createdAt: "desc" }, select }) : null);
  return {
    nome: user.name,
    tipo: bases.some((b) => b.type === "FRANQUIA") ? "FRANQUIA" : bases.length ? "BASE" : null,
    bases: situacoes,
    isento: isExempt(user),
    podeEscolherBases: can(user, "bases.escolher"),
    ultimoPedido: ultimo
      ? { id: ultimo.id, numero: formatNumber(ultimo.number), status: ultimo.status, baseCode: ultimo.base.code, desde: ultimo.statusChangedAt, motivo: ultimo.decisionNote }
      : null,
    agora,
  };
}

/**
 * Resposta do assistente para a mensagem que acabou de chegar, ou null se ele deve ficar quieto (a equipe já
 * está na conversa). Mensagem só com foto/áudio: o assistente não entende, então chama a equipe.
 */
export async function respostaDoAssistente(tx: Tx, user: CurrentUser, texto: string, agora = new Date()): Promise<Resposta | null> {
  const historico = await tx.duvidaMensagem.findMany({
    where: { solicitanteId: user.id, createdAt: { lt: agora } },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { daEquipe: true, bot: true, createdAt: true },
  });
  if (assistenteFicaQuieto(historico.reverse(), agora)) return null;
  return responder(detectarIntencao(texto), await contexto(tx, user, agora));
}
