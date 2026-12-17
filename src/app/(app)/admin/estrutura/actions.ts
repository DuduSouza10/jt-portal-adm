"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { firstIssue, runAction, type FormState } from "@/lib/action-result";
import { formToObject } from "@/lib/form";
import { BASE_TYPE_LABEL, baseSchema, regionalSchema } from "@/modules/estrutura/schemas";
import { ativarBases, deleteBase, excluirBases, saveBase, saveRegional } from "@/modules/estrutura/service";

export async function saveRegionalAction(id: string | null, _: FormState, form: FormData): Promise<FormState> {
  const actor = await requirePermission("estrutura.editar");
  const parsed = regionalSchema.safeParse(formToObject(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const result = await runAction("regional.salvar", () => saveRegional(actor, id, parsed.data).then(() => undefined), {
    uniqueMessage: "Já existe uma regional com essa sigla.",
  });
  if (result.error) return result;
  revalidatePath("/admin/estrutura");
  redirect("/admin/estrutura");
}

export async function saveBaseAction(id: string | null, _: FormState, form: FormData): Promise<FormState> {
  const actor = await requirePermission("estrutura.editar");
  const parsed = baseSchema.safeParse(formToObject(form));
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const result = await runAction("base.salvar", () => saveBase(actor, id, parsed.data).then(() => undefined), {
    uniqueMessage: "Já existe uma base com essa sigla.",
  });
  if (result.error) return result;
  revalidatePath("/admin/estrutura");
  redirect("/admin/estrutura");
}

/** E36: cria a base ou franquia sem sair do cadastro do usuário. Devolve a base criada para já ficar marcada. */
export async function criarBaseRapidaAction(input: { code: string; name: string; regionalId: string; type: "BASE" | "FRANQUIA" }) {
  const actor = await requirePermission("estrutura.editar");
  const parsed = baseSchema.safeParse({ code: input.code, name: input.name, regionalId: input.regionalId, type: input.type === "FRANQUIA" ? "FRANQUIA" : "BASE", active: "on" });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  // Sigla repetida: diz onde ela está, porque a lista do usuário não mostra as desativadas nem as de outro tipo.
  const existe = await db.base.findUnique({ where: { code: parsed.data.code }, select: { code: true, type: true, active: true, regional: { select: { code: true } } } });
  if (existe) return { error: `A sigla ${existe.code} já existe em ${existe.regional.code} como ${BASE_TYPE_LABEL[existe.type]}${existe.active ? "" : " (desativada)"}. Confira em Regionais e bases.` };
  let id = "";
  const r = await runAction(
    "base.salvar",
    async () => {
      id = await saveBase(actor, null, parsed.data);
    },
    { uniqueMessage: "Já existe uma base com essa sigla." },
  );
  if (r.error) return { error: r.error };
  revalidatePath("/admin/estrutura");
  return { base: { id, code: parsed.data.code, name: parsed.data.name, type: parsed.data.type, regionalId: parsed.data.regionalId } };
}

/** Exclui a base de vez (só sem histórico; senão a mensagem pede para desativar). */
export async function deleteBaseAction(id: string): Promise<FormState> {
  const actor = await requirePermission("estrutura.editar");
  const r = await runAction("base.excluir", async () => {
    await deleteBase(actor, id);
  });
  if (r.error) return r;
  revalidatePath("/admin/estrutura");
  redirect("/admin/estrutura");
}

/** Seleção em massa: exclui as sem histórico; as com histórico voltam na lista para desativar. */
export async function excluirBasesAction(ids: string[]) {
  const actor = await requirePermission("estrutura.editar");
  let resultado: Awaited<ReturnType<typeof excluirBases>> | null = null;
  const r = await runAction("base.excluir-massa", async () => {
    resultado = await excluirBases(actor, ids);
  });
  revalidatePath("/admin/estrutura");
  return { ...r, resultado: resultado as Awaited<ReturnType<typeof excluirBases>> | null };
}

/** Seleção em massa: desativa (ou reativa) as bases. */
export async function ativarBasesAction(ids: string[], active: boolean) {
  const actor = await requirePermission("estrutura.editar");
  const r = await runAction("base.ativar-massa", async () => {
    await ativarBases(actor, ids, active);
  });
  revalidatePath("/admin/estrutura");
  return r;
}
