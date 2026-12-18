import "server-only";
import type { AtivoStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { baseScopeWhere, type Actor } from "@/lib/permissions/check";

export const PAGE_SIZE = 50;

export const tiposDeAtivo = (so?: "solicitaveis") =>
  db.ativoTipo.findMany({ where: { active: true, ...(so && { solicitavel: true }) }, select: { id: true, nome: true }, orderBy: { nome: "asc" } });

function escopo(actor: Actor): Prisma.AtivoWhereInput {
  const base = baseScopeWhere(actor);
  return base ? { base } : {};
}

export async function listarAtivos(actor: Actor, f: { q?: string; tipoId?: string; regionalId?: string; status?: AtivoStatus; page: number }) {
  const contem = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const where: Prisma.AtivoWhereInput = {
    AND: [
      escopo(actor),
      ...(f.q ? [{ OR: [{ plaqueta: contem(f.q) }, { serie: contem(f.q) }, { base: { OR: [{ code: contem(f.q) }, { name: contem(f.q) }] } }, { responsavel: { name: contem(f.q) } }] }] : []),
      ...(f.regionalId ? [{ base: { regionalId: f.regionalId } }] : []),
    ],
    ...(f.tipoId && { tipoId: f.tipoId }),
    ...(f.status && { status: f.status }),
  };
  const [rows, total] = await Promise.all([
    db.ativo.findMany({
      where,
      orderBy: { plaqueta: "asc" },
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { tipo: true, base: { select: { code: true, name: true } }, responsavel: { select: { name: true } } },
    }),
    db.ativo.count({ where }),
  ]);
  return { rows, total };
}

export function getAtivo(actor: Actor, id: string) {
  return db.ativo.findFirst({
    where: { AND: [{ id }, escopo(actor)] },
    include: {
      tipo: true,
      base: true,
      responsavel: { select: { name: true } },
      movimentacoes: { orderBy: { createdAt: "desc" } },
      fotos: { select: { id: true, createdAt: true, tipo: true }, orderBy: { createdAt: "desc" } },
      syncs: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
}

/** Itens das planilhas que ficaram sem plaqueta, por base. */
export function listarPendencias(actor: Actor, baseId?: string) {
  const base = baseScopeWhere(actor);
  return db.ativoPendencia.findMany({
    where: { ...(base && { base }), ...(baseId && { baseId }) },
    orderBy: [{ base: { regional: { code: "asc" } } }, { base: { code: "asc" } }, { arquivo: "asc" }, { linha: "asc" }],
    include: { base: { select: { id: true, code: true, name: true, regional: { select: { id: true, code: true, name: true } } } }, tipo: { select: { nome: true } }, fotos: { select: { id: true }, orderBy: { createdAt: "asc" } } },
  });
}

export function contarPendencias(actor: Actor) {
  const base = baseScopeWhere(actor);
  return db.ativoPendencia.count({ where: base ? { base } : {} });
}

/** Onde cada plaqueta da planilha já está no sistema. */
export function situacaoDasPlaquetas(plaquetas: string[]) {
  return db.ativo.findMany({ where: { plaqueta: { in: plaquetas } }, select: { plaqueta: true, status: true, baseId: true, base: { select: { code: true } }, tipo: { select: { nome: true } }, _count: { select: { fotos: true } } } });
}

export async function numerosDosPedidos(ids: (string | null)[]) {
  const rows = await db.solicitacao.findMany({ where: { id: { in: ids.filter((x) => x !== null) } }, select: { id: true, number: true } });
  return new Map(rows.map((r) => [r.id, r.number]));
}

/** Descrições e bases do alcance, para cadastrar um ativo (na tela de cadastro e dentro do pedido, A9). */
export async function opcoesCadastroAtivo(actor: Actor) {
  const scope = baseScopeWhere(actor);
  const [tipos, bases] = await Promise.all([
    tiposDeAtivo(),
    db.base.findMany({ where: { active: true, type: { not: "FRANQUIA" }, ...(scope && { AND: [scope] }) }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);
  return { tipos: tipos.map((x) => ({ id: x.id, nome: x.nome })), bases };
}
