import "server-only";
import { canAccessBase } from "@/lib/permissions/check";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { fmtDateTime } from "@/lib/format";
import type { CurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/check";
import { getPedidoSettings, type PedidoSettings } from "@/lib/settings";
import { addMonths, baseNoDiaDePedir, cicloFranquiaAcabou, COUNTED, diaDeHoje, escolhePrazo, estadoCicloFranquia, fimDoPrazo, holdActive, limitError, limitFor, periodStart } from "./limites";
import { ABERTOS, formatNumber, tipoPedidoFranquia, type TipoPedido } from "./rules";

/**
 * S1–S3 e S20 com banco (regras do portal do Eduardo, ver limites.ts). Chamado DENTRO da transação do service
 * de solicitações, depois de travar a base (dois pedidos da mesma base ao mesmo tempo não furam o ciclo).
 */

type Tx = Prisma.TransactionClient;
type Base = { id: string; code: string; type: "BASE" | "FRANQUIA" | "ALMOXARIFADO"; regional?: { code: string } };
type Produto = { id: string; code: string; name: string; unit: string; lacre: boolean; limitBase: number | null; limitFranquia: number | null; limitBlockDays: number };

/** S31: prazo em semanas que vale para este pedido (null = ciclo normal, em meses). Quem aprova não entra no ciclo. */
export const prazoDoPedido = (user: CurrentUser, base: Base, cfg: PedidoSettings, escolhido: number | null | undefined) =>
  cfg.cicloAtivo && !isExempt(user) && escolhePrazo(base.type, base.regional?.code) ? (escolhido ?? null) : null;

const semanas = (n: number) => (n === 1 ? "1 semana" : `${n} semanas`);
const meses = (n: number) => (n === 1 ? "1 mês" : `${n} meses`);

/** Quem aprova não entra no ciclo nem nos limites (no sistema do Eduardo, o admin). */
/** S22: mensagem quando a base tenta pedir fora de segunda e terça. */
export const MSG_FORA_DO_DIA = "As bases só podem fazer solicitações às segundas e terças-feiras. Em caso de urgência, peça ao Admin ou ao Dev para liberar a base por hoje.";

/** S23: a base pode pedir agora? Segunda e terça, ou liberada pelo Dev/Admin para o dia de hoje. */
async function baseLiberadaAgora(tx: Tx, baseId: string, now: Date) {
  if (baseNoDiaDePedir(now)) return true;
  return !!(await tx.liberacaoDia.findUnique({ where: { baseId_dia: { baseId, dia: diaDeHoje(now) } }, select: { id: true } }));
}

export const isExempt = (user: CurrentUser) => can(user, "solicitacoes.aprovar");

export async function lockBase(tx: Tx, baseId: string) {
  const key = `pedido:${baseId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

async function sourceStatus(tx: Tx, id: string | null) {
  if (!id) return null;
  return (await tx.solicitacao.findUnique({ where: { id }, select: { status: true } }))?.status ?? "CANCELADA";
}

/** Ciclo valendo para a base agora (ou null). */
export async function activeCycle(tx: Tx, baseId: string, now = new Date()) {
  const c = await tx.cicloBase.findUnique({ where: { baseId } });
  if (!c) return null;
  return holdActive({ ...c, sourceStatus: await sourceStatus(tx, c.sourceSolicitacaoId) }, now) ? c : null;
}

/**
 * S16: pedido ainda em andamento (aguardando aprovação até enviado, antes de recebido/recusado/cancelado) da base
 * ou franquia, ou null. Enquanto existir, não abre outro: vale para base e franquia, com ou sem o ciclo ligado.
 * Na franquia (S20) a conta é por tipo: um pedido de insumos e um de lacres podem andar juntos.
 */
export async function pedidoEmAndamento(tx: Pick<Tx, "solicitacao" | "cicloBase">, baseId: string, tipo?: TipoPedido) {
  // "Liberar" em Ciclos e bloqueios (revokedAt) também libera um pedido novo: os que já estavam em andamento
  // antes da liberação deixam de travar (correção pedida pelo Diogo, 2026-11-30). Os abertos depois voltam a travar.
  const liberadoEm = (await tx.cicloBase.findUnique({ where: { baseId }, select: { revokedAt: true } }))?.revokedAt ?? null;
  const abertos = await tx.solicitacao.findMany({
    where: { baseId, status: { in: ABERTOS }, novoPedidoLiberadoEm: null, ...(liberadoEm && { createdAt: { gt: liberadoEm } }) },
    orderBy: { createdAt: "desc" },
    select: { number: true, itens: { select: { produto: { select: { lacre: true, name: true } } } } },
  });
  const s = tipo ? abertos.find((a) => tipoPedidoFranquia(a.itens.map((i) => i.produto)) === tipo) : abertos[0];
  return s ? formatNumber(s.number) : null;
}

/** S20: pedido de cada vaga do ciclo da franquia ainda vale (não foi recusado nem cancelado)? */
async function vagasVivas(tx: Tx, c: { insumosSolicitacaoId: string | null; lacresSolicitacaoId: string | null }) {
  const vivo = async (id: string | null) => !!id && COUNTED.includes((await sourceStatus(tx, id)) ?? "CANCELADA");
  return { insumos: await vivo(c.insumosSolicitacaoId), lacres: await vivo(c.lacresSolicitacaoId) };
}

/** S20: estado do ciclo da franquia agora (vagas usadas e bloqueio). */
export async function estadoFranquia(tx: Tx, baseId: string, now = new Date()) {
  const c = await tx.cicloBase.findUnique({ where: { baseId } });
  if (!c) return { ciclo: null, ...estadoCicloFranquia(null, { insumos: false, lacres: false }, now) };
  const ciclo = { insumosId: c.insumosSolicitacaoId, lacresId: c.lacresSolicitacaoId, blockedUntil: c.blockedUntil, revokedAt: c.revokedAt };
  return { ciclo: c, ...estadoCicloFranquia(ciclo, await vagasVivas(tx, c), now) };
}

/** O que a tela de pedido avisa antes de enviar: ciclo (data), vaga do tipo já feita e pedido em andamento. */
export async function avisosDoPedido(tx: Tx, base: Base, tipo: TipoPedido | undefined, cfg: PedidoSettings, now = new Date()) {
  if (base.type === "FRANQUIA" && tipo) {
    const st = cfg.cicloAtivo ? await estadoFranquia(tx, base.id, now) : null;
    return {
      cicloAte: st?.bloqueada ? st.ciclo!.blockedUntil : null,
      jaFez: !!st && (tipo === "INSUMOS" ? st.insumos : st.lacres),
      foraDoDia: false,
      emAndamento: await pedidoEmAndamento(tx, base.id, tipo),
    };
  }
  const c = base.type === "BASE" && cfg.cicloAtivo ? await activeCycle(tx, base.id, now) : null;
  return { cicloAte: c?.blockedUntil ?? null, jaFez: false, foraDoDia: base.type === "BASE" && !(await baseLiberadaAgora(tx, base.id, now)), emAndamento: await pedidoEmAndamento(tx, base.id) };
}

/** Quanto a base já pediu do produto no período do limite. */
async function usedInPeriod(tx: Tx, baseId: string, p: Produto, revokedAt: Date | null, now: Date) {
  const r = await tx.solicitacaoItem.aggregate({
    _sum: { requested: true },
    where: { produtoId: p.id, cancelledAt: null, solicitacao: { baseId, status: { in: COUNTED }, createdAt: { gte: periodStart(now, p.limitBlockDays, revokedAt) } } },
  });
  return r._sum.requested ?? 0;
}

/** Barra o pedido que fere S1, S2 ou S3. */
export async function checkBeforeCreate(
  tx: Tx,
  user: CurrentUser,
  base: Base,
  itens: { produtoId: string; quantity: number }[],
  produtos: Produto[],
  peopleCount: number | null | undefined,
  cfg: PedidoSettings,
  now = new Date(),
  prazo: number | null = null,
) {
  // S20: lacre e insumo não vão no mesmo pedido da franquia (vale também para quem aprova).
  if (base.type === "FRANQUIA" && !tipoPedidoFranquia(produtos)) throw new DomainError("Lacre e insumo não vão no mesmo pedido da franquia: faça um pedido de insumos e outro de lacres.");
  if (isExempt(user)) return;
  if (base.type === "BASE") {
    // S22/S23: a base só pede às segundas e terças, a não ser que o Dev/Admin tenha liberado a base por hoje.
    if (!(await baseLiberadaAgora(tx, base.id, now))) throw new DomainError(MSG_FORA_DO_DIA);
    if (!peopleCount) throw new DomainError("Informe o número de pessoas na base.");
    const c = cfg.cicloAtivo ? await activeCycle(tx, base.id, now) : null;
    if (c) throw new DomainError(`Esta base está no ciclo e poderá fazer uma nova solicitação após ${fmtDateTime(c.blockedUntil)}.`);
    if (cfg.cicloAtivo && escolhePrazo(base.type, base.regional?.code) && !prazo)
      throw new DomainError("Escolha para quanto tempo são os insumos: 1 ou 2 semanas. Para mais de 2 semanas, fale com o administrador.");
  }
  // S20: franquia, duas vagas por ciclo (insumos e lacres); só bloqueia depois das duas.
  const tipo = base.type === "FRANQUIA" ? tipoPedidoFranquia(produtos) : null;
  if (tipo && cfg.cicloAtivo) {
    const st = await estadoFranquia(tx, base.id, now);
    if (st.bloqueada) throw new DomainError(`Esta franquia já fez a solicitação de lacres do ciclo e poderá fazer outra após ${fmtDateTime(st.ciclo!.blockedUntil)}.`);
    if (tipo === "INSUMOS" && st.insumos) throw new DomainError("Esta franquia já fez a solicitação de insumos deste ciclo. Falta só a de lacres.");
    if (tipo === "LACRES" && st.lacres) throw new DomainError("Esta franquia já fez a solicitação de lacres deste ciclo. Falta só a de insumos.");
  }
  // S16: um pedido por vez (na franquia, um por tipo). A base já travada em criar() garante que dois envios ao mesmo tempo não passam.
  const aberto = await pedidoEmAndamento(tx, base.id, tipo ?? undefined);
  if (aberto) throw new DomainError(`A solicitação ${aberto} de ${base.code} ainda está em andamento. Só dá para fazer outra depois que ela for recebida, recusada ou cancelada.`);
  await checkLimitesProdutos(tx, user, base, itens, produtos, cfg, now);
}

/** S3: produto bloqueado ou acima do limite do período. Vale ao criar e ao adicionar item num pedido aberto (S33). */
export async function checkLimitesProdutos(
  tx: Tx,
  user: CurrentUser,
  base: Base,
  itens: { produtoId: string; quantity: number }[],
  produtos: Produto[],
  cfg: PedidoSettings,
  now = new Date(),
) {
  if (isExempt(user) || !cfg.limitesAtivos) return;
  const blocks = new Map((await tx.bloqueioProduto.findMany({ where: { baseId: base.id, produtoId: { in: produtos.map((p) => p.id) } } })).map((b) => [b.produtoId, b]));
  for (const it of itens) {
    const p = produtos.find((x) => x.id === it.produtoId)!;
    const b = blocks.get(p.id);
    if (b && holdActive({ ...b, sourceStatus: await sourceStatus(tx, b.sourceSolicitacaoId) }, now))
      throw new DomainError(`${p.name} está bloqueado para nova solicitação até ${fmtDateTime(b.blockedUntil)}.`);
    const limit = limitFor(p, base.type);
    if (limit == null || limit <= 0) continue;
    const err = limitError(p.name, p.unit, limit, await usedInPeriod(tx, base.id, p, b?.revokedAt ?? null, now), it.quantity);
    if (err) throw new DomainError(err);
  }
}

/** Depois de criar: bloqueia o produto que atingiu o limite e começa o ciclo da base. */
export async function afterCreate(tx: Tx, user: CurrentUser, base: Base, solicitacaoId: string, produtos: Produto[], cfg: PedidoSettings, now = new Date(), prazo: number | null = null) {
  if (isExempt(user)) return;
  await bloquearAtingidos(tx, user, base, solicitacaoId, produtos, cfg, now);
  await iniciarCiclo(tx, user, base, solicitacaoId, produtos, cfg, now, prazo);
}

/** S3: o produto que atingiu o limite com este pedido fica bloqueado. Vale ao criar e ao adicionar item (S33). */
export async function bloquearAtingidos(tx: Tx, user: CurrentUser, base: Base, solicitacaoId: string, produtos: Produto[], cfg: PedidoSettings, now = new Date()) {
  if (isExempt(user)) return;
  for (const p of cfg.limitesAtivos ? produtos : []) {
    const limit = limitFor(p, base.type);
    if (limit == null || limit <= 0) continue;
    const prev = await tx.bloqueioProduto.findUnique({ where: { baseId_produtoId: { baseId: base.id, produtoId: p.id } } });
    const used = await usedInPeriod(tx, base.id, p, prev?.revokedAt ?? null, now);
    if (used < limit) continue;
    const data = {
      blockedUntil: new Date(now.getTime() + p.limitBlockDays * 86_400_000),
      reason: `Limite de ${limit} ${p.unit} atingido automaticamente na solicitação.`,
      sourceSolicitacaoId: solicitacaoId,
      revokedAt: null,
      updatedById: user.id,
    };
    await tx.bloqueioProduto.upsert({ where: { baseId_produtoId: { baseId: base.id, produtoId: p.id } }, update: data, create: { ...data, baseId: base.id, produtoId: p.id } });
  }
}

/** S1/S20: o pedido novo começa (ou fecha, na franquia) o ciclo da base. */
async function iniciarCiclo(tx: Tx, user: CurrentUser, base: Base, solicitacaoId: string, produtos: Produto[], cfg: PedidoSettings, now: Date, prazo: number | null) {
  if (base.type === "FRANQUIA" && cfg.cicloAtivo) {
    const tipo = tipoPedidoFranquia(produtos);
    const row = await tx.cicloBase.findUnique({ where: { baseId: base.id } });
    const atual = row && !cicloFranquiaAcabou({ insumosId: row.insumosSolicitacaoId, lacresId: row.lacresSolicitacaoId, blockedUntil: row.blockedUntil, revokedAt: row.revokedAt }, now) ? row : null;
    // Ciclo novo começa sem vagas; ciclo aberto mantém a vaga do outro tipo e troca a deste.
    const insumosId = tipo === "INSUMOS" ? solicitacaoId : (atual?.insumosSolicitacaoId ?? null);
    const lacresId = tipo === "LACRES" ? solicitacaoId : (atual?.lacresSolicitacaoId ?? null);
    const vivas = await vagasVivas(tx, { insumosSolicitacaoId: insumosId, lacresSolicitacaoId: lacresId });
    // S24: franquia só pede lacres; o pedido de lacres fecha o ciclo.
    const completo = vivas.lacres;
    const data = {
      insumosSolicitacaoId: insumosId,
      lacresSolicitacaoId: lacresId,
      // Só bloqueia com as duas vagas feitas; antes disso o ciclo fica aberto (blockedUntil = agora, sem bloquear).
      blockedUntil: completo ? addMonths(now, cfg.cicloMeses) : now,
      sourceSolicitacaoId: completo ? solicitacaoId : null,
      reason: completo ? `Franquia fez o pedido de lacres: bloqueada por ${meses(cfg.cicloMeses)}.` : `Franquia fez ${tipo === "INSUMOS" ? "insumos" : "lacres"}; falta ${tipo === "INSUMOS" ? "lacres" : "insumos"} para fechar o ciclo.`,
      revokedAt: null,
      updatedById: user.id,
    };
    await tx.cicloBase.upsert({ where: { baseId: base.id }, update: data, create: { ...data, baseId: base.id } });
  }
  if (base.type === "BASE" && cfg.cicloAtivo) {
    const data = {
      blockedUntil: prazo ? fimDoPrazo(now, prazo) : addMonths(now, cfg.cicloMeses),
      sourceSolicitacaoId: solicitacaoId,
      reason: prazo ? `A base pediu insumos para ${semanas(prazo)}.` : `Ciclo automático de ${meses(cfg.cicloMeses)} iniciado após a solicitação.`,
      revokedAt: null,
      updatedById: user.id,
    };
    await tx.cicloBase.upsert({ where: { baseId: base.id }, update: data, create: { ...data, baseId: base.id } });
  }
}

/** Enviado: o ciclo que este pedido começou (ou fechou, na franquia) passa a contar a partir do envio. */
export async function onShipped(tx: Tx, solicitacaoId: string, baseId: string, shippedAt: Date) {
  const cfg = await getPedidoSettings();
  if (!cfg.cicloAtivo) return;
  // S31: prazo em semanas conta do pedido; o envio não muda a data.
  const s = await tx.solicitacao.findUnique({ where: { id: solicitacaoId }, select: { prazoSemanas: true } });
  if (s?.prazoSemanas) return;
  await tx.cicloBase.updateMany({
    where: { baseId, sourceSolicitacaoId: solicitacaoId, revokedAt: null },
    data: { blockedUntil: addMonths(shippedAt, cfg.cicloMeses), reason: `Ciclo de ${meses(cfg.cicloMeses)} contado a partir da confirmação do envio.` },
  });
}

/** Recusado/cancelado: bloqueios automáticos deste pedido caem (o ciclo cai sozinho pelo status). */
export async function onDropped(tx: Tx, solicitacaoId: string, actorId: string) {
  await tx.bloqueioProduto.updateMany({ where: { sourceSolicitacaoId: solicitacaoId, revokedAt: null }, data: { revokedAt: new Date(), updatedById: actorId } });
}

/**
 * S16: liberar um pedido novo para a base mesmo com este ainda em andamento (botão na solicitação, para quem
 * tem solicitacoes.liberar). Marca o ciclo da base como liberado agora: os pedidos abertos antes deixam de
 * travar; o próximo pedido volta a seguir a regra normal.
 */
export async function liberarNovoPedido(user: CurrentUser, solicitacaoId: string) {
  if (!can(user, "solicitacoes.liberar")) throw new DomainError("Sem permissão.");
  const s = await db.solicitacao.findUnique({ where: { id: solicitacaoId }, include: { base: true } });
  if (!s || !canAccessBase(user, s.base)) throw new DomainError("Solicitação não encontrada.");
  const agora = new Date();
  await db.$transaction(async (tx) => {
    // Grava no(s) pedido(s) em andamento da base: a liberação não se perde quando ela fizer o próximo pedido.
    await tx.solicitacao.updateMany({ where: { baseId: s.baseId, status: { in: ABERTOS }, novoPedidoLiberadoEm: null }, data: { novoPedidoLiberadoEm: agora } });
    // E libera o ciclo da base (S1), se houver.
    await tx.cicloBase.updateMany({ where: { baseId: s.baseId }, data: { revokedAt: agora, updatedById: user.id } });
    await audit(
      { actorId: user.id, action: "solicitacao.liberar-novo", entity: "Solicitacao", entityId: s.id, summary: `Liberou novo pedido para ${s.base.code} (com ${formatNumber(s.number)} em andamento)` },
      tx,
    );
  });
}

/**
 * S23: urgência. Libera a base própria para pedir hoje (fora de segunda e terça) e também o que mais a travaria: o ciclo
 * (S1) e os pedidos em andamento (S16). Vale para um pedido: o próximo começa um ciclo novo e a regra volta.
 * As marcas levam a mesma hora da liberação: é por ela que o cancelamento sabe o que desfazer.
 */
export async function liberarDia(user: CurrentUser, baseId: string, agora = new Date()) {
  if (!can(user, "solicitacoes.liberar")) throw new DomainError("Sem permissão.");
  const dia = diaDeHoje(agora);
  await db.$transaction(async (tx) => {
    const base = await tx.base.findUnique({ where: { id: baseId } });
    if (!base || !base.active || base.type !== "BASE" || !canAccessBase(user, base)) throw new DomainError("Base não encontrada.");
    await lockBase(tx, base.id);
    const jaTem = await tx.liberacaoDia.findUnique({ where: { baseId_dia: { baseId: base.id, dia } } });
    if (jaTem) throw new DomainError("Esta base já está liberada para hoje.");
    const row = await tx.liberacaoDia.create({ data: { baseId: base.id, dia, createdById: user.id, createdAt: agora } });
    const ciclo = await tx.cicloBase.updateMany({ where: { baseId: base.id, revokedAt: null, blockedUntil: { gt: agora } }, data: { revokedAt: agora, updatedById: user.id } });
    await tx.solicitacao.updateMany({ where: { baseId: base.id, status: { in: ABERTOS }, novoPedidoLiberadoEm: null }, data: { novoPedidoLiberadoEm: agora } });
    await audit(
      { actorId: user.id, action: "solicitacao.liberarDia", entity: "LiberacaoDia", entityId: row.id, summary: `Liberou a base ${base.code} para pedir hoje (${dia.split("-").reverse().join("/")}), fora de segunda e terça${ciclo.count ? ", e o ciclo dela" : ""}` },
      tx,
    );
  });
}

/** S23: cancela a liberação. Se a base ainda não pediu, o ciclo e os pedidos em andamento voltam a travar como antes. */
export async function cancelarLiberacaoDia(user: CurrentUser, id: string) {
  if (!can(user, "solicitacoes.liberar")) throw new DomainError("Sem permissão.");
  await db.$transaction(async (tx) => {
    const row = await tx.liberacaoDia.findUnique({ where: { id }, include: { base: true } });
    if (!row || !canAccessBase(user, row.base)) throw new DomainError("Registro não encontrado.");
    await lockBase(tx, row.baseId);
    await tx.liberacaoDia.delete({ where: { id } });
    await tx.cicloBase.updateMany({ where: { baseId: row.baseId, revokedAt: row.createdAt }, data: { revokedAt: null, updatedById: user.id } });
    await tx.solicitacao.updateMany({ where: { baseId: row.baseId, novoPedidoLiberadoEm: row.createdAt }, data: { novoPedidoLiberadoEm: null } });
    await audit({ actorId: user.id, action: "solicitacao.cancelarLiberacaoDia", entity: "LiberacaoDia", entityId: id, summary: `Cancelou a liberação do dia da base ${row.base.code}` }, tx);
  });
}
