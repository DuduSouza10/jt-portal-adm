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
      fotos: { select: { id: true, createdAt: true }, orderBy: { createdAt: "desc" } },
      syncs: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
}

export async function numerosDosPedidos(ids: (string | null)[]) {
  const rows = await db.solicitacao.findMany({ where: { id: { in: ids.filter((x) => x !== null) } }, select: { id: true, number: true } });
  return new Map(rows.map((r) => [r.id, r.number]));
}
