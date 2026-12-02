import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";

/**
 * E28: quem está "Aguardando liberação" informa a própria base (o departamento do Feishu pode estar errado).
 * A base informada troca a que veio do Feishu e os administradores são avisados para aprovar.
 */
export async function informarBase(user: CurrentUser, baseId: string) {
  if (user.profile.key !== "aguardando") throw new DomainError("Seu acesso já foi liberado.");
  await db.$transaction(async (tx) => {
    const base = await tx.base.findFirst({ where: { id: baseId, active: true, type: { in: ["BASE", "FRANQUIA"] } }, select: { id: true, code: true, name: true } });
    if (!base) throw new DomainError("Escolha a sua base.");
    await tx.userBase.deleteMany({ where: { userId: user.id } });
    await tx.userBase.create({ data: { userId: user.id, baseId: base.id } });
    const admins = await tx.user.findMany({ where: { active: true, profile: { scope: "GLOBAL", permissions: { has: "usuarios.editar" } } }, select: { id: true } });
    if (admins.length)
      await tx.notification.createMany({
        data: admins.map((a) => ({
          userId: a.id,
          title: `${user.name} informou a base`,
          body: `Base informada: ${base.code} · ${base.name}. Aguardando liberação.`.slice(0, 300),
          link: `/admin/usuarios/${user.id}`,
          refType: "usuario",
          refId: user.id,
        })),
      });
    await audit({ actorId: user.id, action: "usuario.informarBase", entity: "User", entityId: user.id, summary: `${user.login} informou a base ${base.code} (aguardando liberação)` }, tx);
  });
}

/** Bases que a pessoa pode escolher (ativas, base ou franquia). */
export function basesParaInformar() {
  return db.base.findMany({ where: { active: true, type: { in: ["BASE", "FRANQUIA"] } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
}

/** E29: o aviso "Sua base está certa?" aparece para quem é de base/franquia, já liberado, e ainda não respondeu. */
export async function precisaConfirmarBase(user: CurrentUser) {
  // Quem ainda tem que trocar a senha vê o aviso depois (senão ele cobre a tela de trocar senha e a resposta não grava).
  if (user.mustChangePassword || user.profile.key === "aguardando" || !["BASE", "FRANQUIA"].includes(user.scope) || user.bases.length === 0) return false;
  const u = await db.user.findUnique({ where: { id: user.id }, select: { baseConfirmadaEm: true } });
  return !!u && !u.baseConfirmadaEm;
}

/** E29: a pessoa respondeu o aviso. Base certa: só grava. Base errada: a mensagem vai para a equipe nas Dúvidas. */
export async function responderConfirmacaoBase(user: CurrentUser, certa: boolean, correta: string) {
  const bases = user.bases.map((b) => `${b.code} · ${b.name}`).join(", ");
  if (!certa) {
    const qual = correta.trim().slice(0, 200);
    if (qual.length < 2) throw new DomainError("Informe qual é a sua base.");
    const { enviarDuvida } = await import("@/modules/duvidas/service");
    await enviarDuvida(user, `Minha base está errada no portal. Está cadastrada: ${bases}. A minha base é: ${qual}.`);
  }
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { baseConfirmadaEm: new Date() } });
    await audit({ actorId: user.id, action: "usuario.confirmarBase", entity: "User", entityId: user.id, summary: certa ? `${user.login} confirmou a base (${bases})` : `${user.login} disse que a base está errada (${bases}): "${correta.trim().slice(0, 100)}"` }, tx);
  });
}
