"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission, requireUser, SUPORTE_COOKIE } from "@/lib/auth/session";
import { runAction, type FormState } from "@/lib/action-result";
import { encerrarSuporte, pedirSuporte, podeEntrar, responderSuporte } from "@/modules/acessos/suporte.service";

/** E31 — Admin/Dev: pede para ver o sistema como a pessoa. */
export async function pedirSuporteAction(alvoId: string): Promise<FormState> {
  const me = await requirePermission("suporte.ver_como");
  const r = await runAction("suporte.pedir", async () => void (await pedirSuporte(me, alvoId)));
  revalidatePath(`/admin/usuarios/${alvoId}`);
  return r;
}

/** E31 — Admin/Dev: entra no modo suporte (só depois que a pessoa liberou). */
export async function entrarSuporteAction(acessoId: string): Promise<FormState> {
  const me = await requirePermission("suporte.ver_como");
  const r = await runAction("suporte.entrar", async () => {
    const a = await podeEntrar(me, acessoId);
    (await cookies()).set(SUPORTE_COOKIE, a.id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: a.expiraEm! });
  });
  if (r.error) return r;
  redirect("/");
}

/** E31 — a pessoa libera ou recusa o pedido. */
export async function responderSuporteAction(acessoId: string, liberar: boolean): Promise<FormState> {
  const me = await requireUser({ allowPendingPasswordChange: true });
  return runAction("suporte.responder", () => responderSuporte(me, acessoId, liberar));
}

/** E31 — encerra o acesso (a pessoa, quando quiser; ou quem pediu, pela tela do usuário). */
export async function encerrarSuporteAction(acessoId: string): Promise<FormState> {
  const me = await requireUser({ allowPendingPasswordChange: true });
  return runAction("suporte.encerrar", () => encerrarSuporte(me.id, acessoId));
}
