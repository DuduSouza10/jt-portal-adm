import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { comunicadoCard } from "@/lib/feishu/cards";
import { feishuConfig } from "@/lib/feishu/config";
import { enqueue, type Destination } from "@/lib/feishu/outbox";
import { messagingConfig, uploadImage } from "@/lib/feishu/send";
import { publicoDe, type Alvo } from "./rules";

/**
 * E33: comunicado livre da equipe pelo bot do Feishu (ex.: "janela de solicitação aberta"). Vai para os grupos das
 * bases (Base.feishuChatId) e/ou no privado de quem já entrou pelo Feishu (User.feishuOpenId), de uma regional ou de
 * todas. Sai pela fila do Feishu (com novas tentativas) e fica na auditoria.
 */
export type { Alvo } from "./rules";

type Db = typeof db | Prisma.TransactionClient;

/** Grupos e pessoas que recebem, por regional (ou de todas, com `regionalId` nulo). */
export async function destinatarios(tx: Db, regionalId: string | null) {
  const regional = regionalId ? { regionalId } : {};
  const [bases, pessoas] = await Promise.all([
    tx.base.findMany({ where: { active: true, feishuChatId: { startsWith: "oc_" }, ...regional }, select: { feishuChatId: true } }),
    tx.user.findMany({
      where: { active: true, feishuOpenId: { not: null }, bases: { some: { base: { active: true, ...regional } } } },
      select: { feishuOpenId: true },
    }),
  ]);
  return { grupos: [...new Set(bases.map((b) => b.feishuChatId!))], pessoas: [...new Set(pessoas.map((p) => p.feishuOpenId!))] };
}

/** Quantos grupos e pessoas cada regional tem (para a tela mostrar antes de enviar). */
export async function resumoPorRegional() {
  const regionais = await db.regional.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
  return Promise.all(
    regionais.map(async (r) => {
      const d = await destinatarios(db, r.id);
      return { ...r, grupos: d.grupos.length, pessoas: d.pessoas.length };
    }),
  );
}

export async function enviarComunicado(
  user: CurrentUser,
  input: { regionalId: string | null; alvo: Alvo; titulo: string; texto: string; anexoId: string | null },
) {
  if (!messagingConfig().app) throw new DomainError("O bot do Feishu não está configurado.");
  const regional = input.regionalId ? await db.regional.findFirst({ where: { id: input.regionalId, active: true }, select: { code: true } }) : null;
  if (input.regionalId && !regional) throw new DomainError("Regional não encontrada.");
  const todos = await destinatarios(db, input.regionalId);
  const { grupos, pessoas } = publicoDe(todos, input.alvo);
  if (!grupos.length && !pessoas.length) throw new DomainError("Ninguém para receber: nenhuma base com grupo no Feishu e ninguém que entrou pelo Feishu.");

  let imageKey: string | null = null;
  if (input.anexoId) {
    const anexo = await db.anexo.findFirst({ where: { id: input.anexoId, donoId: user.id }, select: { data: true, mime: true } });
    if (!anexo || !anexo.mime.startsWith("image/")) throw new DomainError("Envie a imagem de novo.");
    imageKey = await uploadImage(anexo.data, anexo.mime);
  }

  const dest: Destination[] = [...grupos.map((target) => ({ channel: "chat" as const, target })), ...pessoas.map((target) => ({ channel: "user" as const, target }))];
  const onde = regional ? regional.code : "todas as regionais";
  await db.$transaction(async (tx) => {
    await enqueue(tx, "comunicado", dest, comunicadoCard(input.titulo, input.texto, imageKey, feishuConfig().appUrl));
    await audit(
      {
        actorId: user.id,
        action: "comunicado.enviar",
        entity: "FeishuOutbox",
        summary: `Comunicado "${input.titulo}" para ${onde}: ${grupos.length} grupo(s) e ${pessoas.length} pessoa(s)`.slice(0, 300),
        data: { titulo: input.titulo, texto: input.texto, alvo: input.alvo, regionalId: input.regionalId, comImagem: !!imageKey },
      },
      tx,
    );
  });
  return { grupos: grupos.length, pessoas: pessoas.length };
}
