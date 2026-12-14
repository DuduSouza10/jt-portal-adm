"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, requireUser } from "@/lib/auth/session";
import { runAction, type FormState } from "@/lib/action-result";
import { flushFeishuSoon } from "@/lib/feishu/flush";
import { apagarDuvida, arquivarDuvida, editarDuvida, AVISO_FOLGA_S, marcarDuvidasVistas, conversa, enviarDuvida, novosAvisosDuvida, responderDuvida } from "@/modules/duvidas/service";

/** Balão: a conversa do próprio usuário. */
export async function minhaConversaAction() {
  const user = await requireUser();
  const msgs = await conversa(user.id);
  await marcarDuvidasVistas(user);
  return msgs.map((m) => ({ id: m.id, texto: m.texto, daEquipe: m.daEquipe, bot: m.bot, anexoId: m.anexoId, anexoTipo: m.anexoTipo, autor: m.autor?.name ?? null, em: m.createdAt.toISOString(), apagada: !!m.apagadaEm, editada: !!m.editadaEm, minha: !m.daEquipe && m.autorId === user.id }));
}

/** Balão: manda uma dúvida. */
export async function enviarDuvidaAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("duvida.enviar", () => enviarDuvida(user, String(form.get("texto") ?? ""), String(form.get("anexoId") ?? "") || undefined));
  if (!r.error) flushFeishuSoon();
  return r;
}

/** Tela da equipe: responde a conversa de um usuário. */
export async function responderDuvidaAction(solicitanteId: string, _: FormState, form: FormData): Promise<FormState> {
  const actor = await requirePermission("duvidas.responder");
  const r = await runAction("duvida.responder", () => responderDuvida(actor, solicitanteId, String(form.get("texto") ?? ""), String(form.get("anexoId") ?? "") || undefined));
  if (!r.error) flushFeishuSoon();
  revalidatePath("/admin/duvidas");
  return r;
}

/** Corrige a própria mensagem (balão e tela da equipe). */
export async function editarDuvidaAction(mensagemId: string, texto: string): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("duvida.editar", () => editarDuvida(user, String(mensagemId), String(texto ?? "")));
  revalidatePath("/admin/duvidas");
  return r;
}

/** Apaga uma mensagem (a pessoa, as próprias; a equipe, qualquer uma). */
export async function apagarDuvidaAction(mensagemId: string): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("duvida.apagar", () => apagarDuvida(user, mensagemId));
  revalidatePath("/admin/duvidas");
  return r;
}

/** Tela da equipe: arquiva ou desarquiva a conversa (E27). */
export async function arquivarDuvidaAction(solicitanteId: string, arquivar: boolean) {
  const actor = await requirePermission("duvidas.responder");
  await runAction("duvida.arquivar", () => arquivarDuvida(actor, solicitanteId, arquivar));
  revalidatePath("/admin/duvidas");
}

/**
 * Navegador: o que chegou de dúvida desde a última checagem (notificação do sistema, só para o suporte).
 * Devolve a hora do servidor (menos uma folga) para a próxima checagem, assim o relógio do computador não importa.
 */
export async function novosAvisosDuvidaAction(desde: string | null) {
  const user = await requireUser();
  const d = desde ? new Date(desde) : null;
  const r = await novosAvisosDuvida(user.id, d && !Number.isNaN(d.getTime()) ? d : null);
  return { desde: new Date(r.agora.getTime() - AVISO_FOLGA_S * 1000).toISOString(), itens: r.itens };
}
