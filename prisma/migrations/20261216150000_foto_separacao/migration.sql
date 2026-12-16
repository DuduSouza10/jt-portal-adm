-- S35: foto do pedido separado (uma por pedido, apagada depois de 20 dias).
CREATE TABLE "FotoSeparacao" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FotoSeparacao_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FotoSeparacao_solicitacaoId_key" ON "FotoSeparacao"("solicitacaoId");
CREATE INDEX "FotoSeparacao_createdAt_idx" ON "FotoSeparacao"("createdAt");
ALTER TABLE "FotoSeparacao" ADD CONSTRAINT "FotoSeparacao_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "Solicitacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FotoSeparacao" ENABLE ROW LEVEL SECURITY;
