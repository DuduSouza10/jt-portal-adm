import "server-only";
import { db } from "@/lib/db";
import { audit, diff } from "@/lib/audit";
import { DomainError } from "@/lib/errors";
import type { CurrentUser } from "@/lib/auth/session";
import type { ProdutoInput } from "./schemas";

/**
 * Cadastro de produtos (catálogo de insumos). O código identifica o produto e NÃO muda depois de criado
 * (estoque, solicitações e importações apontam para ele). Saldo e custo ficam no módulo de estoque.
 */
export async function saveProduto(actor: CurrentUser, id: string | null, input: ProdutoInput) {
  return db.$transaction(async (tx) => {
    if (id) {
      const before = await tx.produto.findUnique({ where: { id } });
      if (!before) throw new DomainError("Produto não encontrado.");
      const data = { name: input.name, unit: input.unit, active: input.active, lacre: input.lacre, limitBase: input.limitBase, limitFranquia: input.limitFranquia, limitBlockDays: input.limitBlockDays };
      await tx.produto.update({ where: { id }, data });
      await audit(
        { actorId: actor.id, action: "produto.editar", entity: "Produto", entityId: id, summary: `Editou o produto ${before.code}`, data: diff(before, data) },
        tx,
      );
      return id;
    }
    const p = await tx.produto.create({ data: input });
    await audit({ actorId: actor.id, action: "produto.criar", entity: "Produto", entityId: p.id, summary: `Criou o produto ${p.code}` }, tx);
    return p.id;
  });
}

/**
 * Exclui o produto de vez (P8). Só vale para produto que nunca foi usado: com pedido, movimentação de
 * estoque ou alteração de preço no histórico, o produto fica (a tela pede para desativar). Limites e
 * bloqueios caem junto; saldo e reserva zerados, sem histórico, são apagados antes.
 */
export async function deleteProduto(actor: CurrentUser, id: string) {
  return db.$transaction(async (tx) => {
    const produto = await tx.produto.findUnique({ where: { id } });
    if (!produto) throw new DomainError("Produto não encontrado.");
    const [pedidos, movimentos, precos, saldo] = await Promise.all([
      tx.solicitacaoItem.count({ where: { produtoId: id } }),
      tx.stockMovement.count({ where: { produtoId: id } }),
      tx.precoHistorico.count({ where: { produtoId: id } }),
      tx.stockBalance.count({ where: { produtoId: id, OR: [{ quantity: { not: 0 } }, { reserved: { not: 0 } }] } }),
    ]);
    if (pedidos || movimentos || precos || saldo)
      throw new DomainError("Este produto tem pedidos, movimentações de estoque ou alterações de preço no histórico. Desative em vez de excluir.");
    await tx.stockReservation.deleteMany({ where: { produtoId: id } });
    await tx.stockBalance.deleteMany({ where: { produtoId: id } });
    await tx.produto.delete({ where: { id } });
    await audit(
      { actorId: actor.id, action: "produto.excluir", entity: "Produto", entityId: id, summary: `Excluiu permanentemente o produto ${produto.code} (${produto.name})` },
      tx,
    );
    return { code: produto.code };
  });
}
