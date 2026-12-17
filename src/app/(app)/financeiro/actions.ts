"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { firstIssue, runAction, type FormState } from "@/lib/action-result";
import { requirePermission } from "@/lib/auth/session";
import { mesValido } from "@/modules/financeiro/rules";
import { aprovarFin, criarPedidoFin, enviarFin, fecharMes, finConfigSchema, limparTeste, marcarDescontado, pedidoFinSchema, recusarFin, salvarFinConfig } from "@/modules/financeiro/service";

// F1: tudo aqui é teste. Nenhuma action cria solicitação nem mexe no estoque.

const entrar = () => requirePermission("financeiro.gerenciar");
const atualizar = () => revalidatePath("/financeiro", "layout");
const texto = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Campos "q.<id do item>" → quantidades. */
const quantidades = (f: FormData) => Object.fromEntries([...f.entries()].filter(([k]) => k.startsWith("q.")).map(([k, v]) => [k.slice(2), v === "" ? NaN : Number(v)]));

export async function criarFinAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  let itens: unknown = [];
  try {
    itens = JSON.parse(texto(f, "itens") || "[]");
  } catch {}
  const p = pedidoFinSchema.safeParse({ baseId: texto(f, "baseId"), aceite: f.get("aceite") === "on", itens });
  if (!p.success) return { error: firstIssue(p.error) };
  let id = "";
  const r = await runAction("financeiro.criar", async () => {
    id = (await criarPedidoFin(user, p.data)).id;
  });
  if (r.error) return r;
  atualizar();
  redirect(`/financeiro/pedidos/${id}`);
}

export async function aprovarFinAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  const r = await runAction("financeiro.aprovar", () => aprovarFin(user, texto(f, "id"), quantidades(f)));
  atualizar();
  return r.error ? r : { ok: true, message: "Pedido aprovado." };
}

export async function recusarFinAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  const r = await runAction("financeiro.recusar", () => recusarFin(user, texto(f, "id"), texto(f, "motivo")));
  atualizar();
  return r.error ? r : { ok: true, message: "Pedido recusado." };
}

export async function enviarFinAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  const r = await runAction("financeiro.enviar", () => enviarFin(user, texto(f, "id"), quantidades(f)));
  atualizar();
  return r.error ? r : { ok: true, message: "Envio simulado confirmado." };
}

export async function fecharMesAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  const mes = texto(f, "mes");
  if (!mesValido(mes)) return { error: "Mês inválido." };
  const r = await runAction("financeiro.fechar", () => fecharMes(user, texto(f, "baseId"), mes));
  atualizar();
  return r.error ? r : { ok: true, message: "Mês fechado." };
}

export async function descontarAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  const r = await runAction("financeiro.descontar", () => marcarDescontado(user, texto(f, "baseId"), texto(f, "mes")));
  atualizar();
  return r.error ? r : { ok: true, message: "Marcado como descontado." };
}

/** "1.234,50" e "1234.50" → 1234.5 */
const numero = (v: string) => (v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v) || "0";

export async function salvarFinConfigAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  const p = finConfigSchema.safeParse({ taxa: numero(texto(f, "taxa")), limite: numero(texto(f, "limite")) });
  if (!p.success) return { error: firstIssue(p.error) };
  const r = await runAction("financeiro.config", () => salvarFinConfig(user, p.data));
  atualizar();
  return r.error ? r : { ok: true, message: "Configurações salvas." };
}

export async function limparTesteAction(_: FormState, f: FormData): Promise<FormState> {
  const user = await entrar();
  if (f.get("confirma") !== "on") return { error: "Marque a confirmação para apagar os dados de teste." };
  const r = await runAction("financeiro.limpar", () => limparTeste(user));
  atualizar();
  return r.error ? r : { ok: true, message: "Dados de teste apagados." };
}
