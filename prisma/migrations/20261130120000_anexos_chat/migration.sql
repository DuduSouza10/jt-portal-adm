-- Fotos e áudios do chat (S25): apagados depois de 7 dias.
CREATE TABLE "Anexo" (
    "id" TEXT NOT NULL,
    "donoId" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamanho" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Anexo_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Anexo_createdAt_idx" ON "Anexo"("createdAt");
ALTER TABLE "Anexo" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "SolicitacaoEvento" ADD COLUMN "anexoId" TEXT, ADD COLUMN "anexoTipo" TEXT;
ALTER TABLE "SolicitacaoEvento" ADD CONSTRAINT "SolicitacaoEvento_anexoId_fkey" FOREIGN KEY ("anexoId") REFERENCES "Anexo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DuvidaMensagem" ADD COLUMN "anexoId" TEXT, ADD COLUMN "anexoTipo" TEXT;
ALTER TABLE "DuvidaMensagem" ADD CONSTRAINT "DuvidaMensagem_anexoId_fkey" FOREIGN KEY ("anexoId") REFERENCES "Anexo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
