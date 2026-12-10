"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { firstIssue, runAction, type FormState } from "@/lib/action-result";
import { db } from "@/lib/db";
import { erroParaSeparar, normalizarPlaqueta } from "@/modules/ativos/rules";
import { cadastrarAtivoSchema } from "@/modules/ativos/schemas";
import { cadastrarAtivo } from "@/modules/ativos/service";

export type PlaquetaAchada =
  | { ok: true; plaqueta: string; tipoId: string; tipo: string; marca: string | null; modelo: string | null; base: string; responsavel: string | null }
  | { ok: false; error: string };

/** Quem separa leu uma plaqueta: mostra o ativo e se ele pode ser enviado. */
export async function buscarPlaquetaAction(lido: string): Promise<PlaquetaAchada> {
  await requirePermission("expedicao.separar");
  const plaqueta = normalizarPlaqueta(String(lido).slice(0, 300));
  const a = await db.ativo.findUnique({ where: { plaqueta }, include: { tipo: true, base: { select: { code: true } }, responsavel: { select: { name: true } } } });
  if (!a) return { ok: false, error: `A plaqueta ${plaqueta} não está cadastrada. Cadastre o ativo antes de separar.` };
  const erro = erroParaSeparar(a);
  if (erro) return { ok: false, error: erro };
  return { ok: true, plaqueta, tipoId: a.tipoId, tipo: a.tipo.nome, marca: a.marca, modelo: a.modelo, base: a.base.code, responsavel: a.responsavel?.name ?? null };
}

export async function cadastrarAtivoAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("ativos.operar");
  const p = cadastrarAtivoSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: firstIssue(p.error) };
  let id = "";
  const r = await runAction("ativo.cadastrar", async () => {
    id = (await cadastrarAtivo(user, p.data)).id;
  });
  if (r.error) return r;
  revalidatePath("/ativos");
  redirect(`/ativos/${id}`);
}
