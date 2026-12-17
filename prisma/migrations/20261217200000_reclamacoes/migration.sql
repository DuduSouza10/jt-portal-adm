-- E35: reclamações de quem usa o sistema, e o convite que aparece uma vez.
CREATE TABLE "Reclamacao" (
    "id" TEXT NOT NULL,
    "autorId" TEXT NOT NULL,
    "baseId" TEXT,
    "nota" INTEGER NOT NULL,
    "assunto" TEXT NOT NULL,
    "pedidoNumero" INTEGER,
    "texto" TEXT NOT NULL,
    "sugestao" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOVA',
    "resposta" TEXT,
    "respondidaPor" TEXT,
    "respondidaEm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Reclamacao_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Reclamacao_status_createdAt_idx" ON "Reclamacao"("status", "createdAt");
CREATE INDEX "Reclamacao_autorId_createdAt_idx" ON "Reclamacao"("autorId", "createdAt");
ALTER TABLE "Reclamacao" ADD CONSTRAINT "Reclamacao_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Reclamacao" ADD CONSTRAINT "Reclamacao_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "Base"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Reclamacao" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" ADD COLUMN "conviteReclamacaoEm" TIMESTAMP(3);
