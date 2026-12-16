-- S35: duas fotos por pedido (insumos separados e caixa fechada). As que já existem são dos insumos.
ALTER TABLE "FotoSeparacao" ADD COLUMN "tipo" TEXT NOT NULL DEFAULT 'INSUMOS';
DROP INDEX "FotoSeparacao_solicitacaoId_key";
CREATE UNIQUE INDEX "FotoSeparacao_solicitacaoId_tipo_key" ON "FotoSeparacao"("solicitacaoId", "tipo");
