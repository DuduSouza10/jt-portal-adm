-- F1: financeiro das franquias (SPN), em teste. Tabelas próprias: não tocam em solicitação nem em estoque.
CREATE TABLE "FinPedido" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "baseId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDENTE',
    "mes" TEXT,
    "taxa" DECIMAL(6,2) NOT NULL,
    "motivo" TEXT,
    "createdById" TEXT NOT NULL,
    "aceiteEm" TIMESTAMP(3) NOT NULL,
    "decididoEm" TIMESTAMP(3),
    "enviadoEm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinPedido_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FinPedidoItem" (
    "id" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "produtoId" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "unidade" TEXT NOT NULL,
    "custo" DECIMAL(14,4) NOT NULL,
    "preco" DECIMAL(14,2) NOT NULL,
    "pedido" INTEGER NOT NULL,
    "aprovado" INTEGER,
    "enviado" INTEGER,

    CONSTRAINT "FinPedidoItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FinFechamento" (
    "id" TEXT NOT NULL,
    "baseId" TEXT NOT NULL,
    "mes" TEXT NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "fechadoPorId" TEXT NOT NULL,
    "fechadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "descontadoEm" TIMESTAMP(3),

    CONSTRAINT "FinFechamento_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FinPedido_number_key" ON "FinPedido"("number");
CREATE INDEX "FinPedido_baseId_mes_idx" ON "FinPedido"("baseId", "mes");
CREATE INDEX "FinPedidoItem_pedidoId_idx" ON "FinPedidoItem"("pedidoId");
CREATE UNIQUE INDEX "FinFechamento_baseId_mes_key" ON "FinFechamento"("baseId", "mes");
ALTER TABLE "FinPedido" ADD CONSTRAINT "FinPedido_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "Base"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinPedidoItem" ADD CONSTRAINT "FinPedidoItem_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "FinPedido"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinFechamento" ADD CONSTRAINT "FinFechamento_baseId_fkey" FOREIGN KEY ("baseId") REFERENCES "Base"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FinPedido" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FinPedidoItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FinFechamento" ENABLE ROW LEVEL SECURITY;
