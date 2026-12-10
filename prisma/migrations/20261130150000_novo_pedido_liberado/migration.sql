-- S16: pedido liberado para a base fazer outro com este em andamento.
ALTER TABLE "Solicitacao" ADD COLUMN "novoPedidoLiberadoEm" TIMESTAMP(3);
