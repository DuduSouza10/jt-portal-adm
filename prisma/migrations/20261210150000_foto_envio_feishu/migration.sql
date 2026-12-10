-- Código da imagem no Feishu, para o cartão do pedido enviado mostrar a foto sem subir de novo a cada edição.
ALTER TABLE "ShipmentPhoto" ADD COLUMN "feishuImageKey" TEXT;
