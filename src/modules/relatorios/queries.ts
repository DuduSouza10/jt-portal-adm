import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { baseScopeWhere, type Actor } from "@/lib/permissions/check";
import { almoxarifadosWhere } from "@/modules/estoque/queries";
import type { SlaOrder, SpendLine } from "./sla";
import type { AbertoLinha } from "./graficos";

/** Leituras dos relatórios. Sempre dentro do alcance de quem vê (bases da regional, etc.) e dos filtros da tela. */

/** Filtros da tela de relatórios (todos opcionais). */
export type Filtro = { regionalId?: string; baseId?: string; almoxId?: string; /** Relatório só das franquias (aba Franquias). */ soFranquias?: boolean };

const orderSelect = {
  id: true,
  number: true,
  status: true,
  priority: true,
  createdAt: true,
  approvedAt: true,
  separatedAt: true,
  shippedAt: true,
  receivedAt: true,
  partial: true,
  base: { select: { id: true, code: true, name: true, regional: { select: { id: true, code: true, name: true } } } },
  almoxarifado: { select: { id: true, code: true, name: true } },
} as const satisfies Prisma.SolicitacaoSelect;

type Ref = { id: string; code: string; name: string };
export type ReportOrder = SlaOrder & { partial: boolean; base: Ref & { regional: Ref } };

/** Alcance do usuário + filtros escolhidos. */
function where(actor: Actor, f: Filtro = {}): Prisma.SolicitacaoWhereInput {
  const s = baseScopeWhere(actor);
  const base: Prisma.BaseWhereInput[] = [...(s ? [s] : []), ...(f.regionalId ? [{ regionalId: f.regionalId }] : []), ...(f.baseId ? [{ id: f.baseId }] : []), ...(f.soFranquias ? [{ type: "FRANQUIA" as const }] : [])];
  return { ...(base.length && { base: { AND: base } }), ...(f.almoxId && { almoxarifadoId: f.almoxId }) };
}

type DateField = "createdAt" | "separatedAt" | "shippedAt";

/** Solicitações com a data escolhida dentro do período (criadas, separadas ou enviadas no mês). */
export function ordersInPeriod(actor: Actor, start: Date, end: Date, f: Filtro = {}, field: DateField = "createdAt"): Promise<ReportOrder[]> {
  return db.solicitacao.findMany({ where: { ...where(actor, f), [field]: { gte: start, lt: end } }, select: orderSelect, orderBy: { [field]: "asc" } });
}

/** Solicitações em andamento agora (qualquer data), para "atrasadas agora" e as filas. */
export function openOrders(actor: Actor, f: Filtro = {}): Promise<ReportOrder[]> {
  return db.solicitacao.findMany({
    where: { ...where(actor, f), status: { in: ["PENDENTE", "APROVADA", "EM_SEPARACAO", "SEPARADA"] } },
    select: orderSelect,
    take: 2000,
  });
}

/** Itens enviados no período, com o custo gravado no envio (gasto por base). */
export async function spendLines(actor: Actor, start: Date, end: Date, f: Filtro = {}): Promise<SpendLine[]> {
  const items = await db.solicitacaoItem.findMany({
    where: { separated: { gt: 0 }, solicitacao: { ...where(actor, f), shippedAt: { gte: start, lt: end } } },
    select: {
      separated: true,
      unitCost: true,
      produto: { select: { id: true, code: true, name: true } },
      solicitacao: { select: { shippedAt: true, base: { select: { id: true, code: true, name: true, regional: { select: { id: true, code: true, name: true } } } } } },
    },
  });
  return items.map((i) => {
    const { regional, ...base } = i.solicitacao.base;
    return { base, regional, produto: i.produto, quantity: i.separated!, unitCost: i.unitCost == null ? null : Number(i.unitCost), shippedAt: i.solicitacao.shippedAt! };
  });
}

/**
 * Itens dos pedidos em andamento (aprovado, em separação ou separado; ainda não enviados), dentro do
 * alcance e dos filtros, valorizados ao preço atual do almoxarifado de cada pedido.
 */
export async function openOrderLines(actor: Actor, f: Filtro = {}): Promise<AbertoLinha[]> {
  const items = await db.solicitacaoItem.findMany({
    where: { solicitacao: { ...where(actor, f), status: { in: ["APROVADA", "EM_SEPARACAO", "SEPARADA"] } } },
    select: {
      produtoId: true,
      approved: true,
      separated: true,
      unitCost: true,
      solicitacao: { select: { almoxarifadoId: true, base: { select: { id: true, code: true, name: true, regional: { select: { id: true, code: true, name: true } } } } } },
    },
    take: 20000,
  });
  const pares = [...new Set(items.map((i) => `${i.solicitacao.almoxarifadoId}|${i.produtoId}`))].map((k) => k.split("|"));
  const saldos = pares.length
    ? await db.stockBalance.findMany({
        where: { OR: pares.filter(([a]) => a && a !== "null").map(([baseId, produtoId]) => ({ baseId, produtoId })) },
        select: { baseId: true, produtoId: true, avgCost: true },
      })
    : [];
  const preco = new Map(saldos.map((s) => [`${s.baseId}|${s.produtoId}`, Number(s.avgCost)]));
  return items.map((i) => {
    const { regional, ...base } = i.solicitacao.base;
    const atual = preco.get(`${i.solicitacao.almoxarifadoId}|${i.produtoId}`) ?? 0;
    const custo = i.unitCost != null ? Number(i.unitCost) : atual > 0 ? atual : null;
    return { base, regional, quantity: i.separated ?? i.approved ?? 0, unitCost: custo };
  });
}

/** Valor do estoque agora, por almoxarifado do alcance (e da regional/almoxarifado filtrados): Σ físico × custo médio. */
export async function stockValue(actor: Actor, f: Filtro = {}) {
  const rows = await db.stockBalance.findMany({
    where: {
      quantity: { gt: 0 },
      // Só franquias: o estoque de cada franquia (K7); senão, o dos almoxarifados.
      base: f.soFranquias
        ? { AND: [{ type: "FRANQUIA" }, ...(baseScopeWhere(actor) ? [baseScopeWhere(actor)!] : []), ...(f.regionalId ? [{ regionalId: f.regionalId }] : []), ...(f.baseId ? [{ id: f.baseId }] : [])] }
        : { AND: [almoxarifadosWhere(actor), ...(f.regionalId ? [{ regionalId: f.regionalId }] : []), ...(f.almoxId ? [{ id: f.almoxId }] : [])] },
    },
    select: { quantity: true, avgCost: true, base: { select: { id: true, code: true, name: true } } },
  });
  const by = new Map<string, { id: string; code: string; name: string; value: number; semCusto: number }>();
  for (const r of rows) {
    const g = by.get(r.base.id) ?? { ...r.base, value: 0, semCusto: 0 };
    const c = Number(r.avgCost);
    if (c > 0) g.value += r.quantity * c;
    else g.semCusto += 1;
    by.set(r.base.id, g);
  }
  const list = [...by.values()].sort((a, b) => b.value - a.value || a.code.localeCompare(b.code));
  return { total: list.reduce((s, g) => s + g.value, 0), semCusto: list.reduce((s, g) => s + g.semCusto, 0), byAlmox: list };
}

/** Quantas solicitações tiveram a data no período (para comparar com o mês anterior). */
export function countInPeriod(actor: Actor, start: Date, end: Date, f: Filtro = {}, field: DateField = "createdAt") {
  return db.solicitacao.count({ where: { ...where(actor, f), [field]: { gte: start, lt: end } } });
}

/** Enviadas no período: quantas e o prazo médio do pedido até o envio (dias corridos). */
export async function shippedStats(actor: Actor, start: Date, end: Date, f: Filtro = {}) {
  const rows = await db.solicitacao.findMany({ where: { ...where(actor, f), shippedAt: { gte: start, lt: end } }, select: { createdAt: true, shippedAt: true } });
  const days = rows.map((r) => (r.shippedAt!.getTime() - r.createdAt.getTime()) / 86_400_000);
  return { count: rows.length, avgDays: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null };
}

/** Opções dos filtros: só o que está no alcance de quem vê. */
export async function filtroOptions(actor: Actor, { soFranquias = false } = {}) {
  const s = baseScopeWhere(actor);
  const [bases, almox] = await Promise.all([
    db.base.findMany({
      where: { type: soFranquias ? "FRANQUIA" : { not: "ALMOXARIFADO" }, ...(s && { AND: [s] }) },
      select: { id: true, code: true, name: true, regional: { select: { id: true, code: true, name: true } } },
      orderBy: { code: "asc" },
    }),
    db.base.findMany({ where: almoxarifadosWhere(actor), select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
  ]);
  const regionais = [...new Map(bases.map((b) => [b.regional.id, b.regional])).values()].sort((a, b) => a.code.localeCompare(b.code));
  return { regionais, bases: bases.map(({ regional, ...b }) => ({ ...b, regionalId: regional.id })), almoxarifados: almox };
}

/**
 * Insumos mais pedidos no mês: quantidade pedida (itens não cancelados) em solicitações criadas no período,
 * tirando as recusadas e canceladas. Por produto (geral) e por base (os mais pedidos de cada base).
 */
export async function maisPedidos(actor: Actor, start: Date, end: Date, f: Filtro = {}, porBase = 5) {
  const itens = await db.solicitacaoItem.findMany({
    where: { cancelledAt: null, solicitacao: { ...where(actor, f), createdAt: { gte: start, lt: end }, status: { notIn: ["RECUSADA", "CANCELADA"] } } },
    select: {
      requested: true,
      produto: { select: { id: true, code: true, name: true, unit: true } },
      solicitacao: { select: { base: { select: { id: true, code: true, name: true } } } },
    },
  });
  type P = { id: string; code: string; name: string; unit: string; quantity: number; pedidos: number };
  const geral = new Map<string, P>();
  const bases = new Map<string, { id: string; code: string; name: string; total: number; produtos: Map<string, P> }>();
  for (const i of itens) {
    const g = geral.get(i.produto.id) ?? { ...i.produto, quantity: 0, pedidos: 0 };
    g.quantity += i.requested;
    g.pedidos += 1;
    geral.set(i.produto.id, g);
    const b = bases.get(i.solicitacao.base.id) ?? { ...i.solicitacao.base, total: 0, produtos: new Map<string, P>() };
    const bp = b.produtos.get(i.produto.id) ?? { ...i.produto, quantity: 0, pedidos: 0 };
    bp.quantity += i.requested;
    bp.pedidos += 1;
    b.produtos.set(i.produto.id, bp);
    b.total += i.requested;
    bases.set(b.id, b);
  }
  const ordena = (l: P[]) => l.sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
  return {
    geral: ordena([...geral.values()]).slice(0, 15),
    porBase: [...bases.values()]
      .sort((a, b) => b.total - a.total || a.code.localeCompare(b.code))
      .map((b) => ({ id: b.id, code: b.code, name: b.name, total: b.total, produtos: ordena([...b.produtos.values()]).slice(0, porBase) })),
  };
}
