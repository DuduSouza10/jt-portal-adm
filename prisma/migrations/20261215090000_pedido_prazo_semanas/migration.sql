-- S31: para quantas semanas a base pediu os insumos (SPN: 1 ou 2). Nulo = ciclo normal, em meses.
ALTER TABLE "Solicitacao" ADD COLUMN "prazoSemanas" INTEGER;
