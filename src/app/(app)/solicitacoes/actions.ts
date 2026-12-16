"use server";

import { liberarNovoPedido } from "@/modules/solicitacoes/limites.service";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission, requireUser } from "@/lib/auth/session";
import { firstIssue, runAction, type FormState } from "@/lib/action-result";
import {
  aprovarSchema,
  adicionarItemSchema,
  cancelarItemSchema,
  excluirItemSchema,
  comentarioSchema,
  criarSchema,
  editarQuantidadeSchema,
  motivoSchema,
  separarSchema,
  textoSchema,
  voltarSchema,
  transferirSchema,
} from "@/modules/solicitacoes/schemas";
import * as svc from "@/modules/solicitacoes/service";
import { flushFeishuSoon } from "@/lib/feishu/flush";
import { getPedidoSettings, savePedidoSettings } from "@/lib/settings";

const form = (f: FormData) => Object.fromEntries(f);

/** Depois de toda mudança: atualiza as telas e manda já os avisos do Feishu que a mudança gerou. */
function refresh(id?: string) {
  flushFeishuSoon();
  revalidatePath("/solicitacoes");
  revalidatePath("/separacao");
  revalidatePath("/expedicao");
  if (id) revalidatePath(`/solicitacoes/${id}`);
}

export async function criarAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.criar");
  const p = criarSchema.safeParse(form(f));
  if (!p.success) return svc.registrarRecusa(user, String(f.get("baseId") ?? ""), firstIssue(p.error));
  let id = "";
  const r = await runAction("solicitacao.criar", async () => {
    id = (await svc.criar(user, p.data)).id;
  });
  if (r.error) return svc.registrarRecusa(user, p.data.baseId, r.error);
  refresh();
  redirect(`/solicitacoes/${id}?nova=1`);
}

export async function aprovarAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.aprovar");
  const p = aprovarSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.aprovar", () => svc.aprovar(user, p.data));
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Aprovada. O estoque foi reservado." };
}

export async function cancelarItemAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.aprovar");
  const p = cancelarItemSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.cancelarItem", () => svc.cancelarItem(user, p.data));
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Item cancelado. Quem pediu foi avisado." };
}

/** S33: quem fez o pedido exclui um item enquanto aguarda aprovação. */
export async function excluirItemAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.criar");
  const p = excluirItemSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.excluirItem", () => svc.excluirItem(user, p.data));
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Item excluído do pedido." };
}

/** S33: quem fez o pedido adiciona um item enquanto aguarda aprovação. */
export async function adicionarItemAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.criar");
  const p = adicionarItemSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.adicionarItem", () => svc.adicionarItem(user, p.data));
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Item adicionado ao pedido." };
}

export async function editarQuantidadeAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.aprovar");
  const p = editarQuantidadeSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.editarQuantidade", () => svc.editarQuantidade(user, p.data));
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Quantidade alterada." };
}

export async function recusarAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.aprovar");
  const p = motivoSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.recusar", () => svc.recusar(user, p.data.id, p.data.reason));
  if (!r.error) refresh(p.data.id);
  return r;
}

export async function cancelarAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = motivoSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.cancelar", () => svc.cancelar(user, p.data.id, p.data.reason));
  if (!r.error) refresh(p.data.id);
  return r;
}

export async function receberAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.criar");
  const p = textoSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.receber", () => svc.receber(user, p.data.id, p.data.text));
  if (!r.error) refresh(p.data.id);
  return r;
}

export async function comentarAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requireUser();
  const p = comentarioSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.comentar", () => svc.comentar(user, p.data.id, p.data.text, p.data.anexoId));
  if (!r.error) {
    flushFeishuSoon(); // sem isto a mensagem só saía do sistema no próximo evento de outro pedido
    revalidatePath(`/solicitacoes/${p.data.id}`);
  }
  return r;
}

export async function iniciarSeparacaoAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("expedicao.separar");
  const id = String(f.get("id") ?? "");
  const r = await runAction("solicitacao.iniciarSeparacao", () => svc.iniciarSeparacao(user, id));
  if (!r.error) refresh(id);
  return r;
}

export async function separarAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("expedicao.separar");
  const p = separarSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.separar", () => svc.separar(user, p.data));
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Separada. Já aparece na fila da expedição." };
}

/** S16: libera um pedido novo para a base (o anterior continua em andamento). */
export async function liberarNovoPedidoAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.liberar");
  const id = String(f.get("id") ?? "");
  const r = await runAction("solicitacao.liberar-novo", () => liberarNovoPedido(user, id));
  if (!r.error) refresh(id);
  return r.error ? r : { ok: true, message: "Liberado: a base já pode fazer um novo pedido." };
}

/** S25: volta o pedido para uma etapa anterior (Admin/Dev). */
export async function voltarEtapaAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.liberar");
  const p = voltarSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.voltar", async () => {
    await svc.voltarEtapa(user, p.data);
  });
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Etapa desfeita. Quem precisa refazer foi avisado." };
}

/** S26: passa o pedido (aguardando aprovação) para outra base, de qualquer regional (Admin/Dev). */
export async function transferirAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("solicitacoes.liberar");
  const p = transferirSchema.safeParse(form(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("solicitacao.transferir", async () => {
    await svc.transferirAlmoxarifado(user, p.data);
  });
  if (!r.error) refresh(p.data.id);
  return r.error ? r : { ok: true, message: "Pedido transferido: agora é atendido pelo outro almoxarifado." };
}

/** Chat do pedido: corrige a própria mensagem. */
export async function editarComentarioAction(eventoId: string, texto: string): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("solicitacao.editarMensagem", () => svc.editarComentario(user, String(eventoId), String(texto ?? "")));
  revalidatePath("/solicitacoes", "layout");
  return r;
}

/** Chat do pedido: apaga a mensagem (a própria; Admin/Dev, qualquer uma). */
export async function apagarComentarioAction(eventoId: string): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("solicitacao.apagarMensagem", () => svc.apagarComentario(user, String(eventoId)));
  revalidatePath("/solicitacoes", "layout");
  return r;
}

/** Liga ou desliga a trava de estoque dos pedidos (S11) de uma regional. Quem pode editar as configurações. */
export async function alternarTravaEstoqueAction(regionalId: string, ligada: boolean): Promise<FormState> {
  const user = await requirePermission("configuracoes.editar");
  const r = await runAction("configuracao.pedidos", async () => {
    const cfg = await getPedidoSettings();
    const id = String(regionalId);
    const semTrava = ligada ? cfg.semTrava.filter((x) => x !== id) : [...new Set([...cfg.semTrava, id])];
    await savePedidoSettings(user, { ...cfg, semTrava });
  });
  revalidatePath("/solicitacoes", "layout");
  revalidatePath("/admin/configuracoes");
  return r;
}
