import "server-only";
import { randomUUID } from "node:crypto";
import { apagarArquivos, guardarArquivo, lerArquivo, temArmazenamento } from "@/lib/arquivos";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { can, canAccessBase, canAny } from "@/lib/permissions/check";
import { canSee, MAX_PHOTO_BYTES, PHOTO_TYPES } from "@/modules/solicitacoes/service";
import { tirarFotos } from "./tirar-fotos";
import type { FotoCadastro } from "./rules";

/** Guarda a foto da plaqueta antes de confirmar a separação. Foto que não foi usada em 1 dia é apagada. */
export async function salvarFotoPlaqueta(user: CurrentUser, file: File, tipo: FotoCadastro | null = null) {
  if (!canAny(user, ["expedicao.separar", "ativos.operar"])) throw new DomainError("Você não tem permissão para isso.");
  if (!PHOTO_TYPES.includes(file.type)) throw new DomainError("A foto precisa ser JPG, PNG ou WEBP.");
  if (file.size > MAX_PHOTO_BYTES) throw new DomainError("Foto grande demais (máximo 3 MB).");
  await apagarArquivos(await tirarFotos(db, { ativoId: null, pendenciaId: null, createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } }));

  const bytes = new Uint8Array(await file.arrayBuffer());
  const dados = { mime: file.type, createdById: user.id, tipo };
  if (!temArmazenamento()) {
    // Na produção, melhor recusar a foto do que encher o banco sem ninguém perceber.
    if (process.env.VERCEL_ENV === "production") throw new DomainError("O armazenamento de fotos não está configurado. Avise o Admin.");
    return db.ativoFoto.create({ data: { ...dados, data: bytes }, select: { id: true } });
  }
  const caminho = `fotos/${randomUUID()}.${file.type.split("/")[1]}`;
  await guardarArquivo(caminho, bytes, file.type);
  try {
    return await db.ativoFoto.create({ data: { ...dados, caminho }, select: { id: true } });
  } catch (e) {
    await apagarArquivos([caminho]);
    throw e;
  }
}

/** Vê a foto quem vê o ativo (aba Ativos, dentro do alcance) ou o pedido em que ele foi enviado. */
async function fotoPermitida(user: CurrentUser, id: string) {
  const f = await db.ativoFoto.findUnique({ where: { id }, include: { ativo: { include: { base: true } }, pendencia: { include: { base: true } } } });
  if (!f) return null;
  if (f.createdById === user.id || (f.ativo && can(user, "ativos.ver") && canAccessBase(user, f.ativo.base))) return f;
  if (f.pendencia && can(user, "ativos.operar") && canAccessBase(user, f.pendencia.base)) return f;
  const s = f.solicitacaoId ? await db.solicitacao.findUnique({ where: { id: f.solicitacaoId }, include: { base: true, almoxarifado: true } }) : null;
  return s && canSee(user, s) ? f : null;
}

export async function lerFotoPlaqueta(user: CurrentUser, id: string) {
  const f = await fotoPermitida(user, id);
  if (!f) return null;
  const bytes = f.caminho ? await lerArquivo(f.caminho) : f.data;
  return bytes && { mime: f.mime, bytes: new Uint8Array(bytes) };
}
