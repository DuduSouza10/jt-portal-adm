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
import { botaoDe, type Destino, eventoDe, publicoDe, type Alvo } from "./rules";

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

/**
 * Teste: manda o mesmo cartão (com a imagem) só no privado de quem está enviando, para ver como chega.
 * Não entra no histórico de comunicados (auditoria "comunicado.teste").
 */
export async function testarComunicado(user: CurrentUser, input: { titulo: string; texto: string; anexoId: string | null; destino?: Destino }) {
  const botao = botaoDe(input.destino ?? "inicio", feishuConfig().appUrl);
  if (!messagingConfig().app) throw new DomainError("O bot do Feishu não está configurado.");
  const eu = await db.user.findUnique({ where: { id: user.id }, select: { feishuOpenId: true } });
  if (!eu?.feishuOpenId) throw new DomainError("Seu usuário não está ligado ao Feishu. Entre uma vez pelo Login Feishu para receber o teste.");
  const imageKey = await imagemDoAnexo(user, input.anexoId);
  await db.$transaction(async (tx) => {
    await enqueue(tx, "comunicado.teste", [{ channel: "user", target: eu.feishuOpenId }], comunicadoCard(input.titulo, input.texto, imageKey, botao.url, botao.rotulo));
    await audit({ actorId: user.id, action: "comunicado.teste", entity: "Comunicado", summary: `Teste do comunicado "${input.titulo}" para si mesmo`.slice(0, 300) }, tx);
  });
}

async function imagemDoAnexo(user: CurrentUser, anexoId: string | null) {
  if (!anexoId) return null;
  const anexo = await db.anexo.findFirst({ where: { id: anexoId, donoId: user.id }, select: { data: true, mime: true } });
  if (!anexo || !anexo.mime.startsWith("image/")) throw new DomainError("Envie a imagem de novo.");
  return uploadImage(anexo.data, anexo.mime);
}

export async function enviarComunicado(
  user: CurrentUser,
  input: { regionalId: string | null; alvo: Alvo; titulo: string; texto: string; anexoId: string | null; destino?: Destino },
) {
  const botao = botaoDe(input.destino ?? "inicio", feishuConfig().appUrl);
  if (!messagingConfig().app) throw new DomainError("O bot do Feishu não está configurado.");
  const regional = input.regionalId ? await db.regional.findFirst({ where: { id: input.regionalId, active: true }, select: { code: true } }) : null;
  if (input.regionalId && !regional) throw new DomainError("Regional não encontrada.");
  const todos = await destinatarios(db, input.regionalId);
  const { grupos, pessoas } = publicoDe(todos, input.alvo);
  if (!grupos.length && !pessoas.length) throw new DomainError("Ninguém para receber: nenhuma base com grupo no Feishu e ninguém que entrou pelo Feishu.");

  const imageKey = await imagemDoAnexo(user, input.anexoId);

  const dest: Destination[] = [...grupos.map((target) => ({ channel: "chat" as const, target })), ...pessoas.map((target) => ({ channel: "user" as const, target }))];
  const onde = regional ? regional.code : "todas as regionais";
  // O id liga a auditoria às mensagens da fila (evento "comunicado:<id>"), para a tela mostrar para quem foi.
  const id = crypto.randomUUID();
  await db.$transaction(async (tx) => {
    await enqueue(tx, eventoDe(id), dest, comunicadoCard(input.titulo, input.texto, imageKey, botao.url, botao.rotulo));
    await audit(
      {
        actorId: user.id,
        action: "comunicado.enviar",
        entity: "Comunicado",
        entityId: id,
        summary: `Comunicado "${input.titulo}" para ${onde}: ${grupos.length} grupo(s) e ${pessoas.length} pessoa(s)`.slice(0, 300),
        data: { titulo: input.titulo, texto: input.texto, alvo: input.alvo, destino: input.destino ?? "inicio", regionalId: input.regionalId, comImagem: !!imageKey },
      },
      tx,
    );
  });
  return { grupos: grupos.length, pessoas: pessoas.length };
}

export type StatusEnvio = "PENDING" | "SENT" | "FAILED";
export type Destinatario = { nome: string; detalhe: string; tipo: "pessoa" | "grupo"; status: StatusEnvio; erro: string | null };

/**
 * Comunicados já enviados, do mais novo, com cada destinatário e a situação da mensagem (enviada, na fila, falhou).
 * O primeiro comunicado (antes do id) ficou com o evento "comunicado" puro: entra como o de auditoria sem id.
 */
export async function historico(limite = 20) {
  const logs = await db.auditLog.findMany({
    where: { action: "comunicado.enviar" },
    orderBy: { createdAt: "desc" },
    take: limite,
    select: { id: true, entityId: true, createdAt: true, data: true, actor: { select: { name: true } } },
  });
  const eventos = logs.map((l) => (l.entityId ? eventoDe(l.entityId) : "comunicado"));
  const fila = await db.feishuOutbox.findMany({ where: { event: { in: eventos } }, select: { event: true, channel: true, target: true, status: true, lastError: true } });
  const alvos = [...new Set(fila.map((f) => f.target).filter((t): t is string => !!t))];
  const [pessoas, bases] = await Promise.all([
    db.user.findMany({ where: { feishuOpenId: { in: alvos } }, select: { feishuOpenId: true, name: true, bases: { select: { base: { select: { code: true } } } } } }),
    db.base.findMany({ where: { feishuChatId: { in: alvos } }, select: { feishuChatId: true, code: true, name: true } }),
  ]);
  const pessoaDe = new Map(pessoas.map((p) => [p.feishuOpenId, p]));
  const baseDe = new Map(bases.map((b) => [b.feishuChatId, b]));
  return logs.map((l, i) => {
    const dados = (l.data ?? {}) as { titulo?: string; texto?: string; comImagem?: boolean };
    const destinatarios: Destinatario[] = fila
      .filter((f) => f.event === eventos[i])
      .map((f) => {
        const status = f.status as StatusEnvio;
        if (f.channel === "chat") {
          const b = baseDe.get(f.target);
          return { nome: b ? `${b.code} · ${b.name}` : (f.target ?? "?"), detalhe: "", tipo: "grupo" as const, status, erro: f.lastError };
        }
        const p = pessoaDe.get(f.target);
        return { nome: p?.name ?? (f.target ?? "?"), detalhe: p ? p.bases.map((b) => b.base.code).join(", ") : "", tipo: "pessoa" as const, status, erro: f.lastError };
      })
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const conta = (s: StatusEnvio) => destinatarios.filter((d) => d.status === s).length;
    return {
      id: l.id,
      quando: l.createdAt,
      quem: l.actor?.name ?? "—",
      titulo: dados.titulo ?? "",
      texto: dados.texto ?? "",
      comImagem: !!dados.comImagem,
      enviadas: conta("SENT"),
      naFila: conta("PENDING"),
      falhas: conta("FAILED"),
      destinatarios,
    };
  });
}
