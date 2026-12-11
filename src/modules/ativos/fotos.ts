import "server-only";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { can, canAccessBase, canAny } from "@/lib/permissions/check";
import { canSee, MAX_PHOTO_BYTES, PHOTO_TYPES } from "@/modules/solicitacoes/service";

/** Guarda a foto da plaqueta antes de confirmar a separação. Foto que não foi usada em 1 dia é apagada. */
export async function salvarFotoPlaqueta(user: CurrentUser, file: File) {
  if (!canAny(user, ["expedicao.separar", "ativos.operar"])) throw new DomainError("Você não tem permissão para isso.");
  if (!PHOTO_TYPES.includes(file.type)) throw new DomainError("A foto precisa ser JPG, PNG ou WEBP.");
  if (file.size > MAX_PHOTO_BYTES) throw new DomainError("Foto grande demais (máximo 3 MB).");
  await db.ativoFoto.deleteMany({ where: { ativoId: null, pendenciaId: null, createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
  return db.ativoFoto.create({ data: { mime: file.type, data: Buffer.from(await file.arrayBuffer()), createdById: user.id }, select: { id: true } });
}

/** Vê a foto quem vê o ativo (aba Ativos, dentro do alcance) ou o pedido em que ele foi enviado. */
export async function lerFotoPlaqueta(user: CurrentUser, id: string) {
  const f = await db.ativoFoto.findUnique({ where: { id }, include: { ativo: { include: { base: true } }, pendencia: { include: { base: true } } } });
  if (!f) return null;
  if (f.createdById === user.id || (f.ativo && can(user, "ativos.ver") && canAccessBase(user, f.ativo.base))) return f;
  if (f.pendencia && can(user, "ativos.operar") && canAccessBase(user, f.pendencia.base)) return f;
  const s = f.solicitacaoId ? await db.solicitacao.findUnique({ where: { id: f.solicitacaoId }, include: { base: true, almoxarifado: true } }) : null;
  return s && canSee(user, s) ? f : null;
}
