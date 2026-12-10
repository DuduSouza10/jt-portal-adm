-- CreateEnum
CREATE TYPE "SuporteStatus" AS ENUM ('PEDIDO', 'LIBERADO', 'RECUSADO', 'ENCERRADO');

-- CreateTable
CREATE TABLE "SuporteAcesso" (
    "id" TEXT NOT NULL,
    "suporteId" TEXT NOT NULL,
    "alvoId" TEXT NOT NULL,
    "status" "SuporteStatus" NOT NULL DEFAULT 'PEDIDO',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondidoEm" TIMESTAMP(3),
    "expiraEm" TIMESTAMP(3),
    "encerradoEm" TIMESTAMP(3),

    CONSTRAINT "SuporteAcesso_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SuporteAcesso_alvoId_status_idx" ON "SuporteAcesso"("alvoId", "status");

-- CreateIndex
CREATE INDEX "SuporteAcesso_suporteId_status_idx" ON "SuporteAcesso"("suporteId", "status");

-- AddForeignKey
ALTER TABLE "SuporteAcesso" ADD CONSTRAINT "SuporteAcesso_suporteId_fkey" FOREIGN KEY ("suporteId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuporteAcesso" ADD CONSTRAINT "SuporteAcesso_alvoId_fkey" FOREIGN KEY ("alvoId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Só o servidor acessa (sem acesso pela API pública do Supabase).
ALTER TABLE "SuporteAcesso" ENABLE ROW LEVEL SECURITY;
