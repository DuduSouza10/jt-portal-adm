import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { can } from "@/lib/permissions/check";
import { acessoValido, expiraEmDe, pedidoAberto, PEDIDO_MINUTOS, podeVerComo } from "./suporte-rules";

/** E31: Admin/Dev pede para ver o sistema como a pessoa. Ela recebe o aviso na tela e no sino. */
export async function pedirSuporte(suporte: CurrentUser, alvoId: string) {
  if (!can(suporte, "suporte.ver_como") || suporte.suporte) throw new DomainError("Não é possível ver o sistema desta pessoa.");
  const alvo = await db.user.findUnique({ where: { id: alvoId }, select: { id: true, name: true, active: true, profile: { select: { permissions: true } } } });
  if (!alvo || !podeVerComo(suporte, { id: alvo.id, active: alvo.active, permissions: alvo.profile.permissions })) throw new DomainError("Não é possível ver o sistema desta pessoa.");
  return db.$transaction(async (tx) => {
    const agora = new Date();
    // Um pedido por vez: o anterior (pedido ou liberado) deste suporte para esta pessoa acaba.
    await tx.suporteAcesso.updateMany({ where: { suporteId: suporte.id, alvoId, status: { in: ["PEDIDO", "LIBERADO"] } }, data: { status: "ENCERRADO", encerradoEm: agora } });
    const a = await tx.suporteAcesso.create({ data: { suporteId: suporte.id, alvoId } });
    await tx.notification.create({ data: { userId: alvoId, title: `${suporte.name} quer ver o seu sistema`, body: "Para te ajudar, só visualização. Abra o portal para liberar ou recusar.", link: "/", refType: "suporte", refId: a.id } });
    await audit({ actorId: suporte.id, action: "suporte.pedir", entity: "User", entityId: alvoId, summary: `Pediu para ver o sistema como ${alvo.name}` }, tx);
    return a;
  });
}

/** Pedido esperando a resposta da pessoa (o mais recente), ou acesso já liberado e valendo. */
export async function suporteDoAlvo(alvoId: string) {
  const agora = new Date();
  const lista = await db.suporteAcesso.findMany({
    where: { alvoId, OR: [{ status: "PEDIDO", createdAt: { gt: new Date(agora.getTime() - PEDIDO_MINUTOS * 60_000) } }, { status: "LIBERADO", expiraEm: { gt: agora } }] },
    orderBy: { createdAt: "desc" },
    include: { suporte: { select: { name: true } } },
  });
  const pedido = lista.find((a) => pedidoAberto(a, agora));
  const ativo = lista.find((a) => a.status === "LIBERADO");
  return {
    pedido: pedido ? { id: pedido.id, nome: pedido.suporte.name } : null,
    ativo: ativo ? { id: ativo.id, nome: ativo.suporte.name, expiraEm: ativo.expiraEm!.toISOString() } : null,
  };
}

/** A pessoa libera (por 30 minutos) ou recusa. */
export async function responderSuporte(alvo: CurrentUser, acessoId: string, liberar: boolean) {
  if (alvo.suporte) throw new DomainError("Modo suporte: só visualização. Nada foi alterado.");
  await db.$transaction(async (tx) => {
    const agora = new Date();
    const a = await tx.suporteAcesso.findUnique({ where: { id: acessoId } });
    if (!a || a.alvoId !== alvo.id || !pedidoAberto(a, agora)) throw new DomainError("Este pedido não está mais valendo.");
    await tx.suporteAcesso.update({ where: { id: a.id }, data: liberar ? { status: "LIBERADO", respondidoEm: agora, expiraEm: expiraEmDe(agora) } : { status: "RECUSADO", respondidoEm: agora } });
    await tx.notification.create({ data: { userId: a.suporteId, title: liberar ? `${alvo.name} liberou o acesso de suporte` : `${alvo.name} recusou o acesso de suporte`, body: liberar ? "Vale por 30 minutos, só visualização." : "Você pode pedir de novo se precisar.", link: `/admin/usuarios/${alvo.id}`, refType: "suporte", refId: a.id } });
    await audit({ actorId: alvo.id, action: liberar ? "suporte.liberar" : "suporte.recusar", entity: "User", entityId: alvo.id, summary: liberar ? "Liberou o acesso de suporte por 30 minutos" : "Recusou o acesso de suporte" }, tx);
  });
}

/** Encerra o acesso: pela pessoa (a qualquer hora) ou por quem pediu (ao sair do modo suporte). */
export async function encerrarSuporte(userId: string, acessoId: string) {
  await db.$transaction(async (tx) => {
    const a = await tx.suporteAcesso.findUnique({ where: { id: acessoId } });
    if (!a || (a.alvoId !== userId && a.suporteId !== userId) || (a.status !== "LIBERADO" && a.status !== "PEDIDO")) return;
    await tx.suporteAcesso.update({ where: { id: a.id }, data: { status: "ENCERRADO", encerradoEm: new Date() } });
    await audit({ actorId: userId, action: "suporte.encerrar", entity: "User", entityId: a.alvoId, summary: "Encerrou o acesso de suporte" }, tx);
  });
}

/** Último pedido deste suporte para esta pessoa (para a tela do usuário). */
export async function ultimoSuporte(suporteId: string, alvoId: string) {
  return db.suporteAcesso.findFirst({ where: { suporteId, alvoId }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, createdAt: true, expiraEm: true } });
}

/** Confere antes de pôr o cookie do modo suporte. */
export async function podeEntrar(suporte: CurrentUser, acessoId: string) {
  const a = await db.suporteAcesso.findUnique({ where: { id: acessoId } });
  if (!a || !can(suporte, "suporte.ver_como") || !acessoValido(a, suporte.id, new Date())) throw new DomainError("O acesso não está liberado.");
  await audit({ actorId: suporte.id, action: "suporte.entrar", entity: "User", entityId: a.alvoId, summary: "Entrou no modo suporte (só visualização)" });
  return a;
}
