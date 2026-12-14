import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/lib/errors";
import { loadProdutos, move, newBatchId, produtoLabel } from "./engine";
import { normalizeItems, planShipment, type ItemInput } from "./rules";

/**
 * API do estoque para o módulo de SOLICITAÇÕES (Eduardo). Regra K4 em docs/regras-de-negocio.md.
 *
 *   aprovar  → reservar()        o disponível cai, o físico não
 *   recusar/cancelar → liberarReserva()
 *   enviar   → baixarReserva()   baixa o enviado (pode ser parcial) e libera o resto
 *   voltar etapa (S25) → estornarBaixa() / estornarEntradaFranquia()   desfazem o envio e o recebimento
 *
 * Todas recebem o `tx` da transação do chamador: a mudança de status da solicitação e o estoque
 * entram ou falham juntos. Falta de saldo → DomainError com o código do produto na mensagem.
 * A permissão (ex.: solicitacoes.aprovar) é checada pelo chamador; aqui não há checagem de usuário.
 *
 * Exemplo (no service de solicitações):
 *   await db.$transaction(async (tx) => {
 *     await tx.solicitacao.update({ where: { id }, data: { status: "APROVADA" } });
 *     await reservar(tx, { solicitacaoId: id, almoxarifadoId, actorId: user.id, itens });
 *     await audit({...}, tx);
 *   }, STOCK_TX);
 */

type Tx = Prisma.TransactionClient;
const REF = "solicitacao";
const ESTORNO_RECEBIMENTO = "recebimento-estorno";

export { STOCK_TX } from "./engine";

/**
 * Trava a SOLICITAÇÃO até o fim da transação (advisory lock do Postgres).
 * Sem isso, a mesma solicitação em duas transações ao mesmo tempo (clique duplo, dois aprovadores)
 * reservaria ou baixaria duas vezes. Usa advisory lock e não FOR UPDATE nas reservas porque, na
 * primeira aprovação, ainda não existe linha de reserva para travar.
 * Sempre a primeira trava das funções abaixo (antes das linhas de saldo), então não gera deadlock.
 */
async function lockSolicitacao(tx: Tx, solicitacaoId: string) {
  const key = `estoque:${REF}:${solicitacaoId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

export async function reservar(
  tx: Tx,
  p: { solicitacaoId: string; almoxarifadoId: string; actorId: string | null; itens: ItemInput[]; /** Trava de estoque desligada: reserva acima do saldo. */ semSaldo?: boolean },
) {
  const itens = normalizeItems(p.itens);
  await lockSolicitacao(tx, p.solicitacaoId);
  const base = await tx.base.findUnique({ where: { id: p.almoxarifadoId } });
  if (!base || base.type !== "ALMOXARIFADO" || !base.active) throw new DomainError("Almoxarifado inválido.");
  // Só uma solicitação recusada/cancelada (LIBERADA) pode ser reservada de novo.
  const anterior = await tx.stockReservation.findFirst({
    where: { refType: REF, refId: p.solicitacaoId, status: { in: ["ATIVA", "BAIXADA"] } },
    select: { status: true },
  });
  if (anterior?.status === "ATIVA") throw new DomainError("Esta solicitação já tem reserva ativa.");
  if (anterior?.status === "BAIXADA") throw new DomainError("Esta solicitação já foi enviada; não pode ser reservada de novo.");

  // Produto inativo não aceita solicitação (decisão do Eduardo, revisão do PR #5). Liberar e baixar
  // não exigem: uma solicitação já aprovada pode ser recusada, cancelada ou enviada mesmo assim.
  const produtos = await loadProdutos(tx, itens.map((i) => i.produtoId), { requireActive: true });
  const batchId = newBatchId();
  for (const it of itens) {
    await move(tx, {
      baseId: base.id,
      produtoId: it.produtoId,
      label: produtoLabel(produtos.get(it.produtoId)!),
      op: { type: "RESERVA", quantity: it.quantity, semSaldo: p.semSaldo },
      batchId,
      actorId: p.actorId,
      refType: REF,
      refId: p.solicitacaoId,
    });
    // upsert: uma solicitação aprovada de novo depois de recusada (LIBERADA) reaproveita a linha.
    await tx.stockReservation.upsert({
      where: {
        refType_refId_baseId_produtoId: { refType: REF, refId: p.solicitacaoId, baseId: base.id, produtoId: it.produtoId },
      },
      update: { quantity: it.quantity, shipped: 0, status: "ATIVA" },
      create: { refType: REF, refId: p.solicitacaoId, baseId: base.id, produtoId: it.produtoId, quantity: it.quantity },
    });
  }
}

async function activeReservations(tx: Tx, solicitacaoId: string) {
  // Ordenado por produto: mesma ordem de travamento das outras operações.
  return tx.stockReservation.findMany({
    where: { refType: REF, refId: solicitacaoId, status: "ATIVA" },
    include: { produto: true },
    orderBy: { produtoId: "asc" },
  });
}

/** Recusa ou cancelamento: devolve tudo o que estava reservado. Sem reserva ativa = não faz nada. */
export async function liberarReserva(tx: Tx, p: { solicitacaoId: string; actorId: string | null }) {
  await lockSolicitacao(tx, p.solicitacaoId);
  const reservas = await activeReservations(tx, p.solicitacaoId);
  const batchId = newBatchId();
  for (const r of reservas) {
    await move(tx, {
      baseId: r.baseId,
      produtoId: r.produtoId,
      label: produtoLabel(r.produto),
      op: { type: "LIBERACAO", quantity: r.quantity },
      batchId,
      actorId: p.actorId,
      refType: REF,
      refId: p.solicitacaoId,
    });
    await tx.stockReservation.update({ where: { id: r.id }, data: { status: "LIBERADA" } });
  }
}

/**
 * Envio: baixa o que saiu e libera o resto.
 * `enviados` ausente = enviou tudo o que estava reservado. Produto reservado que não aparece em
 * `enviados` conta como 0 enviado (tudo liberado).
 */
export async function baixarReserva(
  tx: Tx,
  p: { solicitacaoId: string; actorId: string | null; enviados?: ItemInput[] },
) {
  await lockSolicitacao(tx, p.solicitacaoId);
  const reservas = await activeReservations(tx, p.solicitacaoId);
  if (!reservas.length) throw new DomainError("Esta solicitação não tem reserva ativa para enviar.");
  const enviados = p.enviados ? new Map(normalizeItems(p.enviados, { allowZero: true }).map((i) => [i.produtoId, i.quantity])) : null;
  if (enviados) {
    const reservados = new Set(reservas.map((r) => r.produtoId));
    for (const id of enviados.keys()) if (!reservados.has(id)) throw new DomainError("Produto enviado sem reserva nesta solicitação.");
  }

  const batchId = newBatchId();
  for (const r of reservas) {
    const label = produtoLabel(r.produto);
    let plan;
    try {
      plan = planShipment(r.quantity, enviados ? (enviados.get(r.produtoId) ?? 0) : undefined);
    } catch (e) {
      if (e instanceof DomainError) throw new DomainError(`${label}: ${e.message}`);
      throw e;
    }
    const common = { baseId: r.baseId, produtoId: r.produtoId, label, batchId, actorId: p.actorId, refType: REF, refId: p.solicitacaoId };
    if (plan.baixa) await move(tx, { ...common, op: { type: "BAIXA", quantity: plan.baixa } });
    if (plan.liberacao) await move(tx, { ...common, op: { type: "LIBERACAO", quantity: plan.liberacao } });
    await tx.stockReservation.update({ where: { id: r.id }, data: { status: "BAIXADA", shipped: plan.baixa } });
  }
}

/**
 * Recebimento numa FRANQUIA (K7): o que foi enviado entra no estoque da própria franquia, com o custo
 * médio do almoxarifado que enviou. Chamado pelo service de solicitações ao confirmar o recebimento.
 */
export async function entradaFranquia(tx: Tx, p: { solicitacaoId: string; franquiaId: string; actorId: string | null }) {
  await lockSolicitacao(tx, p.solicitacaoId);
  // Já entrou (clique duplo)? Compara os lançamentos de entrada com os estornos (S25): depois de um estorno entra de novo.
  const lotes = (refType: string) => tx.stockMovement.findMany({ where: { refType, refId: p.solicitacaoId }, select: { batchId: true }, distinct: ["batchId"] });
  if ((await lotes("recebimento")).length > (await lotes(ESTORNO_RECEBIMENTO)).length) return;
  const enviados = await tx.stockReservation.findMany({
    where: { refType: REF, refId: p.solicitacaoId, status: "BAIXADA", shipped: { gt: 0 } },
    include: { produto: true },
    orderBy: { produtoId: "asc" },
  });
  if (!enviados.length) return;
  const custos = await tx.stockBalance.findMany({
    where: { OR: enviados.map((r) => ({ baseId: r.baseId, produtoId: r.produtoId })) },
    select: { baseId: true, produtoId: true, avgCost: true },
  });
  const custo = (r: { baseId: string; produtoId: string }) => {
    const c = Number(custos.find((x) => x.baseId === r.baseId && x.produtoId === r.produtoId)?.avgCost ?? 0);
    return c > 0 ? c : null;
  };
  const batchId = newBatchId();
  for (const r of enviados) {
    await move(tx, {
      baseId: p.franquiaId,
      produtoId: r.produtoId,
      label: produtoLabel(r.produto),
      op: { type: "ENTRADA", quantity: r.shipped },
      unitCost: custo(r),
      batchId,
      actorId: p.actorId,
      reason: "Recebimento do pedido",
      refType: "recebimento",
      refId: p.solicitacaoId,
    });
  }
}

/**
 * S25 (voltar etapa): desfaz o envio. O que foi baixado volta ao físico do almoxarifado (entrada ao mesmo custo da baixa,
 * para o custo médio não mudar) e a reserva volta a valer inteira (`manterReserva`), ou fica liberada (quando o pedido
 * volta para "Aguardando aprovação"). Reservar de novo exige saldo disponível: se outro pedido já ocupou o que sobrou
 * da reserva, a mensagem diz o produto e o disponível.
 */
export async function estornarBaixa(tx: Tx, p: { solicitacaoId: string; actorId: string | null; manterReserva: boolean; motivo: string }) {
  await lockSolicitacao(tx, p.solicitacaoId);
  const baixadas = await tx.stockReservation.findMany({
    where: { refType: REF, refId: p.solicitacaoId, status: "BAIXADA" },
    include: { produto: true },
    orderBy: { produtoId: "asc" },
  });
  if (!baixadas.length) throw new DomainError("Esta solicitação não tem baixa de estoque para estornar.");
  const batchId = newBatchId();
  for (const r of baixadas) {
    const common = { baseId: r.baseId, produtoId: r.produtoId, label: produtoLabel(r.produto), batchId, actorId: p.actorId, refType: REF, refId: p.solicitacaoId };
    if (r.shipped > 0) {
      const baixa = await tx.stockMovement.findFirst({
        where: { refType: REF, refId: p.solicitacaoId, baseId: r.baseId, produtoId: r.produtoId, type: "BAIXA" },
        orderBy: { createdAt: "desc" },
        select: { unitCost: true },
      });
      await move(tx, { ...common, op: { type: "ENTRADA", quantity: r.shipped }, unitCost: baixa?.unitCost != null ? Number(baixa.unitCost) : null, reason: p.motivo });
    }
    if (p.manterReserva) await move(tx, { ...common, op: { type: "RESERVA", quantity: r.quantity }, reason: p.motivo });
    await tx.stockReservation.update({ where: { id: r.id }, data: { status: p.manterReserva ? "ATIVA" : "LIBERADA", shipped: 0 } });
  }
}

/**
 * S25 (voltar etapa): desfaz o recebimento numa franquia. O que entrou no estoque dela sai de novo. Se a franquia já
 * usou parte, o saldo não cobre e o estorno é recusado (nada é alterado).
 */
export async function estornarEntradaFranquia(tx: Tx, p: { solicitacaoId: string; actorId: string | null; motivo: string }) {
  await lockSolicitacao(tx, p.solicitacaoId);
  const lotes = (refType: string) => tx.stockMovement.findMany({ where: { refType, refId: p.solicitacaoId }, select: { batchId: true }, distinct: ["batchId"] });
  if ((await lotes("recebimento")).length <= (await lotes(ESTORNO_RECEBIMENTO)).length) return; // nada entrou, ou já foi estornado
  const ultima = await tx.stockMovement.findFirst({ where: { refType: "recebimento", refId: p.solicitacaoId }, orderBy: { createdAt: "desc" }, select: { batchId: true } });
  const entradas = await tx.stockMovement.findMany({
    where: { refType: "recebimento", refId: p.solicitacaoId, batchId: ultima!.batchId, type: "ENTRADA" },
    include: { produto: true },
    orderBy: { produtoId: "asc" },
  });
  const batchId = newBatchId();
  for (const e of entradas) {
    try {
      await move(tx, { baseId: e.baseId, produtoId: e.produtoId, label: produtoLabel(e.produto), op: { type: "SAIDA", quantity: e.quantity }, batchId, actorId: p.actorId, reason: p.motivo, refType: ESTORNO_RECEBIMENTO, refId: p.solicitacaoId });
    } catch (err) {
      if (err instanceof DomainError) throw new DomainError(`${produtoLabel(e.produto)}: A franquia já usou parte do que recebeu, por isso o recebimento não pode ser desfeito.`);
      throw err;
    }
  }
}
