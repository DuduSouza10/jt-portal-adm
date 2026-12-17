import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { baseScopeWhere, can } from "@/lib/permissions/check";
import { resumoPreco } from "@/modules/produtos/preco";
import { estouro, FIN_PADRAO, mesDe, mesMais, numeroFin, precoVenda, quantidadeVale, reais, REGIONAL_FINANCEIRO, somar, type FinConfig, type FinSituacao, type FinStatus } from "./rules";

type Tx = Prisma.TransactionClient;
const KEY = "financeiro";

export const finConfigSchema = z.object({
  taxa: z.coerce.number({ error: "Informe a taxa em %." }).min(0, "A taxa vai de 0 a 200%.").max(200, "A taxa vai de 0 a 200%."),
  limite: z.coerce.number({ error: "Informe o limite em reais." }).min(0, "O limite não pode ser negativo.").max(1_000_000, "Limite alto demais."),
});

export const pedidoFinSchema = z.object({
  baseId: z.string().min(1, "Escolha uma franquia de SPN."),
  aceite: z.boolean(),
  itens: z
    .array(z.object({ produtoId: z.string().min(1), quantidade: z.number().int("Use quantidades inteiras.").min(1, "Use quantidades inteiras.").max(100_000, "Quantidade alta demais."), preco: z.number() }))
    .min(1, "Adicione ao menos um insumo.")
    .max(200),
});
export type PedidoFinInput = z.infer<typeof pedidoFinSchema>;

function exigir(user: CurrentUser) {
  if (!can(user, "financeiro.gerenciar")) throw new DomainError("Você não tem permissão para isso.");
}

/** Franquias de SPN no alcance de quem usa. Todas as consultas e gravações passam por aqui. */
const franquiaWhere = (user: CurrentUser): Prisma.BaseWhereInput => {
  const scope = baseScopeWhere(user);
  return { type: "FRANQUIA", regional: { code: REGIONAL_FINANCEIRO }, ...(scope && { AND: [scope] }) };
};

export async function getFinConfig(): Promise<FinConfig> {
  const p = finConfigSchema.safeParse((await db.setting.findUnique({ where: { key: KEY } }))?.value);
  return p.success ? p.data : FIN_PADRAO;
}

export async function salvarFinConfig(user: CurrentUser, value: FinConfig) {
  exigir(user);
  await db.$transaction(async (tx) => {
    const antes = await tx.setting.findUnique({ where: { key: KEY } });
    await tx.setting.upsert({ where: { key: KEY }, update: { value, updatedById: user.id }, create: { key: KEY, value, updatedById: user.id } });
    await audit(
      { actorId: user.id, action: "financeiro.config", entity: "Setting", entityId: KEY, summary: `Financeiro (teste): taxa ${value.taxa}% · limite ${value.limite ? reais(value.limite) : "sem limite"}`, data: { de: (antes?.value ?? FIN_PADRAO) as object, para: value } },
      tx,
    );
  });
}

export const franquiasFin = (user: CurrentUser) => db.base.findMany({ where: { ...franquiaWhere(user), active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });

/** Insumos com preço: custo médio dos almoxarifados de SPN + taxa. Lacre fica de fora (a franquia já pede em Solicitar lacres). */
export async function catalogoFin(taxa: number, ids?: string[], tx: Tx | typeof db = db) {
  const ps = await tx.produto.findMany({
    where: { active: true, lacre: false, ...(ids && { id: { in: ids } }) },
    orderBy: { name: "asc" },
    select: {
      id: true, code: true, name: true, unit: true,
      stockBalances: { where: { base: { type: "ALMOXARIFADO", active: true, regional: { code: REGIONAL_FINANCEIRO } } }, select: { avgCost: true } },
    },
  });
  return ps.flatMap((p) => {
    const custo = resumoPreco(p.stockBalances.map((b) => Number(b.avgCost))).valor;
    return custo ? [{ id: p.id, code: p.code, name: p.name, unit: p.unit, custo, preco: precoVenda(custo, taxa) }] : [];
  });
}

const travar = (tx: Tx, baseId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`financeiro:${baseId}`}, 0))`;
type ItemValor = { preco: Prisma.Decimal; pedido: number; aprovado: number | null; enviado: number | null };
const linhas = (itens: ItemValor[]) => itens.map((i) => ({ preco: Number(i.preco), quantidade: quantidadeVale(i) }));
export const totalFin = (itens: ItemValor[]) => somar(linhas(itens));

/** Gasto que conta no limite: o já cobrado no mês e o que ainda está a caminho. */
async function usadoNoMes(tx: Tx | typeof db, baseId: string, mes: string) {
  const ps = await tx.finPedido.findMany({ where: { baseId, OR: [{ status: "ENVIADO", mes }, { status: { in: ["PENDENTE", "APROVADO"] } }] }, include: { itens: true } });
  return somar(ps.flatMap((p) => linhas(p.itens)));
}

/** Quanto cada franquia já usou do limite deste mês (para a tela de novo pedido). */
export async function usoDoLimite(user: CurrentUser, agora = new Date()) {
  const bases = await franquiasFin(user);
  return Object.fromEntries(await Promise.all(bases.map(async (b) => [b.id, await usadoNoMes(db, b.id, mesDe(agora))] as const)));
}

export async function criarPedidoFin(user: CurrentUser, input: PedidoFinInput, agora = new Date()) {
  exigir(user);
  if (!input.aceite) throw new DomainError("Para enviar, marque que aceita o desconto no fechamento do mês.");
  const cfg = await getFinConfig();
  return db.$transaction(async (tx) => {
    const base = await tx.base.findFirst({ where: { ...franquiaWhere(user), active: true, id: input.baseId } });
    if (!base) throw new DomainError("Escolha uma franquia de SPN.");
    await travar(tx, base.id);
    const ids = input.itens.map((i) => i.produtoId);
    if (new Set(ids).size !== ids.length) throw new DomainError("O mesmo insumo aparece duas vezes.");
    const cat = new Map((await catalogoFin(cfg.taxa, ids, tx)).map((p) => [p.id, p]));
    const itens = input.itens.map((i) => {
      const p = cat.get(i.produtoId);
      if (!p) throw new DomainError("Um dos insumos não está mais disponível com preço. Recarregue a página.");
      // Só vale o preço que a pessoa viu e aceitou.
      if (p.preco !== i.preco) throw new DomainError(`O preço de ${p.name} mudou para ${reais(p.preco)}. Recarregue a página e confira o total.`);
      return { produtoId: p.id, codigo: p.code, nome: p.name, unidade: p.unit, custo: p.custo, preco: p.preco, pedido: i.quantidade };
    });
    const total = somar(itens.map((i) => ({ preco: i.preco, quantidade: i.pedido })));
    const cabe = estouro(cfg.limite, await usadoNoMes(tx, base.id, mesDe(agora)), total);
    if (cabe !== null) throw new DomainError(`Passa do limite do mês desta franquia. Ainda cabem ${reais(cabe)}.`);
    const p = await tx.finPedido.create({ data: { baseId: base.id, taxa: cfg.taxa, createdById: user.id, aceiteEm: agora, createdAt: agora, itens: { create: itens } } });
    await audit({ actorId: user.id, action: "financeiro.pedido", entity: "FinPedido", entityId: p.id, summary: `${numeroFin(p.number)} (teste) para ${base.code}: ${reais(total)}` }, tx);
    return p;
  });
}

async function carregar(tx: Tx, user: CurrentUser, id: string, status: FinStatus) {
  exigir(user);
  const achado = await tx.finPedido.findFirst({ where: { id, base: franquiaWhere(user) }, select: { baseId: true } });
  if (!achado) throw new DomainError("Pedido não encontrado.");
  await travar(tx, achado.baseId);
  const p = await tx.finPedido.findUniqueOrThrow({ where: { id }, include: { itens: true, base: true } });
  if (p.status !== status) throw new DomainError("Este pedido já mudou de etapa. Recarregue a página.");
  return p;
}

/** Quantidade de cada item, de 0 até o máximo. Pelo menos um precisa ficar acima de zero. */
function conferir(itens: { id: string; nome: string; max: number }[], q: Record<string, number>) {
  const out = itens.map((i) => {
    const n = q[i.id];
    if (!Number.isInteger(n) || n < 0 || n > i.max) throw new DomainError(`${i.nome}: use uma quantidade de 0 a ${i.max}.`);
    return { id: i.id, n };
  });
  if (!out.some((x) => x.n > 0)) throw new DomainError("Deixe ao menos um insumo com quantidade.");
  return out;
}

export async function aprovarFin(user: CurrentUser, id: string, q: Record<string, number>) {
  await db.$transaction(async (tx) => {
    const p = await carregar(tx, user, id, "PENDENTE");
    for (const x of conferir(p.itens.map((i) => ({ id: i.id, nome: i.nome, max: i.pedido })), q)) await tx.finPedidoItem.update({ where: { id: x.id }, data: { aprovado: x.n } });
    await tx.finPedido.update({ where: { id }, data: { status: "APROVADO", decididoEm: new Date() } });
    await audit({ actorId: user.id, action: "financeiro.aprovar", entity: "FinPedido", entityId: id, summary: `Aprovou ${numeroFin(p.number)} (teste) de ${p.base.code}` }, tx);
  });
}

export async function recusarFin(user: CurrentUser, id: string, motivo: string) {
  if (motivo.trim().length < 3) throw new DomainError("Escreva o motivo da recusa.");
  await db.$transaction(async (tx) => {
    const p = await carregar(tx, user, id, "PENDENTE");
    await tx.finPedido.update({ where: { id }, data: { status: "RECUSADO", motivo: motivo.trim().slice(0, 300), decididoEm: new Date() } });
    await audit({ actorId: user.id, action: "financeiro.recusar", entity: "FinPedido", entityId: id, summary: `Recusou ${numeroFin(p.number)} (teste) de ${p.base.code}` }, tx);
  });
}

/** Só o que sai é cobrado. Entra no mês do envio; se ele já foi fechado para a franquia, vai para o primeiro mês aberto. */
export async function enviarFin(user: CurrentUser, id: string, q: Record<string, number>, agora = new Date()) {
  await db.$transaction(async (tx) => {
    const p = await carregar(tx, user, id, "APROVADO");
    for (const x of conferir(p.itens.map((i) => ({ id: i.id, nome: i.nome, max: i.aprovado ?? 0 })), q)) await tx.finPedidoItem.update({ where: { id: x.id }, data: { enviado: x.n } });
    const fechados = new Set((await tx.finFechamento.findMany({ where: { baseId: p.baseId }, select: { mes: true } })).map((f) => f.mes));
    let mes = mesDe(agora);
    while (fechados.has(mes)) mes = mesMais(mes, 1);
    await tx.finPedido.update({ where: { id }, data: { status: "ENVIADO", enviadoEm: agora, mes } });
    await audit({ actorId: user.id, action: "financeiro.enviar", entity: "FinPedido", entityId: id, summary: `Envio simulado de ${numeroFin(p.number)} (${p.base.code}), cobrança em ${mes}` }, tx);
  });
}

export async function fecharMes(user: CurrentUser, baseId: string, mes: string, agora = new Date()) {
  exigir(user);
  if (mes > mesDe(agora)) throw new DomainError("Este mês ainda não começou.");
  await db.$transaction(async (tx) => {
    const base = await tx.base.findFirst({ where: { ...franquiaWhere(user), id: baseId } });
    if (!base) throw new DomainError("Escolha uma franquia de SPN.");
    await travar(tx, baseId);
    if (await tx.finFechamento.findUnique({ where: { baseId_mes: { baseId, mes } } })) throw new DomainError("Este mês já foi fechado.");
    const ps = await tx.finPedido.findMany({ where: { baseId, mes, status: "ENVIADO" }, include: { itens: true } });
    if (!ps.length) throw new DomainError("Não há envio neste mês para fechar.");
    const total = somar(ps.flatMap((p) => linhas(p.itens)));
    const f = await tx.finFechamento.create({ data: { baseId, mes, total, fechadoPorId: user.id, fechadoEm: agora } });
    await audit({ actorId: user.id, action: "financeiro.fechar", entity: "FinFechamento", entityId: f.id, summary: `Fechou ${mes} de ${base.code} (teste): ${reais(total)}` }, tx);
  });
}

export async function marcarDescontado(user: CurrentUser, baseId: string, mes: string) {
  exigir(user);
  await db.$transaction(async (tx) => {
    const f = await tx.finFechamento.findFirst({ where: { baseId, mes, base: franquiaWhere(user) }, include: { base: true } });
    if (!f) throw new DomainError("Feche o mês antes de marcar o desconto.");
    const r = await tx.finFechamento.updateMany({ where: { id: f.id, descontadoEm: null }, data: { descontadoEm: new Date() } });
    if (r.count) await audit({ actorId: user.id, action: "financeiro.descontar", entity: "FinFechamento", entityId: f.id, summary: `Marcou como descontado ${mes} de ${f.base.code} (teste): ${reais(Number(f.total))}` }, tx);
  });
}

/** Recomeça a demonstração: apaga só os pedidos e fechamentos de teste no alcance da pessoa. */
export async function limparTeste(user: CurrentUser) {
  exigir(user);
  await db.$transaction(async (tx) => {
    const { count } = await tx.finPedido.deleteMany({ where: { base: franquiaWhere(user) } });
    await tx.finFechamento.deleteMany({ where: { base: franquiaWhere(user) } });
    await audit({ actorId: user.id, action: "financeiro.limpar", entity: "FinPedido", entityId: "teste", summary: `Limpou os dados de teste do financeiro (${count} pedido(s))` }, tx);
  });
}

// ------------------------------------------------------------------ Consultas

export const pedidosFin = (user: CurrentUser) =>
  db.finPedido.findMany({ where: { base: franquiaWhere(user) }, orderBy: { createdAt: "desc" }, take: 200, include: { base: { select: { code: true, name: true } }, itens: true } });

export const pedidoFin = (user: CurrentUser, id: string) =>
  db.finPedido.findFirst({ where: { id, base: franquiaWhere(user) }, include: { base: { select: { id: true, code: true, name: true } }, itens: { orderBy: { nome: "asc" } } } });

/** Todas as franquias no mês: o que consumiram e gastaram. */
export async function resumoMes(user: CurrentUser, mes: string) {
  const [pedidos, fechamentos, aguardando] = await Promise.all([
    db.finPedido.findMany({ where: { base: franquiaWhere(user), mes, status: "ENVIADO" }, include: { base: { select: { id: true, code: true, name: true } }, itens: true } }),
    db.finFechamento.findMany({ where: { base: franquiaWhere(user), mes } }),
    db.finPedido.count({ where: { base: franquiaWhere(user), status: "PENDENTE" } }),
  ]);
  const m = new Map<string, { base: { id: string; code: string; name: string }; pedidos: number; unidades: number; ls: { preco: number; quantidade: number }[] }>();
  for (const p of pedidos) {
    const l = m.get(p.baseId) ?? { base: p.base, pedidos: 0, unidades: 0, ls: [] };
    l.pedidos += 1;
    l.unidades += p.itens.reduce((n, i) => n + quantidadeVale(i), 0);
    l.ls.push(...linhas(p.itens));
    m.set(p.baseId, l);
  }
  const franquias = [...m.values()].map(({ ls, ...l }) => {
    const f = fechamentos.find((x) => x.baseId === l.base.id);
    const situacao: FinSituacao = f?.descontadoEm ? "DESCONTADO" : f ? "FECHADO" : "ABERTO";
    return { ...l, total: somar(ls), situacao };
  });
  franquias.sort((a, b) => b.total - a.total || a.base.code.localeCompare(b.base.code));
  return { franquias, total: somar(franquias.map((f) => ({ preco: f.total, quantidade: 1 }))), aguardando };
}

/** Extrato de uma franquia: cada envio e cada item cobrado. */
export async function extratoFin(user: CurrentUser, baseId: string, mes: string) {
  const base = await db.base.findFirst({ where: { ...franquiaWhere(user), id: baseId }, select: { id: true, code: true, name: true } });
  if (!base) return null;
  const [pedidos, fechamento] = await Promise.all([
    db.finPedido.findMany({ where: { baseId, mes, status: "ENVIADO" }, orderBy: { enviadoEm: "asc" }, include: { itens: { where: { enviado: { gt: 0 } }, orderBy: { nome: "asc" } } } }),
    db.finFechamento.findUnique({ where: { baseId_mes: { baseId, mes } } }),
  ]);
  return { base, pedidos, fechamento, total: somar(pedidos.flatMap((p) => linhas(p.itens))) };
}
