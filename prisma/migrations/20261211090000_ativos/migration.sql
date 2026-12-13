-- CreateEnum
CREATE TYPE "AtivoStatus" AS ENUM ('ESTOQUE', 'EM_OPERACAO', 'OCIOSO', 'RESERVADO', 'EM_TRANSITO', 'BAIXA');

-- CreateEnum
CREATE TYPE "AtivoEstado" AS ENUM ('NOVO', 'BOM', 'REGULAR', 'EM_MANUTENCAO', 'SUCATA');

-- CreateEnum
CREATE TYPE "AtivoMovTipo" AS ENUM ('CADASTRO', 'SEPARACAO', 'ENVIO', 'RECEBIMENTO', 'ESTORNO');

-- AlterTable
ALTER TABLE "Base" ADD COLUMN     "centroCusto" TEXT;

-- CreateTable
CREATE TABLE "AtivoTipo" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "solicitavel" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "AtivoTipo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ativo" (
    "id" TEXT NOT NULL,
    "plaqueta" TEXT NOT NULL,
    "tipoId" TEXT NOT NULL,
    "baseId" TEXT NOT NULL,
    "responsavelId" TEXT,
    "status" "AtivoStatus" NOT NULL DEFAULT 'ESTOQUE',
    "estado" "AtivoEstado" NOT NULL DEFAULT 'BOM',
    "local" TEXT,
    "marca" TEXT,
    "modelo" TEXT,
    "serie" TEXT,
    "imei" TEXT,
    "notaFiscal" TEXT,
    "observacao" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Ativo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtivoMovimentacao" (
    "id" TEXT NOT NULL,
    "ativoId" TEXT NOT NULL,
    "tipo" "AtivoMovTipo" NOT NULL,
    "baseAntes" TEXT,
    "baseDepois" TEXT NOT NULL,
    "responsavelAntes" TEXT,
    "responsavelDepois" TEXT,
    "solicitacaoId" TEXT,
    "actorId" TEXT,
    "actorNome" TEXT NOT NULL,
    "nota" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AtivoMovimentacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolicitacaoAtivo" (
    "id" TEXT NOT NULL,
    "solicitacaoId" TEXT NOT NULL,
    "tipoId" TEXT NOT NULL,
    "ativoId" TEXT,
    "statusAntes" "AtivoStatus",
    "baseAntesId" TEXT,
    "responsavelAntesId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelNote" TEXT,

    CONSTRAINT "SolicitacaoAtivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtivoFoto" (
    "id" TEXT NOT NULL,
    "ativoId" TEXT,
    "solicitacaoId" TEXT,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AtivoFoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeishuSyncAtivo" (
    "id" TEXT NOT NULL,
    "ativoId" TEXT NOT NULL,
    "campos" JSONB NOT NULL,
    "pendencias" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SIMULACAO',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeishuSyncAtivo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AtivoTipo_nome_key" ON "AtivoTipo"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "Ativo_plaqueta_key" ON "Ativo"("plaqueta");

-- CreateIndex
CREATE INDEX "Ativo_baseId_status_idx" ON "Ativo"("baseId", "status");

-- CreateIndex
CREATE INDEX "Ativo_tipoId_idx" ON "Ativo"("tipoId");

-- CreateIndex
CREATE INDEX "Ativo_responsavelId_idx" ON "Ativo"("responsavelId");

-- CreateIndex
CREATE INDEX "AtivoMovimentacao_ativoId_createdAt_idx" ON "AtivoMovimentacao"("ativoId", "createdAt");

-- CreateIndex
CREATE INDEX "SolicitacaoAtivo_solicitacaoId_idx" ON "SolicitacaoAtivo"("solicitacaoId");

-- CreateIndex
CREATE INDEX "SolicitacaoAtivo_ativoId_idx" ON "SolicitacaoAtivo"("ativoId");

-- CreateIndex
CREATE INDEX "AtivoFoto_ativoId_idx" ON "AtivoFoto"("ativoId");

-- CreateIndex
CREATE INDEX "AtivoFoto_createdAt_idx" ON "AtivoFoto"("createdAt");

-- CreateIndex
CREATE INDEX "FeishuSyncAtivo_createdAt_idx" ON "FeishuSyncAtivo"("createdAt");

-- CreateIndex
CREATE INDEX "FeishuSyncAtivo_ativoId_idx" ON "FeishuSyncAtivo"("ativoId");

-- AddForeignKey
ALTER TABLE "Ativo" ADD CONSTRAINT "Ativo_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "AtivoTipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ativo" ADD CONSTRAINT "Ativo_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "Base"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ativo" ADD CONSTRAINT "Ativo_responsavelId_fkey" FOREIGN KEY ("responsavelId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtivoMovimentacao" ADD CONSTRAINT "AtivoMovimentacao_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "Ativo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitacaoAtivo" ADD CONSTRAINT "SolicitacaoAtivo_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "Solicitacao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitacaoAtivo" ADD CONSTRAINT "SolicitacaoAtivo_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "AtivoTipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolicitacaoAtivo" ADD CONSTRAINT "SolicitacaoAtivo_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "Ativo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtivoFoto" ADD CONSTRAINT "AtivoFoto_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "Ativo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeishuSyncAtivo" ADD CONSTRAINT "FeishuSyncAtivo_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "Ativo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- RLS em toda tabela nova (a API pública do Supabase não pode ver nada)
ALTER TABLE "AtivoTipo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Ativo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AtivoMovimentacao" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SolicitacaoAtivo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AtivoFoto" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FeishuSyncAtivo" ENABLE ROW LEVEL SECURITY;

-- Descrições oficiais
INSERT INTO "AtivoTipo" ("id", "nome") VALUES
  ('tipo_pda', 'PDA'), ('tipo_cpu', 'CPU'), ('tipo_monitor', 'MONITOR DE VIDEO'), ('tipo_notebook', 'NOTEBOOK'),
  ('tipo_impressora', 'IMPRESSORA'), ('tipo_mesa', 'MESA'), ('tipo_cadeira', 'CADEIRA'), ('tipo_armario', 'ARMÁRIO'),
  ('tipo_frigobar', 'FRIGOBAR'), ('tipo_refrigerador', 'REFRIGERADOR'), ('tipo_microondas', 'MICROONDAS'),
  ('tipo_bebedouro', 'BEBEDOURO'), ('tipo_tablet', 'TABLET'), ('tipo_celular', 'CELULAR'),
  ('tipo_dvr', 'GRAVADOR DE VIDEO (DVR)'), ('tipo_camera', 'CAMERA DE SEGURANÇA');
