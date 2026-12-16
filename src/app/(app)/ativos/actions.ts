"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { firstIssue, runAction, type FormState } from "@/lib/action-result";
import { db } from "@/lib/db";
import { erroParaSeparar, normalizarPlaqueta, plaquetaValida } from "@/modules/ativos/rules";
import { situacaoDasPlaquetas } from "@/modules/ativos/queries";
import { cadastrarAtivoSchema, editarAtivoSchema, importarAtivosSchema } from "@/modules/ativos/schemas";
import { apagarAtivo, cadastrarAtivo, descartarPendencia, editarAtivo, importarAtivos, type ResultadoImportacao } from "@/modules/ativos/service";

export type PlaquetaAchada =
  | { ok: true; plaqueta: string; tipoId: string; tipo: string; marca: string | null; modelo: string | null; base: string; responsavel: string | null }
  | { ok: false; error: string; /** Não existe no sistema: dá para cadastrar ali mesmo (A9). */ cadastrar?: string };

/** Quem separa leu uma plaqueta: mostra o ativo e se ele pode ser enviado. */
export async function buscarPlaquetaAction(lido: string): Promise<PlaquetaAchada> {
  await requirePermission("expedicao.separar");
  const plaqueta = normalizarPlaqueta(String(lido).slice(0, 300));
  const a = await db.ativo.findUnique({ where: { plaqueta }, include: { tipo: true, base: { select: { code: true } }, responsavel: { select: { name: true } } } });
  if (!a) return { ok: false, error: `A plaqueta ${plaqueta} não está cadastrada. Cadastre o ativo antes de separar.`, ...(plaquetaValida(plaqueta) && { cadastrar: plaqueta }) };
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

/** A9: cadastro sem sair da separação do pedido. Devolve o resultado em vez de abrir a ficha. */
export async function cadastrarNaSeparacaoAction(f: FormData): Promise<FormState> {
  const user = await requirePermission("ativos.operar");
  const p = cadastrarAtivoSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("ativo.cadastrar", async () => void (await cadastrarAtivo(user, { ...p.data, pendenciaId: null })));
  if (r.error) return r;
  revalidatePath("/ativos");
  return { ok: true };
}

/** A9: corrige os dados na ficha do ativo. */
export async function editarAtivoAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await requirePermission("ativos.operar");
  const p = editarAtivoSchema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("ativo.editar", () => editarAtivo(user, p.data));
  if (r.error) return r;
  revalidatePath(`/ativos/${p.data.id}`);
  revalidatePath("/ativos");
  return { ok: true, message: "Dados do ativo salvos." };
}

/** Importação: onde cada plaqueta da planilha já está. */
export async function conferirPlaquetasAction(plaquetas: string[]) {
  await requirePermission("ativos.operar");
  if (!Array.isArray(plaquetas)) return [];
  const lista = [...new Set(plaquetas.slice(0, 2000).map((p) => normalizarPlaqueta(String(p).slice(0, 40))))];
  return (await situacaoDasPlaquetas(lista)).map((a) => ({ plaqueta: a.plaqueta, status: a.status, baseId: a.baseId, base: a.base.code, tipo: a.tipo.nome, temFoto: a._count.fotos > 0 }));
}

/** Grava um pedaço da planilha. Devolve o que aconteceu com cada plaqueta. */
export async function importarAtivosAction(dados: unknown): Promise<{ error?: string; resultados?: ResultadoImportacao[] }> {
  const user = await requirePermission("ativos.operar");
  const p = importarAtivosSchema.safeParse(dados);
  if (!p.success) return { error: firstIssue(p.error) };
  let resultados: ResultadoImportacao[] = [];
  const r = await runAction("ativo.importar", async () => {
    resultados = await importarAtivos(user, p.data);
  });
  if (r.error) return { error: r.error };
  revalidatePath("/ativos");
  return { resultados };
}

export async function descartarPendenciaAction(id: string): Promise<FormState> {
  const user = await requirePermission("ativos.operar");
  const r = await runAction("ativo.descartarPendencia", () => descartarPendencia(user, String(id)));
  revalidatePath("/ativos/pendencias");
  return r;
}

/** Apaga o ativo cadastrado por engano e volta para a lista. */
export async function apagarAtivoAction(id: string): Promise<FormState> {
  const user = await requirePermission("ativos.excluir");
  const r = await runAction("ativo.apagar", async () => {
    await apagarAtivo(user, String(id));
  });
  if (r.error) return r;
  revalidatePath("/ativos");
  redirect("/ativos");
}
