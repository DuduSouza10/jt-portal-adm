import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { canSee } from "@/modules/solicitacoes/service";

/**
 * Fotos e áudios do chat (S25): mensagens do pedido e balão de dúvidas. Ficam 7 dias e são apagados
 * (a mensagem continua, com "anexo apagado"). A limpeza roda no agendador e também a cada envio, para
 * funcionar mesmo sem o agendador ligado.
 */
type Tx = Prisma.TransactionClient;

export const ANEXO_DIAS = 7;
/** Abaixo do limite de corpo da Vercel (4,5 MB). */
export const MAX_ANEXO_BYTES = 4 * 1024 * 1024;
const FOTOS = ["image/jpeg", "image/png", "image/webp"];
const AUDIOS = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac", "audio/x-m4a", "audio/wav"];
export type AnexoTipo = "foto" | "audio";

export function tipoDoMime(mime: string): AnexoTipo | null {
  const base = mime.split(";")[0].trim().toLowerCase();
  if (FOTOS.includes(base)) return "foto";
  if (AUDIOS.includes(base)) return "audio";
  return null;
}

export async function purgeAnexos(now = new Date()) {
  const r = await db.anexo.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - ANEXO_DIAS * 86_400_000) } } });
  return { deleted: r.count };
}

/** Guarda a foto/áudio de quem está enviando (ainda sem mensagem). */
export async function salvarAnexo(user: CurrentUser, file: File) {
  if (!file.size) throw new DomainError("Arquivo vazio.");
  if (file.size > MAX_ANEXO_BYTES) throw new DomainError("Arquivo muito grande (máx. 4 MB).");
  const tipo = tipoDoMime(file.type);
  if (!tipo) throw new DomainError("Envie uma foto (JPG, PNG ou WebP) ou um áudio.");
  await purgeAnexos();
  const a = await db.anexo.create({
    data: { donoId: user.id, mime: file.type.split(";")[0].trim().toLowerCase(), tamanho: file.size, data: new Uint8Array(await file.arrayBuffer()) },
    select: { id: true },
  });
  return { id: a.id, tipo };
}

/** Liga o anexo a uma mensagem: só o dono, e só se ainda não foi usado. Devolve o tipo (foto/áudio). */
export async function usarAnexo(tx: Tx, user: CurrentUser, anexoId: string | null | undefined): Promise<{ anexoId: string; anexoTipo: AnexoTipo } | null> {
  if (!anexoId) return null;
  const a = await tx.anexo.findUnique({ where: { id: anexoId }, select: { donoId: true, mime: true, _count: { select: { eventos: true, duvidas: true } } } });
  if (!a || a.donoId !== user.id || a._count.eventos + a._count.duvidas > 0) throw new DomainError("Anexo não encontrado. Envie de novo.");
  return { anexoId, anexoTipo: tipoDoMime(a.mime)! };
}

/** Pode ver o anexo? O dono; quem vê o pedido da mensagem; a pessoa da dúvida e a equipe que responde. */
export async function carregarAnexo(user: CurrentUser, id: string) {
  const a = await db.anexo.findUnique({
    where: { id },
    include: {
      eventos: { select: { solicitacao: { select: { base: true, almoxarifado: true } } } },
      duvidas: { select: { solicitanteId: true } },
    },
  });
  if (!a) return null;
  const ok =
    a.donoId === user.id ||
    a.eventos.some((e) => canSee(user, e.solicitacao)) ||
    a.duvidas.some((d) => d.solicitanteId === user.id || can(user, "duvidas.responder"));
  return ok ? a : null;
}
