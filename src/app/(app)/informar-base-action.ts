"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { runAction, type FormState } from "@/lib/action-result";
import { informarBase, responderConfirmacaoBase } from "@/modules/acessos/informar-base.service";

/** E28: quem está aguardando liberação informa a própria base. Só vale para o perfil "aguardando" (checado no service). */
export async function informarBaseAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("usuario.informarBase", async () => {
    await informarBase(user, String(form.get("baseId") ?? ""));
    return { ok: true, message: "Base informada. Agora é só aguardar a liberação." };
  });
  revalidatePath("/");
  return r;
}

/** E29: resposta do aviso "Sua base está certa?". */
export async function confirmarBaseAction(certa: boolean, _: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await runAction("usuario.confirmarBase", () => responderConfirmacaoBase(user, certa, { baseId: String(form.get("baseId") ?? "") || undefined, nova: String(form.get("nova") ?? "") }));
  revalidatePath("/", "layout");
  return r;
}
