-- AlterEnum
ALTER TYPE "AtivoMovTipo" ADD VALUE 'INVENTARIO';

-- AlterTable
ALTER TABLE "AtivoFoto" ADD COLUMN     "pendenciaId" TEXT;

-- CreateTable
CREATE TABLE "AtivoPendencia" (
    "id" TEXT NOT NULL,
    "baseId" TEXT NOT NULL,
    "tipoId" TEXT,
    "nome" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "lida" TEXT,
    "serie" TEXT,
    "local" TEXT,
    "estado" "AtivoEstado",
    "observacao" TEXT,
    "arquivo" TEXT NOT NULL,
    "linha" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AtivoPendencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AtivoPendencia_baseId_idx" ON "AtivoPendencia"("baseId");

-- CreateIndex
CREATE INDEX "AtivoFoto_pendenciaId_idx" ON "AtivoFoto"("pendenciaId");

-- AddForeignKey
ALTER TABLE "AtivoFoto" ADD CONSTRAINT "AtivoFoto_pendenciaId_fkey" FOREIGN KEY ("pendenciaId") REFERENCES "AtivoPendencia"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtivoPendencia" ADD CONSTRAINT "AtivoPendencia_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "Base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtivoPendencia" ADD CONSTRAINT "AtivoPendencia_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "AtivoTipo"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- RLS em toda tabela nova (a API pública do Supabase não pode ver nada)
ALTER TABLE "AtivoPendencia" ENABLE ROW LEVEL SECURITY;

-- Descrições que aparecem nas planilhas de inventário. Entram no cadastro, mas não em "Solicitar insumos".
INSERT INTO "AtivoTipo" ("id", "nome", "solicitavel") VALUES
  ('tipo_controlador', 'CONTROLADOR DE ACESSO', true), ('tipo_ventilador', 'VENTILADOR', false), ('tipo_nobreak', 'NOBREAK', false),
  ('tipo_carrinho', 'CARRINHO', false), ('tipo_teclado', 'TECLADO', false), ('tipo_estante', 'ESTANTE', false),
  ('tipo_esteira', 'ESTEIRA', false), ('tipo_mangapalete', 'MANGA PALETE', false)
ON CONFLICT DO NOTHING;
