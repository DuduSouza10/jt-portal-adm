"use server";

import { revalidatePath } from "next/cache";
import { requirePermission, requireUser } from "@/lib/auth/session";
import { firstIssue, runAction, type FormState } from "@/lib/action-result";
import { flushFeishuSoon } from "@/lib/feishu/flush";
import { reclamacaoSchema, respostaSchema } from "@/modules/reclamacoes/rules";
import { criarReclamacao, dispensarConvite, responderReclamacao } from "@/modules/reclamacoes/service";

export async function criarReclamacaoAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("reclamacao.criar", async () => {
    const parsed = reclamacaoSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { error: firstIssue(parsed.error) };
    await criarReclamacao(user, parsed.data);
    return { ok: true, message: "Recebemos a sua reclamação. Obrigado por ajudar a melhorar!" };
  });
  revalidatePath("/reclamacoes");
  return r;
}

export async function dispensarConviteAction() {
  await dispensarConvite(await requireUser());
}

export async function responderReclamacaoAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requirePermission("duvidas.responder");
  const r = await runAction("reclamacao.responder", async () => {
    const parsed = respostaSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { error: firstIssue(parsed.error) };
    await responderReclamacao(user, parsed.data);
    return { message: "Reclamação atualizada." };
  });
  if (!r.error) flushFeishuSoon();
  revalidatePath("/admin/reclamacoes");
  return r;
}
