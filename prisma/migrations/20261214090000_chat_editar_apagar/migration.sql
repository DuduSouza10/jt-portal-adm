-- Mensagens dos chats: editar (os dois) e apagar (o do pedido; o de dúvidas já apagava).
ALTER TABLE "SolicitacaoEvento" ADD COLUMN     "apagadaEm" TIMESTAMP(3),
ADD COLUMN     "editadaEm" TIMESTAMP(3);

ALTER TABLE "DuvidaMensagem" ADD COLUMN     "editadaEm" TIMESTAMP(3);
