import "server-only";
import { TZDate } from "@date-fns/tz";
import { startOfDay } from "date-fns";
import type { Prisma, SolicitacaoStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { TZ } from "@/lib/format";
import { almoxarifadosExpedicaoWhere, baseScopeWhere, can, isOwnScope, type Actor } from "@/lib/permissions/check";
import { COUNTED } from "./limites";

/** Consultas de leitura de solicitações, separação e expedição. Sempre dentro do alcance do usuário. */

export const PAGE_SIZE = 50;

/** Bases para as quais o usuário pode pedir (não almoxarifado). */
export function basesParaPedir(actor: Actor) {
  const scope = baseScopeWhere(actor);
  return db.base.findMany({
    where: { active: true, type: { not: "ALMOXARIFADO" }, ...(scope && { AND: [scope] }) },
    select: { id: true, code: true, name: true, type: true, regionalId: true, regional: { select: { id: true, code: true, name: true } } },
    orderBy: { code: "asc" },
  });
}

/**
 * S11: disponível (físico − reservado) de cada produto nos almoxarifados ATIVOS de cada regional.
 * A base só pede o que o almoxarifado da regional dela tem: SPN pede do estoque de SPN, MG do de MG.
 */
export async function disponivelPorRegional(produtoIds?: string[]) {
  const rows = await db.stockBalance.findMany({
    where: { ...(produtoIds && { produtoId: { in: produtoIds } }), base: { type: "ALMOXARIFADO", active: true } },
    select: { produtoId: true, quantity: true, reserved: true, base: { select: { regionalId: true } } },
  });
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    const m = (out[r.base.regionalId] ??= {});
    m[r.produtoId] = (m[r.produtoId] ?? 0) + Math.max(0, r.quantity - r.reserved);
  }
  return out;
}

/**
 * S11: regional com o estoque ilimitado ligado (trava desligada) tem todos os produtos disponíveis para pedir, mesmo sem
 * saldo cadastrado. Sem isto, o produto zerado nem aparecia no formulário.
 */
export function comEstoqueIlimitado(disponivel: Record<string, Record<string, number>>, regionaisSemTrava: string[], produtoIds: string[]) {
  const out = { ...disponivel };
  for (const r of regionaisSemTrava) out[r] = { ...(out[r] ?? {}), ...Object.fromEntries(produtoIds.map((id) => [id, Number.MAX_SAFE_INTEGER])) };
  return out;
}

/** Só o que há, sem quantidade: ids dos produtos com saldo em cada regional (é o que vai para a tela de pedido). */
export function idsComSaldo(disponivel: Record<string, Record<string, number>>) {
  return Object.fromEntries(Object.entries(disponivel).map(([regional, m]) => [regional, Object.keys(m).filter((id) => m[id] > 0)]));
}

/** Só o que tem saldo em algum almoxarifado: produto sem estoque não aparece na busca nem vai para o navegador. */
export function comSaldo<T extends { id: string }>(produtos: T[], disponivel: Record<string, Record<string, number>>) {
  return produtos.filter((p) => Object.values(disponivel).some((r) => (r[p.id] ?? 0) > 0));
}

/**
 * Lacre = produto marcado "É lacre" ou com "lacre"/封条 no nome. O nome conta porque é comum cadastrar o lacre
 * sem marcar a caixinha, e aí ele sumia de "Solicitar lacres" mesmo com estoque.
 */
const EH_LACRE: Prisma.ProdutoWhereInput = {
  OR: [{ lacre: true }, { name: { contains: "lacre", mode: "insensitive" } }, { name: { contains: "封条" } }],
};

/**
 * Produtos que podem ser pedidos. `lacres: true` = só lacres (Franquias › Solicitar lacres);
 * `"todos"` = insumos e lacres (Solicitar insumos, das bases, S19); padrão = só insumos.
 */
export function produtosParaPedir({ lacres = false }: { lacres?: boolean | "todos" } = {}) {
  return db.produto.findMany({
    where: { active: true, ...(lacres === "todos" ? {} : lacres ? EH_LACRE : { NOT: EH_LACRE }) },
    select: { id: true, code: true, name: true, unit: true },
    orderBy: { code: "asc" },
  });
}

/** Códigos dos almoxarifados ativos de cada regional (para explicar por que não há nada para pedir). */
export async function almoxarifadosPorRegional() {
  const rows = await db.base.findMany({ where: { type: "ALMOXARIFADO", active: true }, select: { code: true, regionalId: true }, orderBy: { code: "asc" } });
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.regionalId] ??= []).push(r.code);
  return out;
}

/** Almoxarifados que podem atender: todos os ativos; o da regional da base vem primeiro na tela. */
export function almoxarifadosAtivos() {
  return db.base.findMany({
    where: { type: "ALMOXARIFADO", active: true },
    select: { id: true, code: true, name: true, regionalId: true },
    orderBy: { code: "asc" },
  });
}

export type ListFilter = { status?: SolicitacaoStatus[]; baseId?: string; regionalId?: string; q?: number; texto?: string; page: number; soFranquias?: boolean; tipo?: "BASE" | "FRANQUIA" };

/** Alcance + filtros da lista (menos a situação, que muda de aba para aba). */
function whereLista(actor: Actor, f: Omit<ListFilter, "status" | "page">): Prisma.SolicitacaoWhereInput {
  const scope = baseScopeWhere(actor);
  const tipo = f.soFranquias ? "FRANQUIA" : f.tipo;
  return {
    ...((scope || tipo) && { base: { AND: [...(scope ? [scope] : []), ...(tipo ? [{ type: tipo }] : [])] } }),
    ...(f.baseId && { baseId: f.baseId }),
    // Filtro por regional (SP/MG): soma-se ao alcance (o AND do alcance continua valendo).
    // Regional e busca (código ou nome da base, ou nome de quem pediu) somam-se ao alcance (o AND do alcance continua valendo).
    AND: [
      // S26: a regional do pedido é a do almoxarifado que atende; sem almoxarifado ainda, a da base.
      ...(f.regionalId ? [{ OR: [{ almoxarifado: { regionalId: f.regionalId } }, { almoxarifadoId: null, base: { regionalId: f.regionalId } }] }] : []),
      ...(f.texto
        ? [
            {
              OR: [
                { base: { code: { contains: f.texto, mode: "insensitive" as const } } },
                { base: { name: { contains: f.texto, mode: "insensitive" as const } } },
                { createdBy: { name: { contains: f.texto, mode: "insensitive" as const } } },
              ],
            },
          ]
        : []),
    ],
    ...(f.q && { number: f.q }),
  };
}

/** Quantos pedidos há em cada situação, com os mesmos filtros da lista (para o número ao lado de cada aba). */
export async function contagemPorStatus(actor: Actor, f: Omit<ListFilter, "status" | "page">) {
  const rows = await db.solicitacao.groupBy({ by: ["status"], where: whereLista(actor, f), _count: { _all: true } });
  return Object.fromEntries(rows.map((r) => [r.status, r._count._all])) as Partial<Record<SolicitacaoStatus, number>>;
}

export async function listSolicitacoes(actor: Actor, f: ListFilter) {
  const where: Prisma.SolicitacaoWhereInput = { ...whereLista(actor, f), ...(f.status && { status: { in: f.status } }) };
  const [rows, total] = await Promise.all([
    db.solicitacao.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        number: true,
        status: true,
        priority: true,
        partial: true,
        createdAt: true,
        statusChangedAt: true,
        base: { select: { code: true, name: true, regional: { select: { code: true } } } },
        almoxarifado: { select: { code: true, regional: { select: { code: true } } } },
        createdBy: { select: { name: true } },
        _count: { select: { itens: true, ativos: { where: { cancelledAt: null } } } },
      },
    }),
    db.solicitacao.count({ where }),
  ]);
  // "agora" sai daqui (e não da tela) para a coluna "na etapa há" usar o mesmo instante em todas as linhas.
  return { rows, total, agora: Date.now() };
}

export function getSolicitacao(id: string) {
  return db.solicitacao.findUnique({
    where: { id },
    include: {
      base: true,
      almoxarifado: true,
      createdBy: { select: { name: true } },
      itens: { include: { produto: true }, orderBy: { produto: { code: "asc" } } },
      ativos: { include: { tipo: true, ativo: { select: { id: true, plaqueta: true, marca: true, modelo: true, tipoId: true, fotos: { where: { solicitacaoId: id }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true } } } } }, orderBy: { id: "asc" } },
      eventos: { include: { actor: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      fotosSeparacao: { select: { id: true, tipo: true, createdAt: true } },
    },
  });
}

/**
 * S34: o que a base já tinha pedido antes deste pedido, para quem aprova decidir. Recusados e cancelados não contam.
 * `outrasBases`: os 3 últimos da mesma pessoa por outras bases (quem cuida de várias), no alcance de quem vê.
 * `ultimos`: os 3 pedidos anteriores. `porProduto`: a última vez que pediu cada insumo deste pedido.
 */
export async function pedidosAnteriores(actor: Actor, s: { id: string; baseId: string; createdById: string; createdAt: Date }, produtoIds: string[]) {
  const scope = baseScopeWhere(actor);
  const antes = { baseId: s.baseId, id: { not: s.id }, createdAt: { lt: s.createdAt }, status: { in: COUNTED } } satisfies Prisma.SolicitacaoWhereInput;
  const [ultimos, itens, outrasBases] = await Promise.all([
    db.solicitacao.findMany({
      where: antes,
      orderBy: { createdAt: "desc" },
      take: 3,
      select: {
        id: true, number: true, status: true, priority: true, createdAt: true, outrosItens: true,
        createdBy: { select: { name: true } },
        itens: { where: { cancelledAt: null }, orderBy: { produto: { code: "asc" } }, select: { id: true, requested: true, approved: true, produto: { select: { code: true, name: true, unit: true } } } },
        ativos: { where: { cancelledAt: null }, select: { tipo: { select: { nome: true } } } },
      },
    }),
    db.solicitacaoItem.findMany({
      where: { produtoId: { in: produtoIds }, cancelledAt: null, solicitacao: antes },
      orderBy: { solicitacao: { createdAt: "desc" } },
      distinct: ["produtoId"],
      select: { produtoId: true, requested: true, approved: true, solicitacao: { select: { createdAt: true } } },
    }),
    db.solicitacao.findMany({
      where: { createdById: s.createdById, baseId: { not: s.baseId }, createdAt: { lt: s.createdAt }, status: { in: COUNTED }, ...(scope && { base: scope }) },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { id: true, number: true, status: true, createdAt: true, base: { select: { code: true } } },
    }),
  ]);
  return { ultimos, outrasBases, porProduto: new Map(itens.map((i) => [i.produtoId, i])) };
}

/** Saldo disponível dos produtos do pedido em cada almoxarifado (ajuda a escolher quem atende). */
export async function disponivelPorAlmox(produtoIds: string[]) {
  const rows = await db.stockBalance.findMany({
    where: { produtoId: { in: produtoIds }, base: { type: "ALMOXARIFADO", active: true } },
    select: { baseId: true, produtoId: true, quantity: true, reserved: true },
  });
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) (out[r.baseId] ??= {})[r.produtoId] = r.quantity - r.reserved;
  return out;
}

/** Almoxarifados do alcance de quem separa/envia (o filtro das filas). */
function almoxScope(actor: Actor): Prisma.BaseWhereInput {
  return almoxarifadosExpedicaoWhere(actor);
}

/** Fila do almoxarifado: aprovadas e em separação. Urgentes primeiro, depois as mais antigas. */
export function filaSeparacao(actor: Actor) {
  return db.solicitacao.findMany({
    where: { status: { in: ["APROVADA", "EM_SEPARACAO"] }, almoxarifado: almoxScope(actor) },
    orderBy: [{ priority: "desc" }, { approvedAt: "asc" }],
    take: 300,
    select: {
      id: true,
      number: true,
      status: true,
      priority: true,
      approvedAt: true,
      separationAt: true,
      base: { select: { code: true, name: true, city: true } },
      almoxarifado: { select: { code: true } },
      _count: { select: { itens: true, ativos: { where: { cancelledAt: null } } } },
    },
  });
}

/** Fila da expedição: separadas aguardando envio + o que já saiu hoje. */
export async function filaExpedicao(actor: Actor) {
  const todayStart = startOfDay(new TZDate(new Date(), TZ));
  const almoxarifado = almoxScope(actor);
  const [ready, shipped] = await Promise.all([
    db.solicitacao.findMany({
      where: { status: "SEPARADA", almoxarifado },
      orderBy: [{ priority: "desc" }, { separatedAt: "asc" }],
      take: 300,
      select: {
        id: true,
        number: true,
        priority: true,
        partial: true,
        separatedAt: true,
        base: { select: { code: true, name: true, city: true, regional: { select: { code: true } } } },
        _count: { select: { itens: true, ativos: { where: { cancelledAt: null } } } },
      },
    }),
    db.solicitacao.findMany({
      where: { shippedAt: { gte: todayStart }, almoxarifado },
      orderBy: { shippedAt: "desc" },
      take: 100,
      select: { id: true, number: true, shippedAt: true, tripId: true, volumes: true, base: { select: { code: true } } },
    }),
  ]);
  return { ready, shipped };
}

/** Contadores para o início (badge no menu). */
export async function contadores(actor: Actor) {
  const scope = baseScopeWhere(actor);
  const almoxarifado = almoxScope(actor);
  const [pendentes, separar, enviar] = await Promise.all([
    can(actor, "solicitacoes.aprovar") ? db.solicitacao.count({ where: { status: "PENDENTE", ...(scope && { base: scope }) } }) : 0,
    can(actor, "expedicao.separar") ? db.solicitacao.count({ where: { status: { in: ["APROVADA", "EM_SEPARACAO"] }, almoxarifado } }) : 0,
    can(actor, "expedicao.enviar") ? db.solicitacao.count({ where: { status: "SEPARADA", almoxarifado } }) : 0,
  ]);
  return { pendentes, separar, enviar };
}

const DIA_MS = 24 * 60 * 60 * 1000;

/** Chave "aaaa-mm-dd" do dia no fuso do portal, para agrupar por dia. */
function diaKey(d: Date) {
  const z = new TZDate(d, TZ);
  return `${z.getFullYear()}-${z.getMonth() + 1}-${z.getDate()}`;
}

/** Contagem por dia dos últimos 7 dias (o último é hoje), para os mini-gráficos do início. */
function ultimos7(datas: (Date | null)[], hoje: Date) {
  const por = new Map<string, number>();
  for (const d of datas) if (d) por.set(diaKey(d), (por.get(diaKey(d)) ?? 0) + 1);
  return Array.from({ length: 7 }, (_, i) => por.get(diaKey(new Date(hoje.getTime() - (6 - i) * DIA_MS))) ?? 0);
}

/** Números do início: aguardando aprovação, em separação e enviadas no mês, com série dos últimos 7 dias. */
export async function resumoSolicitacoes(actor: Actor) {
  const scope = baseScopeWhere(actor);
  const base = scope ? { base: scope } : {};
  const agora = TZDate.tz(TZ);
  const inicioHoje = startOfDay(agora);
  const inicioMes = new TZDate(agora.getFullYear(), agora.getMonth(), 1, TZ);
  const inicioMesAnt = new TZDate(agora.getFullYear(), agora.getMonth() - 1, 1, TZ);
  const desde = new Date(inicioHoje.getTime() - 6 * DIA_MS);
  const [pendentes, separacao, enviadasMes, enviadasMesAnt, criadas, separadas, enviadas] = await Promise.all([
    db.solicitacao.count({ where: { ...base, status: "PENDENTE" } }),
    db.solicitacao.count({ where: { ...base, status: { in: ["APROVADA", "EM_SEPARACAO"] } } }),
    db.solicitacao.count({ where: { ...base, shippedAt: { gte: inicioMes } } }),
    db.solicitacao.count({ where: { ...base, shippedAt: { gte: inicioMesAnt, lt: inicioMes } } }),
    db.solicitacao.findMany({ where: { ...base, createdAt: { gte: desde } }, select: { createdAt: true } }),
    db.solicitacao.findMany({ where: { ...base, separationAt: { gte: desde } }, select: { separationAt: true } }),
    db.solicitacao.findMany({ where: { ...base, shippedAt: { gte: desde } }, select: { shippedAt: true } }),
  ]);
  const serieCriadas = ultimos7(criadas.map((s) => s.createdAt), agora);
  const serieSep = ultimos7(separadas.map((s) => s.separationAt), agora);
  const serieEnv = ultimos7(enviadas.map((s) => s.shippedAt), agora);
  return {
    pendentes: { total: pendentes, hoje: serieCriadas[6]!, serie: serieCriadas },
    separacao: { total: separacao, hoje: serieSep[6]!, serie: serieSep },
    enviadas: {
      total: enviadasMes,
      hoje: serieEnv[6]!,
      serie: serieEnv,
      // Variação sobre o mês anterior; sem base de comparação (mês anterior vazio) fica null.
      variacao: enviadasMesAnt > 0 ? Math.round(((enviadasMes - enviadasMesAnt) / enviadasMesAnt) * 1000) / 10 : null,
    },
  };
}

/** As últimas solicitações dentro do alcance, para o painel do início. */
export function solicitacoesRecentes(actor: Actor, take = 6) {
  const scope = baseScopeWhere(actor);
  return db.solicitacao.findMany({
    where: scope ? { base: scope } : {},
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, number: true, status: true, createdAt: true, base: { select: { code: true, name: true } } },
  });
}

/**
 * S27: fotos tiradas pela expedição ao confirmar o envio, da mais nova para a mais antiga. Uma foto pode valer para
 * vários pedidos da mesma viagem. Busca por base, nº do pedido ou ID da viagem. Não carrega a imagem (só o id).
 */
export async function fotosDosEnvios(actor: Actor, f: { q?: string; regionalId?: string; situacao?: "aguardando" | "recebido"; page: number; pageSize: number }) {
  const escopo = baseScopeWhere(actor);
  const numero = /^(?:sol-?)?0*(\d{1,9})$/i.exec(f.q ?? "")?.[1];
  const pedido: Prisma.SolicitacaoWhereInput = {
    base: { AND: [...(escopo ? [escopo] : []), ...(f.regionalId ? [{ regionalId: f.regionalId }] : [])] },
    ...(f.q && {
      OR: [
        { base: { code: { contains: f.q, mode: "insensitive" } } },
        { base: { name: { contains: f.q, mode: "insensitive" } } },
        { tripId: { contains: f.q, mode: "insensitive" } },
        ...(numero ? [{ number: Number(numero) }] : []),
      ],
    }),
  };
  const status = { aguardando: "ENVIADA", recebido: "RECEBIDA" } as const;
  const com = (s?: "aguardando" | "recebido"): Prisma.ShipmentPhotoWhereInput => ({ solicitacoes: { some: { ...pedido, ...(s && { status: status[s] }) } } });
  const where = com(f.situacao);
  const [fotos, total, aguardando, recebidos] = await Promise.all([
    db.shipmentPhoto.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
      select: {
        id: true,
        createdAt: true,
        solicitacoes: {
          where: escopo ? { base: escopo } : undefined,
          orderBy: { number: "asc" },
          select: {
            id: true,
            number: true,
            tripId: true,
            volumes: true,
            shippingNotes: true,
            receivedAt: true,
            base: { select: { code: true, name: true } },
            eventos: { where: { type: "STATUS", toStatus: { in: ["ENVIADA", "RECEBIDA"] } }, orderBy: { createdAt: "desc" }, select: { toStatus: true, actor: { select: { name: true } } } },
          },
        },
      },
    }),
    db.shipmentPhoto.count({ where }),
    db.solicitacao.count({ where: { ...pedido, status: "ENVIADA" } }),
    db.solicitacao.count({ where: { ...pedido, status: "RECEBIDA" } }),
  ]);
  return { fotos, total, aguardando, recebidos };
}

/**
 * S28: pedidos enviados esperando a pessoa confirmar o recebimento (aviso "Seu pedido chegou?").
 * Quem é da base vê os da base; RM e supervisor (acompanham muitas bases) só os que eles mesmos fizeram.
 */
export function enviadosParaConfirmar(actor: Actor & { id: string }) {
  if (!isOwnScope(actor.scope) || !can(actor, "solicitacoes.criar") || !actor.baseIds.length) return [];
  return db.solicitacao.findMany({
    where: { status: "ENVIADA", baseId: { in: [...actor.baseIds] }, ...(can(actor, "bases.escolher") && { createdById: actor.id }) },
    orderBy: { shippedAt: "asc" },
    take: 10,
    select: {
      id: true,
      number: true,
      shippedAt: true,
      shipmentPhotoId: true,
      base: { select: { code: true } },
      itens: { where: { cancelledAt: null, separated: { gt: 0 } }, orderBy: { produto: { name: "asc" } }, select: { separated: true, produto: { select: { name: true, unit: true } } } },
      ativos: { where: { cancelledAt: null, ativoId: { not: null } }, orderBy: { id: "asc" }, select: { tipo: { select: { nome: true } }, ativo: { select: { plaqueta: true } } } },
    },
  });
}
