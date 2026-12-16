-- K8: "Baixa (envio)" passa a se chamar Saída. Os envios já registrados viram SAIDA; o envio novo já grava SAIDA.
-- A saída de um envio continua identificável: refType = 'solicitacao' e reservedDelta < 0 (ela também tira do reservado).
-- O valor BAIXA fica no enum (Postgres não remove valor de enum sem recriar o tipo), mas nenhum registro o usa mais.
UPDATE "StockMovement" SET "type" = 'SAIDA' WHERE "type" = 'BAIXA';
